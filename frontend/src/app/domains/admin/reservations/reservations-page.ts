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
  ACTIVA: 'Activa',
  CONVERTIDA: 'Convertida',
  CANCELADA: 'Cancelada',
  VENCIDA: 'Vencida',
};

const PERIOD_LABEL: Record<Exclude<Period, ''>, string> = { today: 'Hoy', '7d': 'Últimos 7 días', month: 'Este mes' };

/** Reservas hechas desde la tienda: convertir en pedido o cancelar. */
@Component({
  selector: 'app-reservations-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, CurrencyPipe, DatePipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Reservas</h1>
        <p class="mt-1 text-sm text-stone-500">Fardos apartados desde la tienda. Al convertir se crea el pedido; al cancelar o vencer vuelve el stock.</p>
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
              <th>Fardo</th>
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
                    @if (r.notes) { <span class="mt-0.5 flex items-center gap-1 text-xs italic text-stone-500"><app-admin-icon name="chat" cls="h-3 w-3" /> “{{ r.notes }}”</span> }
                  </td>
                  <td>
                    {{ r.quantity }} × {{ r.baleName }}
                    <span class="block font-mono text-[11px] text-stone-500">{{ r.baleCode }}</span>
                  </td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums">
                    {{ r.total | currency: 'PEN' : 'S/ ' }}
                    @if (r.quantity > 1) { <span class="block text-[11px] font-normal text-stone-500">{{ r.unitPrice | currency: 'PEN' : 'S/ ' }} c/u</span> }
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
                      @if (r.status === 'ACTIVA') {
                        <button class="icon-btn hover:!text-emerald-700" (click)="ask.set({ r, kind: 'convert' })" [disabled]="busyId() === r.id" appTooltip="Convertir en pedido"><app-admin-icon name="cart" cls="h-4 w-4" /></button>
                        <button class="icon-btn icon-btn-danger" (click)="ask.set({ r, kind: 'cancel' })" [disabled]="busyId() === r.id" appTooltip="Cancelar reserva (el stock vuelve)"><app-admin-icon name="x-circle" cls="h-4 w-4" /></button>
                      } @else {
                        <span class="text-xs text-stone-400">—</span>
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
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Aparecerán cuando un cliente aparte un fardo desde la tienda.' }}</p>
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

    @if (ask(); as a) {
      <app-confirm-dialog [title]="a.kind === 'convert' ? 'Convertir en pedido' : 'Cancelar reserva'" [confirmText]="a.kind === 'convert' ? 'Convertir' : 'Cancelar reserva'"
                          [icon]="a.kind === 'convert' ? 'cart' : 'x-circle'" [danger]="a.kind === 'cancel'" [busy]="busyId() === a.r.id"
                          (cancel)="ask.set(null)" (confirm)="a.kind === 'convert' ? convert(a.r) : cancel(a.r)">
        @if (a.kind === 'convert') {
          ¿Convertir <b>{{ a.r.code }}</b> en pedido para {{ a.r.customerName }} ({{ a.r.quantity }} × {{ a.r.baleName }}, {{ a.r.total | currency: 'PEN' : 'S/ ' }})?
        } @else {
          ¿Cancelar la reserva <b>{{ a.r.code }}</b> de {{ a.r.customerName }}? El stock vuelve al catálogo.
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

  protected readonly list = new ClientList<Reservation, ResSort>({
    items: this.items,
    text: (r) => [r.code, r.customerName, r.documentNumber, r.phone, r.email, r.baleCode, r.baleName, r.orderCode, r.notes],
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
    this.run(r, this.api.convertReservation(r.id), (x) => `Reserva ${x.code} convertida en el pedido ${x.orderCode}`);
  }

  cancel(r: Reservation) {
    this.run(r, this.api.cancelReservation(r.id), (x) => `Reserva ${x.code} cancelada`);
  }

  private run(r: Reservation, obs: ReturnType<ApiService['cancelReservation']>, msg: (r: Reservation) => string) {
    this.error.set(null);
    this.busyId.set(r.id);
    obs.subscribe({
      next: (x) => {
        this.busyId.set(null);
        this.ask.set(null);
        this.toast.ok(msg(x));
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
