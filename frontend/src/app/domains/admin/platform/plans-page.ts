import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { Plan, PlanRequest } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type PlanSort = 'code' | 'name' | 'monthlyPrice' | 'maxUsers' | 'maxBranches' | 'companies';
type PlanForm = PlanRequest & { id?: number };

/** Superadmin: planes que vende la plataforma (precio y límites). */
@Component({
  selector: 'app-plans-page',
  host: { '(document:keydown.escape)': 'form.set(null)' },
  imports: [FormsModule, CurrencyPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Planes</h1>
        <p class="mt-1 text-sm text-stone-500">Lo que cobras al mes y cuántos usuarios y sucursales permite cada plan.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los planes filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="edit(null)"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo plan</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por código o nombre" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="status()" (ngModelChange)="setStatus($event)" aria-label="Disponibilidad">
          <option value="">Todos los planes</option>
          <option value="true">Disponibles</option>
          <option value="false">No disponibles</option>
        </select>
        <select class="input w-auto" [ngModel]="usage()" (ngModelChange)="setUsage($event)" aria-label="Empresas">
          <option value="">Con y sin empresas</option>
          <option value="WITH">Con empresas</option>
          <option value="WITHOUT">Sin empresas</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="pl-sort">Ordenar</label>
          <select id="pl-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="monthlyPrice:asc">Precio (menor a mayor)</option>
            <option value="monthlyPrice:desc">Precio (mayor a menor)</option>
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="companies:desc">Más empresas</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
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
      @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && loaded()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="list.toggleSort('code')">Código <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('name')">Plan <app-admin-icon [name]="list.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('monthlyPrice')">Precio mensual <app-admin-icon [name]="list.sortIcon('monthlyPrice')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('maxUsers', 'desc')">Usuarios <app-admin-icon [name]="list.sortIcon('maxUsers')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('maxBranches', 'desc')">Sucursales <app-admin-icon [name]="list.sortIcon('maxBranches')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('companies', 'desc')">Empresas <app-admin-icon [name]="list.sortIcon('companies')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (p of list.rows(); track p.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!p.active">
                  <td class="whitespace-nowrap font-mono text-[13px] tracking-wide text-stone-800">{{ p.code }}</td>
                  <td><button class="text-left font-semibold text-stone-900 hover:underline" (click)="edit(p)" appTooltip="Ver y editar">{{ p.name }}</button></td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums">{{ p.monthlyPrice | currency: 'PEN' : 'S/ ' }}</td>
                  <td class="text-right tabular-nums">{{ p.maxUsers }}</td>
                  <td class="text-right tabular-nums">{{ p.maxBranches }}</td>
                  <td class="text-right tabular-nums" [class.text-stone-400]="!p.companies">{{ p.companies }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="p.active" [class.tag-stone]="!p.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="p.active" [class.bg-stone-400]="!p.active"></span>
                      {{ p.active ? 'Disponible' : 'No disponible' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(p)" appTooltip="Editar plan"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!p.active" (click)="toggleActive(p)" [disabled]="busyId() === p.id"
                              [appTooltip]="p.active ? 'Ocultar para nuevas empresas' : 'Ofrecer a nuevas empresas'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="layers" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún plan coincide con los filtros' : 'Aún no hay planes' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea el primer plan para dar de alta empresas.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="edit(null)"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo plan</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="plan(es)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (form(); as f) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="form.set(null)"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="save(f)"
              role="dialog" aria-modal="true" [attr.aria-label]="f.id ? 'Editar plan' : 'Nuevo plan'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ f.id ? 'Editar plan' : 'Nuevo plan' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ f.name || 'Plan' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="form.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="pl-code">Código *</label><input id="pl-code" class="input font-mono uppercase" name="code" [(ngModel)]="f.code" /></div>
              <div class="sm:col-span-2"><label class="label" for="pl-name">Nombre *</label><input id="pl-name" class="input" name="name" [(ngModel)]="f.name" /></div>
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="pl-price">Precio mensual</label><input id="pl-price" class="input" type="number" min="0" step="0.01" name="monthlyPrice" [(ngModel)]="f.monthlyPrice" /></div>
              <div><label class="label" for="pl-users">Usuarios</label><input id="pl-users" class="input" type="number" min="1" name="maxUsers" [(ngModel)]="f.maxUsers" /></div>
              <div><label class="label" for="pl-branches">Sucursales</label><input id="pl-branches" class="input" type="number" min="1" name="maxBranches" [(ngModel)]="f.maxBranches" /></div>
            </div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Disponible para nuevas empresas</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="form.set(null)">Cancelar</button>
            <button class="btn-primary" [disabled]="!f.code || !f.name || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </footer>
        </form>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class PlansPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();
  readonly items = signal<Plan[]>([]);
  readonly form = signal<PlanForm | null>(null);
  readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly loaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly busyId = signal<number | null>(null);
  protected readonly status = signal<'' | 'true' | 'false'>('');
  protected readonly usage = signal<'' | 'WITH' | 'WITHOUT'>('');

  readonly list = new ClientList<Plan, PlanSort>({
    items: this.items,
    text: (p) => [p.code, p.name],
    filter: (p) => (!this.status() || String(p.active) === this.status())
      && (!this.usage() || (this.usage() === 'WITH' ? p.companies > 0 : !p.companies)),
    sorters: {
      code: (p) => p.code,
      name: (p) => p.name,
      monthlyPrice: (p) => p.monthlyPrice,
      maxUsers: (p) => p.maxUsers,
      maxBranches: (p) => p.maxBranches,
      companies: (p) => p.companies,
    },
    sort: 'monthlyPrice',
    dir: 'asc',
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    if (this.list.search()) out.push({ key: 'q', label: `«${this.list.search()}»` });
    if (this.status()) out.push({ key: 'status', label: this.status() === 'true' ? 'Disponibles' : 'No disponibles' });
    if (this.usage()) out.push({ key: 'usage', label: this.usage() === 'WITH' ? 'Con empresas' : 'Sin empresas' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const st = this.status();
    const active = all.filter((p) => p.active).length;
    const companies = all.reduce((s, p) => s + p.companies, 0);
    return [
      { key: 'total', label: 'Planes', icon: 'layers', value: all.length, sub: `${all.filter((p) => !p.companies).length} sin empresas`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'active', label: 'Disponibles', icon: 'check-circle', value: active, color: 'text-emerald-700', sub: 'Se ofrecen al dar de alta',
        tip: 'Filtrar disponibles', on: st === 'true', apply: () => this.setStatus(st === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'No disponibles', icon: 'power', value: all.length - active, color: 'text-stone-500', sub: 'Ocultos para nuevas empresas',
        tip: 'Filtrar no disponibles', on: st === 'false', apply: () => this.setStatus(st === 'false' ? '' : 'false') },
      { key: 'companies', label: 'Empresas suscritas', icon: 'building', value: companies, sub: 'En todos los planes',
        tip: 'Filtrar planes con empresas', on: this.usage() === 'WITH', apply: () => this.setUsage(this.usage() === 'WITH' ? '' : 'WITH') },
    ];
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.plans().subscribe({
      next: (p) => {
        this.items.set(p);
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: (e) => {
        this.loaded.set(true);
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected setStatus(v: '' | 'true' | 'false') {
    this.status.set(v);
    this.list.reset();
  }

  protected setUsage(v: '' | 'WITH' | 'WITHOUT') {
    this.usage.set(v);
    this.list.reset();
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'status') this.setStatus('');
    if (key === 'usage') this.setUsage('');
  }

  protected clearAll() {
    this.list.setSearch('');
    this.status.set('');
    this.usage.set('');
    this.list.reset();
  }

  edit(p: Plan | null) {
    this.formError.set(null);
    this.form.set(
      p
        ? { id: p.id, code: p.code, name: p.name, maxUsers: p.maxUsers, maxBranches: p.maxBranches, monthlyPrice: p.monthlyPrice, active: p.active }
        : { code: '', name: '', maxUsers: 3, maxBranches: 1, monthlyPrice: 0, active: true },
    );
    if (!p) setTimeout(() => document.getElementById('pl-code')?.focus(), 250);
  }

  save(f: PlanForm) {
    if (!f.code || !f.name) return;
    this.formError.set(null);
    this.saving.set(true);
    const { id, ...body } = f;
    this.api.savePlan({ ...body, code: body.code.toUpperCase() }, id).subscribe({
      next: (p) => {
        this.saving.set(false);
        this.form.set(null);
        this.toast.ok(id ? `Plan «${p.name}» actualizado` : `Plan «${p.name}» creado`);
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  protected toggleActive(p: Plan) {
    this.busyId.set(p.id);
    const body: PlanRequest = { code: p.code, name: p.name, maxUsers: p.maxUsers, maxBranches: p.maxBranches, monthlyPrice: p.monthlyPrice, active: !p.active };
    this.api.savePlan(body, p.id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(`«${u.name}» ${u.active ? 'disponible' : 'oculto'} para nuevas empresas`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((p) => [p.code, p.name, p.monthlyPrice, p.maxUsers, p.maxBranches, p.companies, p.active ? 'Disponible' : 'No disponible']);
    downloadCsv(`planes_${new Date().toISOString().slice(0, 10)}.csv`, ['Código', 'Nombre', 'Precio mensual', 'Usuarios', 'Sucursales', 'Empresas', 'Estado'], rows);
    this.toast.ok(`${rows.length} plan(es) exportados`);
  }
}
