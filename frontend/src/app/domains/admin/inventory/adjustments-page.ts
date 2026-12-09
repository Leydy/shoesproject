import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { todayIso } from '../../../core/dates';
import { LOT_CODE_PATTERN } from '../../../core/validators/lots';
import {
  AdjustmentDirection,
  AdjustmentReason,
  AdjustmentStats,
  Bale,
  InventoryAdjustment,
  InventoryAdjustmentRequest,
  SaleLot,
} from '../../../core/models';
import { FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Autocomplete } from '../../../shared/ui/autocomplete';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Sort = 'date' | 'code' | 'units' | 'cost';

interface InLot {
  code: string;
  quantity: number;
  expiresAt: string;
}

/** Línea del formulario: los ingresos llevan costo y lotes nuevos; las salidas eligen de qué lotes sale. */
interface Line {
  uid: number;
  bale: Bale | null;
  quantity: number;
  unitCost: number | null;
  lots: InLot[];
  saleLots: SaleLot[] | null;
  picks: Record<number, number>;
  manual: boolean;
}

interface Use {
  lot: SaleLot;
  qty: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
let uid = 0;

/**
 * Ajuste de inventario: ingresa fardos sin compra (como una compra, con costo y lotes) o los saca sin venta
 * (como una venta, eligiendo lotes). Sin pagos: solo mueve stock, kardex y el asiento de sobrante o merma.
 */
@Component({
  selector: 'app-adjustments-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, DatePipe, DecimalPipe, CurrencyPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast, Autocomplete],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Ajuste de inventario</h1>
        <p class="mt-1 text-sm text-stone-500">Ingresa fardos sin compra o sácalos sin venta (merma, robo, sobrante, conteo físico…). No lleva pagos: solo ajusta el stock y el kardex.</p>
      </div>
      @if (!formOpen()) {
        <div class="flex gap-2">
          <button class="btn-ghost" appTooltip="Descargar los ajustes filtrados de esta página en CSV (Excel)" (click)="exportCsv()" [disabled]="!total()">
            <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
          </button>
          <button class="btn-ghost" (click)="openForm('S')"><app-admin-icon name="chevron-right" cls="h-4 w-4" /> Nueva salida</button>
          <button class="btn-primary" (click)="openForm('E')"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo ingreso</button>
        </div>
      }
    </div>

    @if (formOpen()) {
      <!-- ============================================================ formulario -->
      <div class="card mb-6 overflow-visible" animate.enter="anim-rise-in">
        <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
          <div>
            <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em]" [class.text-emerald-700]="isIn()" [class.text-red-700]="!isIn()">
              Nuevo ajuste · {{ branch.name(branch.currentId()) }}
            </p>
            <h2 class="text-lg font-bold text-stone-900">{{ isIn() ? 'Ingreso de fardos sin compra' : 'Salida de fardos sin venta' }}</h2>
          </div>
          <button type="button" class="icon-btn" appTooltip="Cerrar sin guardar (Esc)" (click)="closeForm()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
        </header>

        <div class="space-y-8 px-5 py-6">
          <!-- 1. Tipo y motivo -->
          <section>
            <h3 class="step"><span>1</span> Tipo y motivo del ajuste</h3>
            <div class="grid gap-4 md:grid-cols-12">
              <div class="md:col-span-3">
                <label class="label" for="aj-dir">Tipo de ajuste <span class="text-red-600">*</span></label>
                <select id="aj-dir" class="input font-semibold" [ngModel]="direction()" (ngModelChange)="setDirection($event)"
                        [class.text-emerald-800]="isIn()" [class.text-red-800]="!isIn()">
                  <option value="E">▲ Ingreso (entra al almacén)</option>
                  <option value="S">▼ Salida (sale del almacén)</option>
                </select>
              </div>
              <div class="md:col-span-4">
                <label class="label" for="aj-reason">Motivo <span class="text-red-600">*</span></label>
                <select id="aj-reason" class="input" [ngModel]="reason()" (ngModelChange)="reason.set($event)" [class.is-invalid]="tried() && !reason()">
                  <option value="">Elige el motivo…</option>
                  @for (r of reasonsFor(); track r.code) { <option [value]="r.code">{{ r.label }}</option> }
                </select>
                @if (tried() && !reason()) { <p class="msg" animate.enter="anim-rise-in">Elige el motivo del ajuste.</p> }
              </div>
              <div class="md:col-span-3">
                <label class="label" for="aj-notes">Nota (opcional)</label>
                <input id="aj-notes" class="input" [ngModel]="notes()" (ngModelChange)="notes.set($event)" maxlength="500"
                       [placeholder]="isIn() ? 'De dónde llegaron, quién los trajo…' : 'Qué pasó, quién lo autorizó…'" />
              </div>
              <div class="md:col-span-2">
                <span class="label">Fecha</span>
                <p class="input bg-stone-50 text-stone-600">{{ today | date: 'dd/MM/yyyy' }}</p>
              </div>
            </div>
            <p class="mt-2 flex items-center gap-1.5 text-xs text-stone-500">
              <app-admin-icon name="doc" cls="h-3.5 w-3.5" />
              {{ isIn() ? 'Se registra en el kardex como «Ajuste (sobrante)» y en contabilidad como sobrante de inventario.' : 'Se registra en el kardex como «Ajuste (merma / faltante)» al costo promedio, y en contabilidad como merma.' }}
            </p>
          </section>

          <!-- 2. Detalle -->
          <section>
            <h3 class="step"><span>2</span> {{ isIn() ? 'Fardos que ingresan' : 'Fardos que salen' }}</h3>
            <div class="rounded border border-stone-200">
              <div class="hidden gap-3 border-b border-stone-200 bg-stone-50 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500 lg:grid"
                   [class]="gridCols()">
                <span>Fardo</span><span>Cantidad</span>
                @if (isIn()) {
                  <span class="flex items-center gap-1">Costo unit. <span class="cursor-help normal-case" appTooltip="Vacío = costo promedio del kardex">ⓘ</span></span>
                } @else {
                  <span>Disponible</span><span class="flex items-center gap-1">Costo prom. <span class="cursor-help normal-case" appTooltip="Las salidas se valorizan al costo promedio del kardex">ⓘ</span></span>
                }
                <span class="text-right">Subtotal</span><span></span>
              </div>
              @for (l of lines(); track l.uid; let i = $index) {
                <div class="border-b border-stone-100 px-3 py-3 last:border-b-0" animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                  <div class="grid gap-3 lg:items-start" [class]="gridCols()">
                    <div>
                      <span class="label lg:hidden">Fardo</span>
                      <app-autocomplete [ngModel]="l.bale?.id ?? null" [items]="bales()" [label]="baleLabel" [sublabel]="baleSub"
                                        [disabledReason]="baleOff" placeholder="Código, nombre, categoría…"
                                        [invalid]="tried() && !l.bale" (picked)="pickBale(l, $event)" />
                      @if (tried() && !l.bale) { <p class="msg" animate.enter="anim-rise-in">Elige un fardo.</p> }
                    </div>
                    <div>
                      <span class="label lg:hidden">Cantidad</span>
                      <input class="input text-right" type="number" min="1" step="1" [ngModel]="l.quantity" (ngModelChange)="setQty(l, $event)"
                             [class.is-invalid]="!!qtyError(l) && (tried() || l.quantity > 0)" aria-label="Cantidad" />
                      @if (qtyError(l); as e) { @if (tried() || l.quantity > 0) { <p class="msg" animate.enter="anim-rise-in">{{ e }}</p> } }
                    </div>
                    @if (isIn()) {
                      <div>
                        <span class="label lg:hidden">Costo unit.</span>
                        <div class="relative">
                          <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                          <input class="input pl-7 text-right" type="number" min="0" step="0.01" [ngModel]="l.unitCost" (ngModelChange)="setCost(l, $event)"
                                 [placeholder]="l.bale ? (avg(l.bale.id) | number: '1.2-2') : '0.00'" [class.is-invalid]="tried() && !!costError(l)" aria-label="Costo unitario" />
                        </div>
                        @if (tried() && costError(l); as e) { <p class="msg">{{ e }}</p> }
                        @else if (l.bale && !l.unitCost && avg(l.bale.id)) { <p class="mt-0.5 text-[11px] text-stone-400">Costo promedio</p> }
                      </div>
                    } @else {
                      <div class="tabular-nums lg:pt-2.5">
                        <span class="label lg:hidden">Disponible</span>
                        @if (l.bale) {
                          <span [class.text-red-700]="stockOf(l.bale.id) < wanted(l.bale.id)">{{ stockOf(l.bale.id) }}</span>
                          <span class="text-xs text-stone-400"> en tienda</span>
                        } @else { <span class="text-stone-300">—</span> }
                      </div>
                      <div class="text-right tabular-nums text-stone-600 lg:pt-2.5">
                        <span class="label lg:hidden">Costo prom.</span>
                        {{ l.bale ? (avg(l.bale.id) | currency: 'PEN' : 'S/ ') : '—' }}
                      </div>
                    }
                    <div class="text-right font-semibold tabular-nums lg:pt-2.5">
                      <span class="label lg:hidden">Subtotal</span>
                      {{ lineTotal(l) | currency: 'PEN' : 'S/ ' }}
                    </div>
                    <div class="flex justify-end lg:pt-1">
                      <button type="button" class="icon-btn hover:!text-red-700" [disabled]="lines().length === 1" (click)="removeLine(l)"
                              [appTooltip]="lines().length === 1 ? 'El ajuste necesita al menos un fardo' : 'Quitar este fardo'">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <!-- Lotes de ingreso (como en compras) -->
                  @if (isIn() && l.bale) {
                    @if (l.lots.length) {
                      <div class="lots mt-3" animate.enter="anim-expand-in">
                        <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span class="flex items-center gap-1.5 font-semibold text-violet-800">
                            <app-admin-icon name="layers" cls="h-3.5 w-3.5" /> Lotes
                            <span class="cursor-help font-normal text-stone-500" appTooltip="Deja el código vacío para que se numere solo (L-000001…). Al vender sale primero el que vence antes.">ⓘ</span>
                          </span>
                          <span class="tabular-nums" [class.text-red-700]="inLotSum(l) !== l.quantity" [class.text-stone-500]="inLotSum(l) === l.quantity">
                            {{ inLotSum(l) }} de {{ l.quantity || 0 }} unid. asignadas
                          </span>
                        </div>
                        @for (lot of l.lots; track $index; let j = $index) {
                          <div class="grid grid-cols-[1.75rem_minmax(0,13rem)_5.5rem_minmax(0,10.5rem)_auto] items-start gap-2 py-0.5" animate.enter="anim-rise-in">
                            <span class="mt-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-800">{{ j + 1 }}</span>
                            <div>
                              <input class="input !py-1.5 font-mono text-sm uppercase" [ngModel]="lot.code" (ngModelChange)="lot.code = $event; changed()" maxlength="40"
                                     placeholder="Automático" aria-label="Código de lote" [class.is-invalid]="!!lotCodeError(l, lot)" />
                              @if (lotCodeError(l, lot); as e) { <p class="msg">{{ e }}</p> }
                            </div>
                            <input class="input !py-1.5 text-right text-sm" type="number" min="1" step="1" [ngModel]="lot.quantity"
                                   (ngModelChange)="lot.quantity = toInt($event); changed()" aria-label="Unidades del lote" />
                            <div>
                              <input class="input !py-1.5 text-sm" type="date" [ngModel]="lot.expiresAt" (ngModelChange)="lot.expiresAt = $event; changed()" [min]="today"
                                     aria-label="Vencimiento (opcional)" appTooltip="Vence (opcional)" [class.is-invalid]="!!lot.expiresAt && lot.expiresAt < today" />
                              @if (lot.expiresAt && lot.expiresAt < today) { <p class="msg">Ya vencido.</p> }
                            </div>
                            <button type="button" class="icon-btn !h-8 !w-8 hover:!text-red-700" (click)="removeInLot(l, j)"
                                    [appTooltip]="l.lots.length === 1 ? (l.bale.lotControl ? 'Sin lote: entra al «SIN-LOTE»' : 'No usar lotes') : 'Quitar lote'">
                              <app-admin-icon name="x" cls="h-4 w-4" />
                            </button>
                          </div>
                        }
                        <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                          <button type="button" class="text-xs font-medium text-violet-700 hover:underline disabled:opacity-40" (click)="addInLot(l)"
                                  [disabled]="l.lots.length >= 50 || l.quantity <= l.lots.length">+ Agregar lote</button>
                          @if (inLotSum(l) !== l.quantity && l.quantity > 0) {
                            <span class="text-xs text-red-700">Los lotes suman {{ inLotSum(l) }} y la línea tiene {{ l.quantity }}.
                              <button type="button" class="font-semibold underline" (click)="fitInLots(l)">Ajustar el último</button></span>
                          }
                          @if (!l.bale.lotControl) { <span class="text-[11px] text-stone-500">Este fardo pasará a controlarse por lotes (su stock actual queda en «SIN-LOTE»).</span> }
                        </div>
                      </div>
                    } @else {
                      <p class="mt-2 text-xs text-stone-500">
                        @if (l.bale.lotControl) { Entra al lote «SIN-LOTE». } @else { Sin control por lotes. }
                        <button type="button" class="ml-1 font-medium text-violet-700 hover:underline" (click)="addInLot(l)">+ Ingresar en lotes</button>
                      </p>
                    }
                  }

                  <!-- Lotes de salida (como en ventas) -->
                  @if (!isIn() && l.bale?.lotControl) {
                    <div class="lots mt-3" animate.enter="anim-expand-in">
                      <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span class="flex items-center gap-1.5 font-semibold text-violet-800">
                          <app-admin-icon name="layers" cls="h-3.5 w-3.5" /> ¿De qué lotes sale?
                          <span class="font-normal text-stone-500">{{ l.manual ? 'elegidos a mano' : 'automático: primero el que vence antes' }}</span>
                        </span>
                        <span class="flex items-center gap-3">
                          <span class="tabular-nums" [class.text-red-700]="!!lotError(l)" [class.text-stone-500]="!lotError(l)">{{ lotSum(l) }} de {{ l.quantity || 0 }} unid.</span>
                          @if (l.manual) { <button type="button" class="font-medium text-violet-700 hover:underline" (click)="setAuto(l)">Volver a automático</button> }
                        </span>
                      </div>
                      @if (l.saleLots === null) {
                        <p class="py-1 text-xs text-stone-500">Cargando lotes…</p>
                      } @else {
                        <div class="grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                          @for (x of l.saleLots; track x.lotId) {
                            <div class="flex items-center gap-2 rounded border bg-white px-2 py-1.5" [class.border-violet-300]="taken(l, x) > 0" [class.border-stone-200]="!taken(l, x)">
                              <div class="min-w-0 flex-1">
                                <p class="truncate font-mono text-xs font-semibold text-stone-800">{{ x.code }}</p>
                                <p class="truncate text-[11px] text-stone-500">
                                  hay {{ x.stock }}
                                  @if (x.expiresAt) { · <span [class.text-red-700]="(x.daysToExpire ?? 99) < 30">vence {{ x.expiresAt | date: 'dd/MM/yy' }}</span> }
                                  @else { · ingresó {{ x.receivedDate | date: 'dd/MM/yy' }} }
                                </p>
                              </div>
                              <input class="input !w-16 !py-1 text-right text-sm" type="number" min="0" [max]="x.stock" [ngModel]="taken(l, x)"
                                     (ngModelChange)="pick(l, x, $event)" [attr.aria-label]="'Unidades del lote ' + x.code" />
                            </div>
                          } @empty {
                            <p class="text-xs text-stone-500">No hay lotes con stock en esta tienda.</p>
                          }
                        </div>
                        @if (lotError(l); as e) { <p class="msg">{{ e }}</p> }
                      }
                    </div>
                  }
                </div>
              }
            </div>

            <div class="mt-3 flex flex-wrap items-start justify-between gap-4">
              <button type="button" class="btn-ghost" (click)="addLine()"><app-admin-icon name="plus" cls="h-4 w-4" /> Agregar fardo</button>
              <dl class="totals">
                <dt>Fardos</dt><dd>{{ lines().length }}</dd>
                <dt>Unidades</dt><dd>{{ units() | number }}</dd>
                <dt class="total">{{ isIn() ? 'Valor que ingresa' : 'Valor que sale' }}</dt>
                <dd class="total" [class.text-emerald-700]="isIn()" [class.text-red-700]="!isIn()">{{ isIn() ? '+' : '−' }} {{ formTotal() | currency: 'PEN' : 'S/ ' }}</dd>
              </dl>
            </div>
          </section>

          @if (formError()) {
            <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in" role="alert">
              <app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}
            </p>
          }
        </div>

        <footer class="flex flex-wrap items-center justify-end gap-2 border-t border-stone-200 bg-stone-50/60 px-5 py-4">
          <p class="mr-auto text-xs text-stone-500">Sin pagos ni comprobante: solo ajusta el inventario de {{ branch.name(branch.currentId()) }}.</p>
          <button type="button" class="btn-ghost" (click)="closeForm()">Cancelar</button>
          <button type="button" class="btn-primary" [disabled]="busy()" (click)="save()">
            @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
            @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
            Registrar {{ isIn() ? 'ingreso' : 'salida' }} de {{ units() }} unid.
          </button>
        </footer>
      </div>
    } @else {
      <!-- ============================================================ listado -->
      <app-kpi-cards [items]="kpis()" [loading]="!stats()" />

      <div class="card mb-4">
        <div class="flex flex-wrap items-center gap-2 p-3">
          <app-search-box placeholder="Buscar código, fardo, lote o nota" [value]="q()" (valueChange)="setF(q, $event)" />
          <select class="input w-auto" [ngModel]="dirF()" (ngModelChange)="setDirF($event)" aria-label="Tipo">
            <option value="">Tipo: todos</option>
            <option value="E">Ingresos</option>
            <option value="S">Salidas</option>
          </select>
          <select class="input w-auto" [ngModel]="reasonF()" (ngModelChange)="setF(reasonF, $event)" aria-label="Motivo">
            <option value="">Motivo: todos</option>
            @for (r of reasons(); track r.code) {
              @if (!dirF() || dirF() === r.direction) { <option [value]="r.code">{{ r.direction === 'E' ? '▲' : '▼' }} {{ r.label }}</option> }
            }
          </select>
          <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())" [attr.aria-expanded]="showAdvanced()"
                  [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Rango de fechas'">
            <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
            @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
          </button>
          <div class="ml-auto flex items-center gap-2">
            <label class="text-xs text-stone-500" for="aj-sort">Ordenar</label>
            <select id="aj-sort" class="input w-auto" [ngModel]="sort() + ':' + dir()" (ngModelChange)="setSortKey($event)">
              <option value="date:desc">Más recientes</option>
              <option value="date:asc">Más antiguos</option>
              <option value="cost:desc">Mayor valor</option>
              <option value="units:desc">Más unidades</option>
              <option value="code:asc">Código</option>
            </select>
            <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
          </div>
        </div>
        @if (showAdvanced()) {
          <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-3" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
            <div>
              <span class="label">Fecha</span>
              <div class="flex items-center gap-2">
                <input class="input" type="date" [ngModel]="dateFrom()" (ngModelChange)="setF(dateFrom, $event)" aria-label="Desde" />
                <span class="text-stone-400">–</span>
                <input class="input" type="date" [ngModel]="dateTo()" (ngModelChange)="setF(dateTo, $event)" aria-label="Hasta" />
              </div>
            </div>
          </div>
        }
        <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
      </div>

      @if (error()) {
        <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" role="alert">
          <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
          <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
        </div>
      }

      <div class="card relative overflow-hidden">
        @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
        <div class="overflow-x-auto">
          <table class="table" [class.opacity-60]="loading() && loaded()">
            <thead>
              <tr>
                <th class="w-8"></th>
                <th><button class="th-sort" (click)="toggleSort('code', 'asc')">Código <app-admin-icon [name]="sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="toggleSort('date', 'desc')">Fecha <app-admin-icon [name]="sortIcon('date')" cls="h-3.5 w-3.5" /></button></th>
                <th>Tipo y motivo</th>
                <th>Fardos</th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="toggleSort('units', 'desc')">Unidades <app-admin-icon [name]="sortIcon('units')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="toggleSort('cost', 'desc')">Valor <app-admin-icon [name]="sortIcon('cost')" cls="h-3.5 w-3.5" /></button></th>
                <th>Registró</th>
              </tr>
            </thead>
            <tbody>
              @if (!loaded()) {
                @for (i of [1, 2, 3, 4, 5]; track i) {
                  <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
                }
              } @else {
                @for (a of rows(); track a.id; let i = $index) {
                  <tr class="cursor-pointer" (click)="toggleOpen(a.id)" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25">
                    <td><app-admin-icon [name]="'chevron-right'" cls="h-4 w-4 text-stone-400 transition-transform" [class.rotate-90]="openId() === a.id" /></td>
                    <td class="whitespace-nowrap font-mono text-[13px] text-stone-800">{{ a.code }}</td>
                    <td class="whitespace-nowrap text-xs text-stone-600">{{ a.createdAt | date: 'dd/MM/yyyy HH:mm' }}</td>
                    <td>
                      <span class="tag" [class]="a.direction === 'E' ? 'tag-green' : 'tag-red'">{{ a.direction === 'E' ? '▲ Ingreso' : '▼ Salida' }}</span>
                      <span class="ml-1.5 text-sm text-stone-700">{{ a.reasonLabel }}</span>
                      @if (a.notes) { <span class="block max-w-72 truncate text-xs text-stone-500" [appTooltip]="a.notes">{{ a.notes }}</span> }
                    </td>
                    <td class="max-w-80 truncate text-sm text-stone-600">
                      @for (it of a.items; track $index; let last = $last) { {{ it.quantity }} × {{ it.baleCode }}{{ last ? '' : ', ' }} }
                    </td>
                    <td class="text-right font-semibold tabular-nums" [class.text-emerald-700]="a.direction === 'E'" [class.text-red-700]="a.direction === 'S'">
                      {{ a.direction === 'E' ? '+' : '−' }}{{ a.totalUnits | number }}
                    </td>
                    <td class="whitespace-nowrap text-right tabular-nums">{{ a.totalCost | currency: 'PEN' : 'S/ ' }}</td>
                    <td class="text-xs text-stone-500">{{ a.createdBy || '—' }}</td>
                  </tr>
                  @if (openId() === a.id) {
                    <tr class="bg-stone-50/70" animate.enter="anim-expand-in">
                      <td></td>
                      <td colspan="7" class="!py-3">
                        <table class="w-full text-sm">
                          <thead><tr class="text-left text-[10.5px] uppercase tracking-[0.1em] text-stone-500">
                            <th class="pb-1 font-semibold">Fardo</th><th class="pb-1 font-semibold">Lotes</th>
                            <th class="pb-1 text-right font-semibold">Cant.</th><th class="pb-1 text-right font-semibold">Costo unit.</th><th class="pb-1 text-right font-semibold">Subtotal</th>
                          </tr></thead>
                          <tbody>
                            @for (it of a.items; track $index) {
                              <tr class="border-t border-stone-200/70">
                                <td class="py-1.5"><span class="font-mono text-xs">{{ it.baleCode }}</span> · {{ it.baleName }}</td>
                                <td class="py-1.5 font-mono text-xs text-violet-800">{{ it.lots || '—' }}</td>
                                <td class="py-1.5 text-right tabular-nums">{{ it.quantity }}</td>
                                <td class="py-1.5 text-right tabular-nums">{{ it.unitCost | currency: 'PEN' : 'S/ ' : '1.2-4' }}</td>
                                <td class="py-1.5 text-right font-semibold tabular-nums">{{ it.total | currency: 'PEN' : 'S/ ' }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  }
                } @empty {
                  <tr>
                    <td colspan="8">
                      <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="scale" cls="h-6 w-6" /></span>
                        <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún ajuste coincide con los filtros' : 'Aún no registras ajustes de inventario' }}</p>
                        <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Úsalos para sobrantes, mermas, robos o lo que salga del conteo físico.' }}</p>
                        @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                        @else { <button class="btn-primary mt-2" (click)="openForm('E')"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo ajuste</button> }
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        @if (loaded()) {
          <app-pager [page]="page()" [size]="size()" [total]="total()" noun="ajuste(s)" (pageChange)="go($event)" (sizeChange)="setSize($event)" />
        }
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .step { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 1rem; font-size: 15px; font-weight: 700; color: #0c0a09; }
    .step span { display: inline-flex; height: 1.5rem; width: 1.5rem; align-items: center; justify-content: center; border-radius: 999px; background: #1c1917; font-size: 12px; color: #fff; }
    .msg { margin-top: 0.3rem; font-size: 12px; color: #dc2626; }
    .input.is-invalid { border-color: #dc2626 !important; box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.1) !important; }
    .lots { border-radius: 4px; border: 1px solid #ede9fe; background: rgba(245, 243, 255, 0.55); padding: 0.55rem 0.75rem; }
    .totals { display: grid; min-width: 18rem; grid-template-columns: 1fr auto; gap: 0.25rem 1.5rem; font-size: 13.5px; color: #57534e; }
    .totals dd { text-align: right; font-variant-numeric: tabular-nums; color: #1c1917; }
    .totals .total { margin-top: 0.35rem; border-top: 1px solid #e7e5e4; padding-top: 0.45rem; font-size: 1.05rem; font-weight: 700; }
  `,
})
export class AdjustmentsPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();
  protected readonly today = todayIso();

  // ---- listado (paginado en el servidor)
  protected readonly rows = signal<InventoryAdjustment[]>([]);
  protected readonly total = signal(0);
  protected readonly stats = signal<AdjustmentStats | null>(null);
  protected readonly reasons = signal<AdjustmentReason[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);
  protected readonly openId = signal<number | null>(null);
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<Sort>('date');
  protected readonly dir = signal<'asc' | 'desc'>('desc');
  protected readonly q = signal('');
  protected readonly dirF = signal<AdjustmentDirection | ''>('');
  protected readonly reasonF = signal('');
  protected readonly dateFrom = signal('');
  protected readonly dateTo = signal('');
  private searchTimer?: ReturnType<typeof setTimeout>;

  // ---- formulario
  protected readonly formOpen = signal(false);
  protected readonly direction = signal<AdjustmentDirection>('E');
  protected readonly reason = signal('');
  protected readonly notes = signal('');
  protected readonly lines = signal<Line[]>([]);
  protected readonly tried = signal(false);
  protected readonly busy = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly bales = signal<Bale[]>([]);
  private readonly stock = signal<Map<number, number>>(new Map());
  private readonly costs = signal<Map<number, { cost: number; opened: boolean }>>(new Map());

  protected readonly isIn = computed(() => this.direction() === 'E');
  protected readonly reasonsFor = computed(() => this.reasons().filter((r) => r.direction === this.direction()));
  protected readonly gridCols = computed(() =>
    this.isIn() ? 'lg:grid-cols-[minmax(0,1fr)_6rem_9rem_8rem_2.5rem]' : 'lg:grid-cols-[minmax(0,1fr)_6rem_7rem_8rem_8rem_2.5rem]');
  protected readonly units = computed(() => this.lines().reduce((t, l) => t + (l.quantity || 0), 0));
  protected readonly formTotal = computed(() => round2(this.lines().reduce((t, l) => t + this.lineTotal(l), 0)));

  protected readonly baleLabel = (b: Bale) => `${b.code} · ${b.name}`;
  protected readonly baleSub = (b: Bale) =>
    `${b.categoryName} · ${b.grade} · en tienda ${this.stockOf(b.id)}${b.lotControl ? ' · con lotes' : ''}`;
  protected readonly baleOff = (b: Bale) => {
    if (this.isIn()) return null;
    if (!this.costs().get(b.id)?.opened) return 'Sin saldo inicial';
    return this.stockOf(b.id) > 0 ? null : 'Sin stock en esta tienda';
  };

  protected readonly advancedCount = computed(() => [this.dateFrom(), this.dateTo()].filter(Boolean).length);

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    if (this.q().trim()) out.push({ key: 'q', label: `«${this.q().trim()}»` });
    if (this.dirF()) out.push({ key: 'dir', label: this.dirF() === 'E' ? 'Ingresos' : 'Salidas' });
    if (this.reasonF()) out.push({ key: 'reason', label: this.reasons().find((r) => r.code === this.reasonF())?.label ?? this.reasonF() });
    if (this.dateFrom()) out.push({ key: 'dateFrom', label: `Desde ${this.fmt(this.dateFrom())}` });
    if (this.dateTo()) out.push({ key: 'dateTo', label: `Hasta ${this.fmt(this.dateTo())}` });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.stats();
    const pen = (n: number) => 'S/ ' + (n ?? 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const net = s ? round2(s.costIn - s.costOut) : 0;
    return [
      { key: 'all', label: 'Ajustes', icon: 'scale', value: s?.count ?? 0, sub: 'En esta sucursal', tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'in', label: 'Ingresos', icon: 'plus', value: s?.ins ?? 0, sub: `+${(s?.unitsIn ?? 0).toLocaleString('es-PE')} unid. · ${pen(s?.costIn ?? 0)}`,
        color: 'text-emerald-700', tip: 'Ver solo ingresos', on: this.dirF() === 'E', apply: () => this.setDirF(this.dirF() === 'E' ? '' : 'E') },
      { key: 'out', label: 'Salidas', icon: 'chevron-right', value: s?.outs ?? 0, sub: `−${(s?.unitsOut ?? 0).toLocaleString('es-PE')} unid. · ${pen(s?.costOut ?? 0)}`,
        color: 'text-red-700', tip: 'Ver solo salidas', on: this.dirF() === 'S', apply: () => this.setDirF(this.dirF() === 'S' ? '' : 'S') },
      { key: 'net', label: 'Efecto neto', icon: 'chart', value: (net >= 0 ? '+' : '−') + pen(Math.abs(net)),
        sub: 'Valor ingresado menos el que salió', color: net >= 0 ? 'text-emerald-700' : 'text-red-700' },
    ];
  });

  ngOnInit() {
    this.api.adjustmentReasons().subscribe((r) => this.reasons.set(r));
    this.reload();
  }

  // ================================================================ listado

  protected reload() {
    this.loading.set(true);
    this.api.adjustmentStats().subscribe({ next: (s) => this.stats.set(s), error: () => {} });
    this.api.adjustments({ q: this.q().trim(), direction: this.dirF(), reason: this.reasonF(), from: this.dateFrom(), to: this.dateTo() },
      this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        this.rows.set(p.content);
        this.total.set(p.totalElements);
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: (e) => {
        this.loaded.set(true);
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected setF(sig: ReturnType<typeof signal<string>>, value: string) {
    sig.set(value ?? '');
    this.page.set(0);
    clearTimeout(this.searchTimer);
    if (sig === this.q) this.searchTimer = setTimeout(() => this.reload(), 300);
    else this.reload();
  }

  protected setDirF(v: AdjustmentDirection | '') {
    this.dirF.set(v);
    const r = this.reasons().find((x) => x.code === this.reasonF());
    if (r && v && r.direction !== v) this.reasonF.set('');
    this.page.set(0);
    this.reload();
  }

  protected clear(key: string) {
    switch (key) {
      case 'q': this.q.set(''); break;
      case 'dir': this.dirF.set(''); break;
      case 'reason': this.reasonF.set(''); break;
      case 'dateFrom': this.dateFrom.set(''); break;
      case 'dateTo': this.dateTo.set(''); break;
    }
    this.page.set(0);
    this.reload();
  }

  protected clearAll() {
    this.q.set('');
    this.dirF.set('');
    this.reasonF.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.page.set(0);
    this.reload();
  }

  protected go(p: number) {
    this.page.set(p);
    this.reload();
  }

  protected setSize(s: number) {
    this.size.set(s);
    this.page.set(0);
    this.reload();
  }

  protected setSortKey(v: string) {
    const [s, d] = v.split(':') as [Sort, 'asc' | 'desc'];
    this.sort.set(s);
    this.dir.set(d);
    this.reload();
  }

  protected toggleSort(s: Sort, first: 'asc' | 'desc') {
    if (this.sort() === s) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(s);
      this.dir.set(first);
    }
    this.reload();
  }

  protected sortIcon(s: Sort) {
    return this.sort() !== s ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }

  protected toggleOpen(id: number) {
    this.openId.set(this.openId() === id ? null : id);
  }

  // ================================================================ formulario

  protected openForm(d: AdjustmentDirection) {
    this.direction.set(d);
    this.reason.set('');
    this.notes.set('');
    this.tried.set(false);
    this.formError.set(null);
    this.lines.set([this.newLine()]);
    this.formOpen.set(true);
    this.api.bales({ size: 500 }).subscribe((p) => this.bales.set(p.content.filter((b) => b.active !== false)));
    this.api.branchStock().subscribe((rows) => {
      const here = this.branch.currentId();
      this.stock.set(new Map(rows.filter((r) => here === null || r.branchId === here).map((r) => [r.baleId, r.stock])));
    });
    this.api.valuation().subscribe((v) => this.costs.set(new Map(v.rows.map((r) => [r.baleId, { cost: r.unitCost ?? 0, opened: r.opened }]))));
  }

  protected closeForm() {
    this.formOpen.set(false);
  }

  protected onEscape() {
    if (this.formOpen() && !this.busy()) this.closeForm();
  }

  protected setDirection(d: AdjustmentDirection) {
    if (d === this.direction()) return;
    this.direction.set(d);
    this.reason.set('');
    this.tried.set(false);
    this.formError.set(null);
    // Las líneas se rehacen: un ingreso lleva costo y lotes nuevos; una salida elige de los lotes que hay
    const kept = this.lines().filter((l) => l.bale);
    this.lines.set(kept.length ? [] : [this.newLine()]);
    for (const l of kept) {
      const n = this.newLine();
      this.lines.update((ls) => [...ls, n]);
      this.pickBale(n, l.bale, l.quantity);
    }
  }

  private newLine(): Line {
    return { uid: ++uid, bale: null, quantity: 1, unitCost: null, lots: [], saleLots: null, picks: {}, manual: false };
  }

  protected addLine() {
    this.lines.update((ls) => [...ls, this.newLine()]);
  }

  protected removeLine(l: Line) {
    this.lines.update((ls) => ls.filter((x) => x !== l));
  }

  protected changed() {
    this.lines.update((ls) => [...ls]);
  }

  protected pickBale(l: Line, b: Bale | null, quantity?: number) {
    l.bale = b;
    l.picks = {};
    l.manual = false;
    l.saleLots = null;
    if (quantity) l.quantity = quantity;
    l.lots = b && this.isIn() && b.lotControl ? [{ code: '', quantity: l.quantity || 1, expiresAt: '' }] : [];
    if (b && !this.isIn() && b.lotControl) {
      (b.lotControl ? this.api.lotsForSale(b.id) : of([] as SaleLot[])).subscribe({
        next: (lots) => {
          l.saleLots = lots;
          this.changed();
        },
        error: () => {
          l.saleLots = [];
          this.changed();
        },
      });
    }
    this.changed();
  }

  protected toInt(v: unknown) {
    return Math.max(0, Math.floor(Number(v) || 0));
  }

  protected setQty(l: Line, v: number) {
    l.quantity = this.toInt(v);
    if (this.isIn() && l.lots.length === 1) l.lots[0].quantity = l.quantity;
    if (!this.isIn() && l.manual) {
      // si la cantidad bajó por debajo de lo elegido, se recorta desde el último lote
      let extra = Object.values(l.picks).reduce((t, q) => t + q, 0) - l.quantity;
      for (const x of [...(l.saleLots ?? [])].reverse()) {
        if (extra <= 0) break;
        const q = Math.min(extra, l.picks[x.lotId] ?? 0);
        l.picks[x.lotId] = (l.picks[x.lotId] ?? 0) - q;
        extra -= q;
      }
    }
    this.changed();
  }

  protected setCost(l: Line, v: number | null) {
    l.unitCost = v === null || (v as unknown) === '' ? null : Number(v);
    this.changed();
  }

  protected stockOf(baleId: number) {
    return this.stock().get(baleId) ?? 0;
  }

  protected avg(baleId: number) {
    return this.costs().get(baleId)?.cost ?? 0;
  }

  /** Unidades que salen de un fardo sumando todas sus líneas. */
  protected wanted(baleId: number) {
    return this.lines().filter((l) => l.bale?.id === baleId).reduce((t, l) => t + (l.quantity || 0), 0);
  }

  protected lineTotal(l: Line) {
    if (!l.bale) return 0;
    const cost = this.isIn() && l.unitCost ? l.unitCost : this.avg(l.bale.id);
    return round2((l.quantity || 0) * cost);
  }

  protected qtyError(l: Line): string | null {
    if (!l.quantity || l.quantity < 1) return 'Mínimo 1.';
    if (!this.isIn() && l.bale && this.wanted(l.bale.id) > this.stockOf(l.bale.id)) {
      return `Solo hay ${this.stockOf(l.bale.id)} en esta tienda.`;
    }
    return null;
  }

  protected costError(l: Line): string | null {
    if (!this.isIn() || !l.bale) return null;
    if (l.unitCost !== null && l.unitCost < 0) return 'No puede ser negativo.';
    if (!l.unitCost && !this.avg(l.bale.id)) return 'Sin costo en el kardex: indícalo.';
    return null;
  }

  // ---- lotes de ingreso
  protected inLotSum(l: Line) {
    return l.lots.reduce((t, x) => t + (x.quantity || 0), 0);
  }

  protected addInLot(l: Line) {
    const left = (l.quantity || 0) - this.inLotSum(l);
    if (!l.lots.length) {
      l.lots.push({ code: '', quantity: l.quantity || 1, expiresAt: '' });
    } else if (left > 0) {
      l.lots.push({ code: '', quantity: left, expiresAt: '' });
    } else {
      // Sin unidades libres: se toma una del lote anterior para que siga cuadrando
      const prev = l.lots[l.lots.length - 1];
      if (prev.quantity > 1) {
        prev.quantity -= 1;
        l.lots.push({ code: '', quantity: 1, expiresAt: '' });
      }
    }
    this.changed();
  }

  protected removeInLot(l: Line, j: number) {
    const [gone] = l.lots.splice(j, 1);
    if (l.lots.length) l.lots[Math.max(0, j - 1)].quantity += gone.quantity;
    this.changed();
  }

  protected fitInLots(l: Line) {
    const last = l.lots[l.lots.length - 1];
    const v = last.quantity + ((l.quantity || 0) - this.inLotSum(l));
    if (v >= 1) last.quantity = v;
    else this.formError.set('Quita un lote: no alcanzan las unidades.');
    this.changed();
  }

  protected lotCodeError(l: Line, lot: InLot): string | null {
    const c = lot.code.trim().toUpperCase();
    if (!c) return null;
    if (!LOT_CODE_PATTERN.test(c)) return 'Solo letras, números y . _ / -';
    if (c === 'SIN-LOTE') return '«SIN-LOTE» está reservado.';
    const all = this.lines().flatMap((x) => x.lots.map((y) => y.code.trim().toUpperCase()));
    if (all.filter((x) => x === c).length > 1) return 'Código repetido.';
    return null;
  }

  // ---- lotes de salida (FEFO: primero el que vence antes; si no vencen, el más antiguo)
  private auto(l: Line): Use[] {
    let left = l.quantity;
    const out: Use[] = [];
    for (const lot of l.saleLots ?? []) {
      if (left <= 0) break;
      const q = Math.min(left, lot.stock);
      if (q > 0) out.push({ lot, qty: q });
      left -= q;
    }
    return out;
  }

  private uses(l: Line): Use[] {
    if (!l.manual) return this.auto(l);
    return (l.saleLots ?? []).filter((x) => (l.picks[x.lotId] ?? 0) > 0).map((x) => ({ lot: x, qty: l.picks[x.lotId] }));
  }

  protected taken(l: Line, x: SaleLot) {
    return this.uses(l).find((u) => u.lot.lotId === x.lotId)?.qty ?? 0;
  }

  protected lotSum(l: Line) {
    return this.uses(l).reduce((t, u) => t + u.qty, 0);
  }

  protected pick(l: Line, x: SaleLot, v: number) {
    if (!l.manual) {
      l.picks = Object.fromEntries(this.auto(l).map((u) => [u.lot.lotId, u.qty]));
      l.manual = true;
    }
    l.picks[x.lotId] = this.toInt(v);
    this.changed();
  }

  protected setAuto(l: Line) {
    l.manual = false;
    l.picks = {};
    this.changed();
  }

  protected lotError(l: Line): string | null {
    if (!l.manual || !l.saleLots) return null;
    const over = l.saleLots.find((x) => (l.picks[x.lotId] ?? 0) > x.stock);
    if (over) return `Del lote ${over.code} solo hay ${over.stock}.`;
    const sum = this.lotSum(l);
    if (sum !== l.quantity) return `Los lotes elegidos suman ${sum} y la línea tiene ${l.quantity}.`;
    return null;
  }

  // ---- guardar
  protected save() {
    this.tried.set(true);
    this.formError.set(null);
    const ls = this.lines();
    const bad = !this.reason() || ls.some((l) => !l.bale || this.qtyError(l) || this.costError(l)
      || (this.isIn() && l.lots.length && (this.inLotSum(l) !== l.quantity || l.lots.some((x) => this.lotCodeError(l, x) || (x.expiresAt && x.expiresAt < this.today))))
      || (!this.isIn() && this.lotError(l)));
    if (bad) {
      this.formError.set('Revisa los campos marcados en rojo.');
      return;
    }
    const req: InventoryAdjustmentRequest = {
      direction: this.direction(),
      reason: this.reason(),
      notes: this.notes().trim() || undefined,
      items: ls.map((l) => ({
        baleId: l.bale!.id,
        quantity: l.quantity,
        unitCost: this.isIn() ? l.unitCost || null : null,
        lots: this.isIn() && l.lots.length
          ? l.lots.map((x) => ({ code: x.code.trim().toUpperCase(), quantity: x.quantity, expiresAt: x.expiresAt || null })) : undefined,
        picks: !this.isIn() && l.manual
          ? Object.entries(l.picks).filter(([, q]) => q > 0).map(([lotId, quantity]) => ({ lotId: Number(lotId), quantity })) : undefined,
      })),
    };
    this.busy.set(true);
    this.api.createAdjustment(req).subscribe({
      next: (a) => {
        this.busy.set(false);
        this.formOpen.set(false);
        this.toast.ok(`${a.code}: ${a.direction === 'E' ? 'ingresaron' : 'salieron'} ${a.totalUnits} unid. (S/ ${a.totalCost.toFixed(2)})`);
        this.page.set(0);
        this.openId.set(a.id);
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  private fmt(iso: string) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  protected exportCsv() {
    const rows = this.rows().flatMap((a) => a.items.map((i) => [
      a.code, (a.createdAt ?? '').replace('T', ' ').slice(0, 16), a.direction === 'E' ? 'Ingreso' : 'Salida', a.reasonLabel,
      i.baleCode, i.baleName, i.lots, i.quantity, i.unitCost, i.total, a.notes, a.createdBy,
    ]));
    downloadCsv(`ajustes_inventario_${this.today}.csv`,
      ['Código', 'Fecha', 'Tipo', 'Motivo', 'Fardo', 'Nombre', 'Lotes', 'Cantidad', 'Costo unit.', 'Subtotal', 'Nota', 'Registró'], rows);
    this.toast.ok(`${rows.length} línea(s) exportadas`);
  }
}
