import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { CustomerFilter, CustomerRow, CustomerSort, CustomerStats, Page } from '../../../core/models';
import { ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type FilterKey = keyof CustomerFilter;

const EMPTY_FILTER: Required<CustomerFilter> = { q: '', type: '', active: '', balance: '', orders: '' };

/** Clientes: lista paginada en el servidor con indicadores, filtros, orden, exportación y formulario lateral. */
@Component({
  selector: 'app-customers-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, ReactiveFormsModule, CurrencyPipe, DatePipe, DecimalPipe, RouterLink, AdminIcon, Tooltip,
    KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Clientes</h1>
        <p class="mt-1 text-sm text-stone-500">Personas y negocios a quienes vendes, con sus compras y lo que te deben.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los clientes filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !data()?.totalElements">
          @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
          @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
          Exportar
        </button>
        <button class="btn-primary" (click)="openCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo cliente</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!stats()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre, DNI/RUC, correo o teléfono" [value]="search()" (valueChange)="onSearch($event)" />
        <select class="input w-auto" [ngModel]="filter().active" (ngModelChange)="set('active', $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="filter().type" (ngModelChange)="set('type', $event)" aria-label="Tipo de documento">
          <option value="">DNI y RUC</option>
          <option value="DNI">Solo DNI</option>
          <option value="RUC">Solo RUC</option>
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Saldo por cobrar e historial de compras'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="cu-sort">Ordenar</label>
          <select id="cu-sort" class="input w-auto" [ngModel]="sort() + ':' + dir()" (ngModelChange)="setSortKey($event)">
            <option value="fullName:asc">Nombre (A–Z)</option>
            <option value="fullName:desc">Nombre (Z–A)</option>
            <option value="documentNumber:asc">DNI / RUC</option>
            <option value="createdAt:desc">Registrados recientemente</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>

      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Saldo por cobrar</span>
            <div class="seg">
              @for (o of withOptions; track o) {
                <button type="button" [class.seg-on]="filter().balance === o" (click)="set('balance', o)">{{ o === 'WITH' ? 'Con deuda' : o === 'WITHOUT' ? 'Al día' : 'Todos' }}</button>
              }
            </div>
          </div>
          <div>
            <span class="label">Historial de compras</span>
            <div class="seg">
              @for (o of withOptions; track o) {
                <button type="button" [class.seg-on]="filter().orders === o" (click)="set('orders', o)">{{ o === 'WITH' ? 'Con compras' : o === 'WITHOUT' ? 'Sin compras' : 'Todos' }}</button>
              }
            </div>
          </div>
        </div>
      }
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
              <th><button class="th-sort" (click)="toggleSort('documentNumber')">DNI / RUC <app-admin-icon [name]="sortIcon('documentNumber')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('fullName')">Cliente <app-admin-icon [name]="sortIcon('fullName')" cls="h-3.5 w-3.5" /></button></th>
              <th>Contacto</th>
              <th class="text-right">Compras</th>
              <th>Última compra</th>
              <th class="text-right">Por cobrar</th>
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
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!c.active">
                  <td class="whitespace-nowrap">
                    <span class="doc-badge" [class.doc-dni]="c.documentNumber.length !== 11">{{ c.documentNumber.length === 11 ? 'RUC' : 'DNI' }}</span>
                    <span class="ml-2 font-mono text-[13px] tracking-wide text-stone-800">{{ c.documentNumber }}</span>
                  </td>
                  <td>
                    <button class="text-left font-semibold text-stone-900 hover:underline" (click)="openEdit(c)" appTooltip="Ver y editar">{{ c.fullName }}</button>
                    @if (c.address) { <span class="mt-0.5 flex items-center gap-1 text-xs text-stone-500"><app-admin-icon name="pin" cls="h-3 w-3" /> {{ c.address }}</span> }
                  </td>
                  <td class="text-xs">
                    <span class="flex items-center gap-3 text-stone-500">
                      @if (c.phone) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'tel:' + c.phone" [appTooltip]="'Llamar al ' + c.phone"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ c.phone }}</a> }
                      @if (c.email) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + c.email" [appTooltip]="'Escribir a ' + c.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /></a> }
                    </span>
                    @if (!c.phone && !c.email) { <span class="text-stone-400">—</span> }
                  </td>
                  <td class="whitespace-nowrap text-right tabular-nums">
                    {{ c.orders | number }}
                    @if (c.totalSold) { <span class="block text-xs text-stone-500">{{ c.totalSold | currency: 'PEN' : 'S/ ' }}</span> }
                  </td>
                  <td class="whitespace-nowrap text-xs text-stone-600">{{ c.lastPurchase ? (c.lastPurchase | date: 'dd/MM/yyyy') : '—' }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class.text-red-700]="c.balanceDue > 0" [class.text-stone-400]="!c.balanceDue">
                    {{ c.balanceDue | currency: 'PEN' : 'S/ ' }}
                  </td>
                  <td>
                    <span class="tag" [class.tag-green]="c.active" [class.tag-stone]="!c.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="c.active" [class.bg-stone-400]="!c.active"></span>
                      {{ c.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      @if (c.balanceDue > 0) {
                        <a class="icon-btn hover:!text-emerald-700" routerLink="/admin/receivables" [queryParams]="{ customerId: c.id }" appTooltip="Cobrar"><app-admin-icon name="cash" cls="h-4 w-4" /></a>
                      }
                      <a class="icon-btn" routerLink="/admin/orders/new" [queryParams]="{ customerId: c.id }" appTooltip="Nueva venta a este cliente"><app-admin-icon name="cart" cls="h-4 w-4" /></a>
                      <button class="icon-btn" (click)="openEdit(c)" appTooltip="Editar cliente"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!c.active" (click)="toggleActive(c)" [disabled]="busyId() === c.id"
                              [appTooltip]="c.active ? 'Desactivar (no aparecerá al vender)' : 'Activar cliente'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      <button class="icon-btn icon-btn-danger" (click)="toDelete.set(c)" [appTooltip]="c.orders ? 'No se puede eliminar: tiene ventas (desactívalo)' : 'Eliminar cliente'">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="users" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún cliente coincide con los filtros' : 'Aún no tienes clientes' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Regístralos aquí o al emitir una venta.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="openCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo cliente</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (data(); as d) {
        <app-pager [page]="page()" [size]="size()" [total]="d.totalElements" noun="cliente(s)" (pageChange)="go($event)" (sizeChange)="setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editing() ? 'Editar cliente' : 'Nuevo cliente'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editing() ? 'Editar cliente' : 'Nuevo cliente' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.fullName || 'Cliente' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="formOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="cu-doc">DNI / RUC *</label>
              <div class="flex gap-2">
                <input id="cu-doc" class="input font-mono" formControlName="documentNumber" inputmode="numeric" maxlength="11" placeholder="8 u 11 dígitos" />
                <button type="button" class="btn-ghost whitespace-nowrap" (click)="lookup()" [disabled]="looking() || form.controls.documentNumber.invalid"
                        appTooltip="Completar con los datos de RENIEC / SUNAT">
                  @if (looking()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
                  @else { <app-admin-icon name="search" cls="h-4 w-4" /> }
                  Buscar
                </button>
              </div>
              @if (form.controls.documentNumber.touched && form.controls.documentNumber.invalid) { <p class="mt-1 text-xs text-red-600">Ingresa un DNI (8 dígitos) o RUC (11 dígitos).</p> }
              @if (lookupMsg()) { <p class="mt-1 text-xs text-stone-500">{{ lookupMsg() }}</p> }
            </div>
            <div>
              <label class="label" for="cu-name">Nombre / Razón social *</label>
              <input id="cu-name" class="input" formControlName="fullName" />
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div><label class="label" for="cu-phone">Teléfono</label><input id="cu-phone" class="input" formControlName="phone" inputmode="tel" /></div>
              <div>
                <label class="label" for="cu-email">Correo</label><input id="cu-email" class="input" formControlName="email" type="email" />
                @if (form.controls.email.invalid) { <p class="mt-1 text-xs text-red-600">Correo no válido.</p> }
              </div>
            </div>
            <div><label class="label" for="cu-address">Dirección</label><input id="cu-address" class="input" formControlName="address" /></div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activo (aparece al vender)</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="formOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as c) {
      <app-confirm-dialog title="Eliminar cliente" [confirmText]="c.orders ? 'Desactivar' : 'Eliminar'" [danger]="!c.orders" [icon]="c.orders ? 'power' : 'trash'"
                          [busy]="busyId() === c.id" [disabled]="!!c.orders && !c.active" (cancel)="toDelete.set(null)" (confirm)="c.orders ? deactivate(c) : confirmDelete(c)">
        Se eliminará <b>{{ c.fullName }}</b> ({{ c.documentNumber }}). Esta acción no se puede deshacer.
        @if (c.orders) {
          <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <app-admin-icon name="warning" cls="h-4 w-4" /> Tiene {{ c.orders }} venta(s) registradas, así que no se puede eliminar. Puedes desactivarlo.
          </p>
        }
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class CustomersPage implements OnInit {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);
  protected readonly toast = new Toaster();
  protected readonly withOptions = ['', 'WITH', 'WITHOUT'] as const;

  protected readonly filter = signal<Required<CustomerFilter>>({ ...EMPTY_FILTER });
  protected readonly search = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<CustomerSort>('fullName');
  protected readonly dir = signal<'asc' | 'desc'>('asc');
  protected readonly data = signal<Page<CustomerRow> | null>(null);
  protected readonly stats = signal<CustomerStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<CustomerRow | null>(null);
  protected readonly saving = signal(false);
  protected readonly looking = signal(false);
  protected readonly lookupMsg = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly toDelete = signal<CustomerRow | null>(null);
  protected readonly busyId = signal<number | null>(null);

  private searchTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', [Validators.required, Validators.maxLength(150)]],
    documentNumber: ['', [Validators.required, Validators.pattern(/^(\d{8}|\d{11})$/)]],
    phone: [''],
    email: ['', Validators.email],
    address: [''],
    active: [true],
  });

  protected readonly advancedCount = computed(() => [this.filter().balance, this.filter().orders].filter((v) => v).length);

  protected readonly chips = computed(() => {
    const f = this.filter();
    const out: FilterChip[] = [];
    if (f.q) out.push({ key: 'q', label: `«${f.q}»` });
    if (f.active) out.push({ key: 'active', label: f.active === 'true' ? 'Activos' : 'Inactivos' });
    if (f.type) out.push({ key: 'type', label: `Solo ${f.type}` });
    if (f.balance) out.push({ key: 'balance', label: f.balance === 'WITH' ? 'Con deuda' : 'Al día' });
    if (f.orders) out.push({ key: 'orders', label: f.orders === 'WITH' ? 'Con compras' : 'Sin compras' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.stats();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    return [
      { key: 'total', label: 'Clientes', icon: 'users', value: s?.total ?? 0, sub: `${s?.buyers ?? 0} con compras`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'active', label: 'Activos', icon: 'check-circle', value: s?.active ?? 0, color: 'text-emerald-700', sub: 'Aparecen al vender',
        tip: 'Filtrar solo activos', on: f.active === 'true', apply: () => this.set('active', f.active === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivos', icon: 'power', value: s?.inactive ?? 0, color: 'text-stone-500', sub: 'Ocultos al vender',
        tip: 'Filtrar solo inactivos', on: f.active === 'false', apply: () => this.set('active', f.active === 'false' ? '' : 'false') },
      { key: 'debt', label: 'Por cobrar', icon: 'cash', value: money.format(s?.balanceDue ?? 0), color: 'text-red-700',
        sub: `${s?.withBalance ?? 0} cliente(s) con deuda`, tip: 'Filtrar clientes con deuda', on: f.balance === 'WITH',
        apply: () => this.set('balance', f.balance === 'WITH' ? '' : 'WITH') },
    ];
  });

  ngOnInit() {
    this.reload();
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
  }

  protected reload() {
    this.load();
    this.api.customerStats().subscribe({ next: (s) => this.stats.set(s), error: () => undefined });
  }

  protected load() {
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.customerPage(this.query(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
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

  private query(): CustomerFilter {
    const f = this.filter();
    return { ...f, q: f.q || undefined };
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), value ? 350 : 0);
  }

  protected set<K extends FilterKey>(key: K, value: Required<CustomerFilter>[K]) {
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

  protected toggleSort(col: CustomerSort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'createdAt' ? 'desc' : 'asc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [CustomerSort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: CustomerSort) {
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

  // ---------------------------------------------------------------- formulario

  protected openCreate() {
    this.editing.set(null);
    this.form.reset({ fullName: '', documentNumber: '', phone: '', email: '', address: '', active: true });
    this.formError.set(null);
    this.lookupMsg.set(null);
    this.formOpen.set(true);
    setTimeout(() => document.getElementById('cu-doc')?.focus(), 250);
  }

  protected openEdit(c: CustomerRow) {
    this.editing.set(c);
    this.form.reset({ fullName: c.fullName, documentNumber: c.documentNumber, phone: c.phone ?? '', email: c.email ?? '', address: c.address ?? '', active: c.active });
    this.formError.set(null);
    this.lookupMsg.set(null);
    this.formOpen.set(true);
  }

  protected onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.formOpen()) this.formOpen.set(false);
  }

  /** Completa nombre y dirección desde RENIEC / SUNAT (solo consulta, no registra). */
  protected lookup() {
    const doc = this.form.controls.documentNumber.value.trim();
    this.looking.set(true);
    this.lookupMsg.set(null);
    this.api.consultDocument(doc).subscribe({
      next: (r) => {
        this.looking.set(false);
        if (r.data) {
          this.form.patchValue({ fullName: r.data.name, address: r.data.address ?? this.form.value.address ?? '' });
          this.lookupMsg.set(`Datos de ${r.data.source}${r.data.status ? ' · ' + r.data.status : ''}`);
        } else {
          this.lookupMsg.set(r.online ? 'No se encontró el documento: completa los datos a mano.' : 'No se pudo consultar ahora: completa los datos a mano.');
        }
      },
      error: (e) => {
        this.looking.set(false);
        this.lookupMsg.set(errorMessage(e));
      },
    });
  }

  protected save() {
    if (this.form.invalid) return;
    this.saving.set(true);
    this.formError.set(null);
    const v = this.form.getRawValue();
    const isNew = !this.editing();
    this.api.saveCustomer({ ...v, fullName: v.fullName.trim(), email: v.email || undefined }, this.editing()?.id).subscribe({
      next: (c) => {
        this.saving.set(false);
        this.formOpen.set(false);
        this.toast.ok(isNew ? `Cliente «${c.fullName}» registrado` : `Cambios de «${c.fullName}» guardados`);
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  // ---------------------------------------------------------------- acciones

  protected toggleActive(c: CustomerRow) {
    this.busyId.set(c.id);
    this.api.saveCustomer({ fullName: c.fullName, documentNumber: c.documentNumber, phone: c.phone, email: c.email, address: c.address, active: !c.active }, c.id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(`«${u.fullName}» ${u.active ? 'activado' : 'desactivado'}`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected deactivate(c: CustomerRow) {
    this.toDelete.set(null);
    if (c.active) this.toggleActive(c);
  }

  protected confirmDelete(c: CustomerRow) {
    this.busyId.set(c.id);
    this.api.deleteCustomer(c.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Cliente «${c.fullName}» eliminado`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  /** Descarga todos los clientes que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const size = 100;
    this.api.customerPage(this.query(), 0, size, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) => this.api.customerPage(this.query(), i + 1, size, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const rows = pages.flatMap((p) => p.content).map((c) => [
          c.documentNumber.length === 11 ? 'RUC' : 'DNI', c.documentNumber, c.fullName, c.phone, c.email, c.address,
          c.orders, c.totalSold, c.lastPurchase, c.balanceDue, c.active ? 'Activo' : 'Inactivo',
        ]);
        downloadCsv(`clientes_${new Date().toISOString().slice(0, 10)}.csv`,
          ['Tipo', 'Documento', 'Nombre', 'Teléfono', 'Correo', 'Dirección', 'Compras', 'Total comprado', 'Última compra', 'Por cobrar', 'Estado'], rows);
        this.exporting.set(false);
        this.toast.ok(`${rows.length} cliente(s) exportados`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }
}
