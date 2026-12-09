import { CurrencyPipe, DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, localIso, todayIso } from '../../../core/dates';
import { LotProfitRow, LotStockRow, ProductProfitRow, ProfitReport, Valuation, ValuationRow } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Tab = 'PROFIT_PRODUCT' | 'PROFIT_LOT' | 'STOCK_PRODUCT' | 'STOCK_LOT';
type Outcome = '' | 'GAIN' | 'LOSS' | 'NOCOST';
type StockF = '' | 'IN' | 'LOW' | 'OUT' | 'NOTOPEN';

const OUTCOME_LABEL: Record<Exclude<Outcome, ''>, string> = { GAIN: 'Con ganancia', LOSS: 'Con pérdida', NOCOST: 'Ventas sin costo' };
const STOCK_LABEL: Record<Exclude<StockF, ''>, string> = { IN: 'Con stock', LOW: 'Stock bajo (1–2)', OUT: 'Sin stock', NOTOPEN: 'Sin saldo inicial' };


/** Utilidad (cuánto se gana) e inventario, por producto y por lote. */
@Component({
  selector: 'app-inventory-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe, NgTemplateOutlet, FormsModule, RouterLink, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Utilidad e inventario</h1>
        <p class="mt-1 text-sm text-stone-500">Cuánto ganas por producto y por lote, y cuánto stock te queda y cuánto vale.</p>
      </div>
      <button class="btn-ghost" (click)="exportCsv()" appTooltip="Descargar lo filtrado de la pestaña actual en CSV (Excel)" [disabled]="!list().total()">
        <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
      </button>
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <div class="tabs mb-4" role="tablist">
      @for (t of tabs; track t.id) {
        <button role="tab" [class.tab-on]="tab() === t.id" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)">
          <app-admin-icon [name]="t.icon" cls="h-4 w-4" /> {{ t.label }}
        </button>
      }
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="kpiLoading()" />

    @if (isProfit() && (profit()?.salesWithoutCost ?? 0) > 0) {
      <p class="mb-4 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <app-admin-icon name="warning" cls="h-4 w-4 shrink-0" />
        {{ profit()!.salesWithoutCost | currency: 'PEN' : 'S/ ' }} en ventas no tienen costo (el producto no tenía saldo inicial en el kardex) y no entran en la utilidad.
      </p>
    }

    <!-- Filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box [placeholder]="isLot() ? 'Producto, lote, compra o proveedor' : 'Código, nombre o categoría del producto'" [value]="q()" (valueChange)="onSearch($event)" />
        @if (!isLot()) {
          <select class="input w-auto max-w-56" [ngModel]="category()" (ngModelChange)="setF(category, $event)" aria-label="Categoría">
            <option value="">Todas las categorías</option>
            @for (c of categories(); track c) { <option [value]="c">{{ c }}</option> }
          </select>
        }
        @if (isProfit()) {
          <select class="input w-auto" [ngModel]="outcome()" (ngModelChange)="setF(outcome, $event)" aria-label="Resultado">
            <option value="">Todo resultado</option>
            <option value="GAIN">Con ganancia</option>
            <option value="LOSS">Con pérdida</option>
            <option value="NOCOST">Ventas sin costo</option>
          </select>
          <div class="seg">
            @for (r of ranges; track r.id) { <button type="button" [class.seg-on]="range() === r.id" (click)="setRange(r.id)">{{ r.label }}</button> }
          </div>
          <input class="input w-40" type="date" [ngModel]="from()" (ngModelChange)="from.set($event); range.set(''); loadProfit()" aria-label="Desde" />
          <input class="input w-40" type="date" [ngModel]="to()" (ngModelChange)="to.set($event); range.set(''); loadProfit()" aria-label="Hasta" />
        } @else if (tab() === 'STOCK_PRODUCT') {
          <select class="input w-auto" [ngModel]="stockF()" (ngModelChange)="setF(stockF, $event)" aria-label="Stock">
            <option value="">Todo el stock</option>
            <option value="IN">Con stock</option>
            <option value="LOW">Stock bajo (1–2)</option>
            <option value="OUT">Sin stock</option>
            <option value="NOTOPEN">Sin saldo inicial</option>
          </select>
          <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setF(active, $event)" aria-label="Estado">
            <option value="">Activos e inactivos</option>
            <option value="true">Solo activos</option>
            <option value="false">Solo inactivos</option>
          </select>
        } @else {
          <select class="input w-auto" [ngModel]="lotStatus()" (ngModelChange)="setF(lotStatus, $event)" aria-label="Estado del lote">
            @for (s of lotStatuses; track s.id) { <option [value]="s.id">{{ s.label }}</option> }
          </select>
        }
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="inv-sort">Ordenar</label>
          <select id="inv-sort" class="input w-auto" [ngModel]="list().sortKey()" (ngModelChange)="list().setSortKey($event)">
            @for (o of sortOptions(); track o.key) { <option [value]="o.key">{{ o.label }}</option> }
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    <div class="card relative overflow-hidden">
      @if (loading()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        @switch (tab()) {
          @case ('PROFIT_PRODUCT') {
            <table class="table" [class.opacity-60]="loading() && profit()">
              <thead><tr>
                <th><button class="th-sort" (click)="pp.toggleSort('name')">Producto <app-admin-icon [name]="pp.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pp.toggleSort('quantity', 'desc')">Vendidos <app-admin-icon [name]="pp.sortIcon('quantity')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pp.toggleSort('sales', 'desc')">Ventas sin IGV <app-admin-icon [name]="pp.sortIcon('sales')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Costo</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pp.toggleSort('profit', 'desc')">Utilidad <app-admin-icon [name]="pp.sortIcon('profit')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pp.toggleSort('margin', 'desc')">Margen <app-admin-icon [name]="pp.sortIcon('margin')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Utilidad / unidad</th><th class="text-right">Acciones</th></tr></thead>
              <tbody>
                @for (r of pp.rows(); track r.baleId; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20">
                    <td><span class="font-mono text-xs text-stone-500">{{ r.code }}</span> <span class="font-medium text-stone-900">{{ r.name }}</span>
                      @if (r.lotControl) { <span class="tag tag-violet ml-1">lotes</span> }
                      <span class="block text-xs text-stone-500">{{ r.categoryName }} · {{ r.orders }} venta(s)</span></td>
                    <td class="text-right tabular-nums">{{ r.quantity }}</td>
                    <td class="text-right tabular-nums">{{ r.sales | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="text-right tabular-nums text-stone-600">{{ r.cost | currency: 'PEN' : 'S/ ' }}
                      @if (r.salesWithoutCost > 0) { <span class="block text-[11px] text-amber-700">{{ r.salesWithoutCost | currency: 'PEN' : 'S/ ' }} sin costo</span> }</td>
                    <td class="text-right font-semibold tabular-nums" [class.text-emerald-700]="r.profit >= 0" [class.text-red-700]="r.profit < 0">{{ r.profit | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="text-right tabular-nums">
                      <span class="bar"><span [style.width.%]="clamp(r.marginPercent)" [class.bar-neg]="r.marginPercent < 0"></span></span>
                      {{ r.marginPercent | number: '1.1-1' }} %
                    </td>
                    <td class="text-right tabular-nums text-stone-600">{{ r.quantity ? (r.profit / r.quantity | currency: 'PEN' : 'S/ ') : '—' }}</td>
                    <td><div class="flex justify-end"><a class="icon-btn" [routerLink]="['/admin/kardex']" [queryParams]="{ bale: r.baleId }" appTooltip="Ver kardex"><app-admin-icon name="list" cls="h-4 w-4" /></a></div></td>
                  </tr>
                } @empty { <tr><td colspan="8"><ng-container [ngTemplateOutlet]="empty" /></td></tr> }
              </tbody>
            </table>
          }
          @case ('PROFIT_LOT') {
            <table class="table" [class.opacity-60]="loading() && profit()">
              <thead><tr>
                <th><button class="th-sort" (click)="pl.toggleSort('lot')">Lote <app-admin-icon [name]="pl.sortIcon('lot')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="pl.toggleSort('name')">Producto <app-admin-icon [name]="pl.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                <th>Compra / proveedor</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pl.toggleSort('quantity', 'desc')">Vendidos <app-admin-icon [name]="pl.sortIcon('quantity')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Costo unit.</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pl.toggleSort('sales', 'desc')">Ventas sin IGV <app-admin-icon [name]="pl.sortIcon('sales')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Costo</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pl.toggleSort('profit', 'desc')">Utilidad <app-admin-icon [name]="pl.sortIcon('profit')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="pl.toggleSort('margin', 'desc')">Margen <app-admin-icon [name]="pl.sortIcon('margin')" cls="h-3.5 w-3.5" /></button></th></tr></thead>
              <tbody>
                @for (r of pl.rows(); track r.lotId; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20">
                    <td><span class="font-mono text-xs font-bold text-violet-700">{{ r.lotCode === 'SIN-LOTE' ? 'Sin lote' : r.lotCode }}</span>
                      @if (r.expiresAt) { <span class="block text-[11px] text-stone-500">vence {{ r.expiresAt | date: 'dd/MM/yy' }}</span> }</td>
                    <td><span class="font-mono text-xs text-stone-500">{{ r.baleCode }}</span> {{ r.baleName }}</td>
                    <td class="text-xs text-stone-600"><span class="font-mono">{{ r.purchaseCode ?? '—' }}</span><span class="block">{{ r.supplierName }}</span></td>
                    <td class="text-right tabular-nums">{{ r.quantity }}</td>
                    <td class="text-right tabular-nums text-stone-600">
                      @if (r.unitCost !== null) { {{ r.unitCost | currency: 'PEN' : 'S/ ' }} @if (r.costFromKardex) { <span class="block text-[10.5px] text-stone-400" appTooltip="Sin costo de compra propio: se usó el del kardex">kardex</span> } }
                      @else { <span class="text-amber-700">sin costo</span> }
                    </td>
                    <td class="text-right tabular-nums">{{ r.sales | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="text-right tabular-nums text-stone-600">{{ r.cost === null ? '—' : (r.cost | currency: 'PEN' : 'S/ ') }}</td>
                    <td class="text-right font-semibold tabular-nums" [class.text-emerald-700]="(r.profit ?? 0) >= 0" [class.text-red-700]="(r.profit ?? 0) < 0">{{ r.profit === null ? '—' : (r.profit | currency: 'PEN' : 'S/ ') }}</td>
                    <td class="text-right tabular-nums">{{ r.marginPercent === null ? '—' : (r.marginPercent | number: '1.1-1') + ' %' }}</td>
                  </tr>
                } @empty { <tr><td colspan="9"><ng-container [ngTemplateOutlet]="empty" /></td></tr> }
              </tbody>
            </table>
          }
          @case ('STOCK_PRODUCT') {
            <table class="table" [class.opacity-60]="loading() && valuation()">
              <thead><tr>
                <th><button class="th-sort" (click)="sp.toggleSort('name')">Producto <app-admin-icon [name]="sp.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sp.toggleSort('stock', 'desc')">Stock <app-admin-icon [name]="sp.sortIcon('stock')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Reservado</th><th class="text-right">Disponible</th>
                <th class="text-right">Costo unit.</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sp.toggleSort('value', 'desc')">Valor al costo <app-admin-icon [name]="sp.sortIcon('value')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sp.toggleSort('price', 'desc')">Precio venta <app-admin-icon [name]="sp.sortIcon('price')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sp.toggleSort('margin', 'desc')">Margen <app-admin-icon [name]="sp.sortIcon('margin')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Acciones</th></tr></thead>
              <tbody>
                @for (r of sp.rows(); track r.baleId; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20" [class.row-off]="!r.active">
                    <td><span class="font-mono text-xs text-stone-500">{{ r.code }}</span> <span class="font-medium" [class.text-stone-900]="r.active">{{ r.name }}</span>
                      <span class="block text-xs text-stone-500">{{ r.categoryName }}@if (!r.opened) { · <span class="text-amber-700">sin saldo inicial</span> }@if (!r.active) { · inactivo }</span></td>
                    <td class="text-right font-semibold tabular-nums" [class.text-red-700]="r.physicalQty <= 2">{{ r.physicalQty }}</td>
                    <td class="text-right tabular-nums text-stone-500">{{ r.reservedQty || '' }}</td>
                    <td class="text-right tabular-nums">{{ r.availableQty }}</td>
                    <td class="text-right tabular-nums text-stone-600">{{ r.unitCost === null || r.unitCost === undefined ? '—' : (r.unitCost | currency: 'PEN' : 'S/ ') }}</td>
                    <td class="text-right font-semibold tabular-nums">{{ r.totalCost === null || r.totalCost === undefined ? '—' : (r.totalCost | currency: 'PEN' : 'S/ ') }}</td>
                    <td class="text-right tabular-nums">{{ r.salePrice | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="text-right tabular-nums">{{ r.potentialMargin === null || r.potentialMargin === undefined ? '—' : (r.potentialMargin | number: '1.1-1') + ' %' }}</td>
                    <td><div class="flex justify-end"><a class="icon-btn" [routerLink]="['/admin/kardex']" [queryParams]="{ bale: r.baleId }" [appTooltip]="r.opened ? 'Ver kardex' : 'Abrir kardex (saldo inicial)'"><app-admin-icon name="list" cls="h-4 w-4" /></a></div></td>
                  </tr>
                } @empty { <tr><td colspan="9"><ng-container [ngTemplateOutlet]="empty" /></td></tr> }
              </tbody>
            </table>
          }
          @case ('STOCK_LOT') {
            <table class="table" [class.opacity-60]="loading() && lotsLoaded()">
              <thead><tr>
                <th><button class="th-sort" (click)="sl.toggleSort('lot')">Lote <app-admin-icon [name]="sl.sortIcon('lot')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="sl.toggleSort('name')">Producto <app-admin-icon [name]="sl.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                <th>Compra / proveedor</th>
                <th><button class="th-sort" (click)="sl.toggleSort('expires')">Vencimiento <app-admin-icon [name]="sl.sortIcon('expires')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Ingresó</th><th class="text-right">Vendido</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sl.toggleSort('stock', 'desc')">Queda <app-admin-icon [name]="sl.sortIcon('stock')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Costo unit.</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="sl.toggleSort('value', 'desc')">Valor <app-admin-icon [name]="sl.sortIcon('value')" cls="h-3.5 w-3.5" /></button></th></tr></thead>
              <tbody>
                @for (r of sl.rows(); track r.lotId; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20">
                    <td><span class="font-mono text-xs font-bold text-violet-700">{{ r.lotCode === 'SIN-LOTE' ? 'Sin lote' : r.lotCode }}</span>
                      <span class="block text-[11px] text-stone-500">{{ r.lotCode === 'SIN-LOTE' ? 'stock anterior a los lotes' : 'ingresó ' + (r.receivedDate | date: 'dd/MM/yy') }}</span></td>
                    <td><span class="font-mono text-xs text-stone-500">{{ r.baleCode }}</span> {{ r.baleName }}</td>
                    <td class="text-xs text-stone-600"><span class="font-mono">{{ r.purchaseCode ?? '—' }}</span><span class="block">{{ r.supplierName }}</span></td>
                    <td>
                      <span class="tag" [class]="statusTag[r.status]">{{ statusName[r.status] }}</span>
                      @if (r.expiresAt) { <span class="block text-[11px] text-stone-500">{{ r.expiresAt | date: 'dd/MM/yyyy' }}{{ r.daysToExpire !== null ? ' · ' + daysLabel(r.daysToExpire) : '' }}</span> }
                    </td>
                    <td class="text-right tabular-nums text-stone-500">{{ r.lotCode === 'SIN-LOTE' ? '' : r.initialQty }}</td>
                    <td class="text-right tabular-nums">{{ r.sold }}</td>
                    <td class="text-right font-semibold tabular-nums">{{ r.stock }}</td>
                    <td class="text-right tabular-nums text-stone-600">
                      @if (r.unitCost !== null) { {{ r.unitCost | currency: 'PEN' : 'S/ ' }} @if (r.costFromKardex) { <span class="block text-[10.5px] text-stone-400">kardex</span> } } @else { — }
                    </td>
                    <td class="text-right font-semibold tabular-nums">{{ r.value === null ? '—' : (r.value | currency: 'PEN' : 'S/ ') }}</td>
                  </tr>
                } @empty { <tr><td colspan="9"><ng-container [ngTemplateOutlet]="empty" /></td></tr> }
              </tbody>
            </table>
          }
        }
      </div>
      <app-pager [page]="list().page()" [size]="list().size()" [total]="list().total()" [noun]="noun()" (pageChange)="list().go($event)" (sizeChange)="list().setSize($event)" />
    </div>
    <p class="mt-3 text-xs text-stone-500">
      @if (isProfit()) { Utilidad = ventas sin IGV − costo. Por producto el costo es el del kardex (promedio ponderado); por lote, lo que costó ese lote en su compra. }
      @else if (tab() === 'STOCK_LOT') { Stock de todas las tiendas. El valor usa el costo de compra de cada lote. }
      @else { Valor al costo según el kardex (promedio ponderado). }
    </p>

    <ng-template #empty>
      <div class="flex flex-col items-center gap-2 py-12 text-center" animate.enter="anim-fade-in">
        @if (loading()) {
          <span class="h-6 w-6 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span>
          <p class="text-sm text-stone-500">Cargando…</p>
        } @else {
          <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon [name]="isProfit() ? 'chart' : 'cube'" cls="h-6 w-6" /></span>
          <p class="font-semibold text-stone-800">{{ chips().length ? 'Nada coincide con los filtros' : emptyText() }}</p>
          @if (chips().length) { <p class="text-sm text-stone-500">Prueba quitando algún filtro.</p> <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
        }
      </div>
    </ng-template>

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .tabs { display: flex; gap: 0.25rem; border-bottom: 1px solid #e7e5e4; overflow-x: auto; }
    .tabs button {
      display: inline-flex; align-items: center; gap: 0.4rem; white-space: nowrap; margin-bottom: -1px; padding: 0.6rem 0.9rem;
      border-bottom: 2px solid transparent; font-size: 13.5px; font-weight: 500; color: #78716c;
    }
    .tabs button:hover { color: #1c1917; }
    .tabs .tab-on { border-color: #1c1917; color: #0c0a09; font-weight: 700; }
    .bar { display: inline-block; vertical-align: middle; margin-right: 0.4rem; height: 6px; width: 3.5rem; border-radius: 999px; background: #f5f5f4; overflow: hidden; }
    .bar span { display: block; height: 100%; background: #10b981; }
    .bar .bar-neg { background: #ef4444; }
  `,
})
export class InventoryPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();

  protected readonly tabs: { id: Tab; label: string; icon: string }[] = [
    { id: 'PROFIT_PRODUCT', label: 'Utilidad por producto', icon: 'chart' },
    { id: 'PROFIT_LOT', label: 'Utilidad por lote', icon: 'layers' },
    { id: 'STOCK_PRODUCT', label: 'Inventario por producto', icon: 'cube' },
    { id: 'STOCK_LOT', label: 'Inventario por lote', icon: 'layers' },
  ];
  protected readonly ranges = [
    { id: 'TODAY', label: 'Hoy' }, { id: 'MONTH', label: 'Este mes' }, { id: 'LAST', label: 'Mes pasado' }, { id: 'YEAR', label: 'Este año' },
  ];
  protected readonly lotStatuses = [
    { id: '', label: 'Todos los estados' }, { id: 'RISK', label: 'Vencidos / por vencer' }, { id: 'VIGENTE', label: 'Vigentes' },
    { id: 'POR_VENCER', label: 'Por vencer' }, { id: 'VENCIDO', label: 'Vencidos' },
  ];
  protected readonly statusName: Record<LotStockRow['status'], string> = { VIGENTE: 'Vigente', POR_VENCER: 'Por vencer', VENCIDO: 'Vencido', AGOTADO: 'Agotado' };
  protected readonly statusTag: Record<LotStockRow['status'], string> = { VIGENTE: 'tag-green', POR_VENCER: 'tag-amber', VENCIDO: 'tag-red', AGOTADO: 'tag-stone' };

  protected readonly tab = signal<Tab>('PROFIT_PRODUCT');
  protected readonly q = signal('');
  protected readonly range = signal('MONTH');
  protected readonly from = signal(firstOfMonthIso());
  protected readonly to = signal(todayIso());
  protected readonly lotStatus = signal('');
  protected readonly category = signal('');
  protected readonly outcome = signal<Outcome>('');
  protected readonly stockF = signal<StockF>('');
  protected readonly active = signal<'' | 'true' | 'false'>('');
  protected readonly profit = signal<ProfitReport | null>(null);
  protected readonly valuation = signal<Valuation | null>(null);
  protected readonly lots = signal<LotStockRow[]>([]);
  protected readonly lotsLoaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  private pendingLoads = 0;

  protected readonly isProfit = computed(() => this.tab().startsWith('PROFIT'));
  protected readonly isLot = computed(() => this.tab().endsWith('LOT'));

  private readonly byProduct = computed(() => this.profit()?.byProduct ?? []);
  private readonly byLot = computed(() => this.profit()?.byLot ?? []);
  private readonly stockRows = computed(() => this.valuation()?.rows ?? []);

  private outcomeOk(profit: number | null, noCost: boolean) {
    const o = this.outcome();
    return !o || (o === 'GAIN' ? (profit ?? 0) > 0 : o === 'LOSS' ? (profit ?? 0) < 0 : noCost);
  }

  /** Utilidad por producto. */
  protected readonly pp = new ClientList<ProductProfitRow, 'name' | 'quantity' | 'sales' | 'profit' | 'margin'>({
    items: this.byProduct,
    text: (r) => [r.code, r.name, r.categoryName],
    filter: (r) => (!this.category() || r.categoryName === this.category()) && this.outcomeOk(r.profit, r.salesWithoutCost > 0),
    sorters: { name: (r) => r.name, quantity: (r) => r.quantity, sales: (r) => r.sales, profit: (r) => r.profit, margin: (r) => r.marginPercent },
    sort: 'profit',
    dir: 'desc',
  });

  /** Utilidad por lote. */
  protected readonly pl = new ClientList<LotProfitRow, 'lot' | 'name' | 'quantity' | 'sales' | 'profit' | 'margin'>({
    items: this.byLot,
    text: (r) => [r.lotCode, r.baleCode, r.baleName, r.supplierName, r.purchaseCode],
    filter: (r) => this.outcomeOk(r.profit, r.unitCost === null),
    sorters: { lot: (r) => r.lotCode, name: (r) => r.baleName, quantity: (r) => r.quantity, sales: (r) => r.sales, profit: (r) => r.profit, margin: (r) => r.marginPercent },
    sort: 'profit',
    dir: 'desc',
  });

  /** Inventario por producto. */
  protected readonly sp = new ClientList<ValuationRow, 'name' | 'stock' | 'value' | 'price' | 'margin'>({
    items: this.stockRows,
    text: (r) => [r.code, r.name, r.categoryName],
    filter: (r) => {
      if (this.category() && r.categoryName !== this.category()) return false;
      if (this.active() && String(r.active) !== this.active()) return false;
      const s = this.stockF();
      return !s || (s === 'IN' ? r.physicalQty > 0 : s === 'LOW' ? r.physicalQty >= 1 && r.physicalQty <= 2 : s === 'OUT' ? r.physicalQty <= 0 : !r.opened);
    },
    sorters: { name: (r) => r.name, stock: (r) => r.physicalQty, value: (r) => r.totalCost ?? null, price: (r) => r.salePrice, margin: (r) => r.potentialMargin ?? null },
    sort: 'name',
  });

  /** Inventario por lote. */
  protected readonly sl = new ClientList<LotStockRow, 'lot' | 'name' | 'expires' | 'stock' | 'value'>({
    items: this.lots,
    text: (r) => [r.lotCode, r.baleCode, r.baleName, r.supplierName, r.purchaseCode],
    filter: (r) => {
      const st = this.lotStatus();
      return !st || (st === 'RISK' ? r.status === 'VENCIDO' || r.status === 'POR_VENCER' : r.status === st);
    },
    sorters: { lot: (r) => r.lotCode, name: (r) => r.baleName, expires: (r) => r.expiresAt, stock: (r) => r.stock, value: (r) => r.value },
    sort: 'expires',
  });

  protected readonly list = computed<ClientList<any, string>>(() =>
    ({ PROFIT_PRODUCT: this.pp, PROFIT_LOT: this.pl, STOCK_PRODUCT: this.sp, STOCK_LOT: this.sl })[this.tab()] as ClientList<any, string>);

  protected readonly noun = computed(() => (this.isLot() ? 'lote(s)' : 'producto(s)'));

  protected readonly sortOptions = computed(() => {
    switch (this.tab()) {
      case 'PROFIT_PRODUCT':
      case 'PROFIT_LOT':
        return [
          { key: 'profit:desc', label: 'Más utilidad' }, { key: 'profit:asc', label: 'Menos utilidad' }, { key: 'sales:desc', label: 'Más ventas' },
          { key: 'quantity:desc', label: 'Más vendidos' }, { key: 'margin:desc', label: 'Mayor margen' }, { key: 'name:asc', label: 'Producto (A–Z)' },
        ];
      case 'STOCK_PRODUCT':
        return [
          { key: 'name:asc', label: 'Producto (A–Z)' }, { key: 'stock:desc', label: 'Más stock' }, { key: 'stock:asc', label: 'Menos stock' },
          { key: 'value:desc', label: 'Mayor valor' }, { key: 'margin:desc', label: 'Mayor margen' },
        ];
      default:
        return [
          { key: 'expires:asc', label: 'Vence antes' }, { key: 'stock:desc', label: 'Más stock' }, { key: 'value:desc', label: 'Mayor valor' },
          { key: 'lot:asc', label: 'Código de lote' }, { key: 'name:asc', label: 'Producto (A–Z)' },
        ];
    }
  });

  /** Categorías que aparecen en los productos (para el filtro). */
  protected readonly categories = computed(() => {
    const src = this.isProfit() ? this.byProduct().map((r) => r.categoryName) : this.stockRows().map((r) => r.categoryName);
    return [...new Set(src.filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'es'));
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    if (this.q().trim()) out.push({ key: 'q', label: `«${this.q().trim()}»` });
    if (!this.isLot() && this.category()) out.push({ key: 'category', label: this.category() });
    if (this.isProfit() && this.outcome()) out.push({ key: 'outcome', label: OUTCOME_LABEL[this.outcome() as Exclude<Outcome, ''>] });
    if (this.tab() === 'STOCK_PRODUCT') {
      if (this.stockF()) out.push({ key: 'stock', label: STOCK_LABEL[this.stockF() as Exclude<StockF, ''>] });
      if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Solo activos' : 'Solo inactivos' });
    }
    if (this.tab() === 'STOCK_LOT' && this.lotStatus()) out.push({ key: 'lotStatus', label: this.lotStatuses.find((s) => s.id === this.lotStatus())?.label ?? '' });
    return out;
  });

  protected readonly kpiLoading = computed(() =>
    this.isProfit() ? !this.profit() : this.tab() === 'STOCK_PRODUCT' ? !this.valuation() : !this.lotsLoaded());

  protected readonly kpis = computed<Kpi[]>(() => {
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    if (this.isProfit()) {
      const p = this.profit();
      const o = this.outcome();
      return [
        { key: 'sales', label: 'Ventas sin IGV', icon: 'cart', value: money.format(p?.sales ?? 0), sub: `${p?.orders ?? 0} venta(s) en el periodo` },
        { key: 'cost', label: 'Costo de lo vendido', icon: 'receipt', value: money.format(p?.cost ?? 0), color: 'text-rose-700',
          sub: (p?.salesWithoutCost ?? 0) > 0 ? `${money.format(p!.salesWithoutCost)} sin costo` : 'Según el kardex',
          tip: 'Filtrar ventas sin costo', on: o === 'NOCOST', apply: () => this.setF(this.outcome, o === 'NOCOST' ? '' : 'NOCOST') },
        { key: 'profit', label: 'Utilidad', icon: 'cash', value: money.format(p?.profit ?? 0), color: (p?.profit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700',
          sub: 'Ventas − costo', tip: 'Filtrar lo que dejó ganancia', on: o === 'GAIN', apply: () => this.setF(this.outcome, o === 'GAIN' ? '' : 'GAIN') },
        { key: 'margin', label: 'Margen', icon: 'chart', value: `${(p?.marginPercent ?? 0).toLocaleString('es-PE', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} %`,
          sub: `${this.byProduct().filter((r) => r.profit < 0).length} producto(s) con pérdida`, tip: 'Filtrar lo que dejó pérdida', on: o === 'LOSS',
          apply: () => this.setF(this.outcome, o === 'LOSS' ? '' : 'LOSS') },
      ];
    }
    if (this.tab() === 'STOCK_PRODUCT') {
      const v = this.valuation();
      const rows = this.stockRows();
      const s = this.stockF();
      return [
        { key: 'units', label: 'Unidades en stock', icon: 'cube', value: rows.reduce((t, r) => t + r.physicalQty, 0).toLocaleString('es-PE'),
          sub: `${rows.filter((r) => r.physicalQty > 0).length} producto(s) con stock`, tip: 'Filtrar productos con stock', on: s === 'IN',
          apply: () => this.setF(this.stockF, s === 'IN' ? '' : 'IN') },
        { key: 'cost', label: 'Valor al costo', icon: 'cash', value: money.format(v?.totalCost ?? 0), sub: `${money.format(v?.totalAtSalePrice ?? 0)} a precio de venta` },
        { key: 'gain', label: 'Ganancia si vendes todo', icon: 'chart', value: money.format((v?.totalAtSalePrice ?? 0) - (v?.totalCost ?? 0)), color: 'text-emerald-700',
          sub: 'Precio de venta − costo' },
        { key: 'notopen', label: 'Sin saldo inicial', icon: 'warning', value: rows.filter((r) => !r.opened).length, color: 'text-amber-700',
          sub: 'Sin kardex: no se valorizan', tip: 'Filtrar productos sin saldo inicial', on: s === 'NOTOPEN',
          apply: () => this.setF(this.stockF, s === 'NOTOPEN' ? '' : 'NOTOPEN') },
      ];
    }
    const ls = this.lots();
    const st = this.lotStatus();
    return [
      { key: 'count', label: 'Lotes con stock', icon: 'bookmark', value: ls.length, tip: 'Ver todos', apply: () => this.setF(this.lotStatus, '') },
      { key: 'units', label: 'Unidades en lotes', icon: 'layers', value: ls.reduce((t, r) => t + r.stock, 0).toLocaleString('es-PE') },
      { key: 'value', label: 'Valor al costo', icon: 'cash', value: money.format(ls.reduce((t, r) => t + (r.value ?? 0), 0)) },
      { key: 'risk', label: 'Vencidos o por vencer', icon: 'clock', value: ls.filter((r) => r.status === 'VENCIDO' || r.status === 'POR_VENCER').length,
        color: ls.some((r) => r.status === 'VENCIDO' || r.status === 'POR_VENCER') ? 'text-red-700' : undefined,
        tip: 'Filtrar vencidos o por vencer', on: st === 'RISK', apply: () => this.setF(this.lotStatus, st === 'RISK' ? '' : 'RISK') },
    ];
  });

  protected readonly emptyText = computed(() => {
    switch (this.tab()) {
      case 'PROFIT_PRODUCT': return 'Sin ventas en el periodo';
      case 'PROFIT_LOT': return 'No se vendieron productos con lotes en el periodo';
      case 'STOCK_PRODUCT': return 'Sin productos';
      default: return 'No hay lotes con stock';
    }
  });

  ngOnInit() {
    this.reload();
  }

  protected reload() {
    this.loadProfit();
    this.track(this.api.valuation(), (v) => this.valuation.set(v));
    this.track(this.api.stockByLot(), (l) => { this.lots.set(l); this.lotsLoaded.set(true); });
  }

  /** Cuenta las cargas en curso para la barra de progreso. */
  private track<T>(obs: import('rxjs').Observable<T>, next: (v: T) => void) {
    this.pendingLoads++;
    this.loading.set(true);
    obs.subscribe({
      next: (v) => { next(v); this.done(); },
      error: (e) => { this.error.set(errorMessage(e)); this.done(); },
    });
  }

  private done() {
    this.pendingLoads = Math.max(0, this.pendingLoads - 1);
    if (!this.pendingLoads) this.loading.set(false);
  }

  protected setRange(id: string) {
    const now = new Date();
    this.range.set(id);
    if (id === 'TODAY') { this.from.set(todayIso()); this.to.set(todayIso()); }
    else if (id === 'MONTH') { this.from.set(firstOfMonthIso()); this.to.set(todayIso()); }
    else if (id === 'LAST') {
      this.from.set(localIso(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      this.to.set(localIso(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (id === 'YEAR') { this.from.set(`${now.getFullYear()}-01-01`); this.to.set(todayIso()); }
    this.loadProfit();
  }

  protected loadProfit() {
    if (!this.from() || !this.to()) return;
    this.track(this.api.profitReport({ from: this.from(), to: this.to() }), (p) => this.profit.set(p));
  }

  // ---------------------------------------------------------------- filtros

  protected onSearch(v: string) {
    this.q.set(v);
    [this.pp, this.pl, this.sp, this.sl].forEach((l: ClientList<any, string>) => l.setSearch(v));
  }

  protected setF<T>(sig: ReturnType<typeof signal<T>>, value: T) {
    sig.set(value);
    [this.pp, this.pl, this.sp, this.sl].forEach((l: ClientList<any, string>) => l.reset());
  }

  protected clear(key: string) {
    switch (key) {
      case 'q': this.onSearch(''); break;
      case 'category': this.setF(this.category, ''); break;
      case 'outcome': this.setF(this.outcome, ''); break;
      case 'stock': this.setF(this.stockF, ''); break;
      case 'active': this.setF(this.active, ''); break;
      case 'lotStatus': this.setF(this.lotStatus, ''); break;
    }
  }

  /** Quita los filtros de la pestaña actual (el periodo de utilidad se mantiene). */
  protected clearAll() {
    this.chips().forEach((c) => this.clear(c.key));
  }

  protected clamp(n: number) {
    return Math.max(0, Math.min(100, Math.abs(n)));
  }

  protected daysLabel(d: number) {
    return d < 0 ? `venció hace ${-d} d` : d === 0 ? 'vence hoy' : `faltan ${d} d`;
  }

  /** Descarga lo filtrado de la pestaña actual (todas las páginas). */
  protected exportCsv() {
    const range = `${this.from()}_${this.to()}`;
    let n = 0;
    switch (this.tab()) {
      case 'PROFIT_PRODUCT': {
        const rows = this.pp.filtered();
        n = rows.length;
        downloadCsv(`utilidad-productos_${range}.csv`, ['Código', 'Producto', 'Categoría', 'Vendidos', 'Ventas sin IGV', 'Costo', 'Utilidad', 'Margen %', 'Ventas sin costo'],
          rows.map((r) => [r.code, r.name, r.categoryName, r.quantity, r.sales, r.cost, r.profit, r.marginPercent, r.salesWithoutCost]));
        break;
      }
      case 'PROFIT_LOT': {
        const rows = this.pl.filtered();
        n = rows.length;
        downloadCsv(`utilidad-lotes_${range}.csv`, ['Lote', 'Código', 'Producto', 'Compra', 'Proveedor', 'Vence', 'Vendidos', 'Costo unit.', 'Ventas sin IGV', 'Costo', 'Utilidad', 'Margen %'],
          rows.map((r) => [r.lotCode, r.baleCode, r.baleName, r.purchaseCode, r.supplierName, r.expiresAt, r.quantity, r.unitCost, r.sales, r.cost, r.profit, r.marginPercent]));
        break;
      }
      case 'STOCK_PRODUCT': {
        const rows = this.sp.filtered();
        n = rows.length;
        downloadCsv(`inventario-productos_${todayIso()}.csv`, ['Código', 'Producto', 'Categoría', 'Stock', 'Reservado', 'Disponible', 'Costo unit.', 'Valor al costo', 'Precio venta', 'Margen %'],
          rows.map((r) => [r.code, r.name, r.categoryName, r.physicalQty, r.reservedQty, r.availableQty, r.unitCost, r.totalCost, r.salePrice, r.potentialMargin]));
        break;
      }
      default: {
        const rows = this.sl.filtered();
        n = rows.length;
        downloadCsv(`inventario-lotes_${todayIso()}.csv`, ['Lote', 'Código', 'Producto', 'Compra', 'Proveedor', 'Ingresó el', 'Vence', 'Estado', 'Ingresó', 'Vendido', 'Queda', 'Costo unit.', 'Valor'],
          rows.map((r) => [r.lotCode, r.baleCode, r.baleName, r.purchaseCode, r.supplierName, r.receivedDate, r.expiresAt, this.statusName[r.status], r.initialQty, r.sold, r.stock, r.unitCost, r.value]));
      }
    }
    this.toast.ok(`${n} fila(s) exportadas`);
  }
}
