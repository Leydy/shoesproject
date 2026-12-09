import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, todayIso } from '../../../core/dates';
import { Profit, Valuation } from '../../../core/models';

/** Inventario valorizado y utilidad bruta del periodo. */
@Component({
  selector: 'app-inventory-page',
  imports: [CurrencyPipe, DecimalPipe, FormsModule, RouterLink],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Inventario y utilidad</h1>

    <!-- Utilidad bruta -->
    <section class="mb-8">
      <div class="mb-3 flex flex-wrap items-end gap-2">
        <h2 class="flex-1 text-lg font-bold">Utilidad bruta</h2>
        <input class="input w-40" type="date" [(ngModel)]="from" (change)="loadProfit()" />
        <input class="input w-40" type="date" [(ngModel)]="to" (change)="loadProfit()" />
      </div>
      @if (profit(); as p) {
        <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Ventas ({{ p.orders }} pedidos)</p><p class="text-2xl font-extrabold">{{ p.netSales | currency: 'PEN' : 'S/' }}</p></div>
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Costo de ventas</p><p class="text-2xl font-extrabold text-rose-600">{{ p.costOfSales | currency: 'PEN' : 'S/' }}</p></div>
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Utilidad bruta</p><p class="text-2xl font-extrabold text-emerald-600">{{ p.grossProfit | currency: 'PEN' : 'S/' }}</p></div>
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Margen</p><p class="text-2xl font-extrabold">{{ p.marginPercent | number: '1.0-2' }} %</p></div>
        </div>
        @if (p.salesWithoutCost > 0) {
          <p class="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            ⚠️ {{ p.salesWithoutCost | currency: 'PEN' : 'S/' }} de ventas no tienen costo (los fardos no tenían saldo inicial al venderse)
            y no entran en el margen.
          </p>
        }
        @if (p.byBale.length) {
          <div class="card mt-4 overflow-x-auto">
            <table class="table">
              <thead><tr><th>Fardo</th><th class="text-right">Vendidos</th><th class="text-right">Ventas</th><th class="text-right">Costo</th><th class="text-right">Utilidad</th><th class="text-right">Margen</th></tr></thead>
              <tbody>
                @for (b of p.byBale; track b.baleId) {
                  <tr><td>{{ b.code }} · {{ b.name }}</td><td class="text-right">{{ b.quantity }}</td>
                    <td class="text-right">{{ b.sales | currency: 'PEN' : 'S/' }}</td><td class="text-right">{{ b.cost | currency: 'PEN' : 'S/' }}</td>
                    <td class="text-right font-semibold" [class.text-red-600]="b.profit < 0">{{ b.profit | currency: 'PEN' : 'S/' }}</td>
                    <td class="text-right">{{ b.sales ? (b.profit * 100 / b.sales | number: '1.0-1') + ' %' : '—' }}</td></tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </section>

    <!-- Inventario valorizado -->
    <section>
      <div class="mb-3 flex items-center gap-2">
        <h2 class="flex-1 text-lg font-bold">Inventario valorizado</h2>
        <button class="btn-ghost border border-slate-300" (click)="exportCsv()">⬇ CSV / Excel</button>
      </div>
      @if (valuation(); as v) {
        <div class="mb-4 grid gap-4 sm:grid-cols-3">
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Valor al costo</p><p class="text-2xl font-extrabold">{{ v.totalCost | currency: 'PEN' : 'S/' }}</p></div>
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Valor a precio de venta</p><p class="text-2xl font-extrabold">{{ v.totalAtSalePrice | currency: 'PEN' : 'S/' }}</p></div>
          <div class="card p-4"><p class="text-xs uppercase text-slate-500">Margen potencial</p><p class="text-2xl font-extrabold text-emerald-600">{{ v.totalAtSalePrice - v.totalCost | currency: 'PEN' : 'S/' }}</p></div>
        </div>
        @if (v.pendingOpeningCount) {
          <p class="mb-3 text-sm text-amber-700">⚠️ {{ v.pendingOpeningCount }} fardo(s) sin saldo inicial no se incluyen en los totales.</p>
        }
        <div class="card overflow-x-auto">
          <table class="table">
            <thead><tr><th>Fardo</th><th>Categoría</th><th class="text-right">Físico</th><th class="text-right">Reservado</th><th class="text-right">Disponible</th>
              <th class="text-right">Costo prom.</th><th class="text-right">Valor costo</th><th class="text-right">Precio venta</th><th class="text-right">Margen pot.</th><th></th></tr></thead>
            <tbody>
              @for (r of v.rows; track r.baleId) {
                <tr [class.opacity-60]="!r.active">
                  <td><span class="font-mono text-xs">{{ r.code }}</span> {{ r.name }}</td>
                  <td class="text-xs">{{ r.categoryName }}</td>
                  <td class="text-right">{{ r.physicalQty }}</td>
                  <td class="text-right">{{ r.reservedQty || '' }}</td>
                  <td class="text-right">{{ r.availableQty }}</td>
                  @if (r.opened) {
                    <td class="text-right">{{ r.unitCost | number: '1.2-2' }}</td>
                    <td class="text-right font-semibold">{{ r.totalCost | number: '1.2-2' }}</td>
                  } @else {
                    <td colspan="2" class="text-center text-xs text-amber-700">sin saldo inicial</td>
                  }
                  <td class="text-right">{{ r.salePrice | number: '1.2-2' }}</td>
                  <td class="text-right">{{ r.potentialMargin != null ? (r.potentialMargin | number: '1.2-2') : '' }}</td>
                  <td><a class="btn-ghost text-xs" routerLink="/admin/kardex" [queryParams]="{ bale: r.baleId }">{{ r.opened ? 'Kardex' : 'Abrir' }}</a></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class InventoryPage implements OnInit {
  private api = inject(ApiService);
  readonly valuation = signal<Valuation | null>(null);
  readonly profit = signal<Profit | null>(null);

  from = firstOfMonthIso();
  to = todayIso();

  ngOnInit() {
    this.api.valuation().subscribe((v) => this.valuation.set(v));
    this.loadProfit();
  }

  loadProfit() {
    this.api.profit({ from: this.from, to: this.to }).subscribe((p) => this.profit.set(p));
  }

  exportCsv() {
    const v = this.valuation();
    if (!v) return;
    downloadCsv(
      `inventario-valorizado_${this.to}.csv`,
      ['Código', 'Fardo', 'Categoría', 'Físico', 'Reservado', 'Disponible', 'Costo promedio', 'Valor al costo', 'Precio venta', 'Margen potencial'],
      v.rows.map((r) => [r.code, r.name, r.categoryName, r.physicalQty, r.reservedQty, r.availableQty, r.unitCost, r.totalCost,
        r.salePrice, r.potentialMargin]),
    );
  }
}
