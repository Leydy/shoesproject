import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { Lot, LotStatus, LotTrace } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const STATUS: Record<LotStatus, { label: string; tag: string }> = {
  VENCIDO: { label: 'Vencido', tag: 'tag-red' },
  POR_VENCER: { label: 'Por vencer', tag: 'tag-amber' },
  VIGENTE: { label: 'Vigente', tag: 'tag-green' },
  AGOTADO: { label: 'Agotado', tag: 'tag-stone' },
};

type StockFilter = '' | 'IN' | 'OUT' | 'RISK';
type Sort = 'code' | 'bale' | 'received' | 'expires' | 'stock';

const STOCK_LABEL: Record<Exclude<StockFilter, ''>, string> = { IN: 'Con stock', OUT: 'Agotados', RISK: 'Por vencer o vencidos' };

/** Lotes: cuánto queda de cada uno, dónde está, cuándo vence y a quién se vendió. */
@Component({
  selector: 'app-lots-page',
  host: { '(document:keydown.escape)': 'selected.set(null)' },
  imports: [FormsModule, DatePipe, DecimalPipe, RouterLink, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Lotes</h1>
        <p class="mt-1 text-sm text-stone-500">Cada compra de un producto con control por lotes entra como un lote. Al vender sale solo el que vence antes (o el más antiguo).</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los lotes filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar lote, fardo, compra o proveedor" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="stock()" (ngModelChange)="setF(stock, $event)" aria-label="Existencias">
          <option value="">Todos los lotes</option>
          <option value="IN">Con stock</option>
          <option value="RISK">Por vencer o vencidos</option>
          <option value="OUT">Agotados</option>
        </select>
        <select class="input w-auto" [ngModel]="status()" (ngModelChange)="setF(status, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          @for (s of statusKeys; track s) { <option [value]="s">{{ statusInfo[s].label }}</option> }
        </select>
        <select class="input w-auto max-w-56" [ngModel]="baleId()" (ngModelChange)="setF(baleId, $event)" aria-label="Fardo">
          <option [ngValue]="null">Todos los fardos</option>
          @for (b of baleOptions(); track b.id) { <option [ngValue]="b.id">{{ b.code }} · {{ b.name }}</option> }
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Sucursal y fechas de ingreso o vencimiento'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="lt-sort">Ordenar</label>
          <select id="lt-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="expires:asc">Vence antes</option>
            <option value="received:desc">Ingresaron recientemente</option>
            <option value="received:asc">Más antiguos</option>
            <option value="stock:desc">Más stock</option>
            <option value="code:asc">Código de lote</option>
            <option value="bale:asc">Fardo (A–Z)</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>

      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-3" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          @if (branch.multi()) {
            <div>
              <label class="label" for="lt-branch">Sucursal (con stock)</label>
              <select id="lt-branch" class="input" [ngModel]="branchId()" (ngModelChange)="setF(branchId, $event)">
                <option [ngValue]="null">Todas</option>
                @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
              </select>
            </div>
          }
          <div>
            <span class="label">Ingresó entre</span>
            <div class="flex items-center gap-2">
              <input class="input" type="date" [ngModel]="recFrom()" (ngModelChange)="setF(recFrom, $event)" aria-label="Ingresó desde" />
              <span class="text-stone-400">–</span>
              <input class="input" type="date" [ngModel]="recTo()" (ngModelChange)="setF(recTo, $event)" aria-label="Ingresó hasta" />
            </div>
          </div>
          <div>
            <span class="label">Vence antes del</span>
            <input class="input" type="date" [ngModel]="expTo()" (ngModelChange)="setF(expTo, $event)" aria-label="Vence antes del" />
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
              <th><button class="th-sort" (click)="list.toggleSort('code')">Lote <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('bale')">Fardo <app-admin-icon [name]="list.sortIcon('bale')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('received', 'desc')">Ingreso / proveedor <app-admin-icon [name]="list.sortIcon('received')" cls="h-3.5 w-3.5" /></button></th>
              <th>Dónde está</th>
              <th><button class="th-sort" (click)="list.toggleSort('expires')">Vencimiento <app-admin-icon [name]="list.sortIcon('expires')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="list.toggleSort('stock', 'desc')">Queda <app-admin-icon [name]="list.sortIcon('stock')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (l of list.rows(); track l.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="l.stock === 0" [class.bg-stone-50]="selected()?.id === l.id">
                  <td class="whitespace-nowrap">
                    <button class="font-mono text-[13px] font-semibold hover:underline" [class.text-violet-700]="!l.noLot" [class.text-stone-400]="l.noLot" (click)="open(l)" appTooltip="Ver a dónde se fue">
                      {{ l.noLot ? 'Sin lote' : l.code }}
                    </button>
                    @if (l.purchaseCode) { <span class="block font-mono text-[11px] text-stone-500">{{ l.purchaseCode }}</span> }
                  </td>
                  <td><span class="font-mono text-xs text-stone-500">{{ l.baleCode }}</span> <span class="font-medium text-stone-900">{{ l.baleName }}</span></td>
                  <td class="text-xs text-stone-600">
                    {{ l.noLot ? 'Stock anterior a los lotes' : (l.receivedDate | date: 'dd/MM/yyyy') }}
                    @if (l.supplierName) { <span class="block text-stone-500">{{ l.supplierName }}</span> }
                  </td>
                  <td class="text-xs text-stone-600">
                    @for (b of l.branches; track b.branchId) {
                      <span class="flex items-center gap-1"><app-admin-icon name="pin" cls="h-3 w-3 text-stone-400" /> {{ b.branchName }}: <b class="tabular-nums">{{ b.stock }}</b></span>
                    } @empty { <span class="text-stone-400">—</span> }
                  </td>
                  <td class="whitespace-nowrap text-xs">
                    @if (l.expiresAt) {
                      <span [class.text-red-700]="l.status === 'VENCIDO'" [class.text-amber-700]="l.status === 'POR_VENCER'">{{ l.expiresAt | date: 'dd/MM/yyyy' }}</span>
                      @if (l.daysToExpire !== null && l.daysToExpire !== undefined) { <span class="block text-stone-500">{{ daysLabel(l.daysToExpire) }}</span> }
                    } @else { <span class="text-stone-400">—</span> }
                  </td>
                  <td class="whitespace-nowrap text-right tabular-nums">
                    <b class="text-stone-900">{{ l.stock | number }}</b><span class="text-xs text-stone-400"> de {{ (l.initialQty || l.stock) | number }}</span>
                  </td>
                  <td><span class="tag" [class]="statusInfo[l.status].tag">{{ statusInfo[l.status].label }}</span></td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="open(l)" appTooltip="Ver a dónde se fue (trazabilidad)"><app-admin-icon name="list" cls="h-4 w-4" /></button>
                      <a class="icon-btn" routerLink="/admin/kardex" [queryParams]="{ bale: l.baleId }" appTooltip="Ver kardex del fardo"><app-admin-icon name="chart" cls="h-4 w-4" /></a>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="bookmark" cls="h-6 w-6" /></span>
                      @if (!lots().length) {
                        <p class="font-semibold text-stone-800">Todavía no hay lotes</p>
                        <p class="text-sm text-stone-500">Activa <b>Control por lotes</b> en el fardo (en <a routerLink="/admin/bales" class="font-semibold text-stone-900 underline">Fardos</a>) y registra una compra.</p>
                      } @else {
                        <p class="font-semibold text-stone-800">{{ stock() === 'RISK' && chips().length === 1 ? 'Ningún lote por vencer' : 'Ningún lote coincide con los filtros' }}</p>
                        <p class="text-sm text-stone-500">Prueba quitando algún filtro.</p>
                        <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button>
                      }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="lote(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Trazabilidad (panel lateral) -->
    @if (selected(); as l) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="selected.set(null)"></div>
        <aside class="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" aria-label="Trazabilidad del lote">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Trazabilidad del lote</p>
              <h2 class="font-mono text-lg font-bold text-stone-900">{{ l.noLot ? 'Sin lote' : l.code }}</h2>
              <p class="text-sm text-stone-500">{{ l.baleCode }} · {{ l.baleName }}</p>
              @if (l.purchaseCode) { <p class="text-sm text-stone-500">Compra {{ l.purchaseCode }}{{ l.supplierName ? ' a ' + l.supplierName : '' }}</p> }
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="selected.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 overflow-y-auto px-5 py-5 text-sm">
            <div class="mb-4 grid grid-cols-3 gap-2 text-center">
              <div class="rounded border border-stone-200 p-2"><p class="text-[10.5px] uppercase tracking-wider text-stone-500">Ingresó</p><p class="text-lg font-bold">{{ l.initialQty || l.stock }}</p></div>
              <div class="rounded border border-stone-200 p-2"><p class="text-[10.5px] uppercase tracking-wider text-stone-500">Queda</p><p class="text-lg font-bold">{{ l.stock }}</p></div>
              <div class="rounded border border-stone-200 p-2"><p class="text-[10.5px] uppercase tracking-wider text-stone-500">Estado</p><p class="mt-1"><span class="tag" [class]="statusInfo[l.status].tag">{{ statusInfo[l.status].label }}</span></p></div>
            </div>
            <p class="label">¿A dónde se fue?</p>
            @if (tracing()) {
              @for (i of [1, 2, 3]; track i) { <span class="skeleton mb-2 block h-12"></span> }
            } @else {
              @for (t of trace(); track $index) {
                <div class="mb-1.5 flex items-center gap-3 rounded border border-stone-100 p-2.5" [class.opacity-50]="t.returned">
                  <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-600"><app-admin-icon [name]="icon(t.type)" cls="h-4 w-4" /></span>
                  <div class="min-w-0 flex-1">
                    <p [class.line-through]="t.returned"><b>{{ t.quantity }}</b> · {{ t.who }}</p>
                    <p class="text-xs text-stone-500">{{ t.reference }} · {{ t.branchName }} · {{ t.date | date: 'dd/MM/yyyy HH:mm' }}{{ t.returned ? ' · devuelto' : '' }}</p>
                  </div>
                </div>
              } @empty {
                <p class="text-stone-400">Todavía no sale nada de este lote.</p>
              }
            }
          </div>
        </aside>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class LotsPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();
  readonly statusInfo = STATUS;
  readonly statusKeys = Object.keys(STATUS) as LotStatus[];

  readonly lots = signal<Lot[]>([]);
  readonly loaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  readonly selected = signal<Lot | null>(null);
  readonly trace = signal<LotTrace[]>([]);
  protected readonly tracing = signal(false);
  protected readonly showAdvanced = signal(false);

  // Filtros
  protected readonly stock = signal<StockFilter>('IN');
  protected readonly status = signal<'' | LotStatus>('');
  protected readonly baleId = signal<number | null>(null);
  protected readonly branchId = signal<number | null>(null);
  protected readonly recFrom = signal('');
  protected readonly recTo = signal('');
  protected readonly expTo = signal('');

  protected readonly list = new ClientList<Lot, Sort>({
    items: this.lots,
    text: (l) => [l.code, l.baleCode, l.baleName, l.supplierName, l.purchaseCode],
    filter: (l) => {
      const st = this.stock();
      if (st === 'IN' && l.stock === 0) return false;
      if (st === 'OUT' && l.stock > 0) return false;
      if (st === 'RISK' && l.status !== 'POR_VENCER' && l.status !== 'VENCIDO') return false;
      if (this.status() && l.status !== this.status()) return false;
      if (this.baleId() !== null && l.baleId !== this.baleId()) return false;
      const br = this.branchId();
      if (br !== null && !l.branches.some((b) => b.branchId === br && b.stock > 0)) return false;
      const rec = (l.receivedDate ?? '').slice(0, 10);
      if (this.recFrom() && (l.noLot || rec < this.recFrom())) return false;
      if (this.recTo() && (l.noLot || rec > this.recTo())) return false;
      if (this.expTo() && (!l.expiresAt || l.expiresAt.slice(0, 10) > this.expTo())) return false;
      return true;
    },
    sorters: {
      code: (l) => l.code,
      bale: (l) => l.baleName,
      received: (l) => l.receivedDate ?? null,
      expires: (l) => l.expiresAt ?? null,
      stock: (l) => l.stock,
    },
    sort: 'expires',
  });

  /** Fardos que tienen lotes (para el filtro). */
  protected readonly baleOptions = computed(() => {
    const m = new Map<number, { id: number; code: string; name: string }>();
    this.lots().forEach((l) => m.set(l.baleId, { id: l.baleId, code: l.baleCode, name: l.baleName }));
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  });

  protected readonly advancedCount = computed(() => [this.branchId() !== null, this.recFrom(), this.recTo(), this.expTo()].filter(Boolean).length);

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.stock()) out.push({ key: 'stock', label: STOCK_LABEL[this.stock() as Exclude<StockFilter, ''>] });
    if (this.status()) out.push({ key: 'status', label: STATUS[this.status() as LotStatus].label });
    if (this.baleId() !== null) out.push({ key: 'baleId', label: this.baleOptions().find((b) => b.id === this.baleId())?.code ?? 'Fardo' });
    if (this.branchId() !== null) out.push({ key: 'branchId', label: `En ${this.branch.name(this.branchId())}` });
    if (this.recFrom()) out.push({ key: 'recFrom', label: `Ingresó desde ${this.fmt(this.recFrom())}` });
    if (this.recTo()) out.push({ key: 'recTo', label: `Ingresó hasta ${this.fmt(this.recTo())}` });
    if (this.expTo()) out.push({ key: 'expTo', label: `Vence antes del ${this.fmt(this.expTo())}` });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const ls = this.lots();
    const st = this.stock();
    const s = this.status();
    const withStock = ls.filter((l) => l.stock > 0);
    return [
      { key: 'stock', label: 'Lotes con stock', icon: 'bookmark', value: withStock.length, sub: `${ls.length} lote(s) en total`,
        tip: 'Filtrar lotes con stock', on: st === 'IN' && !s, apply: () => this.only(st === 'IN' && !s ? '' : 'IN', '') },
      { key: 'units', label: 'Unidades en lotes', icon: 'layers', value: withStock.reduce((t, l) => t + l.stock, 0).toLocaleString('es-PE'),
        sub: `${new Set(withStock.map((l) => l.baleId)).size} fardo(s) con stock` },
      { key: 'expiring', label: 'Por vencer', icon: 'clock', value: ls.filter((l) => l.status === 'POR_VENCER').length, color: 'text-amber-700',
        sub: 'Véndelos primero', tip: 'Filtrar lotes por vencer', on: s === 'POR_VENCER', apply: () => this.only('', s === 'POR_VENCER' ? '' : 'POR_VENCER') },
      { key: 'expired', label: 'Vencidos', icon: 'warning', value: ls.filter((l) => l.status === 'VENCIDO').length, color: 'text-red-700',
        sub: 'Con fecha de vencimiento pasada', tip: 'Filtrar lotes vencidos', on: s === 'VENCIDO', apply: () => this.only('', s === 'VENCIDO' ? '' : 'VENCIDO') },
    ];
  });

  ngOnInit() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.api.lots().subscribe({
      next: (l) => {
        this.lots.set(l);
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

  private only(stock: StockFilter, status: '' | LotStatus) {
    this.stock.set(stock);
    this.status.set(status);
    this.list.reset();
  }

  protected clear(key: string) {
    switch (key) {
      case 'q': this.list.setSearch(''); break;
      case 'stock': this.stock.set(''); break;
      case 'status': this.status.set(''); break;
      case 'baleId': this.baleId.set(null); break;
      case 'branchId': this.branchId.set(null); break;
      case 'recFrom': this.recFrom.set(''); break;
      case 'recTo': this.recTo.set(''); break;
      case 'expTo': this.expTo.set(''); break;
    }
    this.list.reset();
  }

  protected clearAll() {
    this.list.setSearch('');
    this.stock.set('');
    this.status.set('');
    this.baleId.set(null);
    this.branchId.set(null);
    this.recFrom.set('');
    this.recTo.set('');
    this.expTo.set('');
    this.list.reset();
  }

  open(l: Lot) {
    this.selected.set(l);
    this.trace.set([]);
    this.tracing.set(true);
    this.api.lotTrace(l.id).subscribe({
      next: (t) => {
        this.trace.set(t);
        this.tracing.set(false);
      },
      error: (e) => {
        this.tracing.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  icon(type: string): string {
    return ({ VENTA: 'cart', RESERVA: 'bookmark', TRASLADO: 'swap', ANULA_COMPRA: 'x-circle' } as Record<string, string>)[type] ?? 'doc';
  }

  protected daysLabel(d: number) {
    return d < 0 ? `venció hace ${-d} d` : d === 0 ? 'vence hoy' : `faltan ${d} d`;
  }

  private fmt(iso: string) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((l) => [
      l.noLot ? 'SIN-LOTE' : l.code, l.baleCode, l.baleName, l.purchaseCode, l.supplierName, l.noLot ? '' : l.receivedDate, l.expiresAt,
      STATUS[l.status].label, l.initialQty, l.stock, l.branches.map((b) => `${b.branchName}: ${b.stock}`).join(' · '),
    ]);
    downloadCsv(`lotes_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Lote', 'Código', 'Fardo', 'Compra', 'Proveedor', 'Ingresó', 'Vence', 'Estado', 'Ingresó (cant.)', 'Queda', 'Por sucursal'], rows);
    this.toast.ok(`${rows.length} lote(s) exportados`);
  }
}
