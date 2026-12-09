import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { inDays, todayIso } from '../../../core/dates';
import { CashMovement, CashMovementType, CashSession, PAYMENT_METHODS, PaymentMethod } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const DENOMINATIONS = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];

/** Cuentas de gasto frecuentes (PCGE) para registrar desde caja. */
const EXPENSE_ACCOUNTS = [
  { code: '6311', label: 'Fletes y envíos' },
  { code: '6352', label: 'Alquiler del local' },
  { code: '6361', label: 'Luz' },
  { code: '6363', label: 'Agua' },
  { code: '6364', label: 'Teléfono e internet' },
  { code: '6371', label: 'Publicidad' },
  { code: '6211', label: 'Sueldos' },
  { code: '6399', label: 'Otros servicios' },
  { code: '6599', label: 'Otros gastos' },
];

const TYPE_LABEL: Record<CashMovementType, string> = {
  COBRO: 'Cobro',
  PAGO_PROVEEDOR: 'Pago a proveedor',
  GASTO: 'Gasto',
  INGRESO: 'Ingreso',
  ANULACION: 'Anulación',
};

const TYPE_TAG: Record<CashMovementType, string> = {
  COBRO: 'tag-green',
  PAGO_PROVEEDOR: 'tag-blue',
  GASTO: 'tag-red',
  INGRESO: 'tag-violet',
  ANULACION: 'tag-stone',
};

const TYPES = Object.keys(TYPE_LABEL) as CashMovementType[];

interface MvFilter { type: CashMovementType | ''; method: PaymentMethod | ''; direction: 'I' | 'E' | ''; status: 'active' | 'void' | '' }
type MvKey = keyof MvFilter | 'q';
const EMPTY_MV: MvFilter = { type: '', method: '', direction: '', status: '' };
type MvSort = 'date' | 'type' | 'method' | 'amount';

interface HsFilter { status: 'ABIERTA' | 'CERRADA' | ''; diff: 'SHORT' | 'OVER' | 'EXACT' | '' }
type HsKey = keyof HsFilter | 'q' | 'range';
const EMPTY_HS: HsFilter = { status: '', diff: '' };
type HsSort = 'openedAt' | 'code' | 'openingAmount' | 'expectedCash' | 'countedCash' | 'difference';

const methodLabel = (m: string) => m.replace('_', ' / ');

/** Caja: apertura, movimientos del turno (con filtros y páginas), gastos/ingresos, arqueo, cierre e historial. */
@Component({
  selector: 'app-cash-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, CurrencyPipe, DatePipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Caja{{ branch.multi() ? ' de ' + (branch.current()?.name ?? '') : '' }}</h1>
        <p class="mt-1 text-sm text-stone-500">Los cobros y pagos en efectivo exigen caja abierta. Otros medios (transferencia, Yape) se muestran aparte.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        @if (session(); as s) {
          <span class="tag tag-green" [appTooltip]="'Abierta por ' + s.openedBy + ' el ' + (s.openedAt | date: 'dd/MM HH:mm')">
            <span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> {{ s.code }} abierta · {{ s.openedAt | date: 'dd/MM HH:mm' }}
          </span>
          <button class="btn-ghost" appTooltip="Descargar los movimientos filtrados del turno en CSV (Excel)" (click)="exportMovements(s)" [disabled]="!mv.total()">
            <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
          </button>
          <button class="btn-ghost" (click)="openClose()"><app-admin-icon name="check-circle" cls="h-4 w-4" /> Arqueo y cierre</button>
          <button class="btn-primary" (click)="openMovement('GASTO')"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo movimiento</button>
        } @else if (loaded()) {
          <span class="tag tag-stone"><span class="h-1.5 w-1.5 rounded-full bg-stone-400"></span> Caja cerrada</span>
          <button class="btn-primary" (click)="focusOpen()"><app-admin-icon name="cash" cls="h-4 w-4" /> Abrir caja</button>
        }
      </div>
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    @if (!loaded()) {
      <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        @for (i of [1, 2, 3, 4]; track i) { <div class="card p-4"><span class="skeleton block h-3 w-20"></span><span class="skeleton mt-3 block h-6 w-24"></span></div> }
      </div>
    }

    <!-- Abrir caja -->
    @if (loaded() && !session()) {
      <div class="card mb-8 max-w-md p-5" animate.enter="anim-rise-in">
        <div class="mb-3 flex items-center gap-3">
          <span class="flex h-10 w-10 items-center justify-center rounded-full bg-stone-100 text-stone-500"><app-admin-icon name="cash" cls="h-5 w-5" /></span>
          <div>
            <p class="font-bold text-stone-900">Abrir caja</p>
            <p class="text-sm text-stone-500">Cuenta el efectivo con que empiezas el turno (fondo / sencillo).</p>
          </div>
        </div>
        <label class="label" for="cash-open">Fondo inicial (S/)</label>
        <input id="cash-open" class="input mb-3" type="number" min="0" step="0.1" [(ngModel)]="openingAmount" />
        <label class="label" for="cash-open-notes">Notas</label>
        <input id="cash-open-notes" class="input mb-4" [(ngModel)]="openNotes" placeholder="Opcional" />
        <button class="btn-primary w-full justify-center" [disabled]="openingAmount === null || openingAmount < 0 || busy()" (click)="open()">
          @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
          @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
          Abrir caja
        </button>
      </div>
    }

    <!-- Turno abierto -->
    @if (session(); as s) {
      <app-kpi-cards [items]="kpis()" />

      @if (methodKeys(s).length) {
        <div class="-mt-2 mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span class="text-xs text-stone-500">Neto por medio:</span>
          @for (m of methodKeys(s); track m) {
            <button type="button" class="quick" [class.quick-on]="mvFilter().method === m" (click)="setMv('method', mvFilter().method === m ? '' : m)"
                    [appTooltip]="mvFilter().method === m ? 'Quitar filtro' : 'Ver solo ' + label(m)">
              {{ label(m) }}: <b class="ml-1 tabular-nums">{{ s.netByMethod[m] | currency: 'PEN' : 'S/ ' }}</b>
            </button>
          }
        </div>
      }

      <!-- Barra de filtros de movimientos -->
      <div class="card mb-4">
        <div class="flex flex-wrap items-center gap-2 p-3">
          <app-search-box placeholder="Buscar por detalle, referencia, cuenta o usuario" [value]="mv.search()" (valueChange)="mv.setSearch($event)" />
          <select class="input w-auto" [ngModel]="mvFilter().type" (ngModelChange)="setMv('type', $event)" aria-label="Tipo">
            <option value="">Todos los tipos</option>
            @for (t of types; track t) { <option [value]="t">{{ typeLabel[t] }}</option> }
          </select>
          <select class="input w-auto" [ngModel]="mvFilter().method" (ngModelChange)="setMv('method', $event)" aria-label="Medio de pago">
            <option value="">Todos los medios</option>
            @for (m of methods; track m) { <option [value]="m">{{ label(m) }}</option> }
          </select>
          <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                  [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Ingresos/egresos y anulados'" [attr.aria-expanded]="showAdvanced()">
            <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
            @if (mvAdvancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ mvAdvancedCount() }}</span> }
          </button>
          <div class="ml-auto flex items-center gap-2">
            <label class="text-xs text-stone-500" for="mv-sort">Ordenar</label>
            <select id="mv-sort" class="input w-auto" [ngModel]="mv.sortKey()" (ngModelChange)="mv.setSortKey($event)">
              <option value="date:desc">Más recientes</option>
              <option value="date:asc">Más antiguos</option>
              <option value="amount:desc">Monto (mayor)</option>
              <option value="amount:asc">Monto (menor)</option>
              <option value="type:asc">Tipo</option>
            </select>
            <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
          </div>
        </div>
        @if (showAdvanced()) {
          <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
            <div>
              <span class="label">Dirección</span>
              <div class="seg">
                @for (o of directionOptions; track o.v) { <button type="button" [class.seg-on]="mvFilter().direction === o.v" (click)="setMv('direction', o.v)">{{ o.l }}</button> }
              </div>
            </div>
            <div>
              <span class="label">Estado</span>
              <div class="seg">
                @for (o of statusOptions; track o.v) { <button type="button" [class.seg-on]="mvFilter().status === o.v" (click)="setMv('status', o.v)">{{ o.l }}</button> }
              </div>
            </div>
          </div>
        }
        <app-filter-chips [chips]="mvChips()" (remove)="clearMv($any($event))" (clearAll)="clearAllMv()" />
      </div>

      <!-- Movimientos del turno -->
      <div class="card relative mb-10 overflow-hidden">
        @if (loading()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
        <div class="overflow-x-auto">
          <table class="table">
            <thead>
              <tr>
                <th><button class="th-sort" (click)="mv.toggleSort('date', 'desc')">Hora <app-admin-icon [name]="mv.sortIcon('date')" cls="h-3.5 w-3.5" /></button></th>
                <th><button class="th-sort" (click)="mv.toggleSort('type')">Tipo <app-admin-icon [name]="mv.sortIcon('type')" cls="h-3.5 w-3.5" /></button></th>
                <th>Detalle</th>
                <th><button class="th-sort" (click)="mv.toggleSort('method')">Medio <app-admin-icon [name]="mv.sortIcon('method')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort ml-auto" (click)="mv.toggleSort('amount', 'desc')">Ingreso <app-admin-icon [name]="mv.sortIcon('amount')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right">Egreso</th>
                <th class="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @for (m of mv.rows(); track m.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!m.active">
                  <td class="whitespace-nowrap text-xs text-stone-600">{{ m.date | date: 'HH:mm' }}</td>
                  <td><span class="tag" [class]="typeTag[m.type]">{{ typeLabel[m.type] }}</span>@if (!m.active) { <span class="tag tag-stone ml-1">Anulado</span> }</td>
                  <td class="text-xs">
                    <span class="text-stone-800">{{ m.description }}</span>
                    @if (m.reference || m.accountCode) {
                      <span class="mt-0.5 block text-stone-500">{{ m.reference ?? '' }}{{ m.reference && m.accountCode ? ' · ' : '' }}{{ m.accountCode ? 'cta ' + m.accountCode : '' }}</span>
                    }
                  </td>
                  <td class="whitespace-nowrap text-xs">{{ label(m.method) }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums text-emerald-700">{{ m.direction === 'I' ? (m.amount | currency: 'PEN' : 'S/ ') : '' }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums text-red-700">{{ m.direction === 'E' ? (m.amount | currency: 'PEN' : 'S/ ') : '' }}</td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      @if (m.active && (m.type === 'GASTO' || m.type === 'INGRESO')) {
                        <button class="icon-btn icon-btn-danger" (click)="toVoid.set(m)" appTooltip="Anular movimiento"><app-admin-icon name="x-circle" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">
                    <div class="flex flex-col items-center gap-2 py-12 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="cash" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ mvChips().length ? 'Ningún movimiento coincide con los filtros' : 'Sin movimientos en este turno' }}</p>
                      <p class="text-sm text-stone-500">{{ mvChips().length ? 'Prueba quitando algún filtro.' : 'Los cobros, pagos, gastos e ingresos aparecerán aquí.' }}</p>
                      @if (mvChips().length) { <button class="btn-ghost mt-2" (click)="clearAllMv()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="openMovement('GASTO')"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo movimiento</button> }
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [page]="mv.page()" [size]="mv.size()" [total]="mv.total()" noun="movimiento(s)" (pageChange)="mv.go($event)" (sizeChange)="mv.setSize($event)" />
      </div>
    }

    <!-- Historial de turnos -->
    <div class="mb-4 mt-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 class="text-lg font-bold text-stone-900">Historial de turnos</h2>
        <p class="text-sm text-stone-500">Aperturas, cierres y diferencias de arqueo.</p>
      </div>
      <button class="btn-ghost" appTooltip="Descargar los turnos filtrados en CSV (Excel)" (click)="exportHistory()" [disabled]="!hs.total()">
        <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
      </button>
    </div>

    <app-kpi-cards [items]="historyKpis()" [loading]="!historyLoaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por turno o usuario" [value]="hs.search()" (valueChange)="hs.setSearch($event)" />
        <select class="input w-auto" [ngModel]="hsFilter().status" (ngModelChange)="setHs('status', $event)" aria-label="Estado del turno">
          <option value="">Abiertos y cerrados</option>
          <option value="ABIERTA">Abiertos</option>
          <option value="CERRADA">Cerrados</option>
        </select>
        <select class="input w-auto" [ngModel]="hsFilter().diff" (ngModelChange)="setHs('diff', $event)" aria-label="Diferencia">
          <option value="">Cualquier diferencia</option>
          <option value="SHORT">Con faltante</option>
          <option value="OVER">Con sobrante</option>
          <option value="EXACT">Cuadrados</option>
        </select>
        <label class="flex items-center gap-1 text-xs text-stone-500">Desde <input type="date" class="input w-auto" [ngModel]="from()" (ngModelChange)="setRange($event, to())" [max]="to()" /></label>
        <label class="flex items-center gap-1 text-xs text-stone-500">Hasta <input type="date" class="input w-auto" [ngModel]="to()" (ngModelChange)="setRange(from(), $event)" [min]="from()" /></label>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="hs-sort">Ordenar</label>
          <select id="hs-sort" class="input w-auto" [ngModel]="hs.sortKey()" (ngModelChange)="hs.setSortKey($event)">
            <option value="openedAt:desc">Más recientes</option>
            <option value="openedAt:asc">Más antiguos</option>
            <option value="difference:asc">Mayor faltante</option>
            <option value="difference:desc">Mayor sobrante</option>
            <option value="code:asc">Turno</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="loadHistory()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="historyLoading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="hsChips()" (remove)="clearHs($any($event))" (clearAll)="clearAllHs()" />
    </div>

    <div class="card relative overflow-hidden">
      @if (historyLoading() && historyLoaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="historyLoading() && historyLoaded()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="hs.toggleSort('code')">Turno <app-admin-icon [name]="hs.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="hs.toggleSort('openedAt', 'desc')">Apertura <app-admin-icon [name]="hs.sortIcon('openedAt')" cls="h-3.5 w-3.5" /></button></th>
              <th>Cierre</th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="hs.toggleSort('openingAmount', 'desc')">Fondo <app-admin-icon [name]="hs.sortIcon('openingAmount')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="hs.toggleSort('expectedCash', 'desc')">Esperado <app-admin-icon [name]="hs.sortIcon('expectedCash')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="hs.toggleSort('countedCash', 'desc')">Contado <app-admin-icon [name]="hs.sortIcon('countedCash')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="hs.toggleSort('difference')">Diferencia <app-admin-icon [name]="hs.sortIcon('difference')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!historyLoaded()) {
              @for (i of [1, 2, 3, 4]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (h of hs.rows(); track h.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25">
                  <td class="whitespace-nowrap">
                    <button class="font-mono text-[13px] font-semibold text-stone-900 hover:underline" (click)="viewSession(h.id)" appTooltip="Ver detalle">{{ h.code }}</button>
                  </td>
                  <td class="whitespace-nowrap text-xs text-stone-600">{{ h.openedAt | date: 'dd/MM HH:mm' }} · {{ h.openedBy }}</td>
                  <td class="whitespace-nowrap text-xs text-stone-600">
                    @if (h.closedAt) { {{ h.closedAt | date: 'dd/MM HH:mm' }} · {{ h.closedBy }} }
                    @else { <span class="tag tag-green"><span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> Abierta</span> }
                  </td>
                  <td class="whitespace-nowrap text-right tabular-nums">{{ h.openingAmount | currency: 'PEN' : 'S/ ' }}</td>
                  <td class="whitespace-nowrap text-right tabular-nums">{{ h.expectedCash != null ? (h.expectedCash | currency: 'PEN' : 'S/ ') : '—' }}</td>
                  <td class="whitespace-nowrap text-right tabular-nums">{{ h.countedCash != null ? (h.countedCash | currency: 'PEN' : 'S/ ') : '—' }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class.text-red-700]="(h.difference ?? 0) < 0" [class.text-emerald-700]="(h.difference ?? 0) > 0" [class.text-stone-400]="!h.difference">
                    {{ h.difference != null ? (h.difference | currency: 'PEN' : 'S/ ') : '—' }}
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="viewSession(h.id)" appTooltip="Ver movimientos del turno"><app-admin-icon name="list" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-12 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="clock" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ hsChips().length ? 'Ningún turno coincide con los filtros' : 'Sin turnos en este periodo' }}</p>
                      <p class="text-sm text-stone-500">{{ hsChips().length ? 'Prueba quitando algún filtro.' : 'Abre la caja para empezar un turno.' }}</p>
                      @if (hsChips().length) { <button class="btn-ghost mt-2" (click)="clearAllHs()">Limpiar filtros</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (historyLoaded()) {
        <app-pager [page]="hs.page()" [size]="hs.size()" [total]="hs.total()" noun="turno(s)" (pageChange)="hs.go($event)" (sizeChange)="hs.setSize($event)" />
      }
    </div>

    <!-- Nuevo movimiento (panel lateral) -->
    @if (mvOpen() && session()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="mvOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="addMovement()"
              role="dialog" aria-modal="true" aria-label="Nuevo movimiento de caja">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Nuevo movimiento</p>
              <h2 class="text-lg font-bold text-stone-900">{{ mvType === 'GASTO' ? 'Gasto' : 'Ingreso' }} de caja</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="mvOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <span class="label">Tipo</span>
              <div class="seg">
                <button type="button" [class.seg-on]="mvType === 'GASTO'" (click)="mvType = 'GASTO'">Gasto (egreso)</button>
                <button type="button" [class.seg-on]="mvType === 'INGRESO'" (click)="mvType = 'INGRESO'">Ingreso</button>
              </div>
            </div>
            <div>
              <label class="label" for="mv-desc">Descripción *</label>
              <input id="mv-desc" name="mvDescription" class="input" [(ngModel)]="mvDescription" placeholder="Ej. flete a Arequipa" maxlength="200" />
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="label" for="mv-amount">Monto (S/) *</label>
                <input id="mv-amount" name="mvAmount" class="input" type="number" min="0.01" step="0.1" [(ngModel)]="mvAmount" />
              </div>
              <div>
                <label class="label" for="mv-method">Medio</label>
                <select id="mv-method" name="mvMethod" class="input" [(ngModel)]="mvMethod">
                  @for (m of methods; track m) { <option [value]="m">{{ label(m) }}</option> }
                </select>
              </div>
            </div>
            @if (mvType === 'GASTO') {
              <div>
                <label class="label" for="mv-account">Cuenta de gasto</label>
                <select id="mv-account" name="mvAccount" class="input" [(ngModel)]="mvAccount">
                  @for (a of expenseAccounts; track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.label }}</option> }
                </select>
              </div>
              <div>
                <label class="label" for="mv-dest">Destino</label>
                <select id="mv-dest" name="mvDestination" class="input" [(ngModel)]="mvDestination">
                  <option value="94">Destino 94 · Gasto administrativo</option>
                  <option value="95">Destino 95 · Gasto de ventas</option>
                </select>
              </div>
            }
            <div>
              <label class="label" for="mv-ref">Comprobante / referencia</label>
              <input id="mv-ref" name="mvReference" class="input" [(ngModel)]="mvReference" />
            </div>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="mvOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="!mvDescription.trim() || !mvAmount || mvAmount <= 0 || busy()">
              @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Registrar {{ mvType === 'GASTO' ? 'gasto' : 'ingreso' }}
            </button>
          </footer>
        </form>
      </div>
    }

    <!-- Arqueo y cierre (panel lateral) -->
    @if (closeOpen() && session(); as s) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="closeOpen.set(false)"></div>
        <div class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" aria-label="Arqueo y cierre">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Arqueo y cierre</p>
              <h2 class="text-lg font-bold text-stone-900">{{ s.code }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="closeOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <p class="text-sm text-stone-500">Cuenta billetes y monedas. La diferencia se contabiliza como faltante (6592) o sobrante (7592).</p>
            <div class="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              @for (d of denominations; track d; let i = $index) {
                <label class="flex items-center gap-2">
                  <span class="w-20 text-right text-xs text-stone-500">{{ d >= 10 ? 'Billete' : 'Moneda' }} S/ {{ d }}</span>
                  <input class="input py-1" type="number" min="0" [ngModel]="counts()[i]" (ngModelChange)="setCount(i, $event)" />
                </label>
              }
            </div>
            <div class="space-y-1 rounded border border-stone-200 bg-stone-50 p-3 text-sm">
              <div class="flex justify-between"><span class="text-stone-600">Esperado</span><b class="tabular-nums">{{ s.currentCash | currency: 'PEN' : 'S/ ' }}</b></div>
              <div class="flex justify-between"><span class="text-stone-600">Contado</span><b class="tabular-nums">{{ counted() | currency: 'PEN' : 'S/ ' }}</b></div>
              <div class="flex justify-between border-t border-stone-200 pt-1" [class.text-red-700]="counted() - s.currentCash < -0.001" [class.text-emerald-700]="counted() - s.currentCash > 0.001">
                <span>Diferencia</span><b class="tabular-nums">{{ counted() - s.currentCash | currency: 'PEN' : 'S/ ' }}</b>
              </div>
            </div>
            <div>
              <label class="label" for="close-notes">Observaciones del cierre</label>
              <input id="close-notes" class="input" [(ngModel)]="closeNotes" />
            </div>
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="closeOpen.set(false)">Cancelar</button>
            <button class="btn-primary" (click)="confirmClose.set(true)"><app-admin-icon name="check-circle" cls="h-4 w-4" /> Cerrar caja</button>
          </footer>
        </div>
      </div>
    }

    <!-- Detalle de un turno -->
    @if (detail(); as d) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="detail.set(null)"></div>
        <div class="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" [attr.aria-label]="'Turno ' + d.code">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Turno de caja</p>
              <h2 class="text-lg font-bold text-stone-900">{{ d.code }} · {{ d.movements.length }} movimiento(s)</h2>
              <p class="text-xs text-stone-500">{{ d.openedAt | date: 'dd/MM/yyyy HH:mm' }} · {{ d.openedBy }}@if (d.closedAt) { &nbsp;→ {{ d.closedAt | date: 'dd/MM/yyyy HH:mm' }} · {{ d.closedBy }} }</p>
            </div>
            <div class="flex gap-1">
              <button type="button" class="icon-btn" appTooltip="Descargar en CSV" (click)="exportSession(d)"><app-admin-icon name="download" cls="h-5 w-5" /></button>
              <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="detail.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
            </div>
          </header>
          <div class="flex-1 overflow-y-auto px-5 py-5">
            @if (d.countDetail) { <p class="mb-2 text-xs text-stone-500">Conteo: {{ d.countDetail }}</p> }
            @if (d.notes) { <p class="mb-3 text-xs text-stone-500">Notas: {{ d.notes }}</p> }
            <div class="overflow-x-auto rounded border border-stone-200">
              <table class="table">
                <thead><tr><th>Hora</th><th>Tipo</th><th>Detalle</th><th>Medio</th><th class="text-right">Monto</th></tr></thead>
                <tbody>
                  @for (m of d.movements; track m.id) {
                    <tr [class.row-off]="!m.active">
                      <td class="text-xs">{{ m.date | date: 'HH:mm' }}</td>
                      <td><span class="tag" [class]="typeTag[m.type]">{{ typeLabel[m.type] }}</span></td>
                      <td class="text-xs">{{ m.description }}</td>
                      <td class="text-xs">{{ label(m.method) }}</td>
                      <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class.text-emerald-700]="m.direction === 'I'" [class.text-red-700]="m.direction === 'E'">
                        {{ m.direction === 'I' ? '+' : '−' }}{{ m.amount | currency: 'PEN' : 'S/ ' }}
                      </td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="py-6 text-center text-stone-400">Sin movimientos</td></tr>
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    }

    @if (toVoid(); as m) {
      <app-confirm-dialog title="Anular movimiento" confirmText="Anular" icon="x-circle" [busy]="busy()" (cancel)="toVoid.set(null)" (confirm)="voidMovement(m)">
        Se anulará <b>{{ typeLabel[m.type] }}</b> «{{ m.description }}» por <b>{{ m.amount | currency: 'PEN' : 'S/ ' }}</b>.
        Se registrará el movimiento inverso y su extorno contable.
      </app-confirm-dialog>
    }

    @if (confirmClose() && session(); as s) {
      <app-confirm-dialog [title]="'Cerrar la caja ' + s.code" confirmText="Cerrar caja" icon="check-circle" [danger]="false" [busy]="busy()"
                          (cancel)="confirmClose.set(false)" (confirm)="close(s)">
        @if (closeDiff(s) === 0) { La caja cuadra exacto. }
        @else {
          Hay un <b [class.text-red-700]="closeDiff(s) < 0" [class.text-emerald-700]="closeDiff(s) > 0">{{ closeDiff(s) < 0 ? 'FALTANTE' : 'SOBRANTE' }}</b>
          de <b>{{ abs(closeDiff(s)) | currency: 'PEN' : 'S/ ' }}</b>.
        }
        Contado: {{ counted() | currency: 'PEN' : 'S/ ' }} · Esperado: {{ s.currentCash | currency: 'PEN' : 'S/ ' }}.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class CashPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();

  readonly methods = PAYMENT_METHODS;
  readonly expenseAccounts = EXPENSE_ACCOUNTS;
  readonly denominations = DENOMINATIONS;
  readonly typeLabel = TYPE_LABEL;
  readonly typeTag = TYPE_TAG;
  readonly types = TYPES;
  readonly label = methodLabel;
  readonly abs = Math.abs;
  readonly directionOptions = [{ v: '', l: 'Todos' }, { v: 'I', l: 'Ingresos' }, { v: 'E', l: 'Egresos' }] as const;
  readonly statusOptions = [{ v: '', l: 'Todos' }, { v: 'active', l: 'Vigentes' }, { v: 'void', l: 'Anulados' }] as const;

  readonly session = signal<CashSession | null>(null);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly history = signal<CashSession[]>([]);
  readonly historyLoaded = signal(false);
  readonly historyLoading = signal(false);
  readonly detail = signal<CashSession | null>(null);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly showAdvanced = signal(false);
  readonly mvOpen = signal(false);
  readonly closeOpen = signal(false);
  readonly confirmClose = signal(false);
  readonly toVoid = signal<CashMovement | null>(null);
  readonly counts = signal<number[]>(DENOMINATIONS.map(() => 0));
  readonly counted = computed(() =>
    Math.round(this.counts().reduce((t, n, i) => t + (Number(n) || 0) * DENOMINATIONS[i], 0) * 100) / 100,
  );

  // ---------------------------------------------------------------- movimientos del turno
  readonly mvFilter = signal<MvFilter>({ ...EMPTY_MV });
  private readonly movements = computed(() => this.session()?.movements ?? []);
  readonly mv = new ClientList<CashMovement, MvSort>({
    items: this.movements,
    text: (m) => [m.description, m.reference, m.accountCode, m.sourceRef, m.createdBy, TYPE_LABEL[m.type]],
    filter: (m) => {
      const f = this.mvFilter();
      return (!f.type || m.type === f.type) && (!f.method || m.method === f.method) && (!f.direction || m.direction === f.direction)
        && (!f.status || (f.status === 'active') === m.active);
    },
    sorters: { date: (m) => m.date, type: (m) => TYPE_LABEL[m.type], method: (m) => m.method, amount: (m) => m.amount },
    sort: 'date',
    dir: 'desc',
  });
  readonly mvAdvancedCount = computed(() => [this.mvFilter().direction, this.mvFilter().status].filter((v) => v).length);
  readonly mvChips = computed(() => {
    const f = this.mvFilter();
    const out: FilterChip[] = [];
    const q = this.mv.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (f.type) out.push({ key: 'type', label: TYPE_LABEL[f.type] });
    if (f.method) out.push({ key: 'method', label: methodLabel(f.method) });
    if (f.direction) out.push({ key: 'direction', label: f.direction === 'I' ? 'Ingresos' : 'Egresos' });
    if (f.status) out.push({ key: 'status', label: f.status === 'active' ? 'Vigentes' : 'Anulados' });
    return out;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const s = this.session();
    const f = this.mvFilter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const list = this.movements().filter((m) => m.active);
    const nIn = list.filter((m) => m.direction === 'I').length;
    const nOut = list.filter((m) => m.direction === 'E').length;
    return [
      { key: 'open', label: 'Fondo inicial', icon: 'cash', value: money.format(s?.openingAmount ?? 0), sub: `${this.movements().length} movimiento(s)`,
        tip: 'Ver todos los movimientos', apply: () => this.clearAllMv() },
      { key: 'in', label: 'Ingresos efectivo', icon: 'arrows', value: money.format(s?.cashIn ?? 0), color: 'text-emerald-700', sub: `${nIn} ingreso(s) en todos los medios`,
        tip: 'Filtrar ingresos', on: f.direction === 'I', apply: () => this.setMv('direction', f.direction === 'I' ? '' : 'I') },
      { key: 'out', label: 'Egresos efectivo', icon: 'arrows', value: money.format(s?.cashOut ?? 0), color: 'text-red-700', sub: `${nOut} egreso(s) en todos los medios`,
        tip: 'Filtrar egresos', on: f.direction === 'E', apply: () => this.setMv('direction', f.direction === 'E' ? '' : 'E') },
      { key: 'cash', label: 'Efectivo en caja', icon: 'check-circle', value: money.format(s?.currentCash ?? 0), sub: 'Saldo esperado al cierre',
        tip: 'Filtrar movimientos en efectivo', on: f.method === 'EFECTIVO', apply: () => this.setMv('method', f.method === 'EFECTIVO' ? '' : 'EFECTIVO') },
    ];
  });

  // ---------------------------------------------------------------- historial
  readonly from = signal(inDays(-30));
  readonly to = signal(todayIso());
  readonly hsFilter = signal<HsFilter>({ ...EMPTY_HS });
  readonly hs = new ClientList<CashSession, HsSort>({
    items: this.history,
    text: (h) => [h.code, h.openedBy, h.closedBy, h.branchName, h.notes],
    filter: (h) => {
      const f = this.hsFilter();
      const d = h.difference ?? null;
      return (!f.status || h.status === f.status)
        && (!f.diff || (d != null && (f.diff === 'SHORT' ? d < -0.004 : f.diff === 'OVER' ? d > 0.004 : Math.abs(d) <= 0.004)));
    },
    sorters: {
      openedAt: (h) => h.openedAt, code: (h) => h.code, openingAmount: (h) => h.openingAmount,
      expectedCash: (h) => h.expectedCash, countedCash: (h) => h.countedCash, difference: (h) => h.difference,
    },
    sort: 'openedAt',
    dir: 'desc',
  });
  readonly hsChips = computed(() => {
    const f = this.hsFilter();
    const out: FilterChip[] = [];
    const q = this.hs.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (f.status) out.push({ key: 'status', label: f.status === 'ABIERTA' ? 'Abiertos' : 'Cerrados' });
    if (f.diff) out.push({ key: 'diff', label: f.diff === 'SHORT' ? 'Con faltante' : f.diff === 'OVER' ? 'Con sobrante' : 'Cuadrados' });
    if (this.from() !== inDays(-30) || this.to() !== todayIso()) out.push({ key: 'range', label: `${this.from() || '…'} a ${this.to() || '…'}` });
    return out;
  });
  readonly historyKpis = computed<Kpi[]>(() => {
    const h = this.history();
    const f = this.hsFilter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const short = h.filter((x) => (x.difference ?? 0) < -0.004);
    const over = h.filter((x) => (x.difference ?? 0) > 0.004);
    const exact = h.filter((x) => x.difference != null && Math.abs(x.difference) <= 0.004);
    const sum = (l: CashSession[]) => l.reduce((t, x) => t + (x.difference ?? 0), 0);
    return [
      { key: 'all', label: 'Turnos', icon: 'clock', value: h.length, sub: `${h.filter((x) => x.status === 'CERRADA').length} cerrado(s)`, tip: 'Ver todos', apply: () => this.clearAllHs() },
      { key: 'exact', label: 'Cuadrados', icon: 'check-circle', value: exact.length, color: 'text-emerald-700', sub: 'Sin diferencia',
        tip: 'Filtrar turnos cuadrados', on: f.diff === 'EXACT', apply: () => this.setHs('diff', f.diff === 'EXACT' ? '' : 'EXACT') },
      { key: 'short', label: 'Faltantes', icon: 'warning', value: money.format(Math.abs(sum(short))), color: 'text-red-700', sub: `${short.length} turno(s)`,
        tip: 'Filtrar turnos con faltante', on: f.diff === 'SHORT', apply: () => this.setHs('diff', f.diff === 'SHORT' ? '' : 'SHORT') },
      { key: 'over', label: 'Sobrantes', icon: 'plus', value: money.format(sum(over)), color: 'text-emerald-700', sub: `${over.length} turno(s)`,
        tip: 'Filtrar turnos con sobrante', on: f.diff === 'OVER', apply: () => this.setHs('diff', f.diff === 'OVER' ? '' : 'OVER') },
    ];
  });

  openingAmount: number | null = 0;
  openNotes = '';
  mvType: 'GASTO' | 'INGRESO' = 'GASTO';
  mvDescription = '';
  mvAmount: number | null = null;
  mvMethod: PaymentMethod = 'EFECTIVO';
  mvAccount = '6311';
  mvDestination = '95';
  mvReference = '';
  closeNotes = '';

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.cashCurrent().subscribe({
      next: (s) => {
        this.session.set(s);
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: (e) => {
        this.loaded.set(true);
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
    this.loadHistory();
  }

  loadHistory() {
    this.historyLoading.set(true);
    this.api.cashSessions({ from: this.from() || undefined, to: this.to() || undefined }).subscribe({
      next: (h) => {
        this.history.set(h);
        this.historyLoaded.set(true);
        this.historyLoading.set(false);
      },
      error: (e) => {
        this.historyLoaded.set(true);
        this.historyLoading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  methodKeys(s: CashSession): PaymentMethod[] {
    return Object.keys(s.netByMethod) as PaymentMethod[];
  }

  setCount(i: number, v: number) {
    this.counts.update((c) => c.map((x, idx) => (idx === i ? Number(v) || 0 : x)));
  }

  closeDiff(s: CashSession) {
    const d = Math.round((this.counted() - s.currentCash) * 100) / 100;
    return Math.abs(d) < 0.005 ? 0 : d;
  }

  // ---------------------------------------------------------------- filtros
  setMv<K extends keyof MvFilter>(key: K, value: MvFilter[K]) {
    if (this.mvFilter()[key] === value) return;
    this.mvFilter.update((f) => ({ ...f, [key]: value }));
    this.mv.reset();
  }

  clearMv(key: MvKey) {
    if (key === 'q') this.mv.setSearch('');
    else this.setMv(key, '' as never);
  }

  clearAllMv() {
    this.mv.setSearch('');
    this.mvFilter.set({ ...EMPTY_MV });
  }

  setHs<K extends keyof HsFilter>(key: K, value: HsFilter[K]) {
    if (this.hsFilter()[key] === value) return;
    this.hsFilter.update((f) => ({ ...f, [key]: value }));
    this.hs.reset();
  }

  setRange(from: string, to: string) {
    this.from.set(from ?? '');
    this.to.set(to ?? '');
    this.hs.reset();
    this.loadHistory();
  }

  clearHs(key: HsKey) {
    if (key === 'q') this.hs.setSearch('');
    else if (key === 'range') this.setRange(inDays(-30), todayIso());
    else this.setHs(key, '' as never);
  }

  clearAllHs() {
    this.hs.setSearch('');
    this.hsFilter.set({ ...EMPTY_HS });
    if (this.from() !== inDays(-30) || this.to() !== todayIso()) this.setRange(inDays(-30), todayIso());
    else this.hs.reset();
  }

  // ---------------------------------------------------------------- acciones
  focusOpen() {
    document.getElementById('cash-open')?.focus();
  }

  openMovement(type: 'GASTO' | 'INGRESO') {
    this.mvType = type;
    this.formError.set(null);
    this.mvOpen.set(true);
    setTimeout(() => document.getElementById('mv-desc')?.focus(), 250);
  }

  openClose() {
    this.closeOpen.set(true);
  }

  onEscape() {
    if (this.toVoid()) this.toVoid.set(null);
    else if (this.confirmClose()) this.confirmClose.set(false);
    else if (this.mvOpen()) this.mvOpen.set(false);
    else if (this.closeOpen()) this.closeOpen.set(false);
    else if (this.detail()) this.detail.set(null);
  }

  open() {
    this.run(this.api.cashOpen(Number(this.openingAmount), this.openNotes || undefined), 'Caja abierta', () => (this.openNotes = ''));
  }

  addMovement() {
    if (!this.mvDescription.trim() || !this.mvAmount || this.mvAmount <= 0) return;
    this.formError.set(null);
    this.run(
      this.api.cashMovement({
        type: this.mvType,
        method: this.mvMethod,
        amount: Number(this.mvAmount),
        description: this.mvDescription.trim(),
        reference: this.mvReference || undefined,
        accountCode: this.mvType === 'GASTO' ? this.mvAccount : undefined,
        destination: this.mvType === 'GASTO' ? this.mvDestination : undefined,
      }),
      this.mvType === 'GASTO' ? 'Gasto registrado' : 'Ingreso registrado',
      () => {
        this.mvDescription = '';
        this.mvAmount = null;
        this.mvReference = '';
        this.mvOpen.set(false);
      },
      (msg) => this.formError.set(msg),
    );
  }

  voidMovement(m: CashMovement) {
    this.run(this.api.cashVoidMovement(m.id), 'Movimiento anulado', () => this.toVoid.set(null), (msg) => {
      this.toVoid.set(null);
      this.toast.warn(msg);
    });
  }

  close(s: CashSession) {
    const detail = this.counts().map((n, i) => (n ? `${DENOMINATIONS[i]}x${n}` : '')).filter(Boolean).join(';');
    this.run(this.api.cashClose(this.counted(), detail || undefined, this.closeNotes || undefined), `Caja ${s.code} cerrada`, () => {
      this.counts.set(DENOMINATIONS.map(() => 0));
      this.closeNotes = '';
      this.confirmClose.set(false);
      this.closeOpen.set(false);
      this.clearAllMv();
    }, (msg) => {
      this.confirmClose.set(false);
      this.toast.warn(msg);
    });
  }

  viewSession(id: number) {
    this.api.cashSession(id).subscribe({
      next: (d) => this.detail.set(d),
      error: (e) => this.toast.warn(errorMessage(e)),
    });
  }

  // ---------------------------------------------------------------- exportar
  private movementRows(list: CashMovement[]) {
    return list.map((m) => [
      m.date, TYPE_LABEL[m.type], m.description, m.reference, m.accountCode, methodLabel(m.method),
      m.direction === 'I' ? m.amount : null, m.direction === 'E' ? m.amount : null, m.active ? 'Vigente' : 'Anulado', m.createdBy,
    ]);
  }

  private readonly mvHeader = ['Fecha', 'Tipo', 'Detalle', 'Referencia', 'Cuenta', 'Medio', 'Ingreso', 'Egreso', 'Estado', 'Usuario'];

  exportMovements(s: CashSession) {
    const rows = this.movementRows(this.mv.filtered());
    downloadCsv(`caja_${s.code}_${todayIso()}.csv`, this.mvHeader, rows);
    this.toast.ok(`${rows.length} movimiento(s) exportados`);
  }

  exportSession(d: CashSession) {
    downloadCsv(`caja_${d.code}.csv`, this.mvHeader, this.movementRows(d.movements));
  }

  exportHistory() {
    const rows = this.hs.filtered().map((h) => [
      h.code, h.branchName, h.openedAt, h.openedBy, h.closedAt, h.closedBy, h.openingAmount, h.expectedCash, h.countedCash, h.difference, h.status, h.notes,
    ]);
    downloadCsv(`turnos_caja_${todayIso()}.csv`,
      ['Turno', 'Sede', 'Apertura', 'Abrió', 'Cierre', 'Cerró', 'Fondo', 'Esperado', 'Contado', 'Diferencia', 'Estado', 'Notas'], rows);
    this.toast.ok(`${rows.length} turno(s) exportados`);
  }

  private run(obs: Observable<unknown>, msg: string, after?: () => void, onError?: (msg: string) => void) {
    this.error.set(null);
    this.busy.set(true);
    obs.subscribe({
      next: () => {
        this.busy.set(false);
        this.toast.ok(msg);
        after?.();
        this.load();
      },
      error: (e) => {
        this.busy.set(false);
        if (onError) onError(errorMessage(e));
        else this.error.set(errorMessage(e));
      },
    });
  }
}
