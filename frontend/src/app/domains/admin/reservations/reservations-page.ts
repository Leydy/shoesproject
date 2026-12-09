import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, inDays, todayIso } from '../../../core/dates';
import { Reservation, RESERVATION_STATUSES, ReservationStatus } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type ResSort = 'createdAt' | 'expiresAt' | 'total' | 'customerName' | 'code';
type Period = '' | 'today' | '7d' | 'month';

const STATUS_TAG: Record<ReservationStatus, string> = {
  ACTIVA: 'tag-amber',
  CONVERTIDA: 'tag-green',
  CANCELADA: 'tag-stone',
  VENCIDA: 'tag-red',
};

const STATUS_LABEL: Record<ReservationStatus, string> = {
  ACTIVA: 'Pendiente',
  CONVERTIDA: 'Atendida',
  CANCELADA: 'Anulada',
  VENCIDA: 'Vencida',
};

const PERIOD_LABEL: Record<Exclude<Period, ''>, string> = { today: 'Hoy', '7d': 'Últimos 7 días', month: 'Este mes' };

/** Bandeja de reservas (tienda y chatbot): ver el detalle, marcar como atendida (crea el pedido) o anular. */
@Component({
  selector: 'app-reservations-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, CurrencyPipe, DatePipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Reservas</h1>
        <p class="mt-1 text-sm text-stone-500">Reservas de la tienda y del chat. Al marcarla como atendida se crea el pedido; al anularla o vencer vuelve el stock.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las reservas filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por código, cliente, DNI, teléfono o fardo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="status()" (ngModelChange)="setStatus($event)" aria-label="Estado">
          <option [ngValue]="null">Todos los estados</option>
          @for (s of statuses; track s) { <option [ngValue]="s">{{ statusLabel[s] }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="period()" (ngModelChange)="period.set($event); list.reset()" aria-label="Fecha de la reserva">
          <option value="">Todas las fechas</option>
          <option value="today">Hoy</option>
          <option value="7d">Últimos 7 días</option>
          <option value="month">Este mes</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="rs-sort">Ordenar</label>
          <select id="rs-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="createdAt:desc">Más recientes</option>
            <option value="createdAt:asc">Más antiguas</option>
            <option value="expiresAt:asc">Vencen primero</option>
            <option value="total:desc">Mayor total</option>
            <option value="customerName:asc">Cliente (A–Z)</option>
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
              <th><button class="th-sort" (click)="list.toggleSort('createdAt', 'desc')">Código <app-admin-icon [name]="list.sortIcon('createdAt')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('customerName')">Cliente <app-admin-icon [name]="list.sortIcon('customerName')" cls="h-3.5 w-3.5" /></button></th>
              <th>Productos</th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="list.toggleSort('total', 'desc')">Total <app-admin-icon [name]="list.sortIcon('total')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th><button class="th-sort" (click)="list.toggleSort('expiresAt')">Vence <app-admin-icon [name]="list.sortIcon('expiresAt')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (r of list.rows(); track r.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="r.status === 'CANCELADA' || r.status === 'VENCIDA'">
                  <td class="whitespace-nowrap">
                    <span class="font-mono text-[13px] font-semibold text-stone-900">{{ r.code }}</span>
                    <span class="block text-[11px] text-stone-500">{{ r.createdAt | date: 'dd/MM HH:mm' }}</span>
                  </td>
                  <td>
                    <span class="font-medium text-stone-900">{{ r.customerName }}</span>
                    <span class="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                      <span class="font-mono">{{ r.documentNumber }}</span>
                      <a class="inline-flex items-center gap-1 text-emerald-700 hover:underline" target="_blank" rel="noopener" [href]="'https://wa.me/' + digits(r.phone)"
                         [appTooltip]="'Escribir por WhatsApp al ' + r.phone"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ r.phone }}</a>
                      @if (r.email) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + r.email" [appTooltip]="'Escribir a ' + r.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /></a> }
                    </span>
                    @if (r.notes && !fromChat(r)) { <span class="mt-0.5 flex items-center gap-1 text-xs italic text-stone-500"><app-admin-icon name="chat" cls="h-3 w-3" /> “{{ r.notes }}”</span> }
                  </td>
                  <td class="max-w-[18rem]">
                    @for (l of r.items.slice(0, 2); track l.baleId) {
                      <span class="block truncate">{{ l.quantity }} × {{ l.baleName }}</span>
                    }
                    @if (r.items.length > 2) {
                      <button class="text-xs font-semibold text-orange-700 hover:underline" (click)="detail.set(r)">+ {{ r.items.length - 2 }} producto(s) más</button>
                    }
                    @if (fromChat(r)) { <span class="tag tag-stone mt-0.5 !text-[10.5px]">💬 Chat</span> }
                  </td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums">
                    {{ r.total | currency: 'PEN' : 'S/ ' }}
                    <span class="block text-[11px] font-normal text-stone-500">{{ r.quantity }} u.</span>
                  </td>
                  <td>
                    <span class="tag" [class]="statusTag[r.status]">{{ statusLabel[r.status] }}</span>
                    @if (r.orderCode) { <span class="mt-1 flex items-center gap-1 font-mono text-xs text-stone-600"><app-admin-icon name="chevron-right" cls="h-3 w-3" /> {{ r.orderCode }}</span> }
                  </td>
                  <td class="whitespace-nowrap text-xs text-stone-600">
                    {{ r.expiresAt | date: 'dd/MM HH:mm' }}
                    @if (r.status === 'ACTIVA') { <span class="flex items-center gap-1 font-semibold text-amber-700"><app-admin-icon name="clock" cls="h-3 w-3" /> {{ remaining(r) }}</span> }
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="detail.set(r)" appTooltip="Ver detalle"><app-admin-icon name="eye" cls="h-4 w-4" /></button>
                      @if (r.status === 'ACTIVA') {
                        <button class="icon-btn hover:!text-emerald-700" (click)="ask.set({ r, kind: 'convert' })" [disabled]="busyId() === r.id" appTooltip="Marcar como atendida (crea el pedido)"><app-admin-icon name="check-circle" cls="h-4 w-4" /></button>
                        <button class="icon-btn icon-btn-danger" (click)="ask.set({ r, kind: 'cancel' })" [disabled]="busyId() === r.id" appTooltip="Anular (el stock vuelve)"><app-admin-icon name="x-circle" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="bookmark" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna reserva coincide con los filtros' : 'No hay reservas' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Aparecerán cuando un cliente reserve desde la tienda o el chat.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="reserva(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    @if (detail(); as r) {
      <div class="fixed inset-0 z-40 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="detail.set(null)"></div>
        <section class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" [attr.aria-label]="'Reserva ' + r.code">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Reserva {{ fromChat(r) ? 'desde el chat' : 'desde la tienda' }}</p>
              <h2 class="font-mono text-lg font-bold text-stone-900">{{ r.code }}</h2>
              <span class="tag mt-1" [class]="statusTag[r.status]">{{ statusLabel[r.status] }}</span>
            </div>
            <button class="icon-btn" (click)="detail.set(null)" aria-label="Cerrar"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
            <div class="grid grid-cols-2 gap-3">
              <div><p class="text-xs text-stone-500">Cliente</p><p class="font-semibold">{{ r.customerName }}</p><p class="font-mono text-xs text-stone-500">{{ r.documentNumber }}</p></div>
              <div><p class="text-xs text-stone-500">Celular</p>
                <a class="font-semibold text-emerald-700 hover:underline" target="_blank" rel="noopener" [href]="'https://wa.me/' + digits(r.phone)">{{ r.phone }}</a>
                @if (r.email) { <p class="text-xs text-stone-500">{{ r.email }}</p> }
              </div>
              <div><p class="text-xs text-stone-500">Fecha</p><p>{{ r.createdAt | date: 'dd/MM/yyyy HH:mm' }}</p></div>
              <div><p class="text-xs text-stone-500">{{ r.status === 'ACTIVA' ? 'Vence' : 'Vencía' }}</p><p>{{ r.expiresAt | date: 'dd/MM/yyyy HH:mm' }}</p>
                @if (r.status === 'ACTIVA') { <p class="text-xs font-semibold text-amber-700">{{ remaining(r) }}</p> }
              </div>
              @if (r.orderCode) { <div><p class="text-xs text-stone-500">Pedido</p><p class="font-mono font-semibold">{{ r.orderCode }}</p></div> }
              @if (r.notes) { <div class="col-span-2"><p class="text-xs text-stone-500">Notas</p><p class="italic">“{{ r.notes }}”</p></div> }
            </div>
            <table class="w-full text-sm">
              <thead><tr class="border-b border-stone-200 text-left text-xs text-stone-500"><th class="py-2">Producto</th><th class="py-2 text-right">Cant.</th><th class="py-2 text-right">Precio</th><th class="py-2 text-right">Subtotal</th></tr></thead>
              <tbody>
                @for (l of r.items; track l.baleId) {
                  <tr class="border-b border-stone-100">
                    <td class="py-2"><span class="font-medium">{{ l.baleName }}</span><span class="block font-mono text-[11px] text-stone-500">{{ l.baleCode }}</span></td>
                    <td class="py-2 text-right tabular-nums">{{ l.quantity }}</td>
                    <td class="whitespace-nowrap py-2 pl-3 text-right tabular-nums">{{ l.unitPrice | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="whitespace-nowrap py-2 text-right font-semibold tabular-nums">{{ l.total | currency: 'PEN' : 'S/ ' }}</td>
                  </tr>
                }
              </tbody>
              <tfoot><tr><td class="py-2 font-bold" colspan="3">Total ({{ r.quantity }} u.)</td><td class="whitespace-nowrap py-2 text-right text-base font-bold tabular-nums">{{ r.total | currency: 'PEN' : 'S/ ' }}</td></tr></tfoot>
            </table>
          </div>
          @if (r.status === 'ACTIVA') {
            <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-3">
              <button class="btn-ghost text-red-700" (click)="ask.set({ r, kind: 'cancel' })" [disabled]="busyId() === r.id">Anular</button>
              <button class="btn-primary" (click)="ask.set({ r, kind: 'convert' })" [disabled]="busyId() === r.id">Marcar como atendida</button>
            </footer>
          }
        </section>
      </div>
    }

    @if (ask(); as a) {
      <app-confirm-dialog [title]="a.kind === 'convert' ? 'Marcar como atendida' : 'Anular reserva'" [confirmText]="a.kind === 'convert' ? 'Marcar atendida' : 'Anular reserva'"
                          [icon]="a.kind === 'convert' ? 'cart' : 'x-circle'" [danger]="a.kind === 'cancel'" [busy]="busyId() === a.r.id"
                          (cancel)="ask.set(null)" (confirm)="a.kind === 'convert' ? convert(a.r) : cancel(a.r)">
        @if (a.kind === 'convert') {
          ¿Marcar <b>{{ a.r.code }}</b> de {{ a.r.customerName }} como atendida ({{ a.r.quantity }} u., {{ a.r.total | currency: 'PEN' : 'S/ ' }})? Se crea el pedido con sus {{ a.r.items.length }} producto(s).
        } @else {
          ¿Anular la reserva <b>{{ a.r.code }}</b> de {{ a.r.customerName }}? El stock de sus productos vuelve al catálogo.
        }
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class ReservationsPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();
  readonly statuses = RESERVATION_STATUSES;
  readonly statusTag = STATUS_TAG;
  readonly statusLabel = STATUS_LABEL;
  readonly items = signal<Reservation[]>([]);
  readonly status = signal<ReservationStatus | null>('ACTIVA');
  readonly error = signal<string | null>(null);
  protected readonly period = signal<Period>('');
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly busyId = signal<number | null>(null);
  protected readonly ask = signal<{ r: Reservation; kind: 'convert' | 'cancel' } | null>(null);
  /** Reserva abierta en el panel de detalle. */
  protected readonly detail = signal<Reservation | null>(null);

  protected readonly list = new ClientList<Reservation, ResSort>({
    items: this.items,
    text: (r) => [r.code, r.customerName, r.documentNumber, r.phone, r.email, r.orderCode, r.notes,
      ...r.items.flatMap((l) => [l.baleCode, l.baleName])],
    filter: (r) => (!this.status() || r.status === this.status()) && this.inPeriod(r.createdAt),
    sorters: {
      createdAt: (r) => r.createdAt, expiresAt: (r) => r.expiresAt, total: (r) => r.total,
      customerName: (r) => r.customerName, code: (r) => r.code,
    },
    sort: 'createdAt',
    dir: 'desc',
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    const s = this.status();
    if (s) out.push({ key: 'status', label: STATUS_LABEL[s] + 's' });
    const p = this.period();
    if (p) out.push({ key: 'period', label: PERIOD_LABEL[p] });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const s = this.status();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const of = (st: ReservationStatus) => all.filter((r) => r.status === st);
    const active = of('ACTIVA');
    const soon = active.filter((r) => new Date(r.expiresAt).getTime() - Date.now() < 6 * 3_600_000).length;
    const conv = of('CONVERTIDA');
    const kpi = (key: string, st: ReservationStatus, icon: string, value: string | number, sub: string, color?: string): Kpi => ({
      key, label: STATUS_LABEL[st] + 's', icon, value, sub, color, tip: s === st ? 'Ver todas' : `Filtrar reservas ${STATUS_LABEL[st].toLowerCase()}s`,
      on: s === st, apply: () => this.setStatus(s === st ? null : st),
    });
    return [
      kpi('active', 'ACTIVA', 'clock', active.length, soon ? `${soon} vence(n) en menos de 6 h` : money.format(active.reduce((a, r) => a + r.total, 0)) + ' apartado', 'text-amber-700'),
      kpi('converted', 'CONVERTIDA', 'check-circle', conv.length, money.format(conv.reduce((a, r) => a + r.total, 0)) + ' en pedidos', 'text-emerald-700'),
      kpi('cancelled', 'CANCELADA', 'x-circle', of('CANCELADA').length, 'Stock devuelto', 'text-stone-500'),
      kpi('expired', 'VENCIDA', 'warning', of('VENCIDA').length, 'No se concretaron a tiempo', 'text-red-700'),
    ];
  });

  ngOnInit() {
    this.load();
  }

  /** Trae todas las reservas (el filtro de estado se aplica en pantalla para que los indicadores cuenten todo). */
  load() {
    this.loading.set(true);
    this.api.reservations(null).subscribe({
      next: (r) => {
        this.items.set(r);
        this.loading.set(false);
        this.loaded.set(true);
      },
      error: (e) => {
        this.loading.set(false);
        this.loaded.set(true);
        this.error.set(errorMessage(e));
      },
    });
  }

  fromChat(r: Reservation) {
    return r.notes === 'Reserva desde el chat';
  }

  setStatus(s: ReservationStatus | null) {
    this.status.set(s);
    this.list.reset();
  }

  private inPeriod(iso: string): boolean {
    const p = this.period();
    if (!p) return true;
    const from = p === 'today' ? todayIso() : p === '7d' ? inDays(-6) : firstOfMonthIso();
    const d = new Date(iso);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return local >= from;
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'status') this.status.set(null);
    if (key === 'period') this.period.set('');
    this.list.reset();
  }

  protected clearAll() {
    this.list.setSearch('');
    this.status.set(null);
    this.period.set('');
  }

  protected onEscape() {
    if (this.ask()) this.ask.set(null);
  }

  remaining(r: Reservation): string {
    const ms = new Date(r.expiresAt).getTime() - Date.now();
    if (ms <= 0) return 'vencida';
    const h = Math.floor(ms / 3_600_000);
    return h >= 1 ? `quedan ${h} h` : `quedan ${Math.ceil(ms / 60_000)} min`;
  }

  digits(phone: string) {
    const d = phone.replace(/\D/g, '');
    return d.length === 9 ? '51' + d : d;
  }

  convert(r: Reservation) {
    this.run(r, this.api.convertReservation(r.id), (x) => `Reserva ${x.code} atendida: pedido ${x.orderCode}`);
  }

  cancel(r: Reservation) {
    this.run(r, this.api.cancelReservation(r.id), (x) => `Reserva ${x.code} anulada`);
  }

  private run(r: Reservation, obs: ReturnType<ApiService['cancelReservation']>, msg: (r: Reservation) => string) {
    this.error.set(null);
    this.busyId.set(r.id);
    obs.subscribe({
      next: (x) => {
        this.busyId.set(null);
        this.ask.set(null);
        this.toast.ok(msg(x));
        if (this.detail()?.id === x.id) this.detail.set(x);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.ask.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((r) => [
      r.code, r.createdAt, r.customerName, r.documentNumber, r.phone, r.email, r.baleCode, r.baleName, r.quantity, r.unitPrice, r.total,
      STATUS_LABEL[r.status], r.expiresAt, r.orderCode, r.notes,
    ]);
    downloadCsv(`reservas_${todayIso()}.csv`,
      ['Código', 'Creada', 'Cliente', 'DNI/RUC', 'Teléfono', 'Correo', 'Fardo', 'Nombre', 'Cantidad', 'Precio', 'Total', 'Estado', 'Vence', 'Pedido', 'Notas'], rows);
    this.toast.ok(`${rows.length} reserva(s) exportadas`);
  }
}
