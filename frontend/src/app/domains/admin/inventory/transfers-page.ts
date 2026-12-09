import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { Bale, BranchStockRow, StockTransfer } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, norm, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Sort = 'date' | 'code' | 'from' | 'to' | 'units';

/** Pasar fardos de una sucursal a otra (no cambia el costo ni el total de la empresa). */
@Component({
  selector: 'app-transfers-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Traslados entre sucursales</h1>
        <p class="mt-1 text-sm text-stone-500">Cuando llevas fardos de una tienda a otra, regístralo aquí para que el stock de cada una cuadre.</p>
      </div>
      @if (branch.multi()) {
        <div class="flex gap-2">
          <button class="btn-ghost" appTooltip="Descargar los traslados filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
            <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
          </button>
          <button class="btn-primary" (click)="openForm()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo traslado</button>
        </div>
      }
    </div>

    @if (!branch.multi()) {
      <div class="card flex flex-col items-center gap-2 px-6 py-14 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="building" cls="h-6 w-6" /></span>
        <p class="font-semibold text-stone-800">Por ahora tienes una sola sucursal</p>
        <p class="text-sm text-stone-500">Cuando abras otra, agrégala en <a routerLink="/admin/company" class="font-semibold text-stone-900 underline">Mi empresa</a> y aquí podrás pasarle fardos.</p>
      </div>
    } @else {
      <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

      <!-- Barra de filtros -->
      <div class="card mb-4">
        <div class="flex flex-wrap items-center gap-2 p-3">
          <app-search-box placeholder="Buscar código, fardo, nota o usuario" [value]="list.search()" (valueChange)="list.setSearch($event)" />
          <select class="input w-auto" [ngModel]="fromF()" (ngModelChange)="setF(fromF, $event)" aria-label="Sale de">
            <option [ngValue]="null">Sale de: todas</option>
            @for (b of branch.branches(); track b.id) { <option [ngValue]="b.id">Sale de {{ b.name }}</option> }
          </select>
          <select class="input w-auto" [ngModel]="toF()" (ngModelChange)="setF(toF, $event)" aria-label="Llega a">
            <option [ngValue]="null">Llega a: todas</option>
            @for (b of branch.branches(); track b.id) { <option [ngValue]="b.id">Llega a {{ b.name }}</option> }
          </select>
          <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                  [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Rango de fechas y fardo'" [attr.aria-expanded]="showAdvanced()">
            <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
            @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
          </button>
          <div class="ml-auto flex items-center gap-2">
            <label class="text-xs text-stone-500" for="tr-sort">Ordenar</label>
            <select id="tr-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
              <option value="date:desc">Más recientes</option>
              <option value="date:asc">Más antiguos</option>
              <option value="units:desc">Más unidades</option>
              <option value="code:asc">Código</option>
            </select>
            <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
          </div>
        </div>
        @if (showAdvanced()) {
          <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-3" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
            <div>
              <span class="label">Fecha</span>
              <div class="flex items-center gap-2">
                <input class="input" type="date" [ngModel]="dateFrom()" (ngModelChange)="setF(dateFrom, $event)" aria-label="Desde" />
                <span class="text-stone-400">–</span>
                <input class="input" type="date" [ngModel]="dateTo()" (ngModelChange)="setF(dateTo, $event)" aria-label="Hasta" />
              </div>
            </div>
            <div>
              <label class="label" for="tr-bale">Fardo trasladado</label>
              <select id="tr-bale" class="input" [ngModel]="baleF()" (ngModelChange)="setF(baleF, $event)">
                <option [ngValue]="null">Todos</option>
                @for (b of movedBales(); track b.id) { <option [ngValue]="b.id">{{ b.code }} · {{ b.name }}</option> }
              </select>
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
        @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
        <div class="overflow-x-auto">
          <table class="table" [class.opacity-60]="loading() && loaded()">
            <thead>
              <tr>
                <th><button class="th-sort" (click)="list.toggleSort('code')">Código <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="list.toggleSort('date', 'desc')">Fecha <app-admin-icon [name]="list.sortIcon('date')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="list.toggleSort('from')">Ruta <app-admin-icon [name]="list.sortIcon('from')" cls="h-3.5 w-3.5" /></button></th>
                <th>Fardos</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="list.toggleSort('units', 'desc')">Unidades <app-admin-icon [name]="list.sortIcon('units')" cls="h-3.5 w-3.5" /></button></th>
                <th>Registró</th>
              </tr>
            </thead>
            <tbody>
              @if (!loaded()) {
                @for (i of [1, 2, 3, 4, 5]; track i) {
                  <tr>@for (j of [1, 2, 3, 4, 5, 6]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
                }
              } @else {
                @for (t of list.rows(); track t.id; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25">
                    <td class="whitespace-nowrap font-mono text-[13px] text-stone-800">{{ t.code }}</td>
                    <td class="whitespace-nowrap text-xs text-stone-600">{{ t.createdAt | date: 'dd/MM/yyyy HH:mm' }}</td>
                    <td class="whitespace-nowrap">
                      <span class="inline-flex items-center gap-1.5 font-semibold text-stone-900">
                        {{ t.fromBranchName }} <app-admin-icon name="chevron-right" cls="h-3.5 w-3.5 text-stone-400" /> {{ t.toBranchName }}
                      </span>
                      @if (t.notes) { <span class="block max-w-64 truncate text-xs text-stone-500" [appTooltip]="t.notes">{{ t.notes }}</span> }
                    </td>
                    <td class="text-sm text-stone-600">
                      @for (it of t.items; track it.baleId; let last = $last) { {{ it.quantity }} × {{ it.baleName }}{{ last ? '' : ', ' }} }
                    </td>
                    <td class="text-right font-semibold tabular-nums">{{ t.totalUnits | number }}</td>
                    <td class="text-xs text-stone-500">{{ t.createdBy || '—' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="6">
                      <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="truck" cls="h-6 w-6" /></span>
                        <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún traslado coincide con los filtros' : 'Aún no pasaste fardos entre sucursales' }}</p>
                        <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Registra el primero cuando lleves fardos a otra tienda.' }}</p>
                        @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                        @else { <button class="btn-primary mt-2" (click)="openForm()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo traslado</button> }
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        @if (loaded()) {
          <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="traslado(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
        }
      </div>
    }

    <!-- Nuevo traslado (panel lateral) -->
    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <div class="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" aria-label="Nuevo traslado">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Nuevo traslado</p>
              <h2 class="text-lg font-bold text-stone-900">{{ branch.name(from()) }} → {{ branch.name(to()) }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="formOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div class="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
              <div><label class="label" for="tr-from">Sale de</label>
                <select id="tr-from" class="input" [ngModel]="from()" (ngModelChange)="setFrom($event)">
                  @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
                </select></div>
              <button type="button" class="icon-btn mb-1" appTooltip="Invertir origen y destino" (click)="swap()"><app-admin-icon name="arrows" cls="h-4 w-4" /></button>
              <div><label class="label" for="tr-to">Llega a</label>
                <select id="tr-to" class="input" [ngModel]="to()" (ngModelChange)="toSel.set($event)">
                  @for (b of branch.active(); track b.id) { <option [ngValue]="b.id" [disabled]="b.id === from()">{{ b.name }}</option> }
                </select></div>
            </div>

            <div>
              <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p class="label !mb-0">¿Cuántos fardos pasas de cada modelo?</p>
                <app-search-box placeholder="Filtrar fardos" [value]="baleQ()" (valueChange)="baleQ.set($event)" />
              </div>
              <div class="grid gap-2 sm:grid-cols-2">
                @for (b of availableShown(); track b.bale.id) {
                  <div class="flex items-center gap-3 rounded border p-3 transition" [class]="(qty()[b.bale.id] ?? 0) > 0 ? 'border-stone-900 bg-stone-50' : 'border-stone-200'">
                    <div class="min-w-0 flex-1">
                      <p class="truncate font-medium text-stone-900">{{ b.bale.name }}</p>
                      <p class="text-xs text-stone-500"><span class="font-mono">{{ b.bale.code }}</span> · hay {{ b.stock }}</p>
                    </div>
                    <button type="button" class="icon-btn border border-stone-200" (click)="step(b.bale.id, -1, b.stock)" aria-label="Quitar uno">−</button>
                    <span class="w-6 text-center font-bold tabular-nums">{{ qty()[b.bale.id] ?? 0 }}</span>
                    <button type="button" class="icon-btn border border-stone-200" (click)="step(b.bale.id, 1, b.stock)" aria-label="Agregar uno"><app-admin-icon name="plus" cls="h-3.5 w-3.5" /></button>
                  </div>
                } @empty {
                  <p class="text-sm text-stone-500">{{ available().length ? 'Ningún fardo coincide.' : branch.name(from()) + ' no tiene fardos en stock.' }}</p>
                }
              </div>
            </div>

            <div><label class="label" for="tr-notes">Nota (opcional)</label>
              <input id="tr-notes" class="input" [(ngModel)]="notes" placeholder="Quién los llevó, en qué carro…" /></div>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex items-center justify-end gap-2 border-t border-stone-200 px-5 py-4">
            @if (units()) { <button type="button" class="mr-auto text-xs font-semibold text-stone-600 underline" (click)="qty.set({})">Vaciar</button> }
            <button type="button" class="btn-ghost" (click)="formOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="!units() || busy() || from() === to()" (click)="save()">
              @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="truck" cls="h-4 w-4" /> }
              Pasar {{ units() }} fardo(s) a {{ branch.name(to()) }}
            </button>
          </footer>
        </div>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class TransfersPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();

  private readonly bales = signal<Bale[]>([]);
  private readonly stock = signal<BranchStockRow[]>([]);
  readonly history = signal<StockTransfer[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);

  // Formulario
  protected readonly formOpen = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly baleQ = signal('');
  readonly fromSel = signal<number | null>(null);
  readonly toSel = signal<number | null>(null);
  /** Por defecto sale de la sucursal en la que se trabaja y llega a otra. */
  readonly from = computed(() => this.fromSel() ?? this.branch.currentId());
  readonly to = computed(() => {
    const t = this.toSel();
    return t !== null && t !== this.from() ? t : (this.branch.active().find((b) => b.id !== this.from())?.id ?? null);
  });
  readonly qty = signal<Partial<Record<number, number>>>({});
  readonly busy = signal(false);
  notes = '';

  // Filtros del historial
  protected readonly fromF = signal<number | null>(null);
  protected readonly toF = signal<number | null>(null);
  protected readonly baleF = signal<number | null>(null);
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');

  protected readonly list = new ClientList<StockTransfer, Sort>({
    items: this.history,
    text: (t) => [t.code, t.fromBranchName, t.toBranchName, t.notes, t.createdBy, ...t.items.flatMap((i) => [i.baleCode, i.baleName])],
    filter: (t) => {
      if (this.fromF() !== null && t.fromBranchId !== this.fromF()) return false;
      if (this.toF() !== null && t.toBranchId !== this.toF()) return false;
      if (this.baleF() !== null && !t.items.some((i) => i.baleId === this.baleF())) return false;
      const d = (t.transferDate || t.createdAt || '').slice(0, 10);
      if (this.dateFrom() && d < this.dateFrom()) return false;
      if (this.dateTo() && d > this.dateTo()) return false;
      return true;
    },
    sorters: { date: (t) => t.createdAt, code: (t) => t.code, from: (t) => t.fromBranchName, to: (t) => t.toBranchName, units: (t) => t.totalUnits },
    sort: 'date',
    dir: 'desc',
  });

  /** Fardos con stock en la sucursal de origen. */
  readonly available = computed(() => {
    const from = this.from();
    return this.bales()
      .map((bale) => ({ bale, stock: this.stock().find((r) => r.baleId === bale.id && r.branchId === from)?.stock ?? 0 }))
      .filter((b) => b.stock > 0);
  });
  protected readonly availableShown = computed(() => {
    const q = norm(this.baleQ().trim());
    return q ? this.available().filter((b) => norm(`${b.bale.code} ${b.bale.name}`).includes(q)) : this.available();
  });
  readonly units = computed(() => Object.values(this.qty()).reduce((t: number, n) => t + (n ?? 0), 0));

  /** Fardos que figuran en algún traslado (para el filtro). */
  protected readonly movedBales = computed(() => {
    const m = new Map<number, { id: number; code: string; name: string }>();
    this.history().forEach((t) => t.items.forEach((i) => m.set(i.baleId, { id: i.baleId, code: i.baleCode, name: i.baleName })));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  protected readonly advancedCount = computed(() => [this.dateFrom(), this.dateTo(), this.baleF() !== null].filter(Boolean).length);

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.fromF() !== null) out.push({ key: 'from', label: `Sale de ${this.branch.name(this.fromF())}` });
    if (this.toF() !== null) out.push({ key: 'to', label: `Llega a ${this.branch.name(this.toF())}` });
    if (this.baleF() !== null) out.push({ key: 'bale', label: this.movedBales().find((b) => b.id === this.baleF())?.code ?? 'Fardo' });
    if (this.dateFrom()) out.push({ key: 'dateFrom', label: `Desde ${this.fmt(this.dateFrom())}` });
    if (this.dateTo()) out.push({ key: 'dateTo', label: `Hasta ${this.fmt(this.dateTo())}` });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const h = this.history();
    const month = new Date().toISOString().slice(0, 7);
    const thisMonth = h.filter((t) => (t.transferDate || t.createdAt).slice(0, 7) === month);
    const here = this.branch.currentId();
    const fromHere = this.fromF() === here && here !== null;
    const toHere = this.toF() === here && here !== null;
    return [
      { key: 'total', label: 'Traslados', icon: 'truck', value: h.length, sub: `${h.reduce((t, x) => t + x.totalUnits, 0).toLocaleString('es-PE')} unidades en total`,
        tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'month', label: 'Este mes', icon: 'calendar', value: thisMonth.length, sub: `${thisMonth.reduce((t, x) => t + x.totalUnits, 0).toLocaleString('es-PE')} unidades` },
      { key: 'out', label: `Salieron de ${this.branch.name(here) || 'aquí'}`, icon: 'chevron-right', value: h.filter((t) => t.fromBranchId === here).length,
        sub: 'Traslados enviados', tip: 'Filtrar los que salen de esta sucursal', on: fromHere,
        apply: () => this.setF(this.fromF, fromHere ? null : here) },
      { key: 'in', label: `Llegaron a ${this.branch.name(here) || 'aquí'}`, icon: 'chevron-left', value: h.filter((t) => t.toBranchId === here).length,
        sub: 'Traslados recibidos', tip: 'Filtrar los que llegan a esta sucursal', on: toHere,
        apply: () => this.setF(this.toF, toHere ? null : here) },
    ];
  });

  ngOnInit() {
    this.api.bales({ size: 200 }).subscribe((p) => this.bales.set(p.content));
    this.reload();
  }

  protected reload() {
    this.loading.set(true);
    this.api.allBranchStock().subscribe((s) => this.stock.set(s));
    this.api.transfers().subscribe({
      next: (t) => {
        this.history.set(t);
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

  protected setF<T>(sig: ReturnType<typeof signal<T>>, value: T) {
    sig.set(value);
    this.list.reset();
  }

  protected clear(key: string) {
    switch (key) {
      case 'q': this.list.setSearch(''); break;
      case 'from': this.fromF.set(null); break;
      case 'to': this.toF.set(null); break;
      case 'bale': this.baleF.set(null); break;
      case 'dateFrom': this.dateFrom.set(''); break;
      case 'dateTo': this.dateTo.set(''); break;
    }
    this.list.reset();
  }

  protected clearAll() {
    this.list.setSearch('');
    this.fromF.set(null);
    this.toF.set(null);
    this.baleF.set(null);
    this.dateFrom.set('');
    this.dateTo.set('');
    this.list.reset();
  }

  protected openForm() {
    this.formError.set(null);
    this.baleQ.set('');
    this.formOpen.set(true);
  }

  protected onEscape() {
    if (this.formOpen()) this.formOpen.set(false);
  }

  setFrom(id: number) {
    this.fromSel.set(id);
    this.qty.set({});
  }

  swap() {
    const f = this.from();
    this.setFrom(this.to()!);
    this.toSel.set(f);
  }

  step(baleId: number, delta: number, max: number) {
    const next = Math.min(max, Math.max(0, (this.qty()[baleId] ?? 0) + delta));
    this.qty.update((q) => ({ ...q, [baleId]: next }));
  }

  save() {
    const items = Object.entries(this.qty()).filter(([, n]) => (n ?? 0) > 0).map(([baleId, quantity]) => ({ baleId: Number(baleId), quantity: quantity ?? 0 }));
    this.busy.set(true);
    this.formError.set(null);
    this.api.createTransfer({ fromBranchId: this.from()!, toBranchId: this.to()!, notes: this.notes || undefined, items }).subscribe({
      next: (t) => {
        this.busy.set(false);
        this.qty.set({});
        this.notes = '';
        this.formOpen.set(false);
        this.toast.ok(`${t.totalUnits} fardo(s) pasaron de ${t.fromBranchName} a ${t.toBranchName}`);
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  private fmt(iso: string) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((t) => [
      t.code, (t.createdAt ?? '').replace('T', ' ').slice(0, 16), t.fromBranchName, t.toBranchName,
      t.items.map((i) => `${i.quantity} x ${i.baleCode} ${i.baleName}`).join(' | '), t.totalUnits, t.notes, t.createdBy,
    ]);
    downloadCsv(`traslados_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Código', 'Fecha', 'Sale de', 'Llega a', 'Fardos', 'Unidades', 'Nota', 'Registró'], rows);
    this.toast.ok(`${rows.length} traslado(s) exportados`);
  }
}
