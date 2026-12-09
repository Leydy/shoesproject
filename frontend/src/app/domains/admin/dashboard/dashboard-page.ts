import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, Observable, of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ApiService } from '../../../core/api.service';
import { inDays, todayIso } from '../../../core/dates';
import { Bale, CashSession, Inquiry, Order, Page, Receivables, Lot, Reservation, ScheduledInstallment } from '../../../core/models';

interface Action {
  link: string;
  icon: string;
  title: string;
  hint: string;
  tone: string;
}

interface Todo {
  link: string;
  icon: string;
  text: string;
}

const ACTIONS: Action[] = [
  { link: '/admin/orders/new', icon: '🛒', title: 'Vender', hint: 'Emite una boleta o factura', tone: 'from-brand-500 to-brand-600 text-white' },
  { link: '/admin/purchases', icon: '🛍️', title: 'Registrar una compra', hint: 'Lo que le compraste a tu proveedor', tone: 'bg-white' },
  { link: '/admin/cash', icon: '💵', title: 'Caja del día', hint: 'Abrir, ver y cerrar la caja', tone: 'bg-white' },
  { link: '/admin/receivables', icon: '💳', title: 'Cobrar', hint: 'Clientes que te deben', tone: 'bg-white' },
  { link: '/admin/bales', icon: '👟', title: 'Mis fardos', hint: 'Precios, fotos y stock', tone: 'bg-white' },
  { link: '/admin/sunat', icon: '🧾', title: 'SUNAT del mes', hint: 'Cuánto IGV y renta pagar', tone: 'bg-white' },
];

/** Inicio: accesos grandes a lo que más se usa, cifras del día y pendientes. */
@Component({
  selector: 'app-dashboard-page',
  imports: [CurrencyPipe, RouterLink],
  template: `
    <h1 class="mb-1 text-2xl font-bold">Inicio</h1>
    <p class="mb-6 text-slate-500">¿Qué quieres hacer hoy? Toca una opción para empezar.</p>

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      @for (a of actions(); track a.link; let first = $first) {
        <a [routerLink]="a.link"
           class="group flex items-center gap-4 rounded-2xl border border-pink-100 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
           [class]="first ? 'bg-gradient-to-br ' + a.tone : a.tone">
          <span class="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-3xl"
                [class]="first ? 'bg-white/20' : 'bg-brand-50'">{{ a.icon }}</span>
          <span>
            <span class="block text-lg font-bold">{{ a.title }}</span>
            <span class="block text-sm" [class]="first ? 'text-white/85' : 'text-slate-500'">{{ a.hint }}</span>
          </span>
        </a>
      }
    </div>

    <h2 class="mb-3 mt-10 text-lg font-bold">Hoy</h2>
    <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div class="card p-5">
        <p class="text-sm text-slate-500">Vendiste hoy</p>
        <p class="mt-1 text-3xl font-bold text-brand-700">{{ todaySales() | currency: 'PEN' : 'S/' : '1.0-0' }}</p>
        <p class="text-xs text-slate-400">{{ todayCount() }} venta(s)</p>
      </div>
      <div class="card p-5">
        <p class="text-sm text-slate-500">Caja</p>
        @if (cash(); as c) {
          <p class="mt-1 text-3xl font-bold text-emerald-600">Abierta</p>
          <p class="text-xs text-slate-400">Efectivo esperado {{ c.expectedCash ?? 0 | currency: 'PEN' : 'S/' }}</p>
        } @else {
          <p class="mt-1 text-3xl font-bold text-slate-400">Cerrada</p>
          <a routerLink="/admin/cash" class="text-xs font-semibold text-brand-700 hover:underline">Abrir caja →</a>
        }
      </div>
      <div class="card p-5">
        <p class="text-sm text-slate-500">Te deben</p>
        <p class="mt-1 text-3xl font-bold">{{ receivable() | currency: 'PEN' : 'S/' : '1.0-0' }}</p>
        <a routerLink="/admin/receivables" class="text-xs font-semibold text-brand-700 hover:underline">Ver quién →</a>
      </div>
      <div class="card p-5">
        <p class="text-sm text-slate-500">Fardos en stock</p>
        <p class="mt-1 text-3xl font-bold">{{ stock() }}</p>
        <p class="text-xs text-slate-400">{{ baleCount() }} modelos a la venta</p>
      </div>
    </div>

    <div class="mt-10 grid gap-6 lg:grid-cols-2">
      <section>
        <h2 class="mb-3 text-lg font-bold">Pendientes</h2>
        <div class="card divide-y divide-pink-50">
          @for (t of todos(); track t.text) {
            <a [routerLink]="t.link" class="flex items-center gap-3 px-4 py-3 hover:bg-brand-50/50">
              <span class="text-xl">{{ t.icon }}</span><span class="flex-1">{{ t.text }}</span><span class="text-brand-600">→</span>
            </a>
          } @empty {
            <p class="px-4 py-6 text-center text-slate-500">🌸 Todo al día. ¡Bien hecho!</p>
          }
        </div>
      </section>
      <section>
        <h2 class="mb-3 text-lg font-bold">Se están acabando</h2>
        <div class="card divide-y divide-pink-50">
          @for (b of lowStock(); track b.id) {
            <div class="flex items-center justify-between px-4 py-3">
              <span><span class="font-mono text-xs text-slate-400">{{ b.code }}</span> {{ b.name }}</span>
              <span class="rounded-full px-2.5 py-0.5 text-sm font-semibold"
                    [class]="b.stock === 0 ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'">
                {{ b.stock === 0 ? 'Agotado' : 'Quedan ' + b.stock }}</span>
            </div>
          } @empty {
            <p class="px-4 py-6 text-center text-slate-500">Tienes stock suficiente de todo.</p>
          }
        </div>
      </section>
    </div>
  `,
})
export class DashboardPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly actions = computed(() => {
    this.auth.menu();
    return ACTIONS.filter((a) => this.auth.canAccess(a.link));
  });

  private readonly bales = signal<Bale[]>([]);
  private readonly orders = signal<Order[]>([]);
  readonly cash = signal<CashSession | null>(null);
  readonly receivable = signal(0);
  readonly todos = signal<Todo[]>([]);

  readonly stock = computed(() => this.bales().reduce((s, b) => s + b.stock, 0));
  readonly baleCount = computed(() => this.bales().length);
  readonly lowStock = computed(() => this.bales().filter((b) => b.stock <= 2).sort((a, b) => a.stock - b.stock).slice(0, 8));
  private readonly todayOrders = computed(() => {
    const today = todayIso();
    return this.orders().filter((o) => o.status !== 'CANCELADO' && o.issueDate === today);
  });
  readonly todaySales = computed(() => this.todayOrders().reduce((s, o) => s + o.total, 0));
  readonly todayCount = computed(() => this.todayOrders().length);

  ngOnInit() {
    // Cada dato es opcional: si el rol no tiene acceso a algo, el inicio igual se muestra
    const safe = <T>(obs: Observable<T>, fallback: T): Observable<T> => obs.pipe(catchError(() => of(fallback)));
    const emptyPage = <T>() => ({ content: [] as T[] }) as Page<T>;
    forkJoin({
      bales: safe<Page<Bale>>(this.api.bales({ active: true, size: 100 }), emptyPage<Bale>()),
      orders: safe<Page<Order>>(this.api.orders({ size: 100 }), emptyPage<Order>()),
      cash: safe<CashSession | null>(this.api.cashCurrent(), null),
      receivables: safe<Receivables | null>(this.api.receivables(), null),
      inquiries: safe<Inquiry[]>(this.api.inquiries('NUEVA'), []),
      reservations: safe<Reservation[]>(this.api.reservations('ACTIVA'), []),
      installments: safe<ScheduledInstallment[]>(this.api.payablesSchedule(), []),
      lots: safe<Lot[]>(this.api.lots({ onlyWithStock: true }), []),
    }).subscribe((r) => {
      this.bales.set(r.bales.content);
      this.orders.set(r.orders.content);
      this.cash.set(r.cash);
      this.receivable.set(r.receivables?.totalDue ?? 0);

      const todos: Todo[] = [];
      const webPending = r.orders.content.filter((o) => o.channel === 'WEB' && o.status === 'PENDIENTE').length;
      if (webPending) todos.push({ link: '/admin/orders', icon: '🌐', text: `${webPending} pedido(s) de la tienda online por atender` });
      if (r.inquiries.length) todos.push({ link: '/admin/inquiries', icon: '💬', text: `${r.inquiries.length} consulta(s) de clientes sin responder` });
      if (r.reservations.length) todos.push({ link: '/admin/reservations', icon: '📌', text: `${r.reservations.length} reserva(s) activa(s) esperando pago` });
      if (r.receivables?.totalOverdue) todos.push({ link: '/admin/receivables', icon: '⏰', text: `Hay deudas vencidas por cobrar` });
      const week = inDays(7);
      const late = r.installments.filter((c) => c.status === 'VENCIDA').length;
      const soon = r.installments.filter((c) => c.status !== 'VENCIDA' && c.dueDate <= week).length;
      if (late) todos.push({ link: '/admin/payables', icon: '⏰', text: `${late} cuota(s) a proveedores vencida(s)` });
      if (soon) todos.push({ link: '/admin/payables', icon: '📅', text: `${soon} cuota(s) a proveedores vencen esta semana` });
      const expiring = r.lots.filter((l) => l.status === 'POR_VENCER' || l.status === 'VENCIDO').length;
      if (expiring) todos.push({ link: '/admin/lots', icon: '🔖', text: `${expiring} lote(s) por vencer o vencidos` });
      if (!r.cash && this.auth.canAccess('/admin/cash')) todos.push({ link: '/admin/cash', icon: '💵', text: 'Abre la caja para recibir pagos en efectivo' });
      this.todos.set(todos.filter((t) => this.auth.canAccess(t.link)));
    });
  }
}
