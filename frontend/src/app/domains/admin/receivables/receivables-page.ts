import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { localIso } from '../../../core/dates';
import { PAYMENT_METHODS, PaymentMethod, Receipt, ReceivableOrder, Receivables } from '../../../core/models';

const iso = localIso;

/** Cuentas por cobrar con antigüedad de saldos, cobros e historial. */
@Component({
  selector: 'app-receivables-page',
  imports: [CurrencyPipe, DatePipe, FormsModule],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Cuentas por cobrar</h1>
    @if (message()) { <p class="mb-4 rounded-lg bg-green-50 p-2 text-sm text-green-700">{{ message() }}</p> }
    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }

    @if (data(); as d) {
      <div class="mb-6 grid gap-4 sm:grid-cols-3">
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Por cobrar</p><p class="text-2xl font-extrabold">{{ d.totalDue | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Vencido</p><p class="text-2xl font-extrabold" [class.text-red-600]="d.totalOverdue > 0">{{ d.totalOverdue | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Vence en 7 días</p><p class="text-2xl font-extrabold text-amber-600">{{ d.dueNext7Days | currency: 'PEN' : 'S/' }}</p></div>
      </div>

      @if (paying(); as o) {
        <div class="card mb-4 grid gap-3 border-brand-200 p-4 sm:grid-cols-5">
          <p class="font-semibold sm:col-span-5">Cobrar {{ o.orderCode }} · saldo {{ o.balance | currency: 'PEN' : 'S/' }}</p>
          <input class="input" type="number" step="0.01" min="0.01" [max]="o.balance" [(ngModel)]="amount" />
          <input class="input" type="date" [max]="today" [(ngModel)]="date" />
          <select class="input" [(ngModel)]="method">
            @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
          </select>
          <input class="input" [(ngModel)]="reference" placeholder="N.° operación" />
          <div class="flex gap-2">
            <button class="btn-primary flex-1" [disabled]="!amount || amount <= 0" (click)="collect(o)">Cobrar</button>
            <button class="btn-ghost" (click)="paying.set(null)">✕</button>
          </div>
        </div>
      }

      <div class="card mb-8 overflow-x-auto">
        <table class="table">
          <thead><tr><th>Cliente</th><th class="text-right">Por vencer</th><th class="text-right">1–30 d</th><th class="text-right">31–60 d</th><th class="text-right">+60 d</th><th class="text-right">Total</th></tr></thead>
          <tbody>
            @for (c of d.customers; track c.customerId) {
              <tr class="cursor-pointer hover:bg-slate-50" (click)="expanded.set(expanded() === c.customerId ? null : c.customerId)">
                <td><p class="font-medium">{{ expanded() === c.customerId ? '▾' : '▸' }} {{ c.customerName }}</p>
                  <p class="text-xs text-slate-500">{{ c.documentNumber }}{{ c.phone ? ' · ' + c.phone : '' }} · {{ c.orders.length }} pedido(s)</p></td>
                <td class="text-right">{{ c.current | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.text-red-600]="c.overdue1to30 > 0">{{ c.overdue1to30 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.text-red-600]="c.overdue31to60 > 0">{{ c.overdue31to60 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right" [class.font-bold]="c.overdueOver60 > 0" [class.text-red-700]="c.overdueOver60 > 0">{{ c.overdueOver60 | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right font-bold">{{ c.total | currency: 'PEN' : 'S/' }}</td>
              </tr>
              @if (expanded() === c.customerId) {
                @for (o of c.orders; track o.orderId) {
                  <tr class="bg-slate-50 text-xs">
                    <td class="pl-8"><span class="font-mono">{{ o.orderCode }}</span> · {{ o.paymentCondition }} · {{ o.status }} · emitido {{ o.issueDate | date: 'dd/MM/yyyy' }}</td>
                    <td colspan="3">vence {{ o.dueDate | date: 'dd/MM/yyyy' }}@if (o.daysOverdue) { <b class="text-red-600"> · {{ o.daysOverdue }} d vencido</b> }</td>
                    <td class="text-right">{{ o.balance | currency: 'PEN' : 'S/' }} <span class="text-slate-400">/ {{ o.total | currency: 'PEN' : 'S/' }}</span></td>
                    <td class="text-right"><button class="btn-primary px-2 py-1 text-xs" (click)="startPay(o); $event.stopPropagation()">💰 Cobrar</button></td>
                  </tr>
                }
              }
            } @empty {
              <tr><td colspan="6" class="py-8 text-center text-slate-400">🎉 Sin saldos por cobrar</td></tr>
            }
          </tbody>
        </table>
      </div>
    }

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <h2 class="flex-1 text-lg font-bold">Cobros registrados</h2>
      <input class="input w-40" type="date" [(ngModel)]="from" (change)="loadReceipts()" />
      <input class="input w-40" type="date" [(ngModel)]="to" (change)="loadReceipts()" />
      <button class="btn-ghost border border-slate-300" (click)="exportCsv()">⬇ CSV</button>
    </div>
    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Fecha</th><th>Cobro</th><th>Pedido</th><th>Cliente</th><th>Medio</th><th>Ref.</th><th class="text-right">Monto</th><th></th></tr></thead>
        <tbody>
          @for (r of receipts(); track r.id) {
            <tr [class.opacity-50]="!r.active">
              <td>{{ r.receiptDate | date: 'dd/MM/yyyy' }}</td>
              <td class="font-mono text-xs">{{ r.code }}{{ r.active ? '' : ' (anulado)' }}</td>
              <td class="font-mono text-xs">{{ r.orderCode }}</td>
              <td>{{ r.customerName }}</td>
              <td class="text-xs">{{ r.method.replace('_', ' / ') }}</td>
              <td class="text-xs">{{ r.reference }}</td>
              <td class="text-right font-semibold" [class.line-through]="!r.active">{{ r.amount | currency: 'PEN' : 'S/' }}</td>
              <td>@if (r.active) { <button class="btn-ghost text-xs text-red-600" (click)="voidReceipt(r)">Anular</button> }</td>
            </tr>
          } @empty {
            <tr><td colspan="8" class="py-6 text-center text-slate-400">Sin cobros en el periodo</td></tr>
          }
        </tbody>
        @if (receipts().length) {
          <tfoot><tr><td colspan="6" class="text-right font-semibold">Total cobrado</td><td class="text-right font-extrabold">{{ totalReceived() | currency: 'PEN' : 'S/' }}</td><td></td></tr></tfoot>
        }
      </table>
    </div>
  `,
})
export class ReceivablesPage implements OnInit {
  private api = inject(ApiService);
  readonly methods = PAYMENT_METHODS;
  readonly today = iso(new Date());

  readonly data = signal<Receivables | null>(null);
  readonly receipts = signal<Receipt[]>([]);
  readonly expanded = signal<number | null>(null);
  readonly paying = signal<ReceivableOrder | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly totalReceived = computed(() => this.receipts().filter((r) => r.active).reduce((t, r) => t + r.amount, 0));

  from = iso(new Date(Date.now() - 30 * 86400000));
  to = this.today;
  amount = 0;
  date = this.today;
  method: PaymentMethod = 'EFECTIVO';
  reference = '';

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.receivables().subscribe((d) => this.data.set(d));
    this.loadReceipts();
  }

  loadReceipts() {
    this.api.receipts({ from: this.from, to: this.to }).subscribe((r) => this.receipts.set(r));
  }

  startPay(o: ReceivableOrder) {
    this.amount = o.balance;
    this.date = this.today;
    this.method = 'EFECTIVO';
    this.reference = '';
    this.paying.set(o);
  }

  collect(o: ReceivableOrder) {
    this.error.set(null);
    this.api
      .collect(o.orderId, { receiptDate: this.date, amount: Number(this.amount), method: this.method, reference: this.reference || undefined })
      .subscribe({
        next: (x) => {
          this.message.set(`Cobro registrado en ${x.code}. Saldo: S/ ${x.balance}`);
          this.paying.set(null);
          this.load();
        },
        error: (e) => this.error.set(errorMessage(e)),
      });
  }

  voidReceipt(r: Receipt) {
    if (!confirm(`¿Anular el cobro ${r.code} por S/ ${r.amount}? Se registrará la devolución en caja y el extorno contable.`)) return;
    this.api.voidReceipt(r.id).subscribe({
      next: () => {
        this.message.set(`Cobro ${r.code} anulado`);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  exportCsv() {
    downloadCsv(`cobros_${this.from}_${this.to}.csv`,
      ['Fecha', 'Cobro', 'Pedido', 'Cliente', 'Medio', 'Referencia', 'Monto', 'Estado'],
      this.receipts().map((r) => [r.receiptDate, r.code, r.orderCode, r.customerName, r.method, r.reference ?? '', r.amount, r.active ? 'VIGENTE' : 'ANULADO']));
  }
}
