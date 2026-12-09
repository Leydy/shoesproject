import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, Observable, of } from 'rxjs';
import { AuthService } from '../../../core/auth/auth.service';
import { ApiService } from '../../../core/api.service';
import { inDays, todayIso } from '../../../core/dates';
import { Bale, CashSession, Inquiry, Order, Page, Receivables, Lot, Reservation, ScheduledInstallment } from '../../../core/models';
import { Kpi, KpiCards } from '../../../shared/list';
import { AdminIcon } from '../admin-icon';

interface Action {
  link: string;
  icon: string;
  title: string;
  hint: string;
}

interface Todo {
  link: string;
  icon: string;
  text: string;
}

const ACTIONS: Action[] = [
  { link: '/admin/orders/new', icon: 'cart', title: 'Vender', hint: 'Emite una boleta o factura' },
  { link: '/admin/purchases', icon: 'bag', title: 'Registrar una compra', hint: 'Lo que le compraste a tu proveedor' },
  { link: '/admin/cash', icon: 'cash', title: 'Caja del día', hint: 'Abrir, ver y cerrar la caja' },
  { link: '/admin/receivables', icon: 'card', title: 'Cobrar', hint: 'Clientes que te deben' },
  { link: '/admin/bales', icon: 'cube', title: 'Mis fardos', hint: 'Precios, fotos y stock' },
  { link: '/admin/sunat', icon: 'receipt', title: 'SUNAT del mes', hint: 'Cuánto IGV y renta pagar' },
];

/** Inicio: accesos grandes a lo que más se usa, cifras del día y pendientes. */
@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink, AdminIcon, KpiCards],
  template: `
    <div class="mb-6">
      <h1>Inicio</h1>
      <p class="mt-1 text-sm text-stone-500">¿Qué quieres hacer hoy? Toca una opción para empezar.</p>
    </div>

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      @for (a of actions(); track a.link; let first = $first; let i = $index) {
        <a [routerLink]="a.link" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 40"
           class="group flex items-center gap-4 rounded-md border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
           [class]="first ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-200 bg-white text-stone-900 hover:border-stone-300'">
          <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-md"
                [class]="first ? 'bg-white/10 text-white' : 'bg-stone-100 text-stone-600 group-hover:text-stone-900'">
            <app-admin-icon [name]="a.icon" cls="h-6 w-6" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-base font-bold">{{ a.title }}</span>
            <span class="block text-sm" [class]="first ? 'text-stone-300' : 'text-stone-500'">{{ a.hint }}</span>
          </span>
          <app-admin-icon name="chevron-right" cls="h-4 w-4 shrink-0 opacity-50 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
        </a>
      }
    </div>

    <h2 class="mb-3 mt-10 text-lg font-bold text-stone-900">Hoy</h2>
    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="mt-4 grid gap-6 lg:grid-cols-2">
      <section>
        <h2 class="mb-3 text-lg font-bold text-stone-900">Pendientes</h2>
        <div class="card divide-y divide-stone-100 overflow-hidden">
          @if (!loaded()) {
            @for (i of [1, 2, 3]; track i) { <div class="px-4 py-3"><span class="skeleton block h-4" [style.width.%]="50 + i * 10"></span></div> }
          } @else {
            @for (t of todos(); track t.text; let i = $index) {
              <a [routerLink]="t.link" class="group flex items-center gap-3 px-4 py-3 text-sm hover:bg-stone-50" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 30">
                <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-500"><app-admin-icon [name]="t.icon" cls="h-4 w-4" /></span>
                <span class="flex-1 text-stone-800">{{ t.text }}</span>
                <app-admin-icon name="chevron-right" cls="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5 group-hover:text-stone-700" />
              </a>
            } @empty {
              <div class="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <span class="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><app-admin-icon name="check-circle" cls="h-6 w-6" /></span>
                <p class="font-semibold text-stone-800">Todo al día</p>
                <p class="text-sm text-stone-500">No tienes pendientes por ahora.</p>
              </div>
            }
          }
        </div>
      </section>
      <section>
        <h2 class="mb-3 text-lg font-bold text-stone-900">Se están acabando</h2>
        <div class="card divide-y divide-stone-100 overflow-hidden">
          @if (!loaded()) {
            @for (i of [1, 2, 3]; track i) { <div class="px-4 py-3"><span class="skeleton block h-4" [style.width.%]="40 + i * 12"></span></div> }
          } @else {
            @for (b of lowStock(); track b.id; let i = $index) {
              <div class="flex items-center justify-between gap-3 px-4 py-3 text-sm" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 30">
                <span class="min-w-0 truncate"><span class="font-mono text-xs text-stone-500">{{ b.code }}</span> <span class="text-stone-800">{{ b.name }}</span></span>
                <span class="tag shrink-0" [class]="b.stock === 0 ? 'tag-red' : 'tag-amber'">{{ b.stock === 0 ? 'Agotado' : 'Quedan ' + b.stock }}</span>
              </div>
            } @empty {
              <div class="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="cube" cls="h-6 w-6" /></span>
                <p class="text-sm text-stone-500">Tienes stock suficiente de todo.</p>
              </div>
            }
          }
        </div>
      </section>
    </div>
  `,
})
export class DashboardPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly actions = computed(() => {
    this.auth.menu();
    return ACTIONS.filter((a) => this.auth.canAccess(a.link));
  });

  private readonly bales = signal<Bale[]>([]);
  private readonly orders = signal<Order[]>([]);
  readonly cash = signal<CashSession | null>(null);
  readonly receivable = signal(0);
  readonly todos = signal<Todo[]>([]);
  readonly loaded = signal(false);

  readonly stock = computed(() => this.bales().reduce((s, b) => s + b.stock, 0));
  readonly baleCount = computed(() => this.bales().length);
  readonly lowStock = computed(() => this.bales().filter((b) => b.stock <= 2).sort((a, b) => a.stock - b.stock).slice(0, 8));
  private readonly todayOrders = computed(() => {
    const today = todayIso();
    return this.orders().filter((o) => o.status !== 'CANCELADO' && o.issueDate === today);
  });
  readonly todaySales = computed(() => this.todayOrders().reduce((s, o) => s + o.total, 0));
  readonly todayCount = computed(() => this.todayOrders().length);

  /** Cifras del día; al tocar una tarjeta se abre su pantalla (si el rol tiene acceso). */
  readonly kpis = computed<Kpi[]>(() => {
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN', maximumFractionDigits: 0 });
    const money2 = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const go = (link: string) => (this.auth.canAccess(link) ? () => this.router.navigateByUrl(link) : undefined);
    const c = this.cash();
    return [
      { key: 'sales', label: 'Vendiste hoy', icon: 'cart', value: money.format(this.todaySales()), color: 'text-stone-900',
        sub: `${this.todayCount()} venta(s)`, tip: 'Ver ventas', apply: go('/admin/orders') },
      { key: 'cash', label: 'Caja', icon: 'cash', value: c ? 'Abierta' : 'Cerrada', color: c ? 'text-emerald-700' : 'text-stone-400',
        sub: c ? `Efectivo esperado ${money2.format(c.currentCash ?? c.expectedCash ?? 0)}` : 'Toca para abrir la caja', tip: c ? 'Ir a caja' : 'Abrir caja', apply: go('/admin/cash') },
      { key: 'debt', label: 'Te deben', icon: 'card', value: money.format(this.receivable()), color: this.receivable() ? 'text-red-700' : 'text-stone-900',
        sub: 'Ver quién', tip: 'Ver cuentas por cobrar', apply: go('/admin/receivables') },
      { key: 'stock', label: 'Fardos en stock', icon: 'cube', value: this.stock(), sub: `${this.baleCount()} modelos a la venta`, tip: 'Ver fardos', apply: go('/admin/bales') },
    ];
  });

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
      if (webPending) todos.push({ link: '/admin/orders', icon: 'globe', text: `${webPending} pedido(s) de la tienda online por atender` });
      if (r.inquiries.length) todos.push({ link: '/admin/inquiries', icon: 'chat', text: `${r.inquiries.length} consulta(s) de clientes sin responder` });
      if (r.reservations.length) todos.push({ link: '/admin/reservations', icon: 'bookmark', text: `${r.reservations.length} reserva(s) activa(s) esperando pago` });
      if (r.receivables?.totalOverdue) todos.push({ link: '/admin/receivables', icon: 'clock', text: `Hay deudas vencidas por cobrar` });
      const week = inDays(7);
      const late = r.installments.filter((c) => c.status === 'VENCIDA').length;
      const soon = r.installments.filter((c) => c.status !== 'VENCIDA' && c.dueDate <= week).length;
      if (late) todos.push({ link: '/admin/payables', icon: 'clock', text: `${late} cuota(s) a proveedores vencida(s)` });
      if (soon) todos.push({ link: '/admin/payables', icon: 'calendar', text: `${soon} cuota(s) a proveedores vencen esta semana` });
      const expiring = r.lots.filter((l) => l.status === 'POR_VENCER' || l.status === 'VENCIDO').length;
      if (expiring) todos.push({ link: '/admin/lots', icon: 'tag', text: `${expiring} lote(s) por vencer o vencidos` });
      if (!r.cash && this.auth.canAccess('/admin/cash')) todos.push({ link: '/admin/cash', icon: 'cash', text: 'Abre la caja para recibir pagos en efectivo' });
      this.todos.set(todos.filter((t) => this.auth.canAccess(t.link)));
      this.loaded.set(true);
    });
  }
}
