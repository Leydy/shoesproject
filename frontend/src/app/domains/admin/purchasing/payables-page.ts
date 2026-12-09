import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { PAYMENT_METHODS, PaymentMethod, Payables, ScheduledInstallment, SupplierPayment } from '../../../core/models';
import { downloadCsv } from '../../../core/csv';
import { inDays, localIso } from '../../../core/dates';
import { PURCHASE_STATUS_STYLE } from './purchases-page';

/** Cuentas por pagar a proveedores (con antigüedad de saldos) e historial de pagos. */
@Component({
  selector: 'app-payables-page',
  imports: [CurrencyPipe, DatePipe, NgTemplateOutlet, RouterLink, FormsModule],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Cuotas por pagar</h1>
        <p class="text-sm text-slate-500">Lo que le debes a tus proveedores, cuota por cuota. Toca «Pagar» cuando le pagues.</p>
      </div>
      <a routerLink="/admin/purchases" class="btn-primary">🛍️ Registrar compra</a>
    </div>

    @if (message()) { <p class="mb-4 rounded-xl bg-green-50 p-3 text-sm text-green-700">{{ message() }}</p> }

    <!-- ====================== Calendario de cuotas ====================== -->
    <div class="mb-4 inline-flex rounded-xl border border-slate-200 bg-white p-1 text-sm font-semibold">
      <button class="rounded-lg px-4 py-1.5" [class]="view() === 'list' ? 'bg-brand-600 text-white' : 'text-slate-600'" (click)="view.set('list')">📋 Lista</button>
      <button class="rounded-lg px-4 py-1.5" [class]="view() === 'calendar' ? 'bg-brand-600 text-white' : 'text-slate-600'" (click)="view.set('calendar')">🗓️ Calendario</button>
    </div>

    @if (view() === 'list') {
    <div class="mb-10 space-y-6">
      @for (g of groups(); track g.key) {
        <section>
          <h2 class="mb-2 flex items-center gap-2 text-lg font-bold" [class]="g.tone">
            {{ g.icon }} {{ g.title }}
            <span class="text-sm font-normal text-slate-500">· {{ g.items.length }} cuota(s) · {{ g.total | currency: 'PEN' : 'S/' }}</span>
          </h2>
          <div class="card divide-y divide-pink-50">
            @for (c of g.items; track c.purchaseId + '-' + c.number) {
              <ng-container *ngTemplateOutlet="row; context: { $implicit: c }" />
            }
          </div>
        </section>
      } @empty {
        <div class="card px-4 py-10 text-center text-slate-500">🌸 No le debes nada a ningún proveedor.</div>
      }
    </div>
    } @else {
    <div class="mb-10">
      <div class="card p-4">
        <div class="mb-4 flex flex-wrap items-center gap-2">
          <button class="btn-ghost border border-slate-300 px-3" (click)="shiftMonth(-1)" aria-label="Mes anterior">‹</button>
          <h2 class="min-w-44 text-center text-lg font-bold first-letter:uppercase">{{ month() | date: 'MMMM yyyy' }}</h2>
          <button class="btn-ghost border border-slate-300 px-3" (click)="shiftMonth(1)" aria-label="Mes siguiente">›</button>
          <button class="btn-ghost text-sm" (click)="goToday()">Hoy</button>
          <p class="ml-auto text-sm text-slate-500">
            {{ monthSummary().count }} cuota(s) este mes · <b class="text-slate-800">{{ monthSummary().total | currency: 'PEN' : 'S/' }}</b>
          </p>
        </div>

        <div class="grid grid-cols-7 gap-1 text-center text-xs font-semibold uppercase text-slate-400">
          @for (d of weekDays; track d) { <div class="py-1">{{ d }}</div> }
        </div>
        <div class="grid grid-cols-7 gap-1">
          @for (cell of cells(); track cell.iso) {
            <button type="button"
              class="flex min-h-16 flex-col items-stretch rounded-xl border p-1 text-left transition sm:min-h-24 sm:p-1.5"
              [class]="cellClass(cell)"
              [disabled]="!cell.items.length"
              (click)="selectedDay.set(selectedDay() === cell.iso ? null : cell.iso)">
              <span class="text-xs font-bold" [class.text-brand-700]="cell.iso === today()">
                @if (cell.iso === today()) { <span class="rounded-full bg-brand-600 px-1.5 text-white">{{ cell.day }}</span> } @else { {{ cell.day }} }
              </span>
              @if (cell.items.length) {
                <span class="mt-auto hidden truncate text-[11px] leading-tight sm:block">{{ cell.items[0].supplierName }}</span>
                @if (cell.items.length > 1) { <span class="hidden text-[11px] text-slate-500 sm:block">+{{ cell.items.length - 1 }} más</span> }
                <span class="mt-auto truncate text-[11px] font-bold sm:mt-0 sm:text-xs">{{ cell.total | currency: 'PEN' : 'S/' : '1.0-0' }}</span>
              }
            </button>
          }
        </div>

        <div class="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
          <span class="flex items-center gap-1"><span class="h-3 w-3 rounded bg-rose-100 ring-1 ring-rose-300"></span> Vencida</span>
          <span class="flex items-center gap-1"><span class="h-3 w-3 rounded bg-amber-50 ring-1 ring-amber-300"></span> Vence en 7 días</span>
          <span class="flex items-center gap-1"><span class="h-3 w-3 rounded bg-brand-50 ring-1 ring-brand-200"></span> Por vencer</span>
        </div>
      </div>

      @if (selectedDay(); as day) {
        <h3 class="mb-2 mt-6 text-lg font-bold first-letter:uppercase">
          {{ day | date: "EEEE d 'de' MMMM" }}
          <span class="text-sm font-normal text-slate-500">· {{ selectedItems().length }} cuota(s)</span>
        </h3>
        <div class="card divide-y divide-pink-50">
          @for (c of selectedItems(); track c.purchaseId + '-' + c.number) {
            <ng-container *ngTemplateOutlet="row; context: { $implicit: c }" />
          }
        </div>
      } @else if (schedule().length) {
        <p class="mt-4 text-center text-sm text-slate-500">Toca un día con cuotas para verlas y pagarlas.</p>
      } @else {
        <div class="card mt-4 px-4 py-10 text-center text-slate-500">🌸 No le debes nada a ningún proveedor.</div>
      }
    </div>
    }

    <!-- Fila de una cuota (se usa en la lista y en el día elegido del calendario) -->
    <ng-template #row let-c>
              <div class="flex flex-wrap items-center gap-3 px-4 py-3">
                <div class="flex w-14 shrink-0 flex-col items-center rounded-xl py-1" [class]="c.dueDate < today() ? 'bg-rose-50 text-rose-700' : 'bg-brand-50 text-brand-700'">
                  <span class="text-lg font-bold leading-none">{{ c.dueDate | date: 'dd' }}</span>
                  <span class="text-xs uppercase">{{ c.dueDate | date: 'MMM' }}</span>
                </div>
                <div class="min-w-0 flex-1">
                  <p class="font-semibold">{{ c.supplierName }}</p>
                  <p class="text-xs text-slate-500">
                    Cuota {{ c.number }} de {{ c.of }} · {{ c.document }} ·
                    <a class="text-brand-700 hover:underline" routerLink="/admin/purchases" [queryParams]="{ supplierId: c.supplierId }">{{ c.purchaseCode }}</a>
                    @if (c.daysOverdue) { <b class="text-rose-600"> · venció hace {{ c.daysOverdue }} día(s)</b> }
                    @if (c.supplierPhone) { · 📞 {{ c.supplierPhone }} }
                  </p>
                </div>
                <div class="text-right">
                  <p class="text-lg font-bold">{{ c.balance | currency: 'PEN' : 'S/' }}</p>
                  @if (c.balance < c.amount) { <p class="text-xs text-slate-400">de {{ c.amount | currency: 'PEN' : 'S/' }}</p> }
                </div>
                @if (paying() === c) {
                  <form class="flex w-full flex-wrap items-end gap-2 rounded-xl bg-brand-50/50 p-3" (ngSubmit)="pay(c)">
                    <div><label class="label">Monto</label><input class="input w-32" type="number" step="0.01" min="0.01" [(ngModel)]="payAmount" name="amount" /></div>
                    <div><label class="label">Fecha</label><input class="input w-40" type="date" [(ngModel)]="payDate" name="date" [max]="todayStr" /></div>
                    <div><label class="label">¿Cómo pagaste?</label>
                      <select class="input w-44" [(ngModel)]="payMethod" name="method">
                        @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
                      </select></div>
                    <div class="flex-1"><label class="label">N.° operación</label><input class="input" [(ngModel)]="payRef" name="ref" placeholder="Opcional" /></div>
                    <button class="btn-primary" [disabled]="busy() || !(payAmount > 0)">✓ Confirmar pago</button>
                    <button type="button" class="btn-ghost" (click)="paying.set(null)">Cancelar</button>
                    @if (error()) { <p class="w-full text-sm text-red-600">{{ error() }}</p> }
                  </form>
                } @else {
                  <button class="btn-primary" (click)="startPay(c)">Pagar</button>
                }
              </div>
    </ng-template>

    <h2 class="mb-3 text-lg font-bold">Deuda por proveedor</h2>

    @if (data(); as d) {
      <div class="mb-6 grid gap-4 sm:grid-cols-3">
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Deuda total</p><p class="text-2xl font-extrabold">{{ d.totalDue | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Vencido</p><p class="text-2xl font-extrabold" [class.text-red-600]="d.totalOverdue > 0">{{ d.totalOverdue | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Vence en 7 días</p><p class="text-2xl font-extrabold text-amber-600">{{ d.dueNext7Days | currency: 'PEN' : 'S/' }}</p></div>
      </div>

      <div class="card mb-8 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Proveedor</th><th class="text-right">Por vencer</th><th class="text-right">1–30 d</th><th class="text-right">31–60 d</th><th class="text-right">+60 d</th><th class="text-right">Total</th></tr></thead>
          <tbody>
            @for (s of d.suppliers; track s.supplierId) {
              <tr class="cursor-pointer hover:bg-slate-50" (click)="toggle(s.supplierId)">
                <td><p class="font-medium">{{ expanded() === s.supplierId ? '▾' : '▸' }} {{ s.supplierName }}</p>
                  <p class="text-xs text-slate-500">{{ s.documentNumber }}{{ s.phone ? ' · ' + s.phone : '' }} · {{ s.purchases.length }} documento(s)</p></td>
                <td class="text-right">{{ s.current | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.text-red-600]="s.overdue1to30 > 0">{{ s.overdue1to30 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.text-red-600]="s.overdue31to60 > 0">{{ s.overdue31to60 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.font-bold]="s.overdueOver60 > 0" [class.text-red-700]="s.overdueOver60 > 0">{{ s.overdueOver60 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right font-bold">{{ s.total | currency: 'PEN' : 'S/' }}</td>
              </tr>
              @if (expanded() === s.supplierId) {
                @for (p of s.purchases; track p.id) {
                  <tr class="bg-slate-50 text-xs">
                    <td class="pl-8"><a class="font-mono text-brand-700 hover:underline" routerLink="/admin/purchases" [queryParams]="{ supplierId: s.supplierId }">{{ p.code }}</a>
                      · {{ p.documentType.replace('_', ' ') }} {{ p.documentNumber }} · emitida {{ p.issueDate | date: 'dd/MM/yyyy' }}</td>
                    <td colspan="3">vence {{ p.dueDate | date: 'dd/MM/yyyy' }}
                      @if (p.daysOverdue) { <b class="text-red-600"> · {{ p.daysOverdue }} días vencida</b> }</td>
                    <td><span class="rounded-full px-2 py-0.5 font-semibold" [class]="style[p.status]">{{ p.status }}</span></td>
                    <td class="text-right">{{ p.balance | currency: 'PEN' : 'S/' }} <span class="text-slate-400">de {{ p.total | currency: 'PEN' : 'S/' }}</span></td>
                  </tr>
                }
              }
            } @empty {
              <tr><td colspan="6" class="py-8 text-center text-slate-400">🎉 No hay deudas pendientes con proveedores</td></tr>
            }
          </tbody>
        </table>
      </div>
    }

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h2 class="flex-1 text-lg font-bold">Historial de pagos</h2>
      <input class="input w-40" type="date" [(ngModel)]="from" (change)="loadPayments()" />
      <input class="input w-40" type="date" [(ngModel)]="to" (change)="loadPayments()" />
      <button class="btn-ghost border border-slate-300" (click)="exportPayments()">⬇ CSV</button>
    </div>
    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Fecha</th><th>Pago</th><th>Compra</th><th>Proveedor</th><th>Medio</th><th>Referencia</th><th class="text-right">Monto</th></tr></thead>
        <tbody>
          @for (p of payments(); track p.id) {
            <tr [class.opacity-50]="!p.active">
              <td>{{ p.paymentDate | date: 'dd/MM/yyyy' }}</td>
              <td class="font-mono text-xs">{{ p.code }}{{ p.active ? '' : ' (anulado)' }}</td>
              <td class="font-mono text-xs">{{ p.purchaseCode }}</td>
              <td>{{ p.supplierName }}</td>
              <td class="text-xs">{{ p.method.replace('_', ' / ') }}</td>
              <td class="text-xs">{{ p.reference }}</td>
              <td class="text-right font-semibold" [class.line-through]="!p.active">{{ p.amount | currency: 'PEN' : 'S/' }}</td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="py-6 text-center text-slate-400">Sin pagos en el periodo</td></tr>
          }
        </tbody>
        @if (payments().length) {
          <tfoot><tr><td colspan="6" class="text-right font-semibold">Total pagado</td><td class="text-right font-extrabold">{{ paidTotal() | currency: 'PEN' : 'S/' }}</td></tr></tfoot>
        }
      </table>
    </div>
  `,
})
export class PayablesPage implements OnInit {
  private api = inject(ApiService);
  readonly style = PURCHASE_STATUS_STYLE;
  readonly data = signal<Payables | null>(null);
  readonly payments = signal<SupplierPayment[]>([]);
  readonly expanded = signal<number | null>(null);
  readonly paidTotal = computed(() => this.payments().filter((p) => p.active).reduce((t, p) => t + p.amount, 0));

  readonly methods = PAYMENT_METHODS;
  readonly todayStr = isoDaysAgo(0);
  readonly schedule = signal<ScheduledInstallment[]>([]);
  readonly paying = signal<ScheduledInstallment | null>(null);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  payAmount = 0;
  payDate = isoDaysAgo(0);
  payMethod: PaymentMethod = 'TRANSFERENCIA';
  payRef = '';

  /** Fecha de hoy (hora local); se refresca al recargar para no quedarse en el día anterior. */
  readonly today = signal(isoDaysAgo(0));
  readonly view = signal<'list' | 'calendar'>('list');
  readonly weekDays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  /** Primer día del mes que se ve en el calendario. */
  readonly month = signal(firstOfMonth(new Date()));
  readonly selectedDay = signal<string | null>(null);

  private readonly byDay = computed(() => {
    const map = new Map<string, ScheduledInstallment[]>();
    for (const c of this.schedule()) map.set(c.dueDate, [...(map.get(c.dueDate) ?? []), c]);
    return map;
  });

  /** Celdas del mes en semanas de domingo a sábado, con los días de relleno del mes anterior y siguiente. */
  readonly cells = computed(() => {
    const first = this.month();
    const cur = new Date(first);
    cur.setDate(1 - first.getDay());
    const cells: CalendarCell[] = [];
    do {
      for (let i = 0; i < 7; i++) {
        const iso = localIso(cur);
        const items = this.byDay().get(iso) ?? [];
        cells.push({ iso, day: cur.getDate(), inMonth: cur.getMonth() === first.getMonth(), items, total: items.reduce((t, c) => t + c.balance, 0) });
        cur.setDate(cur.getDate() + 1);
      }
    } while (cur.getMonth() === first.getMonth());
    return cells;
  });

  readonly monthSummary = computed(() => {
    const inMonth = this.cells().filter((c) => c.inMonth).flatMap((c) => c.items);
    return { count: inMonth.length, total: inMonth.reduce((t, c) => t + c.balance, 0) };
  });

  readonly selectedItems = computed(() => this.byDay().get(this.selectedDay() ?? '') ?? []);

  cellClass(cell: CalendarCell): string {
    const faded = cell.inMonth ? '' : ' opacity-40';
    if (!cell.items.length) return 'border-slate-100 bg-white text-slate-400 cursor-default' + faded;
    const selected = this.selectedDay() === cell.iso ? ' ring-2 ring-brand-500' : '';
    const tone =
      cell.iso < this.today() ? 'border-rose-300 bg-rose-100 text-rose-800 hover:bg-rose-200'
      : cell.iso <= isoDaysAgo(-7) ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
      : 'border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100';
    return tone + selected + faded;
  }

  shiftMonth(delta: number) {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
    this.selectedDay.set(null);
  }

  goToday() {
    this.month.set(firstOfMonth(new Date()));
    this.selectedDay.set(this.byDay().has(this.today()) ? this.today() : null);
  }

  /** Cuotas agrupadas por urgencia: vencidas, esta semana, este mes y más adelante. */
  readonly groups = computed(() => {
    const today = this.today();
    const week = isoDaysAgo(-7);
    const monthEnd = endOfMonth();
    const defs = [
      { key: 'late', icon: '⏰', title: 'Vencidas', tone: 'text-rose-700', test: (d: string) => d < today },
      { key: 'week', icon: '📍', title: 'Esta semana', tone: 'text-amber-700', test: (d: string) => d <= week },
      { key: 'month', icon: '🗓️', title: 'Más adelante este mes', tone: '', test: (d: string) => d <= monthEnd },
      { key: 'later', icon: '🌷', title: 'Próximos meses', tone: 'text-slate-600', test: () => true },
    ];
    const left = [...this.schedule()];
    return defs
      .map((g) => {
        const items: ScheduledInstallment[] = [];
        for (let k = left.length - 1; k >= 0; k--) if (g.test(left[k].dueDate)) items.unshift(...left.splice(k, 1));
        return { ...g, items, total: items.reduce((t, c) => t + c.balance, 0) };
      })
      .filter((g) => g.items.length);
  });

  from = isoDaysAgo(30);
  to = isoDaysAgo(0);

  ngOnInit() {
    this.reload();
  }

  reload() {
    this.today.set(isoDaysAgo(0));
    this.api.payables().subscribe((d) => this.data.set(d));
    this.api.payablesSchedule().subscribe((s) => this.schedule.set(s));
    this.loadPayments();
  }

  startPay(c: ScheduledInstallment) {
    this.error.set(null);
    this.payAmount = c.balance;
    this.payDate = isoDaysAgo(0);
    this.payRef = '';
    this.paying.set(c);
  }

  /** El pago se aplica a la compra; el sistema lo descuenta de la cuota más antigua. */
  pay(c: ScheduledInstallment) {
    this.busy.set(true);
    this.error.set(null);
    this.api
      .payPurchase(c.purchaseId, { paymentDate: this.payDate, amount: Number(this.payAmount), method: this.payMethod, reference: this.payRef || undefined })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.paying.set(null);
          this.message.set('✓ Pago de S/ ' + Number(this.payAmount).toFixed(2) + ' a ' + c.supplierName + ' registrado.');
          this.reload();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }

  loadPayments() {
    this.api.supplierPayments({ from: this.from, to: this.to }).subscribe((p) => this.payments.set(p));
  }

  toggle(id: number) {
    this.expanded.set(this.expanded() === id ? null : id);
  }

  exportPayments() {
    downloadCsv(
      `pagos-proveedores_${this.from}_${this.to}.csv`,
      ['Fecha', 'Pago', 'Compra', 'Proveedor', 'Medio', 'Referencia', 'Monto', 'Estado'],
      this.payments().map((p) => [p.paymentDate, p.code, p.purchaseCode, p.supplierName, p.method, p.reference ?? '',
        p.amount, p.active ? 'VIGENTE' : 'ANULADO']),
    );
  }
}

interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
  items: ScheduledInstallment[];
  total: number;
}

function firstOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(): string {
  const d = new Date();
  return localIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

const isoDaysAgo = (days: number) => inDays(-days);
