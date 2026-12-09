import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { amountInWords } from '../../../core/amount-in-words';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Order, Receipt, SALE_DOCUMENT_LABELS, StoreInfo } from '../../../core/models';

/** Comprobante imprimible (A4 o ticket de 80 mm). */
@Component({
  selector: 'app-sale-print-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe, RouterLink],
  template: `
    <div class="no-print mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <a routerLink="/admin/orders" class="text-sm text-slate-500 hover:underline">← Mis ventas</a>
        @if (nuevo()) { <p class="mt-1 rounded-lg bg-green-50 px-3 py-1 text-sm font-medium text-green-800">✔ Venta registrada</p> }
      </div>
      <div class="flex flex-wrap gap-2">
        <div class="flex rounded-lg bg-slate-100 p-1 text-sm">
          <button class="rounded-md px-3 py-1" [class.bg-white]="format() === 'A4'" [class.shadow]="format() === 'A4'" (click)="format.set('A4')">A4</button>
          <button class="rounded-md px-3 py-1" [class.bg-white]="format() === 'TICKET'" [class.shadow]="format() === 'TICKET'" (click)="format.set('TICKET')">Ticket 80 mm</button>
        </div>
        <button class="btn-primary" (click)="print()">🖨️ Imprimir</button>
        <a class="btn-ghost" routerLink="/admin/orders/new">+ Nueva venta</a>
      </div>
    </div>

    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }

    @if (order(); as o) {
      <div class="print-area mx-auto bg-white text-slate-900 shadow-sm"
           [class.max-w-3xl]="format() === 'A4'" [class.p-10]="format() === 'A4'"
           [class.ticket]="format() === 'TICKET'">
        @if (o.status === 'CANCELADO') {
          <div class="mb-4 rounded border-2 border-red-500 p-2 text-center font-bold text-red-600">ANULADO</div>
        }

        @if (format() === 'A4') {
          <!-- ======= A4 ======= -->
          <header class="flex items-start justify-between gap-6">
            <div>
              <div class="text-2xl font-extrabold">{{ store()?.legalName || store()?.name }}</div>
              <div class="text-sm text-slate-600">{{ store()?.address }}</div>
              @if (contact()) { <div class="text-sm text-slate-600">{{ contact() }}</div> }
            </div>
            <div class="min-w-56 rounded-lg border-2 border-slate-800 px-4 py-3 text-center">
              @if (store()?.ruc) { <div class="font-semibold">RUC {{ store()?.ruc }}</div> }
              <div class="text-sm font-bold uppercase">{{ docLabel(o) }}</div>
              <div class="font-mono text-lg font-bold">{{ o.documentCode }}</div>
            </div>
          </header>

          <section class="mt-6 grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border border-slate-300 p-3 text-sm">
            <div><b>Cliente:</b> {{ o.customerName }}</div>
            <div><b>Fecha de emisión:</b> {{ o.issueDate | date: 'dd/MM/yyyy' }}</div>
            <div><b>{{ o.customerDocument.length === 11 ? 'RUC' : 'DNI' }}:</b> {{ o.customerDocument }}</div>
            <div><b>Condición:</b> {{ o.paymentCondition === 'CREDITO' ? 'Crédito' : 'Contado' }}
              @if (o.paymentCondition === 'CREDITO' && o.dueDate) { · vence {{ o.dueDate | date: 'dd/MM/yyyy' }} }</div>
            @if (o.customerAddress) { <div class="col-span-2"><b>Dirección:</b> {{ o.customerAddress }}</div> }
            <div><b>Moneda:</b> Soles (PEN)</div>
            <div><b>Pedido:</b> {{ o.code }}</div>
          </section>

          <table class="mt-4 w-full text-sm">
            <thead><tr class="border-b-2 border-slate-800 text-left">
              <th class="py-2">Cant.</th><th>Und.</th><th>Código</th><th>Descripción</th>
              <th class="text-right">P. unit.</th><th class="text-right">Importe</th></tr></thead>
            <tbody>
              @for (i of o.items; track i.baleId) {
                <tr class="border-b border-slate-200">
                  <td class="py-1.5">{{ i.quantity }}</td><td>FARDO</td><td class="font-mono text-xs">{{ i.baleCode }}</td>
                  <td>{{ i.baleName }}
                    @if (i.listPrice > i.unitPrice) { <span class="text-xs text-slate-500">(precio lista {{ i.listPrice | number: '1.2-2' }})</span> }
                    @if (i.lots?.length) { <span class="block text-xs text-slate-500">Lote: {{ lotsText(i) }}</span> }</td>
                  <td class="text-right">{{ i.unitPrice | number: '1.2-2' }}</td>
                  <td class="text-right">{{ i.subtotal | number: '1.2-2' }}</td>
                </tr>
              }
            </tbody>
          </table>

          <div class="mt-4 flex justify-between gap-6">
            <div class="flex-1 text-sm">
              <p><b>SON:</b> {{ words() }}</p>
              @if (o.notes) { <p class="mt-2"><b>Observaciones:</b> {{ o.notes }}</p> }
              @if (receipts().length) {
                <p class="mt-2"><b>Pagos:</b>
                  @for (r of receipts(); track r.id; let last = $last) {
                    {{ methodLabel(r.method) }} {{ r.amount | currency: 'PEN' : 'S/' }}@if (r.reference) { (op. {{ r.reference }}) }@if (!last) {, }
                  }
                </p>
              }
            </div>
            <dl class="w-64 text-sm">
              @if (o.discount > 0) { <div class="flex justify-between"><dt>Descuento</dt><dd>{{ o.discount | number: '1.2-2' }}</dd></div> }
              <div class="flex justify-between"><dt>Op. gravada</dt><dd>{{ o.taxable - (o.exempt ?? 0) - (o.unaffected ?? 0) | number: '1.2-2' }}</dd></div>
              @if (o.exempt) { <div class="flex justify-between"><dt>Op. exonerada</dt><dd>{{ o.exempt | number: '1.2-2' }}</dd></div> }
              @if (o.unaffected) { <div class="flex justify-between"><dt>Op. inafecta</dt><dd>{{ o.unaffected | number: '1.2-2' }}</dd></div> }
              <div class="flex justify-between"><dt>IGV 18 %</dt><dd>{{ o.igv | number: '1.2-2' }}</dd></div>
              <div class="mt-1 flex justify-between border-t-2 border-slate-800 pt-1 text-lg font-bold"><dt>TOTAL</dt><dd>S/ {{ o.total | number: '1.2-2' }}</dd></div>
              @if (o.balance > 0 && o.status !== 'CANCELADO') {
                <div class="flex justify-between text-amber-700"><dt>Saldo pendiente</dt><dd>{{ o.balance | number: '1.2-2' }}</dd></div>
              }
            </dl>
          </div>

          <footer class="mt-8 border-t border-slate-200 pt-3 text-center text-xs text-slate-500">
            @if (o.documentType === 'NOTA_VENTA') { Documento interno, no válido como comprobante de pago. Canjéelo por boleta o factura. }
            ¡Gracias por su compra!
          </footer>
        } @else {
          <!-- ======= Ticket 80 mm ======= -->
          <div class="text-center">
            <div class="text-base font-extrabold">{{ store()?.legalName || store()?.name }}</div>
            @if (store()?.ruc) { <div>RUC {{ store()?.ruc }}</div> }
            @if (store()?.address) { <div>{{ store()?.address }}</div> }
            <div>{{ store()?.phone }}</div>
            <div class="mt-2 border-y border-dashed border-slate-500 py-1 font-bold uppercase">{{ docLabel(o) }}<br />{{ o.documentCode }}</div>
          </div>
          <div class="mt-2">
            <div>Fecha: {{ o.issueDate | date: 'dd/MM/yyyy' }} {{ o.createdAt | date: 'HH:mm' }}</div>
            <div>Cliente: {{ o.customerName }}</div>
            <div>{{ o.customerDocument.length === 11 ? 'RUC' : 'DNI' }}: {{ o.customerDocument }}</div>
            <div>Condición: {{ o.paymentCondition === 'CREDITO' ? 'Crédito' : 'Contado' }}</div>
          </div>
          <div class="my-2 border-t border-dashed border-slate-500"></div>
          @for (i of o.items; track i.baleId) {
            <div>{{ i.baleCode }} {{ i.baleName }}</div>
            @if (i.lots?.length) { <div class="text-[10px]">Lote: {{ lotsText(i) }}</div> }
            <div class="flex justify-between"><span>{{ i.quantity }} x {{ i.unitPrice | number: '1.2-2' }}</span><span>{{ i.subtotal | number: '1.2-2' }}</span></div>
          }
          <div class="my-2 border-t border-dashed border-slate-500"></div>
          @if (o.discount > 0) { <div class="flex justify-between"><span>Descuento</span><span>{{ o.discount | number: '1.2-2' }}</span></div> }
          <div class="flex justify-between"><span>Op. gravada</span><span>{{ o.taxable - (o.exempt ?? 0) - (o.unaffected ?? 0) | number: '1.2-2' }}</span></div>
          @if (o.exempt) { <div class="flex justify-between"><span>Op. exonerada</span><span>{{ o.exempt | number: '1.2-2' }}</span></div> }
          @if (o.unaffected) { <div class="flex justify-between"><span>Op. inafecta</span><span>{{ o.unaffected | number: '1.2-2' }}</span></div> }
          <div class="flex justify-between"><span>IGV 18 %</span><span>{{ o.igv | number: '1.2-2' }}</span></div>
          <div class="flex justify-between text-base font-bold"><span>TOTAL S/</span><span>{{ o.total | number: '1.2-2' }}</span></div>
          <div class="mt-1">SON: {{ words() }}</div>
          @for (r of receipts(); track r.id) {
            <div class="flex justify-between"><span>{{ methodLabel(r.method) }}</span><span>{{ r.amount | number: '1.2-2' }}</span></div>
          }
          @if (o.balance > 0 && o.status !== 'CANCELADO') {
            <div class="flex justify-between font-semibold"><span>Saldo</span><span>{{ o.balance | number: '1.2-2' }}</span></div>
          }
          <div class="mt-3 text-center">¡Gracias por su compra!</div>
        }
      </div>
    }
  `,
  styles: `
    .ticket { width: 80mm; padding: 4mm; font-family: ui-monospace, monospace; font-size: 11px; line-height: 1.35; }
  `,
})
export class SalePrintPage implements OnInit {
  private api = inject(ApiService);

  /** Parámetros de la ruta (withComponentInputBinding). */
  readonly id = input.required<string>();
  readonly nuevo = input<string>();

  readonly order = signal<Order | null>(null);
  readonly receipts = signal<Receipt[]>([]);
  readonly store = signal<StoreInfo | null>(null);
  /** Teléfono y correo de la empresa, solo los que estén llenos. */
  readonly contact = computed(() => [this.store()?.phone, this.store()?.email].filter((x) => !!x).join(' · '));
  readonly error = signal<string | null>(null);
  readonly format = signal<'A4' | 'TICKET'>((localStorage.getItem('printFormat') as 'A4' | 'TICKET') ?? 'A4');
  readonly words = computed(() => amountInWords(this.order()?.total ?? 0));

  ngOnInit() {
    const id = Number(this.id());
    this.api.order(id).subscribe({ next: (o) => this.order.set(o), error: (e) => this.error.set(errorMessage(e)) });
    this.api.receiptsOf(id).subscribe((r) => this.receipts.set(r.filter((x) => x.active)));
    this.api.storeInfo().subscribe((s) => this.store.set(s));
  }

  docLabel(o: Order) {
    return o.documentType ? SALE_DOCUMENT_LABELS[o.documentType] : 'Pedido';
  }

  methodLabel(m: string) {
    return m.replace('_', ' / ');
  }

  print() {
    localStorage.setItem('printFormat', this.format());
    window.print();
  }

  /** "L-000001 ×2 (vence 30/06/27) · L-000002 ×1" */
  lotsText(i: { lots?: { code: string; quantity: number; expiresAt: string | null; returned: boolean }[] }) {
    return (i.lots ?? []).filter((l) => !l.returned).map((l) =>
      `${l.code === 'SIN-LOTE' ? 'sin lote' : l.code} ×${l.quantity}${l.expiresAt ? ' (vence ' + l.expiresAt.split('-').reverse().join('/') + ')' : ''}`).join(' · ');
  }
}
