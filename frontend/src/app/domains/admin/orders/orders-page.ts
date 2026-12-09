import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { todayIso } from '../../../core/dates';
import {
  Order,
  ORDER_STATUSES,
  OrderStatus,
  PAYMENT_METHODS,
  PaymentMethod,
  SALE_DOCUMENT_LABELS,
} from '../../../core/models';

/** Cobro en curso: al pasar a PAGADO (todo el saldo) o un cobro parcial. */
interface PayTarget {
  order: Order;
  mode: 'status' | 'receipt';
}

const STATUS_STYLE: Record<OrderStatus, string> = {
  PENDIENTE: 'bg-amber-100 text-amber-800',
  PAGADO: 'bg-blue-100 text-blue-800',
  ENVIADO: 'bg-indigo-100 text-indigo-800',
  ENTREGADO: 'bg-green-100 text-green-800',
  CANCELADO: 'bg-slate-200 text-slate-600',
};

const today = todayIso;

@Component({
  selector: 'app-orders-page',
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink],
  template: `
    <div class="mb-6 flex items-center justify-between">
      <h1 class="text-2xl font-bold">Mis ventas</h1>
      <a class="btn-primary" routerLink="/admin/orders/new">+ Nueva venta</a>
    </div>

    <!-- Cobro -->
    @if (pay(); as p) {
      <div class="card mb-6 border-brand-200 p-4">
        <p class="mb-3 font-semibold">
          {{ p.mode === 'status' ? 'Cobrar y marcar como PAGADO' : 'Registrar cobro' }} · {{ p.order.code }} · {{ p.order.customerName }}
          <span class="ml-2 text-sm font-normal text-slate-500">Saldo: {{ p.order.balance | currency: 'PEN' : 'S/' }}</span>
        </p>
        <div class="grid gap-3 sm:grid-cols-4">
          <div><label class="label">Monto</label>
            <input class="input" type="number" step="0.01" min="0.01" [max]="p.order.balance" [(ngModel)]="payAmount" [disabled]="p.mode === 'status'" /></div>
          <div><label class="label">Medio</label>
            <select class="input" [(ngModel)]="payMethod">
              @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
            </select></div>
          <div><label class="label">N.° operación</label><input class="input" [(ngModel)]="payRef" /></div>
          <div class="flex items-end gap-2">
            <button class="btn-primary flex-1" [disabled]="!payAmount || payAmount <= 0" (click)="confirmPay(p)">Cobrar</button>
            <button class="btn-ghost" (click)="pay.set(null)">Cancelar</button>
          </div>
        </div>
        @if (payMethod === 'EFECTIVO') { <p class="mt-2 text-xs text-slate-500">💵 El efectivo entra a la caja abierta (<a routerLink="/admin/cash" class="underline">Caja</a>).</p> }
      </div>
    }

    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="mb-4 flex flex-wrap gap-2">
      <button class="btn-ghost" [class.bg-slate-200]="status === null" (click)="filter(null)">Todos</button>
      @for (s of statuses; track s) {
        <button class="btn-ghost" [class.bg-slate-200]="status === s" (click)="filter(s)">{{ s }}</button>
      }
    </div>

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Comprobante</th><th>Fecha</th><th>Cliente</th><th>Detalle</th><th class="text-right">Total</th><th>Pago</th><th>Estado</th><th class="text-right">Acciones</th></tr></thead>
        <tbody>
          @for (o of items(); track o.id) {
            <tr>
              <td class="font-mono text-xs">
                <a class="font-semibold text-brand-700 hover:underline" [routerLink]="['/admin/orders', o.id, 'print']" title="Ver / imprimir">{{ o.documentCode }}</a>
                @if (o.documentType) { <div class="font-sans text-[10px] text-slate-500">{{ docLabels[o.documentType] }} · {{ o.code }}</div> }
                @if (o.channel === 'WEB') {
                  <span class="ml-1 rounded-full bg-indigo-100 px-1.5 py-0.5 font-sans text-[10px] font-bold text-indigo-700" title="Pedido de la tienda en línea">WEB</span>
                }
              </td>
              <td>{{ o.issueDate | date: 'dd/MM/yy' }}</td>
              <td>{{ o.customerName }}</td>
              <td class="text-xs text-slate-500">
                @for (i of o.items; track i.baleId) {
                  <div>{{ i.quantity }} × {{ i.baleCode }}</div>
                }
              </td>
              <td class="text-right font-semibold">{{ o.total | currency: 'PEN' : 'S/' }}
                @if (o.discount > 0) { <div class="text-[10px] font-normal text-amber-700">desc. {{ o.discount | currency: 'PEN' : 'S/' }}</div> }</td>
              <td class="text-xs">
                <span class="font-semibold">{{ o.paymentCondition }}</span>
                @if (o.paymentCondition === 'CREDITO' && o.dueDate) { · vence {{ o.dueDate | date: 'dd/MM' }} }
                @if (o.status !== 'CANCELADO') {
                  <br />
                  @if (o.balance > 0) {
                    <span class="text-amber-700">Saldo {{ o.balance | currency: 'PEN' : 'S/' }}</span>
                  } @else {
                    <span class="text-green-700">Cobrado</span>
                  }
                }
              </td>
              <td><span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="statusStyle[o.status]">{{ o.status }}</span></td>
              <td class="whitespace-nowrap">
                <div class="flex items-center justify-end gap-1.5">
                  @if (o.balance > 0 && o.status !== 'CANCELADO') {
                    <button class="btn-primary px-3 py-1.5 text-xs" (click)="startPay(o, 'receipt')" title="Registrar lo que te pagó el cliente">Cobrar</button>
                  }
                  <a class="btn-ghost px-3 py-1.5 text-xs" [routerLink]="['/admin/orders', o.id, 'print']" title="Ver e imprimir el comprobante">Imprimir</a>
                  @if (o.nextStatuses.length) {
                    <select class="rounded border border-stone-300 bg-white px-2 py-1.5 text-xs text-stone-700 outline-none hover:bg-stone-50"
                            title="Cambiar el estado del pedido"
                            (change)="pickStatus(o, $any($event.target))">
                      <option value="">Cambiar estado…</option>
                      @for (n of o.nextStatuses; track n) {
                        <option [value]="n">{{ statusAction[n] ?? n }}</option>
                      }
                    </select>
                  }
                </div>
              </td>
            </tr>
          } @empty {
            <tr><td colspan="8" class="text-center text-slate-500">Sin pedidos</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class OrdersPage implements OnInit {
  private api = inject(ApiService);

  readonly statuses = ORDER_STATUSES;
  readonly statusStyle = STATUS_STYLE;
  /** Texto claro para cada cambio de estado. */
  readonly statusAction: Record<string, string> = {
    PAGADO: "Marcar como pagado",
    ENVIADO: "Marcar como enviado",
    ENTREGADO: "Marcar como entregado",
    CANCELADO: "Anular el pedido",
    PENDIENTE: "Volver a pendiente",
  };

  pickStatus(o: Order, sel: HTMLSelectElement) {
    const s = sel.value as OrderStatus;
    sel.value = "";
    if (s) this.changeStatus(o, s);
  }
  readonly methods = PAYMENT_METHODS;

  readonly items = signal<Order[]>([]);
  readonly docLabels = SALE_DOCUMENT_LABELS;
  readonly error = signal<string | null>(null);
  readonly pay = signal<PayTarget | null>(null);
  status: OrderStatus | null = null;

  // Cobro
  payAmount = 0;
  payMethod: PaymentMethod = 'EFECTIVO';
  payRef = '';

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.orders({ status: this.status, size: 50 }).subscribe((p) => this.items.set(p.content));
  }

  filter(s: OrderStatus | null) {
    this.status = s;
    this.load();
  }

  changeStatus(o: Order, s: OrderStatus) {
    if (s === 'PAGADO' && o.balance > 0) {
      this.startPay(o, 'status');
      return;
    }
    if (s === 'CANCELADO' && !confirm(`¿Cancelar ${o.code}? El stock se devolverá y se extornará la venta.`)) return;
    this.run(this.api.changeOrderStatus(o.id, s));
  }

  startPay(o: Order, mode: PayTarget['mode']) {
    this.payAmount = o.balance;
    this.payMethod = 'EFECTIVO';
    this.payRef = '';
    this.error.set(null);
    this.pay.set({ order: o, mode });
  }

  confirmPay(p: PayTarget) {
    const obs =
      p.mode === 'status'
        ? this.api.changeOrderStatus(p.order.id, 'PAGADO', this.payMethod, this.payRef || undefined)
        : this.api.collect(p.order.id, {
            receiptDate: today(),
            amount: Number(this.payAmount),
            method: this.payMethod,
            reference: this.payRef || undefined,
          });
    this.run(obs, () => this.pay.set(null));
  }

  private run(obs: ReturnType<ApiService['changeOrderStatus']>, after?: () => void) {
    this.error.set(null);
    obs.subscribe({
      next: () => {
        after?.();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
