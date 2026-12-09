import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, of, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { Company, CompanyCreateRequest, CompanyFilter, CompanySort, CompanyUpdateRequest, Page, Plan, PlatformSummary, TAX_REGIMES } from '../../../core/models';
import { ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Health = { label: string; tag: string; dot: string };
type FilterKey = keyof CompanyFilter;
type HealthFilter = Required<CompanyFilter>['health'];

const EMPTY_FILTER: Required<CompanyFilter> = { q: '', planId: '', health: '' };

const HEALTH_LABELS: Record<Exclude<HealthFilter, ''>, string> = {
  OPERATIVA: 'Operativas',
  AL_DIA: 'Al día',
  POR_VENCER: 'Vencen en 7 días',
  NO_OPERATIVA: 'Vencidas o suspendidas',
  VENCIDA: 'Vencidas',
  SUSPENDIDA: 'Suspendidas',
};

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

const randomPassword = () => Math.random().toString(36).slice(2, 6) + Math.floor(1000 + Math.random() * 9000);

/** Superadmin: empresas clientes, su plan y su suscripción (lista paginada en el servidor). */
@Component({
  selector: 'app-companies-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, CurrencyPipe, DatePipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Empresas</h1>
        <p class="mt-1 text-sm text-stone-500">Las tiendas que usan tu sistema, su plan y hasta cuándo pagaron.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las empresas filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !data()?.totalElements">
          @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
          @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
          Exportar
        </button>
        <button class="btn-primary" (click)="startCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva empresa</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!summary()" />

    @if (created(); as c) {
      <div class="card mb-4 border-emerald-200 bg-emerald-50 p-4 text-sm" animate.enter="anim-scale-in" animate.leave="anim-fade-out">
        <p class="mb-2 flex items-center gap-2 font-semibold text-emerald-800"><app-admin-icon name="check-circle" cls="h-4 w-4" /> {{ c.company }} ya puede trabajar. Envíale estos datos:</p>
        <pre class="whitespace-pre-wrap rounded bg-white p-3 font-mono text-xs">{{ c.message }}</pre>
        <div class="mt-2 flex gap-2">
          <button class="btn-ghost text-sm" (click)="copy(c.message)"><app-admin-icon name="doc" cls="h-4 w-4" /> Copiar</button>
          <button class="btn-ghost text-sm" (click)="created.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /> Cerrar</button>
        </div>
      </div>
    }

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre, dirección /t/, RUC o correo" [value]="search()" (valueChange)="onSearch($event)" />
        <select class="input w-auto" [ngModel]="filter().health" (ngModelChange)="set('health', $event)" aria-label="Estado de la suscripción">
          <option value="">Todos los estados</option>
          @for (h of healthOptions; track h) { <option [value]="h">{{ healthLabels[h] }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="filter().planId" (ngModelChange)="set('planId', $event)" aria-label="Plan">
          <option value="">Todos los planes</option>
          @for (p of plans(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="co-sort">Ordenar</label>
          <select id="co-sort" class="input w-auto" [ngModel]="sort() + ':' + dir()" (ngModelChange)="setSortKey($event)">
            <option value="tradeName:asc">Nombre (A–Z)</option>
            <option value="tradeName:desc">Nombre (Z–A)</option>
            <option value="expiresAt:asc">Vencen primero</option>
            <option value="expiresAt:desc">Vencen al último</option>
            <option value="monthlyPrice:desc">Mayor mensualidad</option>
            <option value="createdAt:desc">Registradas recientemente</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <!-- Tabla -->
    <div class="card relative overflow-hidden">
      @if (loading() && data()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && data()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="toggleSort('tradeName')">Empresa <app-admin-icon [name]="sortIcon('tradeName')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('monthlyPrice')">Plan <app-admin-icon [name]="sortIcon('monthlyPrice')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('expiresAt')">Pagado hasta <app-admin-icon [name]="sortIcon('expiresAt')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Usuarios</th>
              <th class="text-right">Sucursales</th>
              <th>Administrador</th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!data()) {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (c of data()!.content; track c.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!c.operational">
                  <td>
                    <button class="text-left font-semibold text-stone-900 hover:underline" (click)="startEdit(c)" appTooltip="Ver y editar">{{ c.tradeName }}</button>
                    <a class="mt-0.5 flex items-center gap-1 text-xs text-stone-500 hover:text-stone-900" [href]="'/t/' + c.slug" target="_blank" appTooltip="Abrir su tienda online">
                      <app-admin-icon name="globe" cls="h-3 w-3" /> /t/{{ c.slug }}
                    </a>
                    @if (c.ruc) { <span class="mt-0.5 block font-mono text-[11px] text-stone-400">RUC {{ c.ruc }}</span> }
                  </td>
                  <td class="whitespace-nowrap">
                    {{ c.planName }}
                    <span class="block text-xs text-stone-500">{{ c.monthlyPrice | currency: 'PEN' : 'S/ ' }} /mes</span>
                  </td>
                  <td class="whitespace-nowrap text-sm text-stone-700">{{ c.expiresAt | date: 'dd/MM/yyyy' }}</td>
                  <td class="whitespace-nowrap text-right tabular-nums" [class.text-amber-700]="c.users >= c.maxUsers">{{ c.users }} / {{ c.maxUsers }}</td>
                  <td class="whitespace-nowrap text-right tabular-nums" [class.text-amber-700]="c.branches >= c.maxBranches">{{ c.branches }} / {{ c.maxBranches }}</td>
                  <td class="max-w-48 truncate text-xs text-stone-600">
                    @if (c.adminEmail) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + c.adminEmail"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /> {{ c.adminEmail }}</a> }
                    @else { <span class="text-stone-400">—</span> }
                  </td>
                  <td>
                    <span class="tag whitespace-nowrap" [class]="health(c).tag">
                      <span class="h-1.5 w-1.5 rounded-full" [class]="health(c).dot"></span>
                      {{ health(c).label }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn hover:!text-emerald-700" (click)="startRenew(c)" appTooltip="Renovar (registrar meses pagados)"><app-admin-icon name="calendar" cls="h-4 w-4" /></button>
                      <button class="icon-btn" (click)="startEdit(c)" appTooltip="Editar empresa"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      @if (c.status === 'ACTIVA') {
                        <button class="icon-btn icon-btn-danger" (click)="toSuspend.set(c)" [disabled]="busyId() === c.id" appTooltip="Suspender (sus usuarios no podrán entrar)"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      } @else {
                        <button class="icon-btn text-emerald-700" (click)="toggle(c, true)" [disabled]="busyId() === c.id" appTooltip="Activar empresa"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="building" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna empresa coincide con los filtros' : 'Aún no hay empresas' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Da de alta la primera tienda que usará tu sistema.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="startCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva empresa</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (data(); as d) {
        <app-pager [page]="page()" [size]="size()" [total]="d.totalElements" noun="empresa(s)" (pageChange)="go($event)" (sizeChange)="setSize($event)" />
      }
    </div>

    <!-- Alta de empresa (panel lateral) -->
    @if (creating()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="creating.set(false)"></div>
        <form class="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="create()" role="dialog" aria-modal="true" aria-label="Nueva empresa">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Nueva empresa</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.tradeName || 'Empresa' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="creating.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-6 overflow-y-auto px-5 py-5">
            <fieldset class="space-y-3">
              <legend class="mb-2 text-sm font-semibold text-stone-600">1 · El negocio</legend>
              <div><label class="label" for="co-trade">Nombre comercial</label>
                <input id="co-trade" class="input" name="tradeName" [(ngModel)]="form.tradeName" (ngModelChange)="autoSlug()" placeholder="Zapatería Ana" /></div>
              <div><label class="label" for="co-slug">Dirección de su tienda online</label>
                <div class="flex items-center rounded border border-stone-300 bg-stone-50 pl-3 text-sm">
                  <span class="text-stone-400">/t/</span>
                  <input id="co-slug" class="input border-0 bg-transparent" name="slug" [(ngModel)]="form.slug" (ngModelChange)="slugTouched = true" />
                </div></div>
              <div class="grid grid-cols-2 gap-2">
                <div><label class="label" for="co-ruc">RUC (opcional)</label><input id="co-ruc" class="input font-mono" maxlength="11" name="ruc" [(ngModel)]="form.ruc" /></div>
                <div><label class="label" for="co-regime">Régimen</label>
                  <select id="co-regime" class="input" name="taxRegime" [(ngModel)]="form.taxRegime">
                    @for (r of regimes; track r.value) { <option [value]="r.value">{{ r.value }}</option> }
                  </select></div>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <div><label class="label" for="co-phone">Teléfono</label><input id="co-phone" class="input" name="phone" [(ngModel)]="form.phone" /></div>
                <div><label class="label" for="co-email">Correo</label><input id="co-email" class="input" name="email" [(ngModel)]="form.email" /></div>
              </div>
            </fieldset>
            <fieldset class="space-y-3">
              <legend class="mb-2 text-sm font-semibold text-stone-600">2 · Plan</legend>
              @for (p of activePlans(); track p.id) {
                <label class="flex cursor-pointer items-center justify-between rounded border p-3"
                       [class.border-stone-900]="form.planId === p.id" [class.bg-stone-50]="form.planId === p.id" [class.border-stone-200]="form.planId !== p.id">
                  <span><input type="radio" name="plan" class="mr-2" [value]="p.id" [(ngModel)]="form.planId" />
                    <b>{{ p.name }}</b> <span class="text-xs text-stone-500">· {{ p.maxUsers }} usuarios · {{ p.maxBranches }} sucursal(es)</span></span>
                  <span class="font-semibold">{{ p.monthlyPrice | currency: 'PEN' : 'S/ ' }}</span>
                </label>
              }
              <div>
                <span class="label">Meses pagados</span>
                <div class="seg">
                  @for (m of monthOptions; track m) {
                    <button type="button" [class.seg-on]="form.months === m" (click)="form.months = m">{{ m }} {{ m === 1 ? 'mes' : 'meses' }}</button>
                  }
                </div>
              </div>
            </fieldset>
            <fieldset class="space-y-3">
              <legend class="mb-2 text-sm font-semibold text-stone-600">3 · Su administrador</legend>
              <div><label class="label" for="co-admin">Nombre</label><input id="co-admin" class="input" name="adminName" [(ngModel)]="form.adminName" /></div>
              <div><label class="label" for="co-admin-email">Correo (usuario para entrar)</label><input id="co-admin-email" class="input" type="email" name="adminEmail" [(ngModel)]="form.adminEmail" /></div>
              <div><label class="label" for="co-pass">Contraseña inicial</label>
                <div class="flex gap-2"><input id="co-pass" class="input font-mono" name="adminPassword" [(ngModel)]="form.adminPassword" />
                  <button type="button" class="icon-btn" appTooltip="Generar otra" (click)="form.adminPassword = newPassword()"><app-admin-icon name="swap" cls="h-4 w-4" /></button></div></div>
            </fieldset>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="creating.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="!canCreate() || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Crear empresa
            </button>
          </footer>
        </form>
      </div>
    }

    <!-- Edición (panel lateral) -->
    @if (editing(); as e) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="editing.set(null)"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="saveEdit(e.company.id, e.form)" role="dialog" aria-modal="true" aria-label="Editar empresa">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Editar empresa</p>
              <h2 class="text-lg font-bold text-stone-900">{{ e.company.tradeName }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="editing.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div><label class="label" for="ce-trade">Nombre comercial</label><input id="ce-trade" class="input" name="tradeName" [(ngModel)]="e.form.tradeName" /></div>
            <div><label class="label" for="ce-legal">Razón social</label><input id="ce-legal" class="input" name="legalName" [(ngModel)]="e.form.legalName" /></div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="ce-ruc">RUC</label><input id="ce-ruc" class="input font-mono" maxlength="11" name="ruc" [(ngModel)]="e.form.ruc" /></div>
              <div><label class="label" for="ce-plan">Plan</label>
                <select id="ce-plan" class="input" name="planId" [(ngModel)]="e.form.planId">
                  @for (p of plans(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
                </select></div>
              <div><label class="label" for="ce-exp">Pagado hasta</label><input id="ce-exp" class="input" type="date" name="expiresAt" [(ngModel)]="e.form.expiresAt" /></div>
              <div><label class="label" for="ce-status">Estado</label>
                <select id="ce-status" class="input" name="status" [(ngModel)]="e.form.status"><option value="ACTIVA">Activa</option><option value="SUSPENDIDA">Suspendida</option></select></div>
            </div>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="editing.set(null)">Cancelar</button>
            <button class="btn-primary" [disabled]="saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toRenew(); as c) {
      <app-confirm-dialog title="Renovar suscripción" confirmText="Registrar pago" icon="calendar" [danger]="false" [busy]="busyId() === c.id"
                          (cancel)="toRenew.set(null)" (confirm)="renew(c, renewMonths())">
        ¿Cuántos meses pagados registrar para <b>{{ c.tradeName }}</b>? Se suman desde el {{ c.daysLeft < 0 ? 'día de hoy (ya venció)' : 'vencimiento actual (' + (c.expiresAt | date: 'dd/MM/yyyy') + ')' }}.
        <div class="seg mt-3">
          @for (m of monthOptions; track m) {
            <button type="button" [class.seg-on]="renewMonths() === m" (click)="renewMonths.set(m)">+{{ m }} {{ m === 1 ? 'mes' : 'meses' }}</button>
          }
        </div>
      </app-confirm-dialog>
    }

    @if (toSuspend(); as c) {
      <app-confirm-dialog title="Suspender empresa" confirmText="Suspender" icon="power" [busy]="busyId() === c.id"
                          (cancel)="toSuspend.set(null)" (confirm)="toggle(c, false)">
        ¿Suspender a <b>{{ c.tradeName }}</b>? Sus usuarios no podrán entrar y su tienda se ocultará.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class CompaniesPage implements OnInit {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);
  protected readonly toast = new Toaster();
  readonly regimes = TAX_REGIMES;
  protected readonly monthOptions = [1, 3, 6, 12];
  protected readonly healthOptions = Object.keys(HEALTH_LABELS) as Exclude<HealthFilter, ''>[];
  protected readonly healthLabels = HEALTH_LABELS;

  readonly plans = signal<Plan[]>([]);
  readonly summary = signal<PlatformSummary | null>(null);
  protected readonly filter = signal<Required<CompanyFilter>>({ ...EMPTY_FILTER });
  protected readonly search = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<CompanySort>('tradeName');
  protected readonly dir = signal<'asc' | 'desc'>('asc');
  protected readonly data = signal<Page<Company> | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  readonly error = signal<string | null>(null);

  readonly creating = signal(false);
  readonly editing = signal<{ company: Company; form: CompanyUpdateRequest } | null>(null);
  readonly created = signal<{ company: string; message: string } | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly toRenew = signal<Company | null>(null);
  protected readonly renewMonths = signal(1);
  protected readonly toSuspend = signal<Company | null>(null);
  protected readonly busyId = signal<number | null>(null);

  readonly activePlans = computed(() => this.plans().filter((p) => p.active));

  form: CompanyCreateRequest = this.emptyForm();
  slugTouched = false;
  readonly newPassword = randomPassword;

  private searchTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected readonly chips = computed(() => {
    const f = this.filter();
    const out: FilterChip[] = [];
    if (f.q) out.push({ key: 'q', label: `«${f.q}»` });
    if (f.health) out.push({ key: 'health', label: HEALTH_LABELS[f.health] });
    if (f.planId) out.push({ key: 'planId', label: `Plan ${this.plans().find((p) => p.id === f.planId)?.name ?? f.planId}` });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.summary();
    const h = this.filter().health;
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const toggle = (v: HealthFilter) => () => this.set('health', h === v ? '' : v);
    return [
      { key: 'ok', label: 'Empresas al día', icon: 'check-circle', value: `${s?.operational ?? 0} de ${s?.companies ?? 0}`, color: 'text-emerald-700',
        sub: 'Pueden trabajar', tip: 'Filtrar empresas operativas', on: h === 'OPERATIVA', apply: toggle('OPERATIVA') },
      { key: 'soon', label: 'Vencen en 7 días', icon: 'clock', value: s?.expiringSoon ?? 0, color: 'text-amber-600',
        sub: 'Recuérdales renovar', tip: 'Filtrar las que vencen pronto', on: h === 'POR_VENCER', apply: toggle('POR_VENCER') },
      { key: 'off', label: 'Vencidas o suspendidas', icon: 'x-circle', value: s?.expiredOrSuspended ?? 0, color: 'text-red-700',
        sub: 'No pueden entrar', tip: 'Filtrar vencidas o suspendidas', on: h === 'NO_OPERATIVA', apply: toggle('NO_OPERATIVA') },
      { key: 'revenue', label: 'Ingreso mensual', icon: 'cash', value: money.format(s?.monthlyRevenue ?? 0),
        sub: 'De las empresas operativas', tip: 'Ver todas', apply: () => this.clearAll() },
    ];
  });

  ngOnInit() {
    this.reload();
    this.api.plans().subscribe({ next: (p) => this.plans.set(p), error: (e) => this.error.set(errorMessage(e)) });
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
  }

  reload() {
    this.load();
    this.api.platformSummary().subscribe({ next: (s) => this.summary.set(s), error: () => undefined });
  }

  protected load() {
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.companyPage(this.query(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        if (id !== this.requestId) return;
        if (p.totalPages && this.page() >= p.totalPages) {
          this.page.set(p.totalPages - 1);
          this.load();
          return;
        }
        this.data.set(p);
        this.loading.set(false);
      },
      error: (e) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.data.set(this.data() ?? { content: [], page: 0, size: this.size(), totalElements: 0, totalPages: 0 });
        this.error.set(errorMessage(e));
      },
    });
  }

  private query(): CompanyFilter {
    const f = this.filter();
    return { q: f.q || undefined, planId: f.planId, health: f.health };
  }

  health(c: Company): Health {
    if (c.status === 'SUSPENDIDA') return { label: 'Suspendida', tag: 'tag-stone', dot: 'bg-stone-400' };
    if (c.daysLeft < 0) return { label: `Vencida hace ${-c.daysLeft} d`, tag: 'tag-red', dot: 'bg-red-500' };
    if (c.daysLeft <= 7) return { label: `Vence en ${c.daysLeft} d`, tag: 'tag-amber', dot: 'bg-amber-500' };
    return { label: 'Al día', tag: 'tag-green', dot: 'bg-emerald-500' };
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), value ? 350 : 0);
  }

  protected set<K extends FilterKey>(key: K, value: Required<CompanyFilter>[K]) {
    if (this.filter()[key] === value) return;
    this.filter.update((f) => ({ ...f, [key]: value }));
    this.page.set(0);
    this.load();
  }

  protected clear(key: FilterKey) {
    if (key === 'q') this.search.set('');
    this.set(key, EMPTY_FILTER[key] as never);
  }

  protected clearAll() {
    this.search.set('');
    this.filter.set({ ...EMPTY_FILTER });
    this.page.set(0);
    this.load();
  }

  protected toggleSort(col: CompanySort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'createdAt' || col === 'monthlyPrice' ? 'desc' : 'asc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [CompanySort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: CompanySort) {
    return this.sort() !== col ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }

  protected go(p: number) {
    this.page.set(p);
    this.load();
  }

  protected setSize(n: number) {
    this.size.set(n);
    this.page.set(0);
    this.load();
  }

  protected onEscape() {
    if (this.toRenew() || this.toSuspend()) return; // el diálogo se cierra solo
    if (this.editing()) this.editing.set(null);
    else if (this.creating()) this.creating.set(false);
  }

  // ---------------------------------------------------------------- alta y edición

  private emptyForm(): CompanyCreateRequest {
    return {
      tradeName: '', slug: '', ruc: '', taxRegime: 'MYPE', email: '', phone: '',
      planId: 0, months: 1, adminName: '', adminEmail: '', adminPassword: randomPassword(),
    };
  }

  startCreate() {
    this.form = this.emptyForm();
    this.form.planId = this.activePlans()[0]?.id ?? 0;
    this.slugTouched = false;
    this.formError.set(null);
    this.editing.set(null);
    this.creating.set(true);
    setTimeout(() => document.getElementById('co-trade')?.focus(), 250);
  }

  autoSlug() {
    if (!this.slugTouched) this.form.slug = slugify(this.form.tradeName);
  }

  canCreate() {
    const f = this.form;
    return !!(f.tradeName.trim() && f.slug.length >= 3 && f.planId && f.adminName.trim() && f.adminEmail.includes('@') && f.adminPassword.length >= 6);
  }

  create() {
    if (!this.canCreate()) return;
    this.formError.set(null);
    this.saving.set(true);
    const f = { ...this.form, ruc: this.form.ruc || undefined, email: this.form.email || undefined, phone: this.form.phone || undefined };
    this.api.createCompany(f).subscribe({
      next: (c) => {
        const origin = window.location.origin;
        this.created.set({
          company: c.tradeName,
          message:
            `¡Bienvenidos a tu sistema de ventas, ${c.tradeName}!\n\n` +
            `Panel: ${origin}/login\nUsuario: ${f.adminEmail}\nContraseña: ${f.adminPassword}\n` +
            `Tu tienda online: ${origin}/t/${c.slug}\n\nPlan ${c.planName}, pagado hasta el ${c.expiresAt}.`,
        });
        this.saving.set(false);
        this.creating.set(false);
        this.toast.ok(`Empresa «${c.tradeName}» creada`);
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  startEdit(c: Company) {
    this.creating.set(false);
    this.formError.set(null);
    this.editing.set({
      company: c,
      form: {
        tradeName: c.tradeName, legalName: c.legalName, ruc: c.ruc ?? '', taxRegime: c.taxRegime, email: c.email,
        phone: c.phone, planId: c.planId, status: c.status, expiresAt: c.expiresAt,
      },
    });
  }

  saveEdit(id: number, f: CompanyUpdateRequest) {
    this.formError.set(null);
    this.saving.set(true);
    this.api.updateCompany(id, { ...f, ruc: f.ruc || undefined }).subscribe({
      next: (c) => {
        this.saving.set(false);
        this.editing.set(null);
        this.toast.ok(`Cambios de «${c.tradeName}» guardados`);
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  // ---------------------------------------------------------------- acciones

  startRenew(c: Company) {
    this.renewMonths.set(1);
    this.toRenew.set(c);
  }

  renew(c: Company, months: number) {
    this.run(c, this.api.renewCompany(c.id, months), (u) => {
      this.toRenew.set(null);
      this.toast.ok(`«${u.tradeName}» renovada hasta el ${u.expiresAt.split('-').reverse().join('/')}`);
    });
  }

  toggle(c: Company, active: boolean) {
    this.run(c, this.api.setCompanyActive(c.id, active), (u) => {
      this.toSuspend.set(null);
      this.toast.ok(`«${u.tradeName}» ${active ? 'activada' : 'suspendida'}`);
    });
  }

  copy(text: string) {
    navigator.clipboard?.writeText(text).then(
      () => this.toast.ok('Datos copiados'),
      () => this.toast.warn('No se pudo copiar: selecciona el texto y cópialo a mano'),
    );
  }

  private run(c: Company, obs: ReturnType<ApiService['renewCompany']>, after: (u: Company) => void) {
    this.busyId.set(c.id);
    obs.subscribe({
      next: (u) => {
        this.busyId.set(null);
        after(u);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toRenew.set(null);
        this.toSuspend.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  /** Descarga todas las empresas que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const size = 100;
    this.api.companyPage(this.query(), 0, size, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) => this.api.companyPage(this.query(), i + 1, size, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const rows = pages.flatMap((p) => p.content).map((c) => [
          c.tradeName, c.legalName, c.slug, c.ruc, c.taxRegime, c.email, c.phone, c.planName, c.monthlyPrice, c.expiresAt,
          c.daysLeft, this.health(c).label, c.users, c.maxUsers, c.branches, c.maxBranches, c.adminEmail,
        ]);
        downloadCsv(`empresas_${new Date().toISOString().slice(0, 10)}.csv`,
          ['Nombre comercial', 'Razón social', 'Dirección /t/', 'RUC', 'Régimen', 'Correo', 'Teléfono', 'Plan', 'Mensualidad', 'Pagado hasta',
            'Días restantes', 'Estado', 'Usuarios', 'Máx. usuarios', 'Sucursales', 'Máx. sucursales', 'Administrador'], rows);
        this.exporting.set(false);
        this.toast.ok(`${rows.length} empresa(s) exportadas`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }
}
