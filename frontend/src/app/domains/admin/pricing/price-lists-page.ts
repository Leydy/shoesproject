import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { concatMap, from, toArray } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { todayIso } from '../../../core/dates';
import { CellPrice, PriceGrid, PriceGridLot, PriceGridRow, PriceList, PriceListRequest, PriceListStatus } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

/** Una fila de la grilla: el producto o uno de sus lotes. */
interface Line {
  key: string;
  kind: 'P' | 'L';
  baleId: number;
  lotId: number | null;
  row: PriceGridRow;
  lot: PriceGridLot | null;
  stock: number;
  original: number | null;
}

type CostBasis = 'LAST' | 'AVG';
type Show = '' | 'SET' | 'UNSET' | 'LOSS' | 'CHANGED' | 'LOTS';
type BulkOp = 'MARKUP' | 'MARGIN' | 'FIXED' | 'ADJUST' | 'BASE' | 'CLEAR';
type Rounding = 'NONE' | 'D10' | 'D1' | 'E90';
type Period = 'MONTH' | 'WEEK' | 'DAYS';
type ListSort = 'code' | 'name' | 'startDate' | 'status' | 'products' | 'lots';
type ContentFilter = '' | 'WITH' | 'EMPTY' | 'OVERLAP';

const key = (baleId: number, lotId: number | null) => `${baleId}:${lotId ?? '-'}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

function addDays(iso: string, days: number) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}
function addMonths(iso: string, months: number) {
  const d = new Date(iso + 'T00:00:00');
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.toISOString().slice(0, 10);
}
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];

@Component({
  selector: 'app-price-lists-page',
  host: { '(document:keydown.escape)': 'onEscape()', '(window:beforeunload)': 'onUnload($event)' },
  imports: [FormsModule, CurrencyPipe, DatePipe, DecimalPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        @if (grid(); as g) {
          <button class="mb-1 inline-flex items-center gap-1 text-xs font-semibold text-stone-500 hover:text-stone-900" (click)="closeGrid()">
            <app-admin-icon name="chevron-left" cls="h-3.5 w-3.5" /> Todas las listas
          </button>
          <h1>{{ g.list.name }} <span class="font-mono text-base font-semibold text-stone-400">{{ g.list.code }}</span></h1>
          <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-500">
            <span class="tag" [class]="statusTag[g.list.status]"><span class="h-1.5 w-1.5 rounded-full" [class]="statusDot[g.list.status]"></span> {{ statusName[g.list.status] }}</span>
            Rige {{ rangeLabel(g.list) }}
            @if (g.list.overlapsWith.length) {
              <span class="text-amber-700" [appTooltip]="'Se cruza en fechas con ' + g.list.overlapsWith.join(', ') + '. En la venta manda la que empezó más tarde.'">
                <app-admin-icon name="warning" cls="inline h-4 w-4" /> se cruza con {{ g.list.overlapsWith.join(', ') }}
              </span>
            }
          </p>
        } @else {
          <h1>Listas de precios</h1>
          <p class="mt-1 text-sm text-stone-500">Precios de venta por temporada o campaña, con fechas de inicio y fin. El costo y la ganancia salen de tus compras.</p>
        }
      </div>
      <div class="flex gap-2">
        @if (grid(); as g) {
          <button class="btn-ghost" (click)="openEdit(g.list)"><app-admin-icon name="pencil" cls="h-4 w-4" /> Fechas y nombre</button>
          <button class="btn-ghost" appTooltip="Descargar la grilla en CSV (Excel)" (click)="exportCsv()"><app-admin-icon name="download" cls="h-4 w-4" /> Exportar</button>
        } @else {
          <button class="btn-ghost" appTooltip="Descargar las listas filtradas en CSV (Excel)" (click)="exportListsCsv()" [disabled]="!list.total()"><app-admin-icon name="download" cls="h-4 w-4" /> Exportar</button>
          <button class="btn-primary" (click)="openCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva lista</button>
        }
      </div>
    </div>

    @if (error(); as e) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4 shrink-0" /> {{ e }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    @if (!grid()) {
      <!-- ======================= LISTAS ======================= -->
      <app-kpi-cards [items]="kpis()" [loading]="loadingLists() && !lists().length" />

      <!-- Barra de filtros -->
      <div class="card mb-4">
        <div class="flex flex-wrap items-center gap-2 p-3">
          <app-search-box placeholder="Buscar por código, nombre o notas" [value]="list.search()" (valueChange)="list.setSearch($event)" />
          <select class="input w-auto" [ngModel]="statusFilter()" (ngModelChange)="setStatus($event)" aria-label="Estado">
            <option value="">Todos los estados</option>
            <option value="VIGENTE">Vigentes hoy</option>
            <option value="PROGRAMADA">Programadas</option>
            <option value="VENCIDA">Vencidas</option>
            <option value="INACTIVA">Inactivas</option>
          </select>
          <select class="input w-auto" [ngModel]="contentFilter()" (ngModelChange)="setContent($event)" aria-label="Precios cargados">
            <option value="">Con y sin precios</option>
            <option value="WITH">Con precios</option>
            <option value="EMPTY">Sin precios</option>
            <option value="OVERLAP">Se cruzan en fechas</option>
          </select>
          <div class="ml-auto flex items-center gap-2">
            <label class="text-xs text-stone-500" for="pl-sort">Ordenar</label>
            <select id="pl-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
              <option value="startDate:desc">Empiezan más tarde</option>
              <option value="startDate:asc">Empiezan antes</option>
              <option value="name:asc">Nombre (A–Z)</option>
              <option value="code:asc">Código</option>
              <option value="products:desc">Más productos</option>
            </select>
            <button class="icon-btn" appTooltip="Recargar" (click)="loadLists()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loadingLists()" /></button>
          </div>
        </div>
        <app-filter-chips [chips]="listChips()" (remove)="clearListFilter($any($event))" (clearAll)="clearListFilters()" />
      </div>

      <div class="card relative overflow-hidden">
        @if (loadingLists() && lists().length) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
        <div class="overflow-x-auto">
          <table class="table" [class.opacity-60]="loadingLists() && lists().length">
            <thead>
              <tr>
                <th><button class="th-sort" (click)="list.toggleSort('code')">Código <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="list.toggleSort('name')">Nombre <app-admin-icon [name]="list.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="list.toggleSort('startDate', 'desc')">Vigencia <app-admin-icon [name]="list.sortIcon('startDate')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="list.toggleSort('status')">Estado <app-admin-icon [name]="list.sortIcon('status')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort" (click)="list.toggleSort('products', 'desc')">Productos <app-admin-icon [name]="list.sortIcon('products')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort" (click)="list.toggleSort('lots', 'desc')">Lotes <app-admin-icon [name]="list.sortIcon('lots')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @if (loadingLists() && !lists().length) {
                @for (i of [1, 2, 3, 4]; track i) {
                  <tr>@for (j of [1, 2, 3, 4, 5, 6, 7]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
                }
              } @else {
                @for (l of list.rows(); track l.id; let i = $index) {
                  <tr class="cursor-pointer hover:bg-stone-50" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" (click)="openGrid(l.id)" [class.row-off]="!l.active">
                    <td class="font-mono text-xs font-semibold">{{ l.code }}</td>
                    <td>
                      <span class="font-medium text-stone-900">{{ l.name }}</span>
                      @if (l.notes) { <span class="block text-xs text-stone-500">{{ l.notes }}</span> }
                    </td>
                    <td class="whitespace-nowrap text-sm tabular-nums">
                      {{ l.startDate | date: 'dd/MM/yyyy' }} – {{ l.endDate ? (l.endDate | date: 'dd/MM/yyyy') : 'sin fin' }}
                      @if (l.overlapsWith.length) {
                        <span class="ml-1 text-amber-600" [appTooltip]="'Se cruza en fechas con ' + l.overlapsWith.join(', ')"><app-admin-icon name="warning" cls="inline h-4 w-4" /></span>
                      }
                    </td>
                    <td>
                      <span class="tag" [class]="statusTag[l.status]"><span class="h-1.5 w-1.5 rounded-full" [class]="statusDot[l.status]"></span> {{ statusName[l.status] }}</span>
                    </td>
                    <td class="text-right tabular-nums" [class.text-stone-400]="!l.products">{{ l.products }}</td>
                    <td class="text-right tabular-nums" [class.text-stone-400]="!l.lots">{{ l.lots }}</td>
                    <td class="whitespace-nowrap" (click)="$event.stopPropagation()">
                      <div class="flex items-center justify-end gap-0.5">
                        <button class="btn-ghost !py-1 text-xs" (click)="openGrid(l.id)"><app-admin-icon name="tag" cls="h-3.5 w-3.5" /> Precios</button>
                        <button class="icon-btn" appTooltip="Fechas y nombre" (click)="openEdit(l)"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                        <button class="icon-btn" appTooltip="Crear otra lista con estos precios" (click)="openCreate(l)"><app-admin-icon name="template" cls="h-4 w-4" /></button>
                        <button class="icon-btn icon-btn-danger" appTooltip="Eliminar" (click)="toDelete.set(l)"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                      </div>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="7">
                      <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="tag" cls="h-6 w-6" /></span>
                        <p class="font-semibold text-stone-800">{{ listChips().length ? 'Ninguna lista coincide con los filtros' : 'Aún no tienes listas de precios' }}</p>
                        <p class="text-sm text-stone-500">{{ listChips().length ? 'Prueba quitando algún filtro.' : 'Mientras no haya una lista vigente, rige el precio base de cada producto.' }}</p>
                        @if (listChips().length) { <button class="btn-ghost mt-2" (click)="clearListFilters()">Limpiar filtros</button> }
                        @else { <button class="btn-primary mt-2" (click)="openCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Crear la primera</button> }
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        @if (!loadingLists() || lists().length) {
          <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="lista(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
        }
      </div>
    } @else {
      <!-- ======================= GRILLA (tipo Excel) ======================= -->
      <app-kpi-cards [items]="gridKpis()" [cols]="'lg:grid-cols-5'" />

      <div class="card overflow-hidden">
        <!-- Barra: búsqueda, filtros y costo -->
        <div class="flex flex-wrap items-center gap-2 border-b border-stone-100 p-3">
          <app-search-box class="!min-w-56" placeholder="Producto, código, lote o proveedor" [value]="q()" (valueChange)="q.set($event)" />
          <select class="input w-auto" [ngModel]="category()" (ngModelChange)="category.set($event)" aria-label="Categoría">
            <option value="">Todas las categorías</option>
            @for (c of categories(); track c) { <option [value]="c">{{ c }}</option> }
          </select>
          <div class="seg w-auto">
            @for (o of showOptions; track o.value) {
              <button type="button" [class.seg-on]="show() === o.value" (click)="show.set(o.value)">{{ o.label }}</button>
            }
          </div>
          <div class="ml-auto flex items-center gap-2 text-xs">
            <span class="text-stone-500">Costo / precio de compra</span>
            <div class="seg w-auto">
              <button type="button" [class.seg-on]="basis() === 'LAST'" (click)="basis.set('LAST')" appTooltip="Lo que costó en la última compra (los lotes usan el costo de su compra)">Última compra</button>
              <button type="button" [class.seg-on]="basis() === 'AVG'" (click)="basis.set('AVG')" appTooltip="Promedio ponderado de todas las compras">Promedio</button>
            </div>
            <label class="flex items-center gap-1.5 text-stone-600" [class.opacity-40]="basis() === 'AVG'" appTooltip="Sumar al costo el IGV pagado en la factura de compra">
              <input type="checkbox" [ngModel]="withIgv()" (ngModelChange)="withIgv.set($event)" [disabled]="basis() === 'AVG'" /> con IGV
            </label>
          </div>
        </div>
        <app-filter-chips [chips]="gridChips()" (remove)="clearGridFilter($any($event))" (clearAll)="clearGridFilters()" />

        <!-- Acciones sobre lo seleccionado -->
        <div class="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-stone-50 px-3 py-2 text-sm" [class.opacity-60]="!selectedCount()">
          <span class="font-semibold text-stone-800">{{ selectedCount() }} seleccionado(s)</span>
          <select class="input w-auto !py-1 text-sm" [ngModel]="op()" (ngModelChange)="op.set($event)" aria-label="Cómo calcular el precio">
            <option value="MARKUP">Costo + %</option>
            <option value="MARGIN">Margen % sobre el precio</option>
            <option value="ADJUST">Subir / bajar precio %</option>
            <option value="FIXED">Precio fijo S/</option>
            <option value="BASE">Precio base del fardo</option>
            <option value="CLEAR">Quitar precio</option>
          </select>
          @if (op() !== 'BASE' && op() !== 'CLEAR') {
            <input class="input w-24 !py-1 text-right text-sm" type="number" step="0.01" [ngModel]="opValue()" (ngModelChange)="opValue.set($event)"
                   [placeholder]="op() === 'FIXED' ? 'S/' : '%'" aria-label="Valor" (keydown.enter)="applyBulk()" />
          }
          @if (op() !== 'CLEAR') {
            <select class="input w-auto !py-1 text-sm" [ngModel]="rounding()" (ngModelChange)="rounding.set($event)" aria-label="Redondeo">
              <option value="NONE">Sin redondeo</option>
              <option value="D10">Redondear a 0.10</option>
              <option value="D1">Redondear a 1.00</option>
              <option value="E90">Terminar en .90</option>
            </select>
          }
          <button class="btn-primary !py-1 text-sm" [disabled]="!selectedCount() || !bulkReady()" (click)="applyBulk()">Aplicar</button>
          @if (selectedCount()) { <button class="text-xs text-stone-500 underline hover:text-stone-900" (click)="clearSelection()">Quitar selección</button> }
          <span class="ml-auto hidden text-xs text-stone-400 lg:inline">↑ ↓ Enter para moverte · pega una columna desde Excel · Supr borra</span>
        </div>

        <div class="max-h-[calc(100vh-22rem)] min-h-80 overflow-auto">
          <table class="sheet">
            <thead>
              <tr>
                <th class="w-8"><input type="checkbox" [checked]="allSelected()" [indeterminate]="selectedCount() > 0 && !allSelected()" (change)="toggleAll()" aria-label="Seleccionar todo lo visible" /></th>
                <th class="min-w-64 text-left">Producto / lote</th>
                <th class="text-right">Stock</th>
                <th class="text-right" appTooltip="Lo que pagaste al proveedor por unidad (sale de tus compras)">
                  Costo / precio<br />de compra
                  @if (basis() === 'AVG' || withIgv()) { <span class="block text-[9.5px] normal-case tracking-normal text-stone-400">{{ basis() === 'AVG' ? 'promedio' : 'con IGV' }}</span> }
                </th>
                <th class="text-right">Precio base</th>
                <th class="th-edit w-36 text-right" appTooltip="Columna editable: escribe o pega los precios">
                  <span class="inline-flex items-center gap-1"><app-admin-icon name="pencil" cls="h-3 w-3" /> Precio lista</span>
                </th>
                <th class="text-right">Ganancia</th>
                <th class="text-right">Margen</th>
                <th class="text-right" appTooltip="Ganancia sobre el costo">Sobre costo</th>
                <th class="text-right">Ganancia stock</th>
              </tr>
            </thead>
            <tbody>
              @for (l of view(); track l.key; let i = $index) {
                @let c = cost(l);
                @let p = price(l);
                @let e = effective(l);
                @let gain = e !== null && c !== null ? e - c : null;
                <tr [class.prod]="l.kind === 'P'" [class.lot]="l.kind === 'L'" [class.sel]="selected().has(l.key)"
                    [class.loss]="gain !== null && gain < 0" [class.changed]="changed(l)">
                  <td class="text-center"><input type="checkbox" [checked]="selected().has(l.key)" (change)="toggle(l)" [attr.aria-label]="'Seleccionar ' + label(l)" /></td>
                  <td>
                    @if (l.kind === 'P') {
                      <div class="flex items-center gap-1.5">
                        @if (l.row.lots.length) {
                          <button class="exp" (click)="toggleExpand(l.baleId)" [attr.aria-expanded]="!collapsed().has(l.baleId)"
                                  [appTooltip]="collapsed().has(l.baleId) ? 'Ver lotes' : 'Ocultar lotes'"><app-admin-icon name="chevron-right" cls="h-3.5 w-3.5 transition-transform" [class.rotate-90]="!collapsed().has(l.baleId)" /></button>
                        } @else { <span class="inline-block w-4"></span> }
                        <span class="font-mono text-[11px] text-stone-500">{{ l.row.baleCode }}</span>
                        <span class="font-medium text-stone-900">{{ l.row.baleName }}</span>
                        @if (l.row.lots.length) { <span class="rounded-full bg-violet-50 px-1.5 text-[10px] font-semibold text-violet-700">{{ l.row.lots.length }} lote(s)</span> }
                      </div>
                      <div class="pl-6 text-[11px] text-stone-500">
                        {{ l.row.categoryName }} · afect. {{ l.row.taxAffectationCode }}
                        @if (l.row.lastPurchaseCode) { · última compra <span class="font-mono">{{ l.row.lastPurchaseCode }}</span> {{ l.row.lastPurchaseDate | date: 'dd/MM/yy' }} · {{ l.row.lastSupplier }} }
                        @else { · <span class="text-amber-700">sin compras</span> }
                      </div>
                    } @else {
                      <div class="flex items-center gap-1.5 pl-10">
                        <span class="text-stone-300">└</span>
                        <span class="font-mono text-xs font-semibold text-violet-700">{{ l.lot!.code }}</span>
                        @if (l.lot!.expiresAt) { <span class="text-[11px] text-stone-500">vence {{ l.lot!.expiresAt | date: 'dd/MM/yy' }}</span> }
                      </div>
                      <div class="pl-14 text-[11px] text-stone-500">
                        @if (l.lot!.code === 'SIN-LOTE') { Stock que había antes de usar lotes }
                        @else {
                        @if (l.lot!.purchaseCode) { <span class="font-mono">{{ l.lot!.purchaseCode }}</span> · } {{ l.lot!.receivedDate | date: 'dd/MM/yy' }}{{ l.lot!.supplierName ? ' · ' + l.lot!.supplierName : '' }}
                        }
                      </div>
                    }
                  </td>
                  <td class="text-right tabular-nums" [class.text-stone-400]="!l.stock">{{ l.stock }}</td>
                  <td class="text-right tabular-nums">
                    @if (c !== null) { {{ c | currency: 'PEN' : 'S/ ' }} } @else { <span class="text-stone-300">—</span> }
                  </td>
                  <td class="text-right tabular-nums text-stone-500">@if (l.kind === 'P') { {{ l.row.basePrice | currency: 'PEN' : 'S/ ' }} }</td>
                  <td class="cell">
                    <div class="pc-box">
                    <span class="pc-cur">S/</span>
                    <input class="pc" [id]="'pc-' + i" inputmode="decimal" autocomplete="off"
                           [value]="display(l)" (blur)="raw.delete(l.key); $any($event.target).value = display(l)" [placeholder]="l.kind === 'L' && e !== null ? (e | number: '1.2-2') : 'Escribe'"
                           (input)="setCell(l, $any($event.target).value)" (keydown)="onKey($event, i, l)" (paste)="onPaste($event, i)"
                           (focus)="$any($event.target).select()" [attr.aria-label]="'Precio de ' + label(l)"
                           [appTooltip]="l.kind === 'L' && p === null ? 'Sin precio propio: usa el del producto' : ''" />
                    <app-admin-icon name="pencil" cls="pc-ico h-3 w-3" />
                    </div>
                  </td>
                  <td class="text-right font-semibold tabular-nums" [class.text-emerald-700]="gain !== null && gain >= 0" [class.text-red-700]="gain !== null && gain < 0">
                    @if (gain !== null) { {{ gain | currency: 'PEN' : 'S/ ' }} } @else { <span class="font-normal text-stone-300">—</span> }
                  </td>
                  <td class="text-right tabular-nums">@if (gain !== null && e) { {{ (gain / e) * 100 | number: '1.1-1' }} % }</td>
                  <td class="text-right tabular-nums text-stone-500">@if (gain !== null && c) { {{ (gain / c) * 100 | number: '1.1-1' }} % }</td>
                  <td class="text-right tabular-nums" [class.text-red-700]="gain !== null && gain < 0">
                    @if (gain !== null && stockFor(l)) { {{ gain * stockFor(l) | currency: 'PEN' : 'S/ ' }} }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="10">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="cube" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ gridChips().length ? 'Ningún producto coincide con los filtros' : 'No hay productos para poner precio' }}</p>
                      @if (gridChips().length) { <button class="btn-ghost mt-2" (click)="clearGridFilters()">Limpiar filtros</button> }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Barra de guardado -->
      @if (changes().length) {
        <div class="sticky bottom-4 z-30 mt-4 flex flex-wrap items-center gap-3 rounded-md border border-stone-300 bg-white px-4 py-3 shadow-xl" animate.enter="anim-rise-in" animate.leave="anim-fade-out">
          <span class="h-2 w-2 rounded-full bg-amber-500"></span>
          <span class="text-sm text-stone-800"><b>{{ changes().length }}</b> precio(s) sin guardar</span>
          <button class="ml-auto btn-ghost" (click)="discard()" [disabled]="saving()">Descartar</button>
          <button class="btn-primary" (click)="save()" [disabled]="saving()">
            @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
            @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
            Guardar precios
          </button>
        </div>
      }
    }

    @if (loadingGrid()) {
      <div class="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden"><div class="loading-bar"></div></div>
    }

    <!-- Crear / editar lista -->
    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/40" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <form class="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-md bg-white p-6 shadow-2xl" animate.enter="anim-scale-in"
              role="dialog" aria-modal="true" (ngSubmit)="submitForm()">
          <h2 class="text-lg font-bold text-stone-900">{{ editing() ? 'Editar ' + editing()!.code : 'Nueva lista de precios' }}</h2>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label class="label" for="pl-name">Nombre *</label>
              <input id="pl-name" class="input" name="name" maxlength="120" [(ngModel)]="fName" placeholder="Ej.: Campaña escolar, Precios por mayor" required />
            </div>
            <div>
              <label class="label" for="pl-start">Desde *</label>
              <input id="pl-start" class="input" type="date" name="start" [(ngModel)]="fStart" required />
            </div>
            <div>
              <label class="label" for="pl-end">Hasta</label>
              <input id="pl-end" class="input" type="date" name="end" [(ngModel)]="fEnd" [min]="fStart" [disabled]="fCount > 1" />
              <p class="mt-1 text-[11px] text-stone-500">{{ fCount > 1 ? 'Cada lista dura un periodo' : 'Vacío = sin fecha de fin' }}</p>
            </div>
            @if (!editing()) {
              <div class="sm:col-span-2 rounded border border-stone-200 bg-stone-50 p-3">
                <p class="text-xs font-semibold text-stone-700">¿Cuántas listas crear?</p>
                <div class="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <input class="input w-20 text-right" type="number" min="1" max="24" name="count" [(ngModel)]="fCount" aria-label="Cantidad de listas" />
                  <span>lista(s), una por</span>
                  <select class="input w-auto" name="period" [(ngModel)]="fPeriod" [disabled]="fCount <= 1" aria-label="Periodo">
                    <option value="MONTH">mes</option>
                    <option value="WEEK">semana</option>
                    <option value="DAYS">cada N días</option>
                  </select>
                  @if (fPeriod === 'DAYS') {
                    <input class="input w-20 text-right" type="number" min="1" max="365" name="days" [(ngModel)]="fDays" [disabled]="fCount <= 1" aria-label="Días por lista" />
                  }
                </div>
                @if (fCount > 1) {
                  <ul class="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-xs text-stone-600">
                    @for (r of preview(); track $index) {
                      <li class="flex justify-between gap-2"><span class="truncate">{{ r.name }}</span><span class="tabular-nums">{{ r.startDate | date: 'dd/MM/yy' }} → {{ r.endDate | date: 'dd/MM/yy' }}</span></li>
                    }
                  </ul>
                }
              </div>
              <div class="sm:col-span-2">
                <label class="label" for="pl-copy">Copiar precios de</label>
                <select id="pl-copy" class="input" name="copy" [(ngModel)]="fCopy">
                  <option [ngValue]="null">No, empezar en blanco</option>
                  @for (l of lists(); track l.id) { <option [ngValue]="l.id">{{ l.code }} · {{ l.name }} ({{ l.products }} productos)</option> }
                </select>
              </div>
            }
            <div class="sm:col-span-2">
              <label class="label" for="pl-notes">Notas</label>
              <input id="pl-notes" class="input" name="notes" maxlength="255" [(ngModel)]="fNotes" />
            </div>
            <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="active" [(ngModel)]="fActive" /> Activa</label>
          </div>
          @if (formError(); as e) { <p class="mt-3 text-sm text-red-600" animate.enter="anim-rise-in">{{ e }}</p> }
          <div class="mt-6 flex justify-end gap-2">
            <button type="button" class="btn-ghost" (click)="formOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="saving() || !fName.trim() || !fStart">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              {{ editing() ? 'Guardar' : fCount > 1 ? 'Crear ' + fCount + ' listas' : 'Crear y poner precios' }}
            </button>
          </div>
        </form>
      </div>
    }

    <!-- Confirmación de eliminación -->
    @if (toDelete(); as d) {
      <app-confirm-dialog title="Eliminar lista de precios" [busy]="saving()" (cancel)="toDelete.set(null)" (confirm)="confirmDelete(d)">
        Se eliminará <b>{{ d.code }} · {{ d.name }}</b> con sus {{ d.products + d.lots }} precio(s). No se puede deshacer. Si solo quieres que deje de regir, desactívala.
      </app-confirm-dialog>
    }

    <!-- Salir de la grilla con cambios sin guardar -->
    @if (confirmingLeave()) {
      <app-confirm-dialog title="Precios sin guardar" confirmText="Salir sin guardar" icon="warning" (cancel)="confirmingLeave.set(false)" (confirm)="leaveGrid()">
        Tienes <b>{{ changes().length }}</b> precio(s) sin guardar. Si sales ahora se perderán.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    /* Segmentados en línea (la barra de la grilla) */
    .seg.w-auto { width: auto; }
    .seg.w-auto button { flex: none; padding: 0.35rem 0.6rem; font-size: 12px; }

    /* Hoja tipo Excel */
    .sheet { width: 100%; border-collapse: separate; border-spacing: 0; font-size: 13px; }
    .sheet th {
      position: sticky; top: 0; z-index: 2; background: #f5f5f4; padding: 0.5rem 0.6rem; border-bottom: 1px solid #d6d3d1;
      font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #57534e; white-space: nowrap;
    }
    .sheet td { padding: 0.35rem 0.6rem; border-bottom: 1px solid #f0efed; vertical-align: middle; white-space: nowrap; }
    .sheet tr.prod td { background: #fff; }
    .sheet tr.prod + tr.prod td, .sheet tr.lot + tr.prod td { border-top: 1px solid #e7e5e4; }
    .sheet tr.lot td { background: #fcfbfa; font-size: 12.5px; }
    .sheet tr.sel td { background: #eff6ff !important; }
    /* Columna editable: cada celda se ve como un campo */
    .sheet th.th-edit { background: #ecfdf5; color: #047857; border-bottom-color: #6ee7b7; }
    .sheet td.cell { padding: 0.25rem 0.4rem; background: #f0fdf4; border-left: 1px solid #d1fae5; border-right: 1px solid #d1fae5; }
    .pc-box {
      position: relative; display: flex; align-items: center; height: 2rem; border: 1px solid #a8a29e; border-radius: 4px;
      background: #fff; box-shadow: inset 0 1px 2px rgba(28, 25, 23, 0.06); cursor: text; transition: border-color 0.15s, box-shadow 0.15s;
    }
    .pc-box:hover { border-color: #16a34a; }
    .pc-box:focus-within { border-color: #16a34a; box-shadow: 0 0 0 3px rgba(22, 163, 74, 0.2); }
    .pc-cur { padding-left: 0.5rem; font-size: 11px; color: #a8a29e; }
    .pc {
      width: 100%; min-width: 6rem; height: 100%; padding: 0 1.4rem 0 0.3rem; border: 0; background: transparent; text-align: right;
      font-variant-numeric: tabular-nums; font-weight: 600; color: #0c0a09; outline: none; cursor: text;
    }
    .pc::placeholder { color: #a8a29e; font-weight: 400; font-style: italic; }
    :host ::ng-deep .pc-ico { position: absolute; right: 0.4rem; color: #a8a29e; pointer-events: none; }
    :host ::ng-deep .pc-box:hover .pc-ico, :host ::ng-deep .pc-box:focus-within .pc-ico { color: #16a34a; }
    .sheet tr.changed .pc-box { background: #fef9c3; border-color: #ca8a04; }
    .sheet tr.loss .pc-box { border-color: #f87171; background: #fef2f2; }
    .exp { width: 1rem; color: #78716c; font-size: 11px; }
    .exp:hover { color: #0c0a09; }
  `,
})
export class PriceListsPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);

  /** ?lista=ID abre la grilla de esa lista. */
  readonly lista = input<string>();

  protected readonly statusName: Record<PriceListStatus, string> = { VIGENTE: 'Vigente', PROGRAMADA: 'Programada', VENCIDA: 'Vencida', INACTIVA: 'Inactiva' };
  protected readonly statusTag: Record<PriceListStatus, string> = { VIGENTE: 'tag-green', PROGRAMADA: 'tag-blue', VENCIDA: 'tag-amber', INACTIVA: 'tag-stone' };
  protected readonly statusDot: Record<PriceListStatus, string> = { VIGENTE: 'bg-emerald-500', PROGRAMADA: 'bg-blue-500', VENCIDA: 'bg-amber-500', INACTIVA: 'bg-stone-400' };
  private readonly statusOrder: Record<PriceListStatus, number> = { VIGENTE: 0, PROGRAMADA: 1, VENCIDA: 2, INACTIVA: 3 };
  protected readonly showOptions: { value: Show; label: string }[] = [
    { value: '', label: 'Todos' }, { value: 'UNSET', label: 'Sin precio' }, { value: 'SET', label: 'Con precio' },
    { value: 'LOTS', label: 'Con lotes' }, { value: 'CHANGED', label: 'Modificados' },
  ];

  // ---- listas
  protected readonly lists = signal<PriceList[]>([]);
  protected readonly loadingLists = signal(false);
  protected readonly statusFilter = signal<PriceListStatus | ''>('');
  protected readonly contentFilter = signal<ContentFilter>('');
  protected readonly list = new ClientList<PriceList, ListSort>({
    items: this.lists,
    text: (l) => [l.code, l.name, l.notes],
    filter: (l) => {
      const st = this.statusFilter();
      const c = this.contentFilter();
      return (!st || l.status === st)
        && (!c || (c === 'WITH' ? l.products + l.lots > 0 : c === 'EMPTY' ? !(l.products + l.lots) : l.overlapsWith.length > 0));
    },
    sorters: {
      code: (l) => l.code,
      name: (l) => l.name,
      startDate: (l) => l.startDate,
      status: (l) => this.statusOrder[l.status],
      products: (l) => l.products,
      lots: (l) => l.lots,
    },
    sort: 'startDate',
    dir: 'desc',
  });
  protected readonly listChips = computed(() => {
    const out: FilterChip[] = [];
    const contentName: Record<Exclude<ContentFilter, ''>, string> = { WITH: 'Con precios', EMPTY: 'Sin precios', OVERLAP: 'Se cruzan en fechas' };
    if (this.list.search()) out.push({ key: 'q', label: `«${this.list.search()}»` });
    if (this.statusFilter()) out.push({ key: 'status', label: this.statusName[this.statusFilter() as PriceListStatus] });
    if (this.contentFilter()) out.push({ key: 'content', label: contentName[this.contentFilter() as Exclude<ContentFilter, ''>] });
    return out;
  });
  protected readonly kpis = computed<Kpi[]>(() => {
    const ls = this.lists();
    const st = this.statusFilter();
    const n = (s: PriceListStatus) => ls.filter((l) => l.status === s).length;
    const now = ls.filter((l) => l.status === 'VIGENTE');
    const k = (status: PriceListStatus, label: string, icon: string, color: string, sub: string): Kpi => ({
      key: status, label, icon, value: n(status), color, sub, tip: st === status ? 'Quitar filtro' : `Filtrar: ${label.toLowerCase()}`,
      on: st === status, apply: () => this.setStatus(st === status ? '' : status),
    });
    return [
      k('VIGENTE', 'Vigentes hoy', 'check-circle', 'text-emerald-700', now.map((l) => l.code).join(', ') || 'Ninguna: rige el precio base'),
      k('PROGRAMADA', 'Programadas', 'calendar', 'text-blue-700', 'Empiezan más adelante'),
      k('VENCIDA', 'Vencidas', 'clock', 'text-stone-500', 'Ya terminaron'),
      k('INACTIVA', 'Inactivas', 'power', 'text-stone-400', 'No rigen aunque estén en fecha'),
    ];
  });

  // ---- grilla
  protected readonly grid = signal<PriceGrid | null>(null);
  protected readonly loadingGrid = signal(false);
  protected readonly edits = signal(new Map<string, number | null>());
  protected readonly selected = signal(new Set<string>());
  protected readonly collapsed = signal(new Set<number>());
  protected readonly q = signal('');
  protected readonly category = signal('');
  protected readonly show = signal<Show>('');
  protected readonly basis = signal<CostBasis>('LAST');
  protected readonly withIgv = signal(false);
  protected readonly op = signal<BulkOp>('MARKUP');
  protected readonly opValue = signal<number | null>(30);
  protected readonly rounding = signal<Rounding>('NONE');
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly toast = new Toaster(3200);
  protected readonly confirmingLeave = signal(false);

  protected readonly gridChips = computed(() => {
    const out: FilterChip[] = [];
    if (this.q()) out.push({ key: 'q', label: `«${this.q()}»` });
    if (this.category()) out.push({ key: 'category', label: this.category() });
    if (this.show()) out.push({ key: 'show', label: this.show() === 'LOSS' ? 'Con pérdida' : this.showOptions.find((o) => o.value === this.show())?.label ?? this.show() });
    return out;
  });

  protected readonly categories = computed(() =>
    [...new Set((this.grid()?.rows ?? []).map((r) => r.categoryName).filter((c): c is string => !!c))].sort());

  /** Todas las filas (producto y sus lotes), en orden. */
  private readonly lines = computed<Line[]>(() => {
    const out: Line[] = [];
    for (const row of this.grid()?.rows ?? []) {
      out.push({ key: key(row.baleId, null), kind: 'P', baleId: row.baleId, lotId: null, row, lot: null, stock: row.stock, original: row.price });
      for (const lot of row.lots) {
        out.push({ key: key(row.baleId, lot.lotId), kind: 'L', baleId: row.baleId, lotId: lot.lotId, row, lot, stock: lot.stock, original: lot.price });
      }
    }
    return out;
  });

  /** Filas visibles según búsqueda y filtros (un producto se muestra si él o alguno de sus lotes coincide). */
  protected readonly view = computed(() => {
    const q = this.q().trim().toLowerCase();
    const cat = this.category();
    const show = this.show();
    const collapsed = this.collapsed();
    const groups = new Map<number, Line[]>();
    for (const l of this.lines()) {
      const g = groups.get(l.baleId) ?? [];
      g.push(l);
      groups.set(l.baleId, g);
    }
    const out: Line[] = [];
    for (const g of groups.values()) {
      const p = g[0];
      if (cat && p.row.categoryName !== cat) continue;
      if (q) {
        const text = [p.row.baleCode, p.row.baleName, p.row.lastSupplier, ...p.row.lots.flatMap((x) => [x.code, x.supplierName, x.purchaseCode])]
          .filter(Boolean).join(' ').toLowerCase();
        if (!text.includes(q)) continue;
      }
      if (show === 'LOTS' && !p.row.lots.length) continue;
      if (show === 'SET' && !g.some((l) => this.price(l) !== null)) continue;
      if (show === 'UNSET' && this.price(p) !== null) continue;
      if (show === 'CHANGED' && !g.some((l) => this.changed(l))) continue;
      if (show === 'LOSS' && !g.some((l) => (this.gain(l) ?? 0) < 0)) continue;
      out.push(p);
      if (!collapsed.has(p.baleId)) out.push(...g.slice(1));
    }
    return out;
  });

  protected readonly changes = computed(() => {
    const e = this.edits();
    return this.lines().filter((l) => e.has(l.key) && e.get(l.key) !== l.original);
  });

  protected readonly selectedCount = computed(() => this.selected().size);
  protected readonly allSelected = computed(() => {
    const v = this.view();
    return v.length > 0 && v.every((l) => this.selected().has(l.key));
  });
  protected readonly bulkReady = computed(() => {
    const op = this.op();
    if (op === 'BASE' || op === 'CLEAR') return true;
    const v = this.opValue();
    return v !== null && v !== undefined && !isNaN(Number(v)) && (op !== 'MARGIN' || Number(v) < 100);
  });

  protected readonly summary = computed(() => {
    const products = this.lines().filter((l) => l.kind === 'P');
    const priced = products.filter((l) => this.price(l) !== null);
    const gains = priced.map((l) => ({ g: this.gain(l), e: this.effective(l) })).filter((x) => x.g !== null) as { g: number; e: number }[];
    const avgProfit = gains.length ? gains.reduce((t, x) => t + x.g, 0) / gains.length : 0;
    const avgMargin = gains.length ? gains.reduce((t, x) => t + (x.e ? (x.g / x.e) * 100 : 0), 0) / gains.length : 0;
    let stockProfit = 0;
    let losses = 0;
    for (const l of this.lines()) {
      const g = this.gain(l);
      if (g === null) continue;
      if (g < 0) losses++;
      stockProfit += g * this.stockFor(l);
    }
    return { priced: priced.length, avgProfit, avgMargin, stockProfit: r2(stockProfit), losses };
  });

  protected readonly gridKpis = computed<Kpi[]>(() => {
    const s = this.summary();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const pct = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const show = this.show();
    return [
      { key: 'priced', label: 'Productos con precio', icon: 'tag', value: `${s.priced} / ${this.grid()?.rows.length ?? 0}`,
        tip: show === 'UNSET' ? 'Quitar filtro' : 'Ver los que aún no tienen precio', on: show === 'UNSET', apply: () => this.show.set(show === 'UNSET' ? '' : 'UNSET') },
      { key: 'profit', label: 'Ganancia por unidad (prom.)', icon: 'cash', value: money.format(s.avgProfit), color: s.avgProfit < 0 ? 'text-red-700' : undefined },
      { key: 'margin', label: 'Margen promedio', icon: 'chart', value: `${pct.format(s.avgMargin)} %`, color: s.avgMargin < 0 ? 'text-red-700' : undefined },
      { key: 'stock', label: 'Ganancia del stock', icon: 'cube', value: money.format(s.stockProfit), color: s.stockProfit < 0 ? 'text-red-700' : 'text-emerald-700',
        tip: 'Si vendes todo el stock a estos precios (lotes con su costo de compra)' },
      { key: 'loss', label: 'Con pérdida', icon: 'warning', value: s.losses, color: s.losses > 0 ? 'text-red-700' : undefined,
        tip: show === 'LOSS' ? 'Quitar filtro' : 'Ver los que se venden bajo el costo', on: show === 'LOSS', apply: () => this.show.set(show === 'LOSS' ? '' : 'LOSS') },
    ];
  });

  // ---- formulario de cabecera
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<PriceList | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly toDelete = signal<PriceList | null>(null);
  protected fName = '';
  protected fStart = todayIso();
  protected fEnd = '';
  protected fNotes = '';
  protected fActive = true;
  protected fCopy: number | null = null;
  protected fCount = 1;
  protected fPeriod: Period = 'MONTH';
  protected fDays = 15;

  constructor() {
    effect(() => {
      const id = Number(this.lista());
      untracked(() => {
        if (id) this.loadGrid(id);
        else this.grid.set(null);
      });
    });
  }

  ngOnInit() {
    this.loadLists();
  }

  protected loadLists() {
    this.loadingLists.set(true);
    this.api.priceLists().subscribe({
      next: (l) => { this.lists.set(l); this.loadingLists.set(false); },
      error: (e) => { this.loadingLists.set(false); this.error.set(errorMessage(e)); },
    });
  }

  private loadGrid(id: number) {
    this.loadingGrid.set(true);
    this.api.priceGrid(id).subscribe({
      next: (g) => this.setGrid(g),
      error: (e) => { this.loadingGrid.set(false); this.error.set(errorMessage(e)); this.closeGrid(); },
    });
  }

  private setGrid(g: PriceGrid) {
    this.grid.set(g);
    this.edits.set(new Map());
    this.selected.set(new Set());
    this.loadingGrid.set(false);
  }

  protected openGrid(id: number) {
    this.router.navigate([], { queryParams: { lista: id } });
  }

  protected closeGrid() {
    if (this.changes().length) {
      this.confirmingLeave.set(true);
      return;
    }
    this.leaveGrid();
  }

  protected leaveGrid() {
    this.confirmingLeave.set(false);
    this.edits.set(new Map());
    this.router.navigate([], { queryParams: {} });
    this.loadLists();
  }

  // ---- filtros de la lista y de la grilla
  protected setStatus(v: PriceListStatus | '') {
    this.statusFilter.set(v);
    this.list.reset();
  }

  protected setContent(v: ContentFilter) {
    this.contentFilter.set(v);
    this.list.reset();
  }

  protected clearListFilter(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'status') this.setStatus('');
    if (key === 'content') this.setContent('');
  }

  protected clearListFilters() {
    this.list.setSearch('');
    this.statusFilter.set('');
    this.contentFilter.set('');
    this.list.reset();
  }

  protected clearGridFilter(key: string) {
    if (key === 'q') this.q.set('');
    if (key === 'category') this.category.set('');
    if (key === 'show') this.show.set('');
  }

  protected clearGridFilters() {
    this.q.set('');
    this.category.set('');
    this.show.set('');
  }

  // ---- cálculos por fila
  protected label(l: Line) {
    return l.kind === 'P' ? l.row.baleName : `${l.row.baleName} lote ${l.lot!.code}`;
  }

  protected price(l: Line): number | null {
    const e = this.edits();
    return e.has(l.key) ? e.get(l.key)! : l.original;
  }

  /** Precio que rige: el propio, o (en un lote sin precio) el del producto. */
  protected effective(l: Line): number | null {
    const p = this.price(l);
    if (p !== null || l.kind === 'P') return p;
    const parent = this.lines().find((x) => x.kind === 'P' && x.baleId === l.baleId);
    return parent ? this.price(parent) : null;
  }

  protected cost(l: Line): number | null {
    const igv = this.withIgv();
    if (this.basis() === 'AVG') return l.row.avgCost;
    if (l.kind === 'L' && l.lot!.unitCost !== null) return igv ? l.lot!.unitCostWithIgv : l.lot!.unitCost;
    return igv ? l.row.lastCostWithIgv : l.row.lastCost;
  }

  protected gain(l: Line): number | null {
    const e = this.effective(l);
    const c = this.cost(l);
    return e === null || c === null ? null : r2(e - c);
  }

  /** Unidades a las que aplica la ganancia: el lote, o en productos con lotes lo que no está en ningún lote listado. */
  protected stockFor(l: Line) {
    if (l.kind === 'L' || !l.row.lots.length) return l.stock;
    return Math.max(0, l.stock - l.row.lots.reduce((t, x) => t + x.stock, 0));
  }

  protected changed(l: Line) {
    const e = this.edits();
    return e.has(l.key) && e.get(l.key) !== l.original;
  }

  // ---- edición tipo Excel
  private parse(v: string): number | null | undefined {
    const s = String(v ?? '').replace(/s\/|S\/|\s/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return isNaN(n) || n < 0 ? undefined : r2(n);
  }

  /** Lo que se está escribiendo en la celda con foco (para no reformatear mientras se escribe). */
  protected readonly raw = new Map<string, string>();

  protected display(l: Line) {
    if (this.raw.has(l.key)) return this.raw.get(l.key)!;
    const p = this.price(l);
    return p === null ? '' : p.toFixed(2);
  }

  protected setCell(l: Line, raw: string) {
    this.raw.set(l.key, raw);
    const n = this.parse(raw);
    if (n === undefined) return;
    this.setPrice(l, n);
  }

  private setPrice(l: Line, n: number | null) {
    const m = new Map(this.edits());
    m.set(l.key, n);
    this.edits.set(m);
  }

  private focusCell(i: number) {
    const el = document.getElementById('pc-' + i) as HTMLInputElement | null;
    if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); }
  }

  protected onKey(ev: KeyboardEvent, i: number, l: Line) {
    if (ev.key === 'ArrowDown' || (ev.key === 'Enter' && !ev.shiftKey)) { ev.preventDefault(); this.focusCell(i + 1); }
    else if (ev.key === 'ArrowUp' || (ev.key === 'Enter' && ev.shiftKey)) { ev.preventDefault(); this.focusCell(i - 1); }
    else if (ev.key === 'Delete') { ev.preventDefault(); this.setPrice(l, null); (ev.target as HTMLInputElement).value = ''; }
    else if (ev.key === 'Escape' && this.edits().has(l.key)) {
      ev.stopPropagation();
      const m = new Map(this.edits());
      m.delete(l.key);
      this.edits.set(m);
      (ev.target as HTMLInputElement).value = l.original === null ? '' : String(l.original);
    } else if (ev.key === ' ' && ev.ctrlKey) { ev.preventDefault(); this.toggle(l); }
  }

  /** Pegar una columna copiada de Excel: cada fila del portapapeles va a la siguiente fila visible. */
  protected onPaste(ev: ClipboardEvent, i: number) {
    const text = ev.clipboardData?.getData('text') ?? '';
    const rows = text.replace(/\r/g, '').split('\n').filter((r, k, a) => r !== '' || k < a.length - 1);
    if (rows.length <= 1 && !text.includes('\t')) return; // un solo valor: pegado normal
    ev.preventDefault();
    const v = this.view();
    const m = new Map(this.edits());
    let n = 0;
    rows.forEach((r, k) => {
      const line = v[i + k];
      if (!line) return;
      const cell = r.split('\t').map((c) => this.parse(c)).find((x) => x !== undefined);
      if (cell === undefined) return;
      m.set(line.key, cell);
      n++;
    });
    this.edits.set(m);
    this.flash(`${n} precio(s) pegados`);
  }

  // ---- selección
  protected toggle(l: Line) {
    const s = new Set(this.selected());
    const on = !s.has(l.key);
    const keys = l.kind === 'P' ? this.lines().filter((x) => x.baleId === l.baleId).map((x) => x.key) : [l.key];
    keys.forEach((k) => (on ? s.add(k) : s.delete(k)));
    this.selected.set(s);
  }

  protected clearSelection() {
    this.selected.set(new Set());
  }

  protected toggleAll() {
    const all = this.allSelected();
    const s = new Set(this.selected());
    this.view().forEach((l) => (all ? s.delete(l.key) : s.add(l.key)));
    this.selected.set(s);
  }

  protected toggleExpand(baleId: number) {
    const c = new Set(this.collapsed());
    if (c.has(baleId)) c.delete(baleId); else c.add(baleId);
    this.collapsed.set(c);
  }

  // ---- cálculo masivo sobre lo seleccionado
  private round(n: number) {
    switch (this.rounding()) {
      case 'D10': return Math.round(n * 10) / 10;
      case 'D1': return Math.round(n);
      case 'E90': return Math.ceil(r2(n - 0.9)) + 0.9;
      default: return r2(n);
    }
  }

  protected applyBulk() {
    if (!this.bulkReady() || !this.selectedCount()) return;
    const op = this.op();
    const x = Number(this.opValue());
    const sel = this.selected();
    const m = new Map(this.edits());
    let done = 0;
    let skipped = 0;
    for (const l of this.lines()) {
      if (!sel.has(l.key)) continue;
      const c = this.cost(l);
      const cur = this.effective(l);
      let v: number | null;
      switch (op) {
        case 'MARKUP': v = c === null ? null : c * (1 + x / 100); break;
        case 'MARGIN': v = c === null ? null : c / (1 - x / 100); break;
        case 'ADJUST': v = cur === null ? null : cur * (1 + x / 100); break;
        case 'FIXED': v = x; break;
        case 'BASE': v = l.row.basePrice; break;
        default: m.set(l.key, null); done++; continue;
      }
      if (v === null) { skipped++; continue; }
      m.set(l.key, r2(this.round(v)));
      done++;
    }
    this.edits.set(m);
    this.flash(`${done} precio(s) calculados` + (skipped ? ` · ${skipped} sin costo o sin precio, no se tocaron` : ''));
  }

  protected discard() {
    this.edits.set(new Map());
  }

  protected save() {
    const g = this.grid();
    if (!g) return;
    const prices: CellPrice[] = this.changes().map((l) => ({ baleId: l.baleId, lotId: l.lotId, price: this.price(l) }));
    this.saving.set(true);
    this.api.savePrices(g.list.id, prices).subscribe({
      next: (r) => {
        this.saving.set(false);
        const keep = this.selected();
        this.setGrid(r.grid);
        this.selected.set(keep);
        this.flash(`${r.saved} precio(s) guardados` + (r.removed ? ` · ${r.removed} quitados` : ''));
      },
      error: (e) => { this.saving.set(false); this.error.set(errorMessage(e)); },
    });
  }

  /** Descarga las listas que cumplen los filtros. */
  protected exportListsCsv() {
    const rows = this.list.filtered().map((l) => [
      l.code, l.name, l.startDate, l.endDate ?? '', this.statusName[l.status], l.products, l.lots, l.overlapsWith.join(', '), l.notes ?? '',
    ]);
    downloadCsv(`listas-de-precios_${todayIso()}.csv`, ['Código', 'Nombre', 'Desde', 'Hasta', 'Estado', 'Productos', 'Lotes', 'Se cruza con', 'Notas'], rows);
    this.flash(`${rows.length} lista(s) exportadas`);
  }

  protected exportCsv() {
    const g = this.grid();
    if (!g) return;
    const rows = this.lines().map((l) => {
      const c = this.cost(l), e = this.effective(l), gain = this.gain(l);
      return [
        l.row.baleCode, l.row.baleName, l.lot?.code ?? '', l.lot?.purchaseCode ?? l.row.lastPurchaseCode ?? '', l.lot?.supplierName ?? l.row.lastSupplier ?? '',
        l.stock, c, l.kind === 'P' ? l.row.basePrice : null, this.price(l), e, gain,
        gain !== null && e ? r2((gain / e) * 100) : null, gain !== null ? r2(gain * this.stockFor(l)) : null,
      ];
    });
    downloadCsv(`${g.list.code}-precios.csv`,
      ['Código', 'Producto', 'Lote', 'Compra', 'Proveedor', 'Stock', 'Costo / precio de compra', 'Precio base', 'Precio lista', 'Precio que rige', 'Ganancia', 'Margen %', 'Ganancia stock'], rows);
  }

  // ---- crear / editar cabecera
  protected openCreate(copyFrom?: PriceList) {
    this.editing.set(null);
    this.fName = copyFrom ? copyFrom.name + ' (copia)' : '';
    this.fStart = copyFrom?.endDate ? addDays(copyFrom.endDate, 1) : todayIso();
    this.fEnd = '';
    this.fNotes = '';
    this.fActive = true;
    this.fCopy = copyFrom?.id ?? null;
    this.fCount = 1;
    this.formError.set(null);
    this.formOpen.set(true);
    setTimeout(() => document.getElementById('pl-name')?.focus(), 50);
  }

  protected openEdit(l: PriceList) {
    this.editing.set(l);
    this.fName = l.name;
    this.fStart = l.startDate;
    this.fEnd = l.endDate ?? '';
    this.fNotes = l.notes ?? '';
    this.fActive = l.active;
    this.fCount = 1;
    this.formError.set(null);
    this.formOpen.set(true);
  }

  /** Las listas que se van a crear (una o varias seguidas, cada una con su rango). */
  protected preview(): PriceListRequest[] {
    const n = Math.max(1, Math.min(24, Math.floor(Number(this.fCount) || 1)));
    const base = { notes: this.fNotes.trim() || null, active: this.fActive, copyFromId: this.fCopy };
    if (n === 1) return [{ ...base, name: this.fName.trim(), startDate: this.fStart, endDate: this.fEnd || null }];
    const out: PriceListRequest[] = [];
    let start = this.fStart;
    for (let k = 0; k < n; k++) {
      const next = this.fPeriod === 'MONTH' ? addMonths(this.fStart, k + 1)
        : addDays(start, this.fPeriod === 'WEEK' ? 7 : Math.max(1, Number(this.fDays) || 1));
      const d = new Date(start + 'T00:00:00');
      const suffix = this.fPeriod === 'MONTH' ? `${MONTHS[d.getMonth()]} ${d.getFullYear()}` : `${k + 1}`;
      out.push({ ...base, name: `${this.fName.trim()} · ${suffix}`.slice(0, 120), startDate: start, endDate: addDays(next, -1) });
      start = next;
    }
    return out;
  }

  protected submitForm() {
    if (!this.fName.trim() || !this.fStart) return;
    if (this.fEnd && this.fCount <= 1 && this.fEnd < this.fStart) {
      this.formError.set('La fecha «hasta» no puede ser anterior a «desde».');
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    const ed = this.editing();
    if (ed) {
      const r = this.preview()[0];
      this.api.updatePriceList(ed.id, { ...r, copyFromId: null }).subscribe({
        next: (l) => {
          this.saving.set(false);
          this.formOpen.set(false);
          this.lists.update((ls) => ls.map((x) => (x.id === l.id ? l : x)));
          const g = this.grid();
          if (g && g.list.id === l.id) this.grid.set({ ...g, list: l });
          this.flash('Lista actualizada');
        },
        error: (e) => { this.saving.set(false); this.formError.set(errorMessage(e)); },
      });
      return;
    }
    from(this.preview()).pipe(concatMap((r) => this.api.createPriceList(r)), toArray()).subscribe({
      next: (created) => {
        this.saving.set(false);
        this.formOpen.set(false);
        this.loadLists();
        if (created.length === 1) this.openGrid(created[0].id);
        else this.flash(`${created.length} listas creadas`);
      },
      error: (e) => { this.saving.set(false); this.formError.set(errorMessage(e)); this.loadLists(); },
    });
  }

  protected confirmDelete(l: PriceList) {
    this.saving.set(true);
    this.api.deletePriceList(l.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.toDelete.set(null);
        this.lists.update((ls) => ls.filter((x) => x.id !== l.id));
        this.flash(`${l.code} eliminada`);
      },
      error: (e) => { this.saving.set(false); this.toDelete.set(null); this.error.set(errorMessage(e)); },
    });
  }

  protected rangeLabel(l: PriceList) {
    const f = (s: string) => s.split('-').reverse().join('/');
    return l.endDate ? `del ${f(l.startDate)} al ${f(l.endDate)}` : `desde el ${f(l.startDate)}, sin fecha de fin`;
  }

  protected onEscape() {
    if (this.toDelete() || this.confirmingLeave()) return; // el diálogo de confirmación se cierra solo con Esc
    if (this.formOpen()) this.formOpen.set(false);
  }

  protected onUnload(ev: BeforeUnloadEvent) {
    if (this.changes().length) ev.preventDefault();
  }

  private flash(text: string) {
    this.toast.ok(text);
  }
}
