import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, inDays, localIso, todayIso } from '../../../core/dates';
import {
  Customer,
  Order,
  ORDER_STATUSES,
  OrderFilter,
  OrderSort,
  OrderStats,
  OrderStatus,
  Page,
  PAYMENT_METHODS,
  PaymentMethod,
  SALE_DOCUMENT_LABELS,
  SaleDocumentType,
} from '../../../core/models';
import { ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

/** Cobro en curso: al pasar a PAGADO (todo el saldo) o un cobro parcial. */
interface PayTarget {
  order: Order;
  mode: 'status' | 'receipt';
}

type Filter = Required<Omit<OrderFilter, 'customerId'>> & { customerId: number | null };
type FilterKey = keyof Filter | 'period';
type Period = '' | 'today' | '7d' | 'month' | 'prev' | 'custom';

const EMPTY_FILTER: Filter = { q: '', status: '', documentType: '', condition: '', channel: '', customerId: null, from: '', to: '', balance: '' };

const STATUS_TAG: Record<OrderStatus, string> = {
  PENDIENTE: 'tag-amber',
  PAGADO: 'tag-blue',
  ENVIADO: 'tag-violet',
  ENTREGADO: 'tag-green',
  CANCELADO: 'tag-stone',
};

const STATUS_LABEL: Record<OrderStatus, string> = {
  PENDIENTE: 'Pendiente',
  PAGADO: 'Pagado',
  ENVIADO: 'Enviado',
  ENTREGADO: 'Entregado',
  CANCELADO: 'Anulado',
};

const PERIOD_LABEL: Record<Exclude<Period, ''>, string> = {
  today: 'Hoy',
  '7d': 'Últimos 7 días',
  month: 'Este mes',
  prev: 'Mes anterior',
  custom: 'Rango personalizado',
};

/** Mis ventas: lista paginada en el servidor con indicadores, filtros, orden, exportación, cobros y cambios de estado. */
@Component({
  selector: 'app-orders-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Mis ventas</h1>
        <p class="mt-1 text-sm text-stone-500">Comprobantes emitidos en la tienda y pedidos web: cobra, cambia su estado o imprímelos.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las ventas filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !data()?.totalElements">
          @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
          @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
          Exportar
        </button>
        <a class="btn-primary" routerLink="/admin/orders/new"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva venta</a>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!stats()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por comprobante, código, cliente o DNI/RUC" [value]="search()" (valueChange)="onSearch($event)" />
        <select class="input w-auto" [ngModel]="period()" (ngModelChange)="setPeriod($event)" aria-label="Periodo">
          <option value="">Todas las fechas</option>
          <option value="today">Hoy</option>
          <option value="7d">Últimos 7 días</option>
          <option value="month">Este mes</option>
          <option value="prev">Mes anterior</option>
          <option value="custom">Rango personalizado…</option>
        </select>
        <select class="input w-auto" [ngModel]="filter().status" (ngModelChange)="set('status', $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          @for (s of statuses; track s) { <option [value]="s">{{ statusLabel[s] }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="filter().documentType" (ngModelChange)="set('documentType', $event)" aria-label="Comprobante">
          <option value="">Todo comprobante</option>
          @for (t of docTypes; track t) { <option [value]="t">{{ docLabels[t] }}</option> }
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Fechas, condición de pago, canal, saldo y cliente'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="or-sort">Ordenar</label>
          <select id="or-sort" class="input w-auto" [ngModel]="sort() + ':' + dir()" (ngModelChange)="setSortKey($event)">
            <option value="issueDate:desc">Más recientes</option>
            <option value="issueDate:asc">Más antiguas</option>
            <option value="total:desc">Mayor total</option>
            <option value="balance:desc">Mayor saldo</option>
            <option value="customer:asc">Cliente (A–Z)</option>
            <option value="documentCode:desc">Comprobante</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>

      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Fecha de emisión</span>
            <div class="flex items-center gap-2">
              <input class="input" type="date" aria-label="Desde" [ngModel]="filter().from" (ngModelChange)="setDate('from', $event)" [max]="filter().to || null" />
              <span class="text-stone-400">–</span>
              <input class="input" type="date" aria-label="Hasta" [ngModel]="filter().to" (ngModelChange)="setDate('to', $event)" [min]="filter().from || null" />
            </div>
          </div>
          <div>
            <span class="label">Condición de pago</span>
            <div class="seg">
              @for (o of conditionOptions; track o.v) {
                <button type="button" [class.seg-on]="filter().condition === o.v" (click)="set('condition', o.v)">{{ o.l }}</button>
              }
            </div>
          </div>
          <div>
            <span class="label">Saldo</span>
            <div class="seg">
              @for (o of balanceOptions; track o.v) {
                <button type="button" [class.seg-on]="filter().balance === o.v" (click)="set('balance', o.v)">{{ o.l }}</button>
              }
            </div>
          </div>
          <div>
            <span class="label">Canal</span>
            <div class="seg">
              @for (o of channelOptions; track o.v) {
                <button type="button" [class.seg-on]="filter().channel === o.v" (click)="set('channel', o.v)">{{ o.l }}</button>
              }
            </div>
          </div>
          <div class="relative sm:col-span-2">
            <label class="label" for="or-customer">Cliente</label>
            @if (filter().customerId) {
              <div class="flex items-center gap-2">
                <span class="filter-chip">{{ customerName() || 'Cliente #' + filter().customerId }}
                  <button type="button" appTooltip="Quitar cliente" (click)="clear('customerId')"><app-admin-icon name="x" cls="h-3 w-3" /></button>
                </span>
              </div>
            } @else {
              <input id="or-customer" class="input" placeholder="Escribe nombre o DNI/RUC del cliente" autocomplete="off"
                     [ngModel]="customerQuery()" (ngModelChange)="onCustomerQuery($event)" />
              @if (customerOptions().length) {
                <ul class="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded border border-stone-200 bg-white text-sm shadow-lg" animate.enter="anim-scale-in">
                  @for (c of customerOptions(); track c.id) {
                    <li><button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-stone-50" (click)="pickCustomer(c)">
                      <span class="font-medium text-stone-800">{{ c.fullName }}</span><span class="font-mono text-xs text-stone-500">{{ c.documentNumber }}</span>
                    </button></li>
                  }
                </ul>
              }
            }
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
              <th><button class="th-sort" (click)="toggleSort('documentCode')">Comprobante <app-admin-icon [name]="sortIcon('documentCode')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('issueDate')">Fecha <app-admin-icon [name]="sortIcon('issueDate')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('customer')">Cliente <app-admin-icon [name]="sortIcon('customer')" cls="h-3.5 w-3.5" /></button></th>
              <th>Detalle</th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="toggleSort('total')">Total <app-admin-icon [name]="sortIcon('total')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('balance')">Pago <app-admin-icon [name]="sortIcon('balance')" cls="h-3.5 w-3.5" /></button></th>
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
              @for (o of data()!.content; track o.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="o.status === 'CANCELADO'">
                  <td class="whitespace-nowrap">
                    <a class="font-mono text-[13px] font-semibold text-stone-900 hover:underline" [routerLink]="['/admin/orders', o.id, 'print']" appTooltip="Ver / imprimir">{{ o.documentCode }}</a>
                    @if (o.channel === 'WEB') { <span class="tag tag-violet ml-1" appTooltip="Pedido de la tienda en línea">WEB</span> }
                    @if (o.documentType) { <span class="block text-[11px] text-stone-500">{{ docLabels[o.documentType] }} · {{ o.code }}</span> }
                  </td>
                  <td class="whitespace-nowrap text-xs text-stone-600">{{ o.issueDate | date: 'dd/MM/yyyy' }}</td>
                  <td>
                    <span class="font-medium text-stone-900">{{ o.customerName }}</span>
                    @if (o.customerDocument) { <span class="block font-mono text-[11px] text-stone-500">{{ o.customerDocument }}</span> }
                  </td>
                  <td class="text-xs text-stone-500">
                    @for (it of o.items; track it.baleId) { <div>{{ it.quantity }} × {{ it.baleCode }}</div> }
                  </td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums">
                    {{ o.total | currency: 'PEN' : 'S/ ' }}
                    @if (o.discount > 0) { <span class="block text-[11px] font-normal text-amber-700">desc. {{ o.discount | currency: 'PEN' : 'S/ ' }}</span> }
                  </td>
                  <td class="whitespace-nowrap text-xs">
                    <span class="font-semibold text-stone-700">{{ o.paymentCondition === 'CREDITO' ? 'Crédito' : 'Contado' }}</span>
                    @if (o.paymentCondition === 'CREDITO' && o.dueDate) { <span class="text-stone-500"> · vence {{ o.dueDate | date: 'dd/MM' }}</span> }
                    @if (o.status !== 'CANCELADO') {
                      @if (o.balance > 0) { <span class="block font-semibold tabular-nums text-red-700">Saldo {{ o.balance | currency: 'PEN' : 'S/ ' }}</span> }
                      @else { <span class="block text-emerald-700">Cobrado</span> }
                    }
                  </td>
                  <td><span class="tag" [class]="statusTag[o.status]">{{ statusLabel[o.status] }}</span></td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      @if (o.balance > 0 && o.status !== 'CANCELADO') {
                        <button class="icon-btn hover:!text-emerald-700" (click)="startPay(o, 'receipt')" appTooltip="Registrar cobro (lo que te pagó el cliente)"><app-admin-icon name="cash" cls="h-4 w-4" /></button>
                      }
                      <a class="icon-btn" [routerLink]="['/admin/orders', o.id, 'print']" appTooltip="Ver e imprimir el comprobante"><app-admin-icon name="doc" cls="h-4 w-4" /></a>
                      @for (n of o.nextStatuses; track n) {
                        <button class="icon-btn" [class.icon-btn-danger]="n === 'CANCELADO'" [disabled]="busyId() === o.id"
                                (click)="changeStatus(o, n)" [appTooltip]="statusAction[n]"><app-admin-icon [name]="statusIcon[n]" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="receipt" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna venta coincide con los filtros' : 'Aún no tienes ventas' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Emite tu primera boleta, factura o nota de venta.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <a class="btn-primary mt-2" routerLink="/admin/orders/new"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva venta</a> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (data(); as d) {
        <app-pager [page]="page()" [size]="size()" [total]="d.totalElements" noun="venta(s)" (pageChange)="go($event)" (sizeChange)="setSize($event)" />
      }
    </div>

    <!-- Cobro (panel lateral) -->
    @if (pay(); as p) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="pay.set(null)"></div>
        <form class="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="confirmPay(p)"
              role="dialog" aria-modal="true" [attr.aria-label]="p.mode === 'status' ? 'Cobrar y marcar como pagado' : 'Registrar cobro'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ p.mode === 'status' ? 'Cobrar y marcar como pagado' : 'Registrar cobro' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ p.order.documentCode }}</h2>
              <p class="text-sm text-stone-500">{{ p.order.customerName }}</p>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="pay.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div class="grid grid-cols-3 gap-3 rounded border border-stone-200 bg-stone-50 p-3 text-sm">
              <div><span class="block text-xs text-stone-500">Total</span><span class="font-semibold tabular-nums">{{ p.order.total | currency: 'PEN' : 'S/ ' }}</span></div>
              <div><span class="block text-xs text-stone-500">Cobrado</span><span class="font-semibold tabular-nums text-emerald-700">{{ p.order.paid | currency: 'PEN' : 'S/ ' }}</span></div>
              <div><span class="block text-xs text-stone-500">Saldo</span><span class="font-semibold tabular-nums text-red-700">{{ p.order.balance | currency: 'PEN' : 'S/ ' }}</span></div>
            </div>
            <div>
              <label class="label" for="or-amount">Monto</label>
              <input id="or-amount" class="input tabular-nums" type="number" step="0.01" min="0.01" [max]="p.order.balance" name="amount"
                     [(ngModel)]="payAmount" [disabled]="p.mode === 'status'" />
              @if (p.mode === 'status') { <p class="mt-1 text-xs text-stone-500">Para marcarlo como pagado se cobra todo el saldo.</p> }
            </div>
            <div>
              <label class="label" for="or-method">Medio de pago</label>
              <select id="or-method" class="input" name="method" [(ngModel)]="payMethod">
                @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="or-ref">N.° de operación</label>
              <input id="or-ref" class="input" name="reference" [(ngModel)]="payRef" />
            </div>
            @if (payMethod === 'EFECTIVO') {
              <p class="flex items-center gap-2 text-xs text-stone-500"><app-admin-icon name="cash" cls="h-4 w-4" /> El efectivo entra a la caja abierta (<a routerLink="/admin/cash" class="underline">Caja</a>).</p>
            }
            @if (payError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ payError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="pay.set(null)">Cancelar</button>
            <button class="btn-primary" [disabled]="!payAmount || payAmount <= 0 || paying()">
              @if (paying()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Cobrar
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toCancel(); as o) {
      <app-confirm-dialog title="Anular venta" confirmText="Anular" icon="x-circle" [busy]="busyId() === o.id" (cancel)="toCancel.set(null)" (confirm)="confirmCancel(o)">
        ¿Anular <b>{{ o.documentCode }}</b> de {{ o.customerName }} por {{ o.total | currency: 'PEN' : 'S/ ' }}? El stock se devolverá y se extornará la venta.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class OrdersPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  protected readonly toast = new Toaster();

  readonly statuses = ORDER_STATUSES;
  readonly statusTag = STATUS_TAG;
  readonly statusLabel = STATUS_LABEL;
  readonly docLabels = SALE_DOCUMENT_LABELS;
  readonly docTypes: SaleDocumentType[] = ['BOLETA', 'FACTURA', 'NOTA_VENTA'];
  readonly methods = PAYMENT_METHODS;
  readonly conditionOptions = [{ v: '', l: 'Todas' }, { v: 'CONTADO', l: 'Contado' }, { v: 'CREDITO', l: 'Crédito' }] as const;
  readonly balanceOptions = [{ v: '', l: 'Todos' }, { v: 'WITH', l: 'Por cobrar' }, { v: 'WITHOUT', l: 'Cobradas' }] as const;
  readonly channelOptions = [{ v: '', l: 'Todos' }, { v: 'TIENDA', l: 'Tienda' }, { v: 'WEB', l: 'Web' }] as const;
  /** Texto claro para cada cambio de estado. */
  readonly statusAction: Record<OrderStatus, string> = {
    PAGADO: 'Marcar como pagado',
    ENVIADO: 'Marcar como enviado',
    ENTREGADO: 'Marcar como entregado',
    CANCELADO: 'Anular el pedido',
    PENDIENTE: 'Volver a pendiente',
  };
  readonly statusIcon: Record<OrderStatus, string> = {
    PAGADO: 'check',
    ENVIADO: 'truck',
    ENTREGADO: 'check-circle',
    CANCELADO: 'x-circle',
    PENDIENTE: 'clock',
  };

  protected readonly filter = signal<Filter>({ ...EMPTY_FILTER });
  protected readonly period = signal<Period>('');
  protected readonly search = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<OrderSort>('issueDate');
  protected readonly dir = signal<'asc' | 'desc'>('desc');
  protected readonly data = signal<Page<Order> | null>(null);
  protected readonly stats = signal<OrderStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);

  protected readonly customerName = signal('');
  protected readonly customerQuery = signal('');
  protected readonly customerOptions = signal<Customer[]>([]);

  readonly pay = signal<PayTarget | null>(null);
  protected readonly paying = signal(false);
  protected readonly payError = signal<string | null>(null);
  protected readonly toCancel = signal<Order | null>(null);
  protected readonly busyId = signal<number | null>(null);

  // Cobro
  payAmount = 0;
  payMethod: PaymentMethod = 'EFECTIVO';
  payRef = '';

  private searchTimer?: ReturnType<typeof setTimeout>;
  private customerTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected readonly advancedCount = computed(() => {
    const f = this.filter();
    return [this.period() === 'custom' ? 'x' : '', f.condition, f.balance, f.channel, f.customerId ? 'x' : ''].filter((v) => v).length;
  });

  protected readonly chips = computed(() => {
    const f = this.filter();
    const p = this.period();
    const out: FilterChip[] = [];
    if (f.q) out.push({ key: 'q', label: `«${f.q}»` });
    if (p === 'custom' && (f.from || f.to)) out.push({ key: 'period', label: `${f.from ? fmt(f.from) : '…'} – ${f.to ? fmt(f.to) : '…'}` });
    else if (p && p !== 'custom') out.push({ key: 'period', label: PERIOD_LABEL[p] });
    if (f.status) out.push({ key: 'status', label: STATUS_LABEL[f.status] });
    if (f.documentType) out.push({ key: 'documentType', label: SALE_DOCUMENT_LABELS[f.documentType] });
    if (f.condition) out.push({ key: 'condition', label: f.condition === 'CREDITO' ? 'Crédito' : 'Contado' });
    if (f.balance) out.push({ key: 'balance', label: f.balance === 'WITH' ? 'Por cobrar' : 'Cobradas' });
    if (f.channel) out.push({ key: 'channel', label: f.channel === 'WEB' ? 'Canal web' : 'Canal tienda' });
    if (f.customerId) out.push({ key: 'customerId', label: `Cliente: ${this.customerName() || '#' + f.customerId}` });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.stats();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    return [
      { key: 'sold', label: 'Total vendido', icon: 'chart', value: money.format(s?.sold ?? 0), sub: `${s?.count ?? 0} venta(s) válidas`,
        tip: 'Quitar filtros de estado y saldo', apply: () => this.clearStatusBalance() },
      { key: 'collected', label: 'Cobrado', icon: 'check-circle', value: money.format(s?.collected ?? 0), color: 'text-emerald-700',
        sub: s?.pending ? `${s.pending} pendiente(s)` : 'Ventas cobradas', tip: 'Filtrar ventas ya cobradas', on: f.balance === 'WITHOUT',
        apply: () => this.set('balance', f.balance === 'WITHOUT' ? '' : 'WITHOUT') },
      { key: 'receivable', label: 'Por cobrar', icon: 'cash', value: money.format(s?.receivable ?? 0), color: 'text-red-700',
        sub: `${s?.withBalance ?? 0} venta(s) con saldo`, tip: 'Filtrar ventas con saldo', on: f.balance === 'WITH',
        apply: () => this.set('balance', f.balance === 'WITH' ? '' : 'WITH') },
      { key: 'voided', label: 'Anuladas', icon: 'x-circle', value: s?.voided ?? 0, color: 'text-stone-500',
        sub: money.format(s?.voidedTotal ?? 0), tip: 'Filtrar ventas anuladas', on: f.status === 'CANCELADO',
        apply: () => this.set('status', f.status === 'CANCELADO' ? '' : 'CANCELADO') },
    ];
  });

  ngOnInit() {
    const cid = Number(this.route.snapshot.queryParamMap.get('customerId'));
    if (cid) {
      this.filter.update((f) => ({ ...f, customerId: cid }));
      this.showAdvanced.set(true);
    }
    this.reload();
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.searchTimer);
      clearTimeout(this.customerTimer);
    });
  }

  protected reload() {
    this.load();
    this.loadStats();
  }

  private loadStats() {
    this.api.orderStats(this.query()).subscribe({ next: (s) => this.stats.set(s), error: () => undefined });
  }

  protected load() {
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.orderPage(this.query(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        if (id !== this.requestId) return;
        if (p.totalPages && this.page() >= p.totalPages) {
          this.page.set(p.totalPages - 1);
          this.load();
          return;
        }
        this.data.set(p);
        this.loading.set(false);
        const f = this.filter();
        if (f.customerId && !this.customerName() && p.content.length) this.customerName.set(p.content[0].customerName);
      },
      error: (e) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.data.set(this.data() ?? { content: [], page: 0, size: this.size(), totalElements: 0, totalPages: 0 });
        this.error.set(errorMessage(e));
      },
    });
  }

  private query(): OrderFilter {
    const f = this.filter();
    return { ...f, q: f.q || undefined };
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), value ? 350 : 0);
  }

  protected set<K extends keyof Filter>(key: K, value: Filter[K]) {
    if (this.filter()[key] === value) return;
    this.filter.update((f) => ({ ...f, [key]: value }));
    this.applied(key !== 'status' && key !== 'balance');
  }

  /** Vuelve a la página 1 y recarga (los indicadores solo si cambió un filtro que los afecta). */
  private applied(withStats: boolean) {
    this.page.set(0);
    this.load();
    if (withStats) this.loadStats();
  }

  protected setPeriod(p: Period) {
    this.period.set(p);
    const today = todayIso();
    const range: Record<Period, [string, string] | null> = {
      '': ['', ''],
      today: [today, today],
      '7d': [inDays(-6), today],
      month: [firstOfMonthIso(), today],
      prev: prevMonth(),
      custom: null,
    };
    const r = range[p];
    if (p === 'custom') {
      this.showAdvanced.set(true);
      return;
    }
    if (r) {
      this.filter.update((f) => ({ ...f, from: r[0], to: r[1] }));
      this.applied(true);
    }
  }

  protected setDate(key: 'from' | 'to', value: string) {
    this.period.set('custom');
    this.set(key, value ?? '');
  }

  protected clear(key: FilterKey) {
    if (key === 'q') this.search.set('');
    if (key === 'period' || key === 'from' || key === 'to') {
      this.setPeriod('');
      return;
    }
    if (key === 'customerId') {
      this.customerName.set('');
      this.customerQuery.set('');
    }
    this.set(key, EMPTY_FILTER[key] as never);
  }

  protected clearAll() {
    this.search.set('');
    this.period.set('');
    this.customerName.set('');
    this.customerQuery.set('');
    this.filter.set({ ...EMPTY_FILTER });
    this.applied(true);
  }

  private clearStatusBalance() {
    const f = this.filter();
    if (!f.status && !f.balance) return;
    this.filter.update((x) => ({ ...x, status: '', balance: '' }));
    this.applied(false);
  }

  protected onCustomerQuery(q: string) {
    this.customerQuery.set(q);
    clearTimeout(this.customerTimer);
    if (q.trim().length < 2) {
      this.customerOptions.set([]);
      return;
    }
    this.customerTimer = setTimeout(() => {
      this.api.customers({ q: q.trim(), size: 8 }).subscribe({ next: (p) => this.customerOptions.set(p.content), error: () => this.customerOptions.set([]) });
    }, 300);
  }

  protected pickCustomer(c: Customer) {
    this.customerName.set(c.fullName);
    this.customerOptions.set([]);
    this.customerQuery.set('');
    this.set('customerId', c.id);
  }

  protected toggleSort(col: OrderSort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'customer' ? 'asc' : 'desc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [OrderSort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: OrderSort) {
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
    if (this.toCancel()) this.toCancel.set(null);
    else if (this.pay()) this.pay.set(null);
    else if (this.customerOptions().length) this.customerOptions.set([]);
  }

  // ---------------------------------------------------------------- estados y cobros

  changeStatus(o: Order, s: OrderStatus) {
    if (s === 'PAGADO' && o.balance > 0) {
      this.startPay(o, 'status');
      return;
    }
    if (s === 'CANCELADO') {
      this.toCancel.set(o);
      return;
    }
    this.busyId.set(o.id);
    this.api.changeOrderStatus(o.id, s).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(`${u.documentCode}: ${STATUS_LABEL[u.status].toLowerCase()}`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected confirmCancel(o: Order) {
    this.busyId.set(o.id);
    this.api.changeOrderStatus(o.id, 'CANCELADO').subscribe({
      next: () => {
        this.busyId.set(null);
        this.toCancel.set(null);
        this.toast.ok(`Venta ${o.documentCode} anulada`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toCancel.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  startPay(o: Order, mode: PayTarget['mode']) {
    this.payAmount = o.balance;
    this.payMethod = 'EFECTIVO';
    this.payRef = '';
    this.payError.set(null);
    this.pay.set({ order: o, mode });
    setTimeout(() => document.getElementById(mode === 'status' ? 'or-method' : 'or-amount')?.focus(), 250);
  }

  confirmPay(p: PayTarget) {
    if (!this.payAmount || this.payAmount <= 0) return;
    const obs =
      p.mode === 'status'
        ? this.api.changeOrderStatus(p.order.id, 'PAGADO', this.payMethod, this.payRef || undefined)
        : this.api.collect(p.order.id, {
            receiptDate: todayIso(),
            amount: Number(this.payAmount),
            method: this.payMethod,
            reference: this.payRef || undefined,
          });
    this.paying.set(true);
    this.payError.set(null);
    obs.subscribe({
      next: () => {
        this.paying.set(false);
        this.pay.set(null);
        this.toast.ok(p.mode === 'status' ? `${p.order.documentCode} cobrado y marcado como pagado` : `Cobro registrado en ${p.order.documentCode}`);
        this.reload();
      },
      error: (e) => {
        this.paying.set(false);
        this.payError.set(errorMessage(e));
      },
    });
  }

  /** Descarga todas las ventas que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const size = 100;
    this.api.orderPage(this.query(), 0, size, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) => this.api.orderPage(this.query(), i + 1, size, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const rows = pages.flatMap((p) => p.content).map((o) => [
          o.documentType ? SALE_DOCUMENT_LABELS[o.documentType] : '', o.documentCode, o.code, o.issueDate, o.customerDocument, o.customerName,
          o.items.map((i) => `${i.quantity} x ${i.baleCode}`).join('; '), o.channel, o.paymentCondition, o.dueDate,
          o.discount, o.total, o.paid, o.status === 'CANCELADO' ? 0 : o.balance, STATUS_LABEL[o.status],
        ]);
        downloadCsv(`ventas_${todayIso()}.csv`,
          ['Comprobante', 'Serie-número', 'Código', 'Fecha', 'DNI/RUC', 'Cliente', 'Detalle', 'Canal', 'Condición', 'Vence',
            'Descuento', 'Total', 'Cobrado', 'Saldo', 'Estado'], rows);
        this.exporting.set(false);
        this.toast.ok(`${rows.length} venta(s) exportadas`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }
}

function fmt(iso: string) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

function prevMonth(): [string, string] {
  const d = new Date();
  const first = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  const last = new Date(d.getFullYear(), d.getMonth(), 0);
  return [localIso(first), localIso(last)];
}
