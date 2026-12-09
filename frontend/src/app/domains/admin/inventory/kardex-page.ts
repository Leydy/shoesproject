import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, localIso, todayIso } from '../../../core/dates';
import { Kardex, KardexLine, MovementType, ValuationRow } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const TYPE_LABEL: Record<MovementType, string> = {
  SALDO_INICIAL: 'Saldo inicial',
  COMPRA: 'Compra',
  VENTA: 'Venta',
  DEVOLUCION_VENTA: 'Devolución de venta',
  ANULACION_COMPRA: 'Anulación de compra',
  AJUSTE_ENTRADA: 'Ajuste de entrada',
  AJUSTE_SALIDA: 'Ajuste de salida',
};

type TypeFilter = '' | 'IN' | 'OUT' | MovementType;
type Sort = 'date';

/** Kardex valorizado por fardo (costo promedio ponderado). */
@Component({
  selector: 'app-kardex-page',
  host: { '(document:keydown.escape)': 'adjOpen.set(false)' },
  imports: [FormsModule, CurrencyPipe, DatePipe, DecimalPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Kardex valorizado</h1>
        <p class="mt-1 text-sm text-stone-500">Entradas, salidas y saldo de cada fardo. Método: costo promedio ponderado · Unidad: fardo · Moneda: soles.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los movimientos filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!kardex()?.opened">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-ghost" appTooltip="Imprimir el kardex" (click)="print()" [disabled]="!kardex()?.opened"><app-admin-icon name="doc" cls="h-4 w-4" /> Imprimir</button>
        <button class="btn-primary" (click)="openAdjust()" [disabled]="!kardex()?.opened" appTooltip="Merma, faltante o sobrante">
          <app-admin-icon name="plus" cls="h-4 w-4" /> Registrar ajuste
        </button>
      </div>
    </div>

    @if (pending().length) {
      <div class="no-print mb-4 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <app-admin-icon name="warning" cls="h-4 w-4 shrink-0" />
        <span>{{ pending().length }} fardo(s) sin saldo inicial: {{ pendingCodes() }}. Ábrelos para valorizarlos y poder registrar compras.</span>
      </div>
    }

    @if (kardex()?.opened) { <div class="no-print"><app-kpi-cards [items]="kpis()" [loading]="loading()" /></div> }

    <!-- Barra de filtros -->
    <div class="no-print card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <select class="input w-auto max-w-80" [ngModel]="baleId" (ngModelChange)="baleId = $event; load()" aria-label="Fardo">
          <option [ngValue]="null" disabled>Selecciona un fardo…</option>
          @for (r of rows(); track r.baleId) {
            <option [ngValue]="r.baleId">{{ r.code }} · {{ r.name }}{{ r.opened ? '' : ' (sin saldo inicial)' }}</option>
          }
        </select>
        <app-search-box placeholder="Documento, detalle o lote" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="type()" (ngModelChange)="setType($event)" aria-label="Tipo de movimiento">
          <option value="">Todos los movimientos</option>
          <option value="IN">Solo entradas</option>
          <option value="OUT">Solo salidas</option>
          @for (t of types; track t) { <option [value]="t">{{ typeLabel[t] }}</option> }
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros de fecha' : 'Periodo del kardex'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="calendar" cls="h-4 w-4" /> Periodo
          @if (from || to) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ (from ? 1 : 0) + (to ? 1 : 0) }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="kx-sort">Ordenar</label>
          <select id="kx-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="date:asc">Más antiguos primero</option>
            <option value="date:desc">Más recientes primero</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="loadRows(); load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      @if (showAdvanced()) {
        <div class="flex flex-wrap items-end gap-4 border-t border-stone-100 px-3 py-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Rápido</span>
            <div class="seg">
              @for (r of ranges; track r.id) { <button type="button" [class.seg-on]="range === r.id" (click)="setRange(r.id)">{{ r.label }}</button> }
            </div>
          </div>
          <div><label class="label" for="kx-from">Desde</label><input id="kx-from" class="input" type="date" [(ngModel)]="from" (change)="range = ''; load()" /></div>
          <div><label class="label" for="kx-to">Hasta</label><input id="kx-to" class="input" type="date" [(ngModel)]="to" (change)="range = ''; load()" /></div>
        </div>
      }
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="no-print mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    @if (kardex(); as k) {
      @if (!k.opened) {
        <!-- Saldo inicial -->
        <div class="card max-w-xl p-5">
          <p class="text-lg font-bold text-stone-900">Abrir kardex de {{ k.baleCode }}</p>
          <p class="mt-1 text-sm text-stone-600">Se registrará el stock físico actual (<b>{{ physical() }} fardos</b>, incluye reservas activas)
            como <b>saldo inicial</b> al costo unitario que indiques. Usa el costo real de compra o importación.</p>
          <div class="mt-4 flex items-end gap-3">
            <div class="flex-1">
              <label class="label" for="kx-open">Costo unitario (S/ por fardo)</label>
              <input id="kx-open" class="input" type="number" min="0" step="0.01" [(ngModel)]="openingCost" />
            </div>
            <p class="pb-2 text-sm">Total: <b>{{ (openingCost || 0) * physical() | currency: 'PEN' : 'S/ ' }}</b></p>
          </div>
          <button class="btn-primary mt-4" [disabled]="openingCost === null || openingCost < 0 || busy()" (click)="openKardex(k)">
            @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> } @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
            Registrar saldo inicial
          </button>
        </div>
      } @else {
        <!-- Encabezado imprimible -->
        <div class="card mb-4 grid gap-2 p-4 text-sm sm:grid-cols-3">
          <div><p class="label">Artículo</p><p class="font-semibold text-stone-900">{{ k.baleCode }} · {{ k.baleName }}</p></div>
          <div><p class="label">Periodo</p><p>{{ k.from ? (k.from | date: 'dd/MM/yyyy') : 'Inicio' }} – {{ k.to | date: 'dd/MM/yyyy' }}</p></div>
          <div><p class="label">Método</p><p>{{ k.method }}</p></div>
        </div>

        <div class="card relative overflow-hidden">
          @if (loading()) { <div class="loading-bar no-print" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
          <div class="overflow-x-auto">
            <table class="kardex" [class.opacity-60]="loading()">
              <thead>
                <tr>
                  <th rowspan="2"><button class="th-sort mx-auto" (click)="list.toggleSort('date')">Fecha <app-admin-icon [name]="list.sortIcon('date')" cls="h-3.5 w-3.5" /></button></th>
                  <th rowspan="2">Operación</th><th rowspan="2">Documento</th>
                  <th colspan="3" class="bg-emerald-50">Entradas</th><th colspan="3" class="bg-rose-50">Salidas</th><th colspan="3" class="bg-sky-50">Saldo</th>
                </tr>
                <tr>
                  <th class="bg-emerald-50">Cant.</th><th class="bg-emerald-50">C. unit.</th><th class="bg-emerald-50">Total</th>
                  <th class="bg-rose-50">Cant.</th><th class="bg-rose-50">C. unit.</th><th class="bg-rose-50">Total</th>
                  <th class="bg-sky-50">Cant.</th><th class="bg-sky-50">C. unit.</th><th class="bg-sky-50">Total</th>
                </tr>
              </thead>
              <tbody>
                @if (k.from && list.page() === 0 && list.dir() === 'asc') {
                  <tr class="bg-stone-50 italic">
                    <td colspan="9">Saldo anterior al {{ k.from | date: 'dd/MM/yyyy' }}</td>
                    <td>{{ k.previousQty }}</td><td>{{ k.previousUnitCost | number: '1.2-4' }}</td><td>{{ k.previousTotal | number: '1.2-2' }}</td>
                  </tr>
                }
                @for (l of list.rows(); track l.id) {
                  <tr>
                    <td class="whitespace-nowrap">{{ l.date | date: 'dd/MM/yy HH:mm' }}</td>
                    <td class="text-left"><span class="tag" [class]="tagStyle(l.type)">{{ l.typeLabel }}</span>
                      @if (l.description) { <p class="max-w-56 truncate text-[11px] text-stone-500" [appTooltip]="l.description">{{ l.description }}</p> }</td>
                    <td class="font-mono text-[11px]">{{ l.documentRef }}
                      @if (l.lots) { <span class="mt-0.5 flex items-center gap-1 whitespace-nowrap font-sans text-[10.5px] font-semibold text-violet-700" appTooltip="Lotes del movimiento"><app-admin-icon name="bookmark" cls="h-3 w-3" /> {{ l.lots }}</span> }</td>
                    <td>{{ l.inQty ?? '' }}</td><td>{{ l.inUnitCost != null ? (l.inUnitCost | number: '1.2-4') : '' }}</td><td>{{ l.inTotal != null ? (l.inTotal | number: '1.2-2') : '' }}</td>
                    <td>{{ l.outQty ?? '' }}</td><td>{{ l.outUnitCost != null ? (l.outUnitCost | number: '1.2-4') : '' }}</td><td>{{ l.outTotal != null ? (l.outTotal | number: '1.2-2') : '' }}</td>
                    <td class="font-semibold">{{ l.balanceQty }}</td><td>{{ l.balanceUnitCost | number: '1.2-4' }}</td><td class="font-semibold">{{ l.balanceTotal | number: '1.2-2' }}</td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="12" class="!text-center">
                      <div class="flex flex-col items-center gap-2 py-10" animate.enter="anim-fade-in">
                        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="list" cls="h-6 w-6" /></span>
                        <p class="font-semibold text-stone-800">{{ filtering() ? 'Ningún movimiento coincide con los filtros' : 'Sin movimientos en el periodo' }}</p>
                        @if (chips().length) { <button class="btn-ghost no-print mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
              <tfoot>
                <tr class="font-bold">
                  <td colspan="3" class="!text-right">Totales del periodo</td>
                  <td>{{ k.totalInQty }}</td><td></td><td>{{ k.totalIn | number: '1.2-2' }}</td>
                  <td>{{ k.totalOutQty }}</td><td></td><td>{{ k.totalOut | number: '1.2-2' }}</td>
                  <td>{{ k.finalQty }}</td><td>{{ k.finalUnitCost | number: '1.2-4' }}</td><td>{{ k.finalTotal | number: '1.2-2' }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div class="no-print">
            <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="movimiento(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
          </div>
        </div>
      }
    } @else if (!baleId) {
      <div class="card flex flex-col items-center gap-2 px-6 py-14 text-center">
        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="chart" cls="h-6 w-6" /></span>
        <p class="font-semibold text-stone-800">Selecciona un fardo para ver su kardex</p>
        <p class="text-sm text-stone-500">Los que dicen «sin saldo inicial» aún no tienen kardex: ábrelos para valorizarlos.</p>
      </div>
    } @else if (loading()) {
      <div class="card p-4">@for (i of [1, 2, 3, 4, 5]; track i) { <span class="skeleton mb-2 block h-5"></span> }</div>
    }

    <!-- Ajuste (panel lateral) -->
    @if (adjOpen() && kardex(); as k) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="adjOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="adjust(k)"
              role="dialog" aria-modal="true" aria-label="Registrar ajuste de inventario">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Ajuste de inventario</p>
              <h2 class="text-lg font-bold text-stone-900">{{ k.baleCode }} · {{ k.baleName }}</h2>
              <p class="text-xs text-stone-500">Saldo actual: {{ k.finalQty }} fardo(s) a {{ k.finalUnitCost | currency: 'PEN' : 'S/ ' : '1.2-4' }}</p>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="adjOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <span class="label">Tipo</span>
              <div class="seg">
                <button type="button" [class.seg-on]="adjType === 'AJUSTE_SALIDA'" (click)="adjType = 'AJUSTE_SALIDA'">Salida: merma / faltante / daño</button>
                <button type="button" [class.seg-on]="adjType === 'AJUSTE_ENTRADA'" (click)="adjType = 'AJUSTE_ENTRADA'">Entrada: sobrante</button>
              </div>
            </div>
            <div><label class="label" for="kx-qty">Cantidad (fardos) *</label><input id="kx-qty" class="input" type="number" min="1" name="adjQty" [(ngModel)]="adjQty" /></div>
            @if (adjType === 'AJUSTE_ENTRADA') {
              <div><label class="label" for="kx-cost">Costo unitario (vacío = promedio actual)</label>
                <input id="kx-cost" class="input" type="number" min="0" step="0.01" name="adjCost" [(ngModel)]="adjCost" [placeholder]="(k.finalUnitCost | number: '1.2-4') ?? ''" /></div>
            }
            <div><label class="label" for="kx-reason">Motivo *</label>
              <input id="kx-reason" class="input" name="adjReason" [(ngModel)]="adjReason" maxlength="200" placeholder="Ej.: inventario físico del 30/11, fardo mojado" /></div>
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="adjOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="!adjQty || adjQty < 1 || !adjReason.trim() || busy()">
              @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> } @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Registrar ajuste
            </button>
          </footer>
        </form>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .kardex { width: 100%; border-collapse: collapse; font-size: 0.78rem; }
    .kardex th, .kardex td { border: 1px solid var(--color-stone-200); padding: 0.3rem 0.45rem; text-align: right; }
    .kardex th { font-size: 0.68rem; text-transform: uppercase; color: var(--color-stone-600); text-align: center; }
    .kardex td:nth-child(-n + 3) { text-align: left; }
    @media print {
      .no-print { display: none !important; }
    }
  `,
})
export class KardexPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();
  protected readonly typeLabel = TYPE_LABEL;
  protected readonly types = Object.keys(TYPE_LABEL) as MovementType[];
  protected readonly ranges = [
    { id: 'MONTH', label: 'Este mes' }, { id: 'LAST', label: 'Mes pasado' }, { id: 'YEAR', label: 'Este año' }, { id: 'ALL', label: 'Todo' },
  ];

  /** ?bale= para abrir directo un fardo (desde Inventario). */
  readonly bale = input<string>();

  readonly rows = signal<ValuationRow[]>([]);
  readonly pending = signal<ValuationRow[]>([]);
  readonly kardex = signal<Kardex | null>(null);
  readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly showAdvanced = signal(false);
  protected readonly adjOpen = signal(false);
  protected readonly type = signal<TypeFilter>('');

  baleId: number | null = null;
  from = '';
  to = '';
  range = 'ALL';
  openingCost: number | null = null;
  adjType: MovementType = 'AJUSTE_SALIDA';
  adjQty = 1;
  adjCost: number | null = null;
  adjReason = '';

  private readonly lines = computed(() => this.kardex()?.lines ?? []);

  protected readonly list = new ClientList<KardexLine, Sort>({
    items: this.lines,
    text: (l) => [l.documentRef, l.description, l.lots, l.typeLabel, l.createdBy],
    filter: (l) => {
      const t = this.type();
      if (!t) return true;
      if (t === 'IN') return l.inQty != null;
      if (t === 'OUT') return l.outQty != null;
      return l.type === t;
    },
    sorters: { date: (l) => l.date },
    sort: 'date',
    dir: 'asc',
    size: 20,
  });

  protected readonly filtering = computed(() => !!this.type() || !!this.list.search().trim());

  /** Filtros aplicados (el fardo es obligatorio y no se muestra como filtro). */
  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    const t = this.type();
    if (t) out.push({ key: 'type', label: t === 'IN' ? 'Solo entradas' : t === 'OUT' ? 'Solo salidas' : TYPE_LABEL[t] });
    if (this.periodFrom()) out.push({ key: 'from', label: `Desde ${this.fmt(this.periodFrom())}` });
    if (this.periodTo()) out.push({ key: 'to', label: `Hasta ${this.fmt(this.periodTo())}` });
    return out;
  });

  /** Señales del periodo (from/to son campos de ngModel; se copian aquí al cargar para los chips). */
  private readonly periodFrom = signal('');
  private readonly periodTo = signal('');

  protected readonly kpis = computed<Kpi[]>(() => {
    const k = this.kardex();
    const t = this.type();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    if (!k) return [];
    return [
      { key: 'in', label: 'Entradas', icon: 'chevron-right', value: k.totalInQty, color: 'text-emerald-700', sub: money.format(k.totalIn ?? 0),
        tip: 'Filtrar solo entradas', on: t === 'IN', apply: () => this.setType(t === 'IN' ? '' : 'IN') },
      { key: 'out', label: 'Salidas', icon: 'chevron-left', value: k.totalOutQty, color: 'text-red-700', sub: money.format(k.totalOut ?? 0),
        tip: 'Filtrar solo salidas', on: t === 'OUT', apply: () => this.setType(t === 'OUT' ? '' : 'OUT') },
      { key: 'balance', label: 'Saldo final', icon: 'layers', value: k.finalQty, sub: `${money.format(k.finalTotal ?? 0)} al costo` },
      { key: 'cost', label: 'Costo promedio', icon: 'cash', value: money.format(k.finalUnitCost ?? 0), sub: `${k.lines.length} movimiento(s) en el periodo`,
        tip: 'Ver todos los movimientos', apply: () => this.setType('') },
    ];
  });

  ngOnInit() {
    this.baleId = this.bale() ? Number(this.bale()) : null;
    this.loadRows();
    if (this.baleId) this.load();
  }

  pendingCodes() {
    return this.pending().map((r) => r.code).join(', ');
  }

  physical() {
    return this.rows().find((r) => r.baleId === this.baleId)?.physicalQty ?? 0;
  }

  loadRows() {
    this.api.valuation().subscribe({
      next: (v) => {
        this.rows.set(v.rows);
        this.pending.set(v.rows.filter((r) => !r.opened && r.active));
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  load() {
    this.periodFrom.set(this.from);
    this.periodTo.set(this.to);
    if (!this.baleId) return;
    this.error.set(null);
    this.loading.set(true);
    const id = this.baleId;
    this.api.kardex(id, { from: this.from, to: this.to }).subscribe({
      next: (k) => {
        if (id !== this.baleId) return;
        if (this.kardex()?.baleId !== k.baleId) this.list.reset();
        this.kardex.set(k);
        this.loading.set(false);
      },
      error: (e) => {
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected setType(t: TypeFilter) {
    this.type.set(t);
    this.list.reset();
  }

  protected setRange(id: string) {
    const now = new Date();
    this.range = id;
    if (id === 'MONTH') { this.from = firstOfMonthIso(); this.to = todayIso(); }
    else if (id === 'LAST') {
      this.from = localIso(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      this.to = localIso(new Date(now.getFullYear(), now.getMonth(), 0));
    } else if (id === 'YEAR') { this.from = `${now.getFullYear()}-01-01`; this.to = todayIso(); }
    else { this.from = ''; this.to = ''; }
    this.list.reset();
    this.load();
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    else if (key === 'type') this.setType('');
    else {
      if (key === 'from') this.from = '';
      if (key === 'to') this.to = '';
      this.range = !this.from && !this.to ? 'ALL' : '';
      this.list.reset();
      this.load();
    }
  }

  protected clearAll() {
    this.list.setSearch('');
    this.type.set('');
    const reload = !!(this.from || this.to);
    this.from = '';
    this.to = '';
    this.range = 'ALL';
    this.list.reset();
    if (reload) this.load();
  }

  protected openAdjust() {
    this.adjType = 'AJUSTE_SALIDA';
    this.adjQty = 1;
    this.adjCost = null;
    this.adjReason = '';
    this.adjOpen.set(true);
  }

  openKardex(k: Kardex) {
    this.run(this.api.openKardex(k.baleId, Number(this.openingCost)), `Kardex de ${k.baleCode} abierto`);
  }

  adjust(k: Kardex) {
    if (!this.adjQty || this.adjQty < 1 || !this.adjReason.trim()) return;
    this.run(
      this.api.adjustInventory({
        baleId: k.baleId,
        type: this.adjType,
        quantity: Number(this.adjQty),
        unitCost: this.adjType === 'AJUSTE_ENTRADA' && this.adjCost !== null ? Number(this.adjCost) : null,
        reason: this.adjReason.trim(),
      }),
      'Ajuste registrado',
      () => {
        this.adjQty = 1;
        this.adjCost = null;
        this.adjReason = '';
        this.adjOpen.set(false);
      },
    );
  }

  private run(obs: ReturnType<ApiService['openKardex']>, msg: string, after?: () => void) {
    this.error.set(null);
    this.busy.set(true);
    obs.subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.ok(msg);
        after?.();
        this.loadRows();
        this.load();
      },
      error: (e) => {
        this.busy.set(false);
        if (this.adjOpen()) this.toast.warn(errorMessage(e));
        else this.error.set(errorMessage(e));
      },
    });
  }

  tagStyle(t: MovementType): string {
    if (t === 'SALDO_INICIAL') return 'tag-stone';
    if (t === 'COMPRA' || t === 'AJUSTE_ENTRADA' || t === 'DEVOLUCION_VENTA') return 'tag-green';
    return 'tag-red';
  }

  /** Imprime todos los movimientos filtrados (no solo la página visible). */
  print() {
    const size = this.list.size();
    const page = this.list.page();
    this.list.setSize(Math.max(this.list.total(), 1));
    setTimeout(() => {
      window.print();
      this.list.setSize(size);
      this.list.go(page);
    }, 150);
  }

  private fmt(iso: string) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  /** Exporta los movimientos que cumplen los filtros (todas las páginas), con saldo anterior y totales del periodo. */
  exportCsv() {
    const k = this.kardex();
    if (!k) return;
    const lines = this.list.filtered();
    downloadCsv(
      `kardex_${k.baleCode}_${k.to}.csv`,
      ['Fecha', 'Operación', 'Documento', 'Detalle', 'Lotes', 'Ent. cant', 'Ent. c.unit', 'Ent. total', 'Sal. cant', 'Sal. c.unit',
        'Sal. total', 'Saldo cant', 'Saldo c.unit', 'Saldo total'],
      [
        ...(k.from ? [[k.from, 'Saldo anterior', '', '', '', '', '', '', '', '', '', k.previousQty, k.previousUnitCost, k.previousTotal]] : []),
        ...lines.map((l) => [l.date.replace('T', ' ').slice(0, 16), l.typeLabel, l.documentRef, l.description, l.lots ?? '', l.inQty,
          l.inUnitCost, l.inTotal, l.outQty, l.outUnitCost, l.outTotal, l.balanceQty, l.balanceUnitCost, l.balanceTotal]),
        ['', 'TOTALES', '', '', '', k.totalInQty, '', k.totalIn, k.totalOutQty, '', k.totalOut, k.finalQty, k.finalUnitCost, k.finalTotal],
      ],
    );
    this.toast.ok(`${lines.length} movimiento(s) exportados`);
  }
}
