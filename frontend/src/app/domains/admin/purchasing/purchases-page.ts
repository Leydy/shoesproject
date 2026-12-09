import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { FormArray, FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { todayIso } from '../../../core/dates';
import {
  Bale,
  DOCUMENT_TYPES,
  Installment,
  InstallmentStatus,
  PaymentMethodConfig,
  Purchase,
  PurchaseFilter,
  PurchasePage,
  PurchaseSort,
  PurchaseStats,
  PurchaseStatus,
  Supplier,
  TaxAffectation,
} from '../../../core/models';
import { distinctOperations, operationAvailable, operationError, operationRequired } from '../../../core/validators/payments';
import { Autocomplete } from '../../../shared/ui/autocomplete';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';
import { PurchaseForm } from './purchase-form';

export const PURCHASE_STATUS_STYLE: Record<PurchaseStatus, string> = {
  PENDIENTE: 'bg-amber-100 text-amber-800',
  PARCIAL: 'bg-sky-100 text-sky-700',
  PAGADA: 'bg-green-100 text-green-700',
  ANULADA: 'bg-slate-200 text-slate-500 line-through',
};

export const INSTALLMENT_STYLE: Record<InstallmentStatus, string> = {
  PAGADA: 'bg-green-100 text-green-700',
  PARCIAL: 'bg-sky-100 text-sky-700',
  PENDIENTE: 'bg-amber-100 text-amber-800',
  VENCIDA: 'bg-rose-100 text-rose-700',
};

export function installmentLabel(c: { status: InstallmentStatus; daysOverdue?: number }): string {
  switch (c.status) {
    case 'PAGADA':
      return 'Pagada';
    case 'PARCIAL':
      return 'A medias';
    case 'VENCIDA':
      return 'Vencida hace ' + c.daysOverdue + ' d';
    default:
      return 'Pendiente';
  }
}

const today = todayIso;

type FilterKey = keyof PurchaseFilter;

const EMPTY_FILTER: PurchaseFilter = {
  q: '', supplierId: null, status: '', condition: '', documentType: '', from: '', to: '', due: '',
  minTotal: null, maxTotal: null, balance: '', baleId: null, paymentMethodId: null, lot: '',
};

const STATUS_LABEL: Record<PurchaseStatus, string> = { PENDIENTE: 'Pendiente', PARCIAL: 'Pago parcial', PAGADA: 'Pagada', ANULADA: 'Anulada' };
const STATUS_TAG: Record<PurchaseStatus, string> = { PENDIENTE: 'tag-amber', PARCIAL: 'tag-blue', PAGADA: 'tag-green', ANULADA: 'tag-stone' };
const STATUS_DOT: Record<PurchaseStatus, string> = { PENDIENTE: 'bg-amber-500', PARCIAL: 'bg-blue-500', PAGADA: 'bg-emerald-500', ANULADA: 'bg-stone-400' };
const DUE_LABEL = { OVERDUE: 'Vencidas', SOON: 'Vencen en 7 días', LATER: 'Vencen después' } as const;
const DOC_LABEL = (d: string) => d.replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Fecha local desplazada n días (AAAA-MM-DD). */
function isoOffset(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

@Component({
  selector: 'app-purchases-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, CurrencyPipe, DatePipe, RouterLink, AdminIcon, Tooltip, Autocomplete, PurchaseForm],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Compras</h1>
        <p class="mt-1 text-sm text-stone-500">Lo que compras entra a tu stock. Si pagas al crédito, lo divides en cuotas y te avisamos cuándo pagar.</p>
      </div>
      @if (!showForm()) {
        <div class="flex gap-2">
          <button class="btn-ghost" appTooltip="Descargar las compras filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !total()">
            @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
            @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
            Exportar
          </button>
          <button class="btn-primary" (click)="newPurchase()"><app-admin-icon name="plus" cls="h-4 w-4" /> Registrar compra</button>
        </div>
      }
    </div>

    <!-- ====================== Nueva compra ====================== -->
    @if (showForm()) {
      <app-purchase-form (saved)="onCreated($event)" (cancelled)="showForm.set(false)" animate.leave="anim-fade-out" />
    } @else {
    <div animate.enter="anim-fade-in">

    <!-- Indicadores (al hacer clic filtran) -->
    <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      @for (k of kpis(); track k.key; let i = $index) {
        <button type="button" class="card kpi text-left" [class.kpi-on]="k.on" (click)="k.apply()" [appTooltip]="k.tip"
                animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 50">
          <span class="flex items-center justify-between">
            <span class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{{ k.label }}</span>
            <app-admin-icon [name]="k.icon" cls="h-4 w-4 text-stone-400" />
          </span>
          @if (stats()) {
            <span class="mt-2 block text-2xl font-bold tracking-tight" [class]="k.color">{{ k.value }}</span>
          } @else {
            <span class="skeleton mt-3 block h-6 w-20"></span>
          }
          <span class="mt-1 block text-xs text-stone-500">{{ k.sub }}</span>
        </button>
      }
    </div>

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <div class="relative min-w-64 flex-1">
          <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input class="input pl-9 pr-9" placeholder="Código, comprobante, proveedor, RUC, n.° operación o lote"
                 [ngModel]="search()" (ngModelChange)="onSearch($event)" aria-label="Buscar compras" />
          @if (search()) {
            <button class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700"
                    appTooltip="Limpiar búsqueda" (click)="onSearch('', true)" animate.enter="anim-fade-in" animate.leave="anim-fade-out">
              <app-admin-icon name="x" cls="h-4 w-4" />
            </button>
          }
        </div>

        <div class="w-64">
          <app-autocomplete [items]="suppliers()" [label]="supplierLabel" [sublabel]="supplierSub" placeholder="Todos los proveedores"
                            [ngModel]="filter().supplierId" (ngModelChange)="set('supplierId', $event)" />
        </div>
        <select class="input w-auto" [ngModel]="filter().status" (ngModelChange)="set('status', $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          @for (s of statuses; track s) { <option [value]="s">{{ statusLabel[s] }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="filter().condition" (ngModelChange)="set('condition', $event)" aria-label="Condición">
          <option value="">Contado y crédito</option>
          <option value="CONTADO">Al contado</option>
          <option value="CREDITO">Al crédito</option>
        </select>

        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Fechas, vencimiento, saldo, comprobante, importe, fardo, forma de pago y lote'"
                [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) {
            <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span>
          }
        </button>

        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="pp-sort">Ordenar</label>
          <select id="pp-sort" class="input w-auto" [ngModel]="sortKey()" (ngModelChange)="setSortKey($event)">
            <option value="issueDate:desc">Más recientes</option>
            <option value="issueDate:asc">Más antiguas</option>
            <option value="dueDate:asc">Vencen primero</option>
            <option value="balance:desc">Mayor saldo</option>
            <option value="total:desc">Mayor importe</option>
            <option value="total:asc">Menor importe</option>
            <option value="supplier:asc">Proveedor (A–Z)</option>
            <option value="code:desc">Código</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()">
            <app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" />
          </button>
        </div>
      </div>

      <!-- Filtros avanzados -->
      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div class="sm:col-span-2">
            <span class="label">Fecha de emisión</span>
            <div class="flex flex-wrap items-center gap-2">
              <input class="input w-40" type="date" aria-label="Emitidas desde" [ngModel]="filter().from" (ngModelChange)="set('from', $event ?? '')" />
              <span class="text-stone-400">–</span>
              <input class="input w-40" type="date" aria-label="Emitidas hasta" [ngModel]="filter().to" (ngModelChange)="set('to', $event ?? '')" />
              <div class="flex gap-1">
                @for (r of ranges; track r.label) {
                  <button type="button" class="quick" [class.quick-on]="filter().from === r.from() && filter().to === r.to()" (click)="setRange(r.from(), r.to())">{{ r.label }}</button>
                }
              </div>
            </div>
            @if (dateError()) { <p class="mt-1 text-xs text-red-600" animate.enter="anim-rise-in">«Desde» no puede ser posterior a «Hasta».</p> }
          </div>
          <div class="sm:col-span-2">
            <span class="label">Vencimiento</span>
            <div class="seg">
              <button type="button" [class.seg-on]="!filter().due" (click)="set('due', '')">Todos</button>
              <button type="button" [class.seg-on]="filter().due === 'OVERDUE'" (click)="set('due', 'OVERDUE')">Vencidas</button>
              <button type="button" [class.seg-on]="filter().due === 'SOON'" (click)="set('due', 'SOON')">Próximos 7 días</button>
              <button type="button" [class.seg-on]="filter().due === 'LATER'" (click)="set('due', 'LATER')">Más adelante</button>
            </div>
          </div>
          <div>
            <span class="label">Saldo</span>
            <div class="seg">
              <button type="button" [class.seg-on]="!filter().balance" (click)="set('balance', '')">Todos</button>
              <button type="button" [class.seg-on]="filter().balance === 'WITH'" (click)="set('balance', 'WITH')">Por pagar</button>
              <button type="button" [class.seg-on]="filter().balance === 'WITHOUT'" (click)="set('balance', 'WITHOUT')">Pagadas</button>
            </div>
          </div>
          <div>
            <label class="label" for="pp-doc">Comprobante</label>
            <select id="pp-doc" class="input" [ngModel]="filter().documentType" (ngModelChange)="set('documentType', $event)">
              <option value="">Todos</option>
              @for (d of documentTypes; track d) { <option [value]="d">{{ docLabel(d) }}</option> }
            </select>
          </div>
          <div class="sm:col-span-2">
            <span class="label">Importe total (S/)</span>
            <div class="flex items-center gap-2">
              <input class="input" type="number" min="0" step="0.01" placeholder="Desde" aria-label="Importe desde"
                     [ngModel]="filter().minTotal" (ngModelChange)="setAmount('minTotal', $event)" />
              <span class="text-stone-400">–</span>
              <input class="input" type="number" min="0" step="0.01" placeholder="Hasta" aria-label="Importe hasta"
                     [ngModel]="filter().maxTotal" (ngModelChange)="setAmount('maxTotal', $event)" />
            </div>
            @if (amountError()) { <p class="mt-1 text-xs text-red-600" animate.enter="anim-rise-in">«Desde» no puede ser mayor que «Hasta».</p> }
          </div>
          <div>
            <span class="label">Fardo comprado</span>
            <app-autocomplete [items]="bales()" [label]="baleLabel" [sublabel]="baleSub" placeholder="Cualquier fardo"
                              [ngModel]="filter().baleId" (ngModelChange)="set('baleId', $event)" />
          </div>
          <div>
            <label class="label" for="pp-pm">Pagada con</label>
            <select id="pp-pm" class="input" [ngModel]="filter().paymentMethodId" (ngModelChange)="set('paymentMethodId', $event)">
              <option [ngValue]="null">Cualquier forma de pago</option>
              @for (m of allMethods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
            </select>
          </div>
          <div>
            <label class="label" for="pp-lot">Lote</label>
            <input id="pp-lot" class="input font-mono uppercase" placeholder="L-000123" [ngModel]="lotSearch()" (ngModelChange)="onLot($event)" />
          </div>
        </div>
      }

      <!-- Filtros aplicados -->
      @if (chips().length) {
        <div class="flex flex-wrap items-center gap-2 border-t border-stone-100 px-3 py-2.5" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <span class="text-xs text-stone-500">Filtros:</span>
          @for (c of chips(); track c.key) {
            <span class="filter-chip" animate.enter="anim-pop-in" animate.leave="anim-scale-out">
              {{ c.label }}
              <button type="button" [appTooltip]="'Quitar filtro «' + c.label + '»'" (click)="clear(c.keys)">
                <app-admin-icon name="x" cls="h-3 w-3" />
              </button>
            </span>
          }
          <button type="button" class="text-xs font-semibold text-stone-700 underline underline-offset-2 hover:text-stone-950" (click)="clearAll()">Limpiar todo</button>
        </div>
      }
    </div>

    @if (message()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" animate.enter="anim-rise-in" animate.leave="anim-fade-out" role="status">
        <app-admin-icon name="check-circle" cls="h-4 w-4" /> {{ message() }}
        <button class="ml-auto text-emerald-700 hover:text-emerald-900" appTooltip="Cerrar" (click)="message.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }
    @if (error() && !selected()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <!-- Tabla -->
    <div class="card relative overflow-hidden">
      @if (loading() && data()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && data()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="toggleSort('code')" appTooltip="Ordenar por código">Código <app-admin-icon [name]="sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('issueDate')" appTooltip="Ordenar por fecha de emisión">Emisión <app-admin-icon [name]="sortIcon('issueDate')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('supplier')" appTooltip="Ordenar por proveedor">Proveedor <app-admin-icon [name]="sortIcon('supplier')" cls="h-3.5 w-3.5" /></button></th>
              <th>Comprobante</th>
              <th><button class="th-sort" (click)="toggleSort('dueDate')" appTooltip="Ordenar por vencimiento">Condición <app-admin-icon [name]="sortIcon('dueDate')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="toggleSort('total')" appTooltip="Ordenar por importe">Total <app-admin-icon [name]="sortIcon('total')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort" (click)="toggleSort('balance')" appTooltip="Ordenar por saldo">Saldo <app-admin-icon [name]="sortIcon('balance')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!data()) {
              @for (i of skeletonRows; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8, 9]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (p of data()!.content; track p.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" class="cursor-pointer hover:bg-stone-50"
                    [class.row-off]="p.status === 'ANULADA'" [class.row-sel]="selected()?.id === p.id" (click)="open(p.id)">
                  <td class="whitespace-nowrap font-mono text-[13px] font-semibold text-stone-900">{{ p.code }}</td>
                  <td class="whitespace-nowrap tabular-nums">{{ p.issueDate | date: 'dd/MM/yyyy' }}</td>
                  <td>
                    <span class="block font-semibold text-stone-900">{{ p.supplierName }}</span>
                    <span class="font-mono text-xs text-stone-500">{{ p.supplierDocument }}</span>
                  </td>
                  <td class="whitespace-nowrap text-xs">
                    <span class="doc-badge">{{ docShort(p.documentType) }}</span>
                    <span class="ml-1.5 font-mono text-stone-700">{{ p.documentNumber || '—' }}</span>
                  </td>
                  <td class="whitespace-nowrap text-xs">
                    @if (p.paymentCondition === 'CONTADO') { <span class="tag tag-stone">Contado</span> }
                    @else { <span class="tag tag-blue">Crédito{{ creditCount(p) > 1 ? ' · ' + creditCount(p) + ' cuotas' : '' }}</span> }
                    @if (p.dueDate && (p.status === 'PENDIENTE' || p.status === 'PARCIAL')) {
                      <span class="mt-1 flex items-center gap-1" [class.font-semibold]="p.daysOverdue" [class.text-red-700]="p.daysOverdue" [class.text-stone-500]="!p.daysOverdue">
                        <app-admin-icon name="clock" cls="h-3 w-3" />
                        {{ p.daysOverdue ? 'Vencida hace ' + p.daysOverdue + ' d' : 'Vence ' + (p.dueDate | date: 'dd/MM/yyyy') }}
                      </span>
                    }
                  </td>
                  <td class="whitespace-nowrap text-right tabular-nums">{{ p.total | currency: 'PEN' : 'S/ ' }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums"
                      [class.text-red-700]="p.balance > 0 && p.status !== 'ANULADA'" [class.text-stone-400]="!p.balance || p.status === 'ANULADA'">
                    {{ p.status === 'ANULADA' ? '—' : (p.balance | currency: 'PEN' : 'S/ ') }}
                  </td>
                  <td>
                    <span class="tag" [class]="statusTag[p.status]">
                      <span class="h-1.5 w-1.5 rounded-full" [class]="statusDot[p.status]"></span> {{ statusLabel[p.status] }}
                    </span>
                  </td>
                  <td (click)="$event.stopPropagation()">
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" appTooltip="Ver detalle" (click)="open(p.id)"><app-admin-icon name="doc" cls="h-4 w-4" /></button>
                      @if (p.balance > 0 && p.status !== 'ANULADA') {
                        <button class="icon-btn hover:!text-emerald-700" appTooltip="Registrar pago" (click)="open(p.id, true)"><app-admin-icon name="cash" cls="h-4 w-4" /></button>
                      } @else { <span class="h-8 w-8" aria-hidden="true"></span> }
                      <a class="icon-btn" routerLink="/admin/payables" appTooltip="Ver en cuotas por pagar"><app-admin-icon name="calendar" cls="h-4 w-4" /></a>
                      <button class="icon-btn hover:!bg-red-50 hover:!text-red-700" (click)="askVoid(p)" [disabled]="p.status === 'ANULADA'"
                              [appTooltip]="p.status === 'ANULADA' ? 'Ya está anulada' : p.paid > 0 ? 'Tiene pagos: anúlalos primero' : 'Anular compra'">
                        <app-admin-icon name="x-circle" cls="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="9">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="cart" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna compra coincide con los filtros' : 'Aún no registras compras' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Registra la primera para que entre a tu stock.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="newPurchase()"><app-admin-icon name="plus" cls="h-4 w-4" /> Registrar compra</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      <!-- Paginación -->
      @if (data(); as d) {
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-4 py-3 text-sm">
          <div class="flex flex-wrap items-center gap-3 text-stone-600">
            <span>
              @if (d.totalElements) { Mostrando <b class="text-stone-900">{{ from() }}–{{ to() }}</b> de <b class="text-stone-900">{{ d.totalElements }}</b> }
              @else { Sin resultados }
            </span>
            @if (d.totalElements) {
              <span class="hidden h-4 w-px bg-stone-300 sm:block"></span>
              <span appTooltip="Suma de todas las compras filtradas (sin anuladas)">Total <b class="text-stone-900">{{ d.sumTotal | currency: 'PEN' : 'S/ ' }}</b>
                · saldo <b [class.text-red-700]="d.sumBalance > 0" [class.text-stone-900]="!d.sumBalance">{{ d.sumBalance | currency: 'PEN' : 'S/ ' }}</b></span>
            }
            <span class="hidden h-4 w-px bg-stone-300 sm:block"></span>
            <label class="hidden items-center gap-2 sm:flex">
              Filas
              <select class="input w-auto !py-1" [ngModel]="size()" (ngModelChange)="setSize($event)">
                @for (n of pageSizes; track n) { <option [ngValue]="n">{{ n }}</option> }
              </select>
            </label>
          </div>
          <nav class="flex items-center gap-1" aria-label="Paginación">
            <button class="pg" [disabled]="page() === 0" (click)="go(0)" appTooltip="Primera página"><app-admin-icon name="chevron-first" cls="h-4 w-4" /></button>
            <button class="pg" [disabled]="page() === 0" (click)="go(page() - 1)" appTooltip="Página anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
            @for (n of pages(); track $index) {
              @if (n === -1) { <span class="px-1 text-stone-400">…</span> }
              @else { <button class="pg" [class.pg-on]="n === page()" (click)="go(n)" [attr.aria-current]="n === page() ? 'page' : null">{{ n + 1 }}</button> }
            }
            <button class="pg" [disabled]="page() >= d.totalPages - 1" (click)="go(page() + 1)" appTooltip="Página siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
            <button class="pg" [disabled]="page() >= d.totalPages - 1" (click)="go(d.totalPages - 1)" appTooltip="Última página"><app-admin-icon name="chevron-last" cls="h-4 w-4" /></button>
          </nav>
        </div>
      }
    </div>
    </div>
    }

    <!-- ====================== Detalle (panel lateral) ====================== -->
    @if (selected(); as p) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="closeDetail()"></div>
        <aside class="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" [attr.aria-label]="'Compra ' + p.code">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Compra</p>
              <h2 class="flex items-center gap-2 font-mono text-lg font-bold text-stone-900">{{ p.code }}
                <span class="tag font-sans" [class]="statusTag[p.status]"><span class="h-1.5 w-1.5 rounded-full" [class]="statusDot[p.status]"></span> {{ statusLabel[p.status] }}</span>
              </h2>
              <p class="mt-0.5 text-sm text-stone-600">{{ p.supplierName }} · <span class="font-mono">{{ p.supplierDocument }}</span></p>
              <p class="text-xs text-stone-500">{{ docLabel(p.documentType) }} {{ p.documentNumber }} · {{ p.issueDate | date: 'dd/MM/yyyy' }}
                · {{ p.paymentCondition === 'CONTADO' ? 'Al contado' : 'Al crédito' }}</p>
            </div>
            <button class="icon-btn" appTooltip="Cerrar (Esc)" (click)="closeDetail()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>

          <div class="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
            <div class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded border border-stone-200 p-2.5"><p class="text-[10.5px] uppercase tracking-wider text-stone-500">Total</p><p class="mt-0.5 text-base font-bold tabular-nums">{{ p.total | currency: 'PEN' : 'S/ ' }}</p></div>
              <div class="rounded border border-emerald-200 bg-emerald-50/50 p-2.5"><p class="text-[10.5px] uppercase tracking-wider text-stone-500">Pagado</p><p class="mt-0.5 text-base font-bold tabular-nums text-emerald-700">{{ p.paid | currency: 'PEN' : 'S/ ' }}</p></div>
              <div class="rounded border p-2.5" [class.border-red-200]="p.balance > 0" [class.bg-red-50]="p.balance > 0" [class.border-stone-200]="!p.balance">
                <p class="text-[10.5px] uppercase tracking-wider text-stone-500">Saldo</p><p class="mt-0.5 text-base font-bold tabular-nums" [class.text-red-700]="p.balance > 0">{{ p.balance | currency: 'PEN' : 'S/ ' }}</p></div>
            </div>

            <section>
              <p class="sec">Fardos</p>
              <div class="overflow-hidden rounded border border-stone-200">
                <table class="table">
                  <thead><tr><th>Fardo</th><th class="text-right">Cant.</th><th class="text-right">C. unit.</th><th class="text-right">Subtotal</th></tr></thead>
                  <tbody>
                    @for (i of p.items; track $index) {
                      <tr>
                        <td><span class="font-semibold text-stone-900">{{ i.baleCode }}</span><span class="text-xs text-stone-500"> · {{ i.baleName }}</span>
                          @if (i.taxAffectationCode) { <span class="block text-[11px] text-stone-500" [appTooltip]="affName(i.taxAffectationCode)">Afect. {{ i.taxAffectationCode }}{{ i.igv ? ' · IGV S/ ' + i.igv.toFixed(2) : '' }}</span> }
                          @if (i.lots?.length) {
                            <span class="mt-1 flex flex-wrap gap-1">
                              @for (l of i.lots; track l.id) {
                                <span class="lot-chip" [appTooltip]="l.expiresAt ? 'Vence el ' + (l.expiresAt | date: 'dd/MM/yyyy') : 'Sin vencimiento'">{{ l.code }} · {{ l.quantity }} u.</span>
                              }
                            </span>
                          } @else if (i.lotCode) { <span class="lot-chip mt-1 inline-block">{{ i.lotCode }}</span> }
                        </td>
                        <td class="text-right tabular-nums">{{ i.quantity }}</td>
                        <td class="text-right tabular-nums">{{ i.unitCost | currency: 'PEN' : 'S/ ' : '1.2-4' }}</td>
                        <td class="text-right tabular-nums">{{ i.subtotal | currency: 'PEN' : 'S/ ' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              @if (p.taxSummary; as t) {
                <dl class="ml-auto mt-2 grid w-64 grid-cols-[1fr_auto] gap-x-4 text-xs text-stone-500">
                  @if (t.taxed) { <dt>Op. gravadas</dt><dd class="text-right tabular-nums">{{ t.taxed | currency: 'PEN' : 'S/ ' }}</dd> }
                  @if (t.exempt) { <dt>Op. exoneradas</dt><dd class="text-right tabular-nums">{{ t.exempt | currency: 'PEN' : 'S/ ' }}</dd> }
                  @if (t.unaffected) { <dt>Op. inafectas</dt><dd class="text-right tabular-nums">{{ t.unaffected | currency: 'PEN' : 'S/ ' }}</dd> }
                  @if (t.export) { <dt>Op. exportación</dt><dd class="text-right tabular-nums">{{ t.export | currency: 'PEN' : 'S/ ' }}</dd> }
                  <dt>IGV</dt><dd class="text-right tabular-nums">{{ t.igv | currency: 'PEN' : 'S/ ' }}</dd>
                </dl>
              }
            </section>

            @if (p.installments.length) {
              <section>
                <p class="sec">Cuotas</p>
                <div class="space-y-1">
                  @for (c of p.installments; track c.number) {
                    <div class="flex items-center gap-2 rounded border border-stone-200 px-2.5 py-2">
                      <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-100 text-xs font-bold">{{ isAdvance(p, c) ? 'A' : c.number - (hasAdvance(p) ? 1 : 0) }}</span>
                      <div class="flex-1">
                        @if (isAdvance(p, c)) { <p><b>{{ c.amount | currency: 'PEN' : 'S/ ' }}</b> · adelanto del {{ c.dueDate | date: 'dd/MM/yyyy' }}</p> }
                        @else { <p><b>{{ c.amount | currency: 'PEN' : 'S/ ' }}</b> · vence {{ c.dueDate | date: 'dd/MM/yyyy' }}</p> }
                        @if (c.paid > 0 && c.balance > 0) { <p class="text-xs text-stone-500">Pagado {{ c.paid | currency: 'PEN' : 'S/ ' }} · falta {{ c.balance | currency: 'PEN' : 'S/ ' }}</p> }
                      </div>
                      <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="instStyle[c.status]">{{ instLabel(c) }}</span>
                    </div>
                  }
                </div>
              </section>
            } @else if (p.dueDate) {
              <p class="text-xs">Vencimiento: <b>{{ p.dueDate | date: 'dd/MM/yyyy' }}</b>{{ p.daysOverdue ? ' · ' + p.daysOverdue + ' días vencida' : '' }}</p>
            }

            <section>
              <p class="sec">Pagos</p>
              @for (pay of p.payments; track pay.id) {
                <div class="mb-1 flex items-center gap-2 rounded border border-stone-200 px-2.5 py-2" [class.opacity-50]="!pay.active">
                  <div class="flex-1">
                    <p [class.line-through]="!pay.active"><b>{{ pay.amount | currency: 'PEN' : 'S/ ' }}</b> · {{ pay.paymentMethodName ?? pay.method.replace('_', ' / ') }}</p>
                    <p class="text-xs text-stone-500">{{ pay.code }} · {{ pay.paymentDate | date: 'dd/MM/yyyy' }}{{ pay.reference ? ' · Op. ' + pay.reference : '' }}{{ pay.active ? '' : ' · ANULADO' }}</p>
                  </div>
                  @if (pay.active && p.status !== 'ANULADA') {
                    <button class="icon-btn hover:!bg-red-50 hover:!text-red-700" appTooltip="Anular este pago" (click)="askVoidPayment(pay.id, pay.code)"><app-admin-icon name="x-circle" cls="h-4 w-4" /></button>
                  }
                </div>
              } @empty { <p class="text-xs text-stone-400">Sin pagos.</p> }
            </section>

            @if (p.balance > 0 && p.status !== 'ANULADA') {
              <form class="space-y-3 rounded border border-stone-300 bg-stone-50 p-4" [formGroup]="payForm" (ngSubmit)="pay(p)" animate.enter="anim-rise-in">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="cash" cls="h-4 w-4" /> Registrar pago</p>
                  <input id="pay-date" class="input w-40" type="date" formControlName="paymentDate" [max]="todayStr" aria-label="Fecha de pago" />
                </div>
                <div class="flex flex-wrap gap-1.5">
                  @if (nextInstallment(p); as c) {
                    <button type="button" class="quick" (click)="setPayTarget(c.balance)">Próxima cuota ({{ c.balance | currency: 'PEN' : 'S/ ' }})</button>
                  }
                  <button type="button" class="quick" (click)="setPayTarget(p.balance)">Todo el saldo</button>
                </div>

                <div formArrayName="lines" class="space-y-2">
                  @for (g of payLines.controls; track g; let i = $index) {
                    <div class="grid grid-cols-[1fr_6.5rem_1fr_auto] items-start gap-2" [formGroupName]="i" animate.enter="anim-rise-in" animate.leave="anim-fade-out">
                      <select class="input" formControlName="paymentMethodId" aria-label="Forma de pago" (change)="g.controls['reference'].updateValueAndValidity()">
                        @for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
                      </select>
                      <input class="input text-right tabular-nums" [id]="'pay-amount-' + i" type="number" step="0.01" min="0.01" formControlName="amount" aria-label="Monto" />
                      <div>
                        <input class="input font-mono" formControlName="reference" [placeholder]="lineNeedsRef(g) ? 'N.° operación *' : 'N.° operación (no aplica)'"
                               [class.!border-red-500]="!!lineRefError(g)" aria-label="N.° de operación" />
                        @if (g.controls['reference'].pending) { <p class="mt-1 text-xs text-stone-500">Verificando…</p> }
                        @if (lineRefError(g); as e) { <p class="mt-1 text-xs text-red-600" animate.enter="anim-rise-in">{{ e }}</p> }
                      </div>
                      <button type="button" class="icon-btn hover:!bg-red-50 hover:!text-red-700" appTooltip="Quitar esta forma de pago" [disabled]="payLines.length === 1" (click)="removePayLine(i)">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  }
                </div>
                @if (payLines.errors?.['duplicateOperation']; as dup) { <p class="text-xs text-red-600">El n.° de operación {{ dup }} está repetido.</p> }
                <button type="button" class="text-xs font-semibold text-stone-700 underline underline-offset-2 hover:text-stone-950" (click)="addPayLine(p)" [disabled]="payLines.length >= 10">
                  + Agregar otra forma de pago (Yape, Plin, efectivo…)
                </button>

                <div class="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                  <div class="text-xs text-stone-600">
                    Total a pagar <b class="text-base tabular-nums text-stone-900">{{ payTotal() | currency: 'PEN' : 'S/ ' }}</b>
                    @if (payTotal() > p.balance + 0.005) { <span class="block font-semibold text-red-600">Supera el saldo ({{ p.balance | currency: 'PEN' : 'S/ ' }})</span> }
                    @else if (payTotal() > 0) { <span class="block">Quedará debiendo {{ p.balance - payTotal() | currency: 'PEN' : 'S/ ' }}</span> }
                  </div>
                  <button class="btn-primary" [disabled]="payForm.invalid || payForm.pending || busy() || payTotal() <= 0 || payTotal() > p.balance + 0.005">
                    @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                    @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
                    Registrar pago
                  </button>
                </div>
              </form>
            }

            @if (error()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}</p>
            }
          </div>

          @if (p.status !== 'ANULADA') {
            <footer class="flex justify-end border-t border-stone-200 bg-stone-50 px-5 py-3">
              <button class="btn-ghost text-red-700" (click)="askVoid(p)"><app-admin-icon name="x-circle" cls="h-4 w-4" /> Anular compra</button>
            </footer>
          }
        </aside>
      </div>
    }

    <!-- Confirmación -->
    @if (confirming(); as c) {
      <div class="fixed inset-0 z-[60] flex items-center justify-center p-4" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/40" animate.enter="anim-fade-in" (click)="confirming.set(null)"></div>
        <div class="relative w-full max-w-md rounded-md bg-white p-6 shadow-2xl" animate.enter="anim-scale-in" role="alertdialog" aria-modal="true">
          <div class="flex gap-4">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><app-admin-icon name="x-circle" cls="h-5 w-5" /></span>
            <div>
              <h2 class="text-lg font-bold text-stone-900">{{ c.title }}</h2>
              <p class="mt-1 text-sm text-stone-600">{{ c.text }}</p>
            </div>
          </div>
          <div class="mt-6 flex justify-end gap-2">
            <button class="btn-ghost" (click)="confirming.set(null)">{{ c.run ? 'Cancelar' : 'Entendido' }}</button>
            @if (c.run) {
              <button class="btn !bg-red-600 text-white hover:!bg-red-700" (click)="c.run()" [disabled]="busy()">
                @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                {{ c.action }}
              </button>
            }
          </div>
        </div>
      </div>
    }

    <!-- Aviso -->
    @if (toast(); as t) {
      <div class="fixed bottom-6 right-6 z-[70] flex items-center gap-3 rounded-md bg-stone-900 px-4 py-3 text-sm text-white shadow-xl"
           animate.enter="anim-toast-in" animate.leave="anim-sink-out" role="status">
        <span [class.text-emerald-400]="t.kind === 'ok'" [class.text-amber-400]="t.kind !== 'ok'"><app-admin-icon [name]="t.kind === 'ok' ? 'check-circle' : 'warning'" cls="h-5 w-5" /></span>
        {{ t.text }}
      </div>
    }
  `,
  styles: `
    .adv-on { border-color: #1c1917 !important; }
    .kpi { padding: 1rem 1.1rem; transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s; }
    .kpi:hover { border-color: #a8a29e; transform: translateY(-1px); }
    .kpi-on { border-color: #1c1917 !important; box-shadow: inset 0 0 0 1px #1c1917 !important; }
    .icon-btn {
      display: inline-flex; height: 2rem; width: 2rem; align-items: center; justify-content: center;
      border-radius: 4px; color: #57534e; transition: background 0.15s, color 0.15s;
    }
    .icon-btn:hover:not(:disabled) { background: #f5f5f4; color: #0c0a09; }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .th-sort { display: inline-flex; align-items: center; gap: 0.3rem; text-transform: inherit; letter-spacing: inherit; font-weight: inherit; }
    .th-sort:hover { color: #0c0a09; }
    .doc-badge {
      display: inline-block; min-width: 2.2rem; border-radius: 3px; background: #eff6ff; padding: 0.1rem 0.35rem;
      text-align: center; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; color: #1d4ed8;
    }
    .tag {
      display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 999px; padding: 0.15rem 0.6rem;
      font-size: 11.5px; font-weight: 500; white-space: nowrap;
    }
    .tag-green { background: #ecfdf5; color: #047857; }
    .tag-stone { background: #f5f5f4; color: #57534e; }
    .tag-blue { background: #eff6ff; color: #1d4ed8; }
    .tag-amber { background: #fffbeb; color: #b45309; }
    .row-off td { color: #78716c; }
    .row-off td:not(:last-child) { opacity: 0.7; }
    .row-sel td { background: #fafaf9; }
    .row-sel td:first-child { box-shadow: inset 3px 0 0 #1c1917; }
    .seg { display: inline-flex; width: 100%; border: 1px solid #d6d3d1; border-radius: 4px; overflow: hidden; }
    .seg button { flex: 1; padding: 0.45rem 0.5rem; font-size: 12.5px; color: #44403c; transition: background 0.15s, color 0.15s; }
    .seg button + button { border-left: 1px solid #d6d3d1; }
    .seg button:hover:not(.seg-on) { background: #fafaf9; }
    .seg .seg-on { background: #1c1917; color: #fff; }
    .quick { border: 1px solid #d6d3d1; border-radius: 999px; padding: 0.25rem 0.65rem; font-size: 12px; color: #44403c; background: #fff; transition: all 0.15s; }
    .quick:hover { border-color: #78716c; }
    .quick-on { background: #1c1917; border-color: #1c1917; color: #fff; }
    .filter-chip {
      display: inline-flex; align-items: center; gap: 0.35rem; border: 1px solid #d6d3d1; border-radius: 999px;
      background: #fff; padding: 0.15rem 0.4rem 0.15rem 0.65rem; font-size: 12px; color: #292524;
    }
    .filter-chip button { border-radius: 999px; padding: 0.15rem; color: #78716c; }
    .filter-chip button:hover { background: #f5f5f4; color: #0c0a09; }
    .lot-chip { border-radius: 3px; background: #f5f3ff; padding: 0.05rem 0.4rem; font-family: ui-monospace, monospace; font-size: 11px; color: #6d28d9; }
    .sec { margin-bottom: 0.5rem; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.12em; color: #78716c; }
    .pg {
      display: inline-flex; height: 2rem; min-width: 2rem; align-items: center; justify-content: center; border-radius: 4px;
      border: 1px solid transparent; padding: 0 0.5rem; font-size: 13px; color: #44403c; transition: all 0.15s;
    }
    .pg:hover:not(:disabled):not(.pg-on) { border-color: #d6d3d1; background: #fff; }
    .pg:disabled { opacity: 0.35; cursor: not-allowed; }
    .pg-on { background: #1c1917; color: #fff; font-weight: 600; }
    .loading-bar {
      position: absolute; inset: 0 0 auto 0; z-index: 1; height: 2px;
      background: linear-gradient(90deg, transparent, #2563eb, transparent); background-size: 50% 100%;
      background-repeat: no-repeat; animation: bar 1s linear infinite;
    }
    @keyframes bar { from { background-position: -50% 0; } to { background-position: 150% 0; } }
  `,
})
export class PurchasesPage implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);
  private destroyRef = inject(DestroyRef);

  /** ?supplierId= (desde Proveedores). */
  readonly supplierId = input<string>();

  protected readonly statuses: PurchaseStatus[] = ['PENDIENTE', 'PARCIAL', 'PAGADA', 'ANULADA'];
  protected readonly statusLabel = STATUS_LABEL;
  protected readonly statusTag = STATUS_TAG;
  protected readonly statusDot = STATUS_DOT;
  protected readonly documentTypes = DOCUMENT_TYPES;
  protected readonly docLabel = DOC_LABEL;
  protected readonly instStyle = INSTALLMENT_STYLE;
  protected readonly instLabel = installmentLabel;
  protected readonly todayStr = today();
  protected readonly pageSizes = [10, 20, 50, 100];
  protected readonly skeletonRows = [1, 2, 3, 4, 5, 6];
  protected readonly ranges = [
    { label: 'Hoy', from: () => isoOffset(0), to: () => isoOffset(0) },
    { label: '7 días', from: () => isoOffset(-6), to: () => isoOffset(0) },
    { label: 'Este mes', from: () => isoOffset(0).slice(0, 8) + '01', to: () => isoOffset(0) },
  ];

  protected readonly supplierLabel = (s: Supplier) => s.name;
  protected readonly supplierSub = (s: Supplier) => s.documentNumber;
  protected readonly baleLabel = (b: Bale) => `${b.code} · ${b.name}`;
  protected readonly baleSub = (b: Bale) => `${b.categoryName} · ${b.grade}`;

  // Catálogos para filtros y detalle
  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly bales = signal<Bale[]>([]);
  protected readonly methods = signal<PaymentMethodConfig[]>([]);
  protected readonly allMethods = signal<PaymentMethodConfig[]>([]);
  protected readonly affectations = signal<TaxAffectation[]>([]);

  // Estado de la lista
  protected readonly filter = signal<PurchaseFilter>({ ...EMPTY_FILTER });
  protected readonly search = signal('');
  protected readonly lotSearch = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<PurchaseSort>('issueDate');
  protected readonly dir = signal<'asc' | 'desc'>('desc');
  protected readonly data = signal<PurchasePage | null>(null);
  protected readonly stats = signal<PurchaseStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly showAdvanced = signal(false);

  // Detalle, formularios y avisos
  protected readonly selected = signal<Purchase | null>(null);
  protected readonly showForm = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly confirming = signal<{ title: string; text: string; action: string; run: (() => void) | null } | null>(null);
  protected readonly toast = signal<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  private searchTimer?: ReturnType<typeof setTimeout>;
  private lotTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected readonly total = computed(() => this.data()?.totalElements ?? 0);
  protected readonly from = computed(() => (this.total() ? this.page() * this.size() + 1 : 0));
  protected readonly to = computed(() => Math.min((this.page() + 1) * this.size(), this.total()));
  protected readonly sortKey = computed(() => `${this.sort()}:${this.dir()}`);
  protected readonly dateError = computed(() => !!this.filter().from && !!this.filter().to && this.filter().from > this.filter().to);
  protected readonly amountError = computed(() => {
    const f = this.filter();
    return f.minTotal != null && f.maxTotal != null && f.minTotal > f.maxTotal;
  });
  protected readonly advancedCount = computed(() => {
    const f = this.filter();
    return [f.from || f.to, f.due, f.balance, f.documentType, f.minTotal ?? f.maxTotal, f.baleId, f.paymentMethodId, f.lot]
      .filter((v) => v !== '' && v != null).length;
  });

  /** Páginas a mostrar, con -1 como «…». */
  protected readonly pages = computed(() => {
    const total = this.data()?.totalPages ?? 0;
    const cur = this.page();
    if (total <= 7) return Array.from({ length: total }, (_, i) => i);
    const set = new Set([0, total - 1, cur - 1, cur, cur + 1].filter((p) => p >= 0 && p < total));
    const sorted = [...set].sort((a, b) => a - b);
    const out: number[] = [];
    sorted.forEach((p, i) => {
      if (i && p - sorted[i - 1] > 1) out.push(-1);
      out.push(p);
    });
    return out;
  });

  protected readonly chips = computed(() => {
    const f = this.filter();
    const money = (n: number) => 'S/ ' + n.toFixed(2);
    const date = (d: string) => d.split('-').reverse().join('/');
    const out: { key: string; keys: FilterKey[]; label: string }[] = [];
    if (f.q) out.push({ key: 'q', keys: ['q'], label: `«${f.q}»` });
    if (f.supplierId) out.push({ key: 'supplierId', keys: ['supplierId'], label: this.suppliers().find((s) => s.id === f.supplierId)?.name ?? 'Proveedor' });
    if (f.status) out.push({ key: 'status', keys: ['status'], label: STATUS_LABEL[f.status] });
    if (f.condition) out.push({ key: 'condition', keys: ['condition'], label: f.condition === 'CONTADO' ? 'Al contado' : 'Al crédito' });
    if (f.from || f.to) {
      out.push({ key: 'dates', keys: ['from', 'to'],
        label: f.from && f.to ? (f.from === f.to ? `Emitidas el ${date(f.from)}` : `${date(f.from)} – ${date(f.to)}`) : f.from ? `Desde ${date(f.from)}` : `Hasta ${date(f.to)}` });
    }
    if (f.due) out.push({ key: 'due', keys: ['due'], label: DUE_LABEL[f.due] });
    if (f.balance) out.push({ key: 'balance', keys: ['balance'], label: f.balance === 'WITH' ? 'Por pagar' : 'Pagadas' });
    if (f.documentType) out.push({ key: 'documentType', keys: ['documentType'], label: DOC_LABEL(f.documentType) });
    if (f.minTotal != null) out.push({ key: 'minTotal', keys: ['minTotal'], label: `Total ≥ ${money(f.minTotal)}` });
    if (f.maxTotal != null) out.push({ key: 'maxTotal', keys: ['maxTotal'], label: `Total ≤ ${money(f.maxTotal)}` });
    if (f.baleId) out.push({ key: 'baleId', keys: ['baleId'], label: 'Fardo ' + (this.bales().find((b) => b.id === f.baleId)?.code ?? '') });
    if (f.paymentMethodId) out.push({ key: 'pm', keys: ['paymentMethodId'], label: 'Pagada con ' + (this.allMethods().find((m) => m.id === f.paymentMethodId)?.name ?? '') });
    if (f.lot) out.push({ key: 'lot', keys: ['lot'], label: `Lote ${f.lot.toUpperCase()}` });
    return out;
  });

  protected readonly kpis = computed(() => {
    const s = this.stats();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const first = isoOffset(0).slice(0, 8) + '01';
    const monthOn = f.from === first && f.to === isoOffset(0);
    return [
      { key: 'month', label: 'Compras del mes', icon: 'cart', value: money.format(s?.monthTotal ?? 0), color: 'text-stone-900',
        sub: `${s?.monthCount ?? 0} compra(s) este mes`, tip: 'Filtrar las de este mes', on: monthOn,
        apply: () => (monthOn ? this.setRange('', '') : this.setRange(first, isoOffset(0))) },
      { key: 'open', label: 'Por pagar', icon: 'cash', value: money.format(s?.openBalance ?? 0), color: 'text-amber-700',
        sub: `${s?.openCount ?? 0} compra(s) con saldo`, tip: 'Filtrar compras con saldo', on: f.balance === 'WITH',
        apply: () => this.set('balance', f.balance === 'WITH' ? '' : 'WITH') },
      { key: 'overdue', label: 'Vencido', icon: 'warning', value: money.format(s?.overdueBalance ?? 0), color: 'text-red-700',
        sub: `${s?.overdueCount ?? 0} compra(s) vencidas`, tip: 'Filtrar compras vencidas', on: f.due === 'OVERDUE',
        apply: () => this.set('due', f.due === 'OVERDUE' ? '' : 'OVERDUE') },
      { key: 'soon', label: 'Vence en 7 días', icon: 'calendar', value: money.format(s?.soonBalance ?? 0), color: 'text-blue-700',
        sub: `${s?.soonCount ?? 0} compra(s) por vencer`, tip: 'Filtrar las que vencen esta semana', on: f.due === 'SOON',
        apply: () => this.set('due', f.due === 'SOON' ? '' : 'SOON') },
    ];
  });

  // ---- formulario de pago
  // Una o varias formas de pago (Yape + Plin + efectivo…) en un solo registro
  protected readonly payForm = this.fb.group({
    paymentDate: this.fb.nonNullable.control(today(), Validators.required),
    lines: this.fb.array<FormGroup>([], distinctOperations),
  });
  protected get payLines() {
    return this.payForm.controls.lines as FormArray<FormGroup>;
  }
  protected readonly payTotal = signal(0);

  constructor() {
    this.payForm.valueChanges.subscribe(() =>
      this.payTotal.set(Math.round(this.payLines.controls.reduce((t, g) => t + (Number(g.value.amount) || 0), 0) * 100) / 100));
  }

  private payLine(methodId: number | null, amount: number) {
    return this.fb.group({
      paymentMethodId: this.fb.control<number | null>(methodId, Validators.required),
      amount: this.fb.control<number | null>(amount > 0 ? amount : null, [Validators.required, Validators.min(0.01)]),
      reference: this.fb.nonNullable.control('', {
        validators: [operationRequired(() => this.methods())],
        asyncValidators: [operationAvailable(this.api, () => this.methods())],
      }),
    });
  }

  protected addPayLine(p: Purchase) {
    const used = this.payLines.controls.map((g) => Number(g.value.paymentMethodId));
    const free = this.methods().filter((m) => !used.includes(m.id));
    const method = (free.find((m) => m.kind !== 'EFECTIVO') ?? free[0] ?? this.methods()[0])?.id ?? null;
    this.payLines.push(this.payLine(method, Math.max(0, Math.round((p.balance - this.payTotal()) * 100) / 100)));
    setTimeout(() => document.getElementById('pay-amount-' + (this.payLines.length - 1))?.focus(), 50);
  }

  protected removePayLine(i: number) {
    if (this.payLines.length > 1) this.payLines.removeAt(i);
  }

  /** Ajusta la última forma de pago para que el total sea el indicado. */
  protected setPayTarget(total: number) {
    const last = this.payLines.at(this.payLines.length - 1);
    const others = this.payLines.controls.slice(0, -1).reduce((t, g) => t + (Number(g.value.amount) || 0), 0);
    last.controls['amount'].setValue(Math.max(0.01, Math.round((total - others) * 100) / 100));
  }

  protected lineNeedsRef(g: FormGroup) {
    return !!this.methods().find((m) => m.id === Number(g.value.paymentMethodId))?.requiresReference;
  }

  protected lineRefError(g: FormGroup) {
    return operationError(g.controls['reference']);
  }

  ngOnInit() {
    if (this.supplierId()) this.filter.update((f) => ({ ...f, supplierId: Number(this.supplierId()) }));
    this.loadCatalogs();
    this.load();
    this.loadStats();
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.searchTimer);
      clearTimeout(this.lotTimer);
      clearTimeout(this.toastTimer);
    });
  }

  private loadCatalogs() {
    this.api.suppliers().subscribe((s) => this.suppliers.set(s));
    this.api.bales({ size: 500 }).subscribe((p) => this.bales.set(p.content));
    this.api.paymentMethods().subscribe((m) => {
      this.allMethods.set(m);
      this.methods.set(m.filter((x) => x.active));
    });
    this.api.taxAffectations().subscribe((a) => this.affectations.set(a));
  }

  // ---------------------------------------------------------------- datos

  protected load() {
    if (this.dateError() || this.amountError()) return;
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.purchasePage(this.filter(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        if (id !== this.requestId) return; // llegó tarde: ya se pidió otra página
        if (p.totalPages && this.page() >= p.totalPages) {
          this.page.set(p.totalPages - 1);
          this.load();
          return;
        }
        this.data.set(p);
        this.loading.set(false);
      },
      error: (e) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.data.set(this.data() ?? { content: [], page: 0, size: this.size(), totalElements: 0, totalPages: 0, sumTotal: 0, sumBalance: 0 });
        this.error.set(errorMessage(e));
      },
    });
  }

  private loadStats() {
    this.api.purchaseStats().subscribe({ next: (s) => this.stats.set(s), error: () => undefined });
  }

  protected reload() {
    this.load();
    this.loadStats();
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string, now = false) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), now ? 0 : 350);
  }

  protected onLot(value: string) {
    this.lotSearch.set(value);
    clearTimeout(this.lotTimer);
    this.lotTimer = setTimeout(() => this.set('lot', value.trim()), 350);
  }

  protected set<K extends FilterKey>(key: K, value: PurchaseFilter[K]) {
    if (this.filter()[key] === value) return;
    this.filter.update((f) => ({ ...f, [key]: value }));
    this.page.set(0);
    this.load();
  }

  protected setRange(from: string, to: string) {
    this.filter.update((f) => ({ ...f, from, to }));
    this.page.set(0);
    this.load();
  }

  protected setAmount(key: 'minTotal' | 'maxTotal', value: number | string | null) {
    const n = value === null || value === '' ? null : Math.max(0, Number(value));
    this.set(key, n === null || Number.isNaN(n) ? null : n);
  }

  protected clear(keys: FilterKey[]) {
    if (keys.includes('q')) this.search.set('');
    if (keys.includes('lot')) this.lotSearch.set('');
    this.filter.update((f) => ({ ...f, ...Object.fromEntries(keys.map((k) => [k, EMPTY_FILTER[k]])) }));
    this.page.set(0);
    this.load();
  }

  protected clearAll() {
    this.search.set('');
    this.lotSearch.set('');
    this.filter.set({ ...EMPTY_FILTER });
    this.page.set(0);
    this.load();
  }

  protected toggleSort(col: PurchaseSort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'supplier' || col === 'dueDate' ? 'asc' : 'desc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [PurchaseSort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: PurchaseSort) {
    return this.sort() !== col ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }

  protected go(p: number) {
    const last = (this.data()?.totalPages ?? 1) - 1;
    const next = Math.max(0, Math.min(p, last));
    if (next === this.page()) return;
    this.page.set(next);
    this.load();
  }

  protected setSize(n: number) {
    this.size.set(n);
    this.page.set(0);
    this.load();
  }

  // ---------------------------------------------------------------- utilidades de vista

  protected docShort(d: string) {
    return ({ FACTURA: 'FAC', BOLETA: 'BOL', GUIA_REMISION: 'GUÍA', NOTA_VENTA: 'NV', OTRO: 'OTRO' } as Record<string, string>)[d] ?? d;
  }

  /** Cuotas sin contar el adelanto. */
  protected creditCount(p: Purchase) {
    return p.installments.length - (this.hasAdvance(p) ? 1 : 0);
  }

  protected affName(code: string) {
    const a = this.affectations().find((x) => x.code === code);
    return a ? `${a.code} · ${a.description}` : code;
  }

  /** Un adelanto se guarda como la primera cuota, con la fecha de la compra. */
  protected hasAdvance(p: Purchase) {
    const first = p.installments[0];
    return p.paymentCondition === 'CREDITO' && p.installments.length > 1 && !!first && first.dueDate === p.issueDate;
  }
  protected isAdvance(p: Purchase, c: Installment) {
    return c.number === 1 && this.hasAdvance(p);
  }

  /** Próxima cuota con saldo (la que se paga primero). */
  protected nextInstallment(p: Purchase): Installment | undefined {
    return p.installments.find((c) => c.balance > 0);
  }

  /** Primera forma de pago que no es efectivo (los pagos de cuotas suelen ser transferencias). */
  private defaultMethodId() {
    const m = this.methods();
    return (m.find((x) => x.kind !== 'EFECTIVO') ?? m[0])?.id ?? null;
  }



  // ---------------------------------------------------------------- detalle y acciones

  protected open(id: number, focusPay = false) {
    this.error.set(null);
    this.api.purchase(id).subscribe({
      next: (p) => {
        this.selected.set(p);
        this.resetPay(p);
        if (focusPay) setTimeout(() => document.getElementById('pay-amount-0')?.focus(), 250);
      },
      error: (e) => this.notify('warn', errorMessage(e)),
    });
  }

  protected closeDetail() {
    this.selected.set(null);
    this.error.set(null);
  }

  protected onEscape() {
    if (this.confirming()) this.confirming.set(null);
    else if (this.selected()) this.closeDetail();
  }

  private resetPay(p: Purchase) {
    this.payLines.clear();
    this.payLines.push(this.payLine(this.defaultMethodId(), this.nextInstallment(p)?.balance ?? p.balance));
    this.payForm.controls.paymentDate.setValue(today());
  }

  protected newPurchase() {
    this.error.set(null);
    this.message.set(null);
    this.selected.set(null);
    this.showForm.set(true);
  }

  protected onCreated(p: Purchase) {
    this.showForm.set(false);
    const credit = (this.hasAdvance(p) ? ' — adelanto S/ ' + p.paid.toFixed(2) + ' y' : ' —') + ' ' + this.creditCount(p) + ' cuota(s) en el calendario de pagos';
    this.message.set(`Compra ${p.code} registrada por S/ ${p.total.toFixed(2)}${p.paymentCondition === 'CONTADO' ? ' (pagada)' : credit}`);
    this.api.suppliers().subscribe((s) => this.suppliers.set(s)); // pudo crearse un proveedor nuevo
    this.reload();
  }

  protected pay(p: Purchase) {
    this.error.set(null);
    this.busy.set(true);
    const lines = this.payLines.controls.map((g) => ({
      paymentMethodId: Number(g.value.paymentMethodId),
      amount: Math.round(Number(g.value.amount) * 100) / 100,
      reference: String(g.value.reference ?? '').trim() || undefined,
    }));
    const how = lines.map((l) => this.methods().find((m) => m.id === l.paymentMethodId)?.name).join(' + ');
    this.api.payPurchaseSplit(p.id, { paymentDate: this.payForm.controls.paymentDate.value, payments: lines }).subscribe({
      next: (x) => this.afterChange(x, `Pago de S/ ${this.payTotal().toFixed(2)} (${how}) registrado en ${x.code}`),
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected askVoidPayment(id: number, code: string) {
    this.confirming.set({
      title: `Anular el pago ${code}`,
      text: 'El monto vuelve a quedar como saldo pendiente de la compra.',
      action: 'Anular pago',
      run: () => {
        this.busy.set(true);
        this.api.voidSupplierPayment(id).subscribe({
          next: (x) => this.afterChange(x, `Pago ${code} anulado`),
          error: (e) => this.failConfirm(e),
        });
      },
    });
  }

  protected askVoid(p: Purchase) {
    if (p.status === 'ANULADA') return;
    if (p.paid > 0) {
      this.confirming.set({
        title: `No se puede anular ${p.code}`,
        text: `Tiene pagos vigentes por S/ ${p.paid.toFixed(2)}. Primero anula sus pagos desde el detalle de la compra.`,
        action: '', run: null,
      });
      return;
    }
    this.confirming.set({
      title: `Anular la compra ${p.code}`,
      text: `Se sacará del kardex y del stock lo comprado (S/ ${p.total.toFixed(2)} de ${p.supplierName}). No se puede deshacer.`,
      action: 'Anular compra',
      run: () => {
        this.busy.set(true);
        this.api.voidPurchase(p.id).subscribe({
          next: (x) => this.afterChange(x, `Compra ${x.code} anulada`),
          error: (e) => this.failConfirm(e),
        });
      },
    });
  }

  private failConfirm(e: unknown) {
    this.busy.set(false);
    this.confirming.set(null);
    this.notify('warn', errorMessage(e));
  }

  private afterChange(p: Purchase, msg: string) {
    this.busy.set(false);
    this.confirming.set(null);
    if (this.selected()) this.selected.set(p);
    this.resetPay(p);
    this.notify('ok', msg);
    this.reload();
  }

  /** Descarga todas las compras que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const pageSize = 100;
    this.api.purchasePage(this.filter(), 0, pageSize, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) =>
          this.api.purchasePage(this.filter(), i + 1, pageSize, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const rows = pages.flatMap((p) => p.content).map((p) => [
          p.code, p.issueDate, p.supplierDocument, p.supplierName, DOC_LABEL(p.documentType), p.documentNumber,
          p.paymentCondition === 'CONTADO' ? 'Contado' : 'Crédito', p.dueDate, p.subtotal, p.igv, p.total, p.paid,
          p.status === 'ANULADA' ? 0 : p.balance, STATUS_LABEL[p.status],
        ]);
        downloadCsv(`compras_${isoOffset(0)}.csv`,
          ['Código', 'Emisión', 'RUC/DNI', 'Proveedor', 'Comprobante', 'Número', 'Condición', 'Vence', 'Valor', 'IGV', 'Total', 'Pagado', 'Saldo', 'Estado'],
          rows);
        this.exporting.set(false);
        this.notify('ok', `${rows.length} compra(s) exportadas`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.notify('warn', errorMessage(e));
      },
    });
  }

  private notify(kind: 'ok' | 'warn', text: string) {
    clearTimeout(this.toastTimer);
    this.toast.set({ kind, text });
    this.toastTimer = setTimeout(() => this.toast.set(null), 3200);
  }
}
