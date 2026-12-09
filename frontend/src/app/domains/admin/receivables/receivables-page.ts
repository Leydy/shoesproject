import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { FormArray, FormBuilder, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { inDays, localIso, todayIso } from '../../../core/dates';
import {
  Customer,
  CustomerLedger as Ledger,
  CustomerLedgerDebt as LedgerDebt,
  CustomerLedgerReceipt,
  PaymentMethodConfig,
  ReceivableCustomer,
  Receivables,
  ScheduledReceivable,
} from '../../../core/models';
import { distinctOperations, operationAvailable, operationError, operationRequired } from '../../../core/validators/payments';
import { Autocomplete } from '../../../shared/ui/autocomplete';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Tab = 'customers' | 'calendar' | 'ledger';
type CustomerSort = 'debt' | 'late' | 'due' | 'name';

interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
  items: ScheduledReceivable[];
  total: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const DEBT_TAG: Record<LedgerDebt['status'], string> = { PAGADA: 'tag-green', VENCIDA: 'tag-red', PARCIAL: 'tag-blue', PENDIENTE: 'tag-amber' };
const DEBT_LABEL: Record<LedgerDebt['status'], string> = { PAGADA: 'Pagada', VENCIDA: 'Vencida', PARCIAL: 'A medias', PENDIENTE: 'Pendiente' };

/** Cuentas por cobrar: una fila por cliente, cobro con varias formas de pago y estado de cuenta en partida doble. */
@Component({
  selector: 'app-receivables-page',
  host: { '(document:keydown.escape)': 'onEscape()', '(window:scroll)': 'pop.set(null)', '(window:resize)': 'pop.set(null)', '(document:click)': 'closePinned()' },
  imports: [CurrencyPipe, DatePipe, RouterLink, FormsModule, ReactiveFormsModule, AdminIcon, Tooltip, Autocomplete],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Cuentas por cobrar</h1>
        <p class="mt-1 text-sm text-stone-500">Lo que te debe cada cliente, cuánto está vencido y con cuántos días de atraso. Cobra con Yape, Plin, efectivo o varias formas a la vez.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        <a routerLink="/admin/orders/new" class="btn-primary"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva venta</a>
      </div>
    </div>

    <!-- Indicadores -->
    <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      @for (k of kpis(); track k.key; let i = $index) {
        <button type="button" class="card kpi text-left" [class.kpi-on]="k.on" (click)="k.apply()" [appTooltip]="k.tip"
                animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 50">
          <span class="flex items-center justify-between">
            <span class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{{ k.label }}</span>
            <app-admin-icon [name]="k.icon" cls="h-4 w-4 text-stone-400" />
          </span>
          @if (data()) {
            <span class="mt-2 block text-2xl font-bold tracking-tight" [class]="k.color">{{ k.value }}</span>
          } @else {
            <span class="skeleton mt-3 block h-6 w-20"></span>
          }
          <span class="mt-1 block truncate text-xs text-stone-500">{{ k.sub }}</span>
        </button>
      }
    </div>

    <!-- Pestañas -->
    <div class="mb-4">
      <div class="seg !w-auto" role="tablist">
        <button type="button" role="tab" [class.seg-on]="tab() === 'customers'" (click)="tab.set('customers')"><app-admin-icon name="users" cls="mr-1.5 inline h-4 w-4" />Por cliente</button>
        <button type="button" role="tab" [class.seg-on]="tab() === 'calendar'" (click)="tab.set('calendar')"><app-admin-icon name="calendar" cls="mr-1.5 inline h-4 w-4" />Calendario</button>
        <button type="button" role="tab" [class.seg-on]="tab() === 'ledger'" (click)="openLedger(ledgerCustomer())"><app-admin-icon name="list" cls="mr-1.5 inline h-4 w-4" />Estado de cuenta</button>
      </div>
    </div>

    @if (error() && !selected()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <!-- ====================== Por cliente ====================== -->
    @if (tab() === 'customers') {
      <div animate.enter="anim-fade-in">
        <div class="card mb-4">
          <div class="flex flex-wrap items-center gap-2 p-3">
            <div class="relative min-w-64 flex-1">
              <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input class="input pl-9 pr-9" placeholder="Buscar cliente por nombre, DNI/RUC o teléfono" [ngModel]="search()" (ngModelChange)="search.set($event); page.set(0)" aria-label="Buscar cliente" />
              @if (search()) {
                <button class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700" appTooltip="Limpiar búsqueda" (click)="search.set('')">
                  <app-admin-icon name="x" cls="h-4 w-4" />
                </button>
              }
            </div>
            <div class="seg !w-auto">
              <button type="button" [class.seg-on]="state() === 'all'" (click)="setState('all')">Todos</button>
              <button type="button" [class.seg-on]="state() === 'overdue'" (click)="setState('overdue')">Con atraso</button>
              <button type="button" [class.seg-on]="state() === 'current'" (click)="setState('current')">Al día</button>
            </div>
            <div class="ml-auto flex items-center gap-2">
              <label class="text-xs text-stone-500" for="pb-sort">Ordenar</label>
              <select id="pb-sort" class="input w-auto" [ngModel]="sort()" (ngModelChange)="sort.set($event); page.set(0)">
                <option value="debt">Mayor deuda</option>
                <option value="late">Más días de atraso</option>
                <option value="due">Vence primero</option>
                <option value="name">Cliente (A–Z)</option>
              </select>
            </div>
          </div>
        </div>

        <div class="card relative overflow-hidden">
          @if (loading() && data()) { <div class="loading-bar"></div> }
          <div class="overflow-x-auto">
            <table class="table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Pendiente</th>
                  <th>Próximo vencimiento</th>
                  <th>Atraso</th>
                  <th class="text-right">Por vencer</th>
                  <th class="text-right">Vencido</th>
                  <th class="text-right">Deuda</th>
                  <th class="text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                @if (!data()) {
                  @for (i of [1, 2, 3, 4]; track i) {
                    <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
                  }
                } @else {
                  @for (s of pageRows(); track s.customerId; let i = $index) {
                    <tr class="cursor-pointer hover:bg-stone-50" [class.row-sel]="selected()?.customerId === s.customerId"
                        animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" (click)="openCustomer(s)">
                      <td>
                        <span class="block font-semibold text-stone-900">{{ s.customerName }}</span>
                        <span class="font-mono text-xs text-stone-500">{{ s.documentNumber }}</span>
                        @if (s.phone) { <span class="text-xs text-stone-500"> · {{ s.phone }}</span> }
                      </td>
                      <td class="whitespace-nowrap text-xs text-stone-600">
                        <b class="text-stone-900">{{ s.pendingInstallments }}</b> cuota(s)
                        <span class="block text-stone-500">{{ s.orders.length }} venta(s)</span>
                      </td>
                      <td class="whitespace-nowrap text-xs">
                        @if (s.nextDueDate) {
                          <span class="tabular-nums text-stone-800">{{ s.nextDueDate | date: 'dd/MM/yyyy' }}</span>
                          <span class="block text-stone-500">{{ inLabel(s.nextDueDate) }}</span>
                        } @else { <span class="text-stone-400">—</span> }
                      </td>
                      <td>
                        @if (s.maxDaysLate > 0) {
                          <span class="tag tag-red" [appTooltip]="'La cuota más atrasada venció hace ' + s.maxDaysLate + ' día(s)'">
                            <app-admin-icon name="clock" cls="h-3 w-3" /> {{ s.maxDaysLate }} día(s)
                          </span>
                        } @else { <span class="tag tag-green"><span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span> Al día</span> }
                      </td>
                      <td class="whitespace-nowrap text-right tabular-nums">{{ s.current | currency: 'PEN' : 'S/ ' }}</td>
                      <td class="whitespace-nowrap text-right tabular-nums" [class.font-semibold]="s.overdue > 0" [class.text-red-700]="s.overdue > 0" [class.text-stone-400]="!s.overdue">
                        {{ s.overdue | currency: 'PEN' : 'S/ ' }}
                        @if (s.overdue > 0) {
                          <span class="aging ml-auto mt-1" [appTooltip]="agingTip(s)">
                            <span class="bg-amber-400" [style.flex-grow]="s.overdue1to30"></span>
                            <span class="bg-orange-500" [style.flex-grow]="s.overdue31to60"></span>
                            <span class="bg-red-600" [style.flex-grow]="s.overdueOver60"></span>
                          </span>
                        }
                      </td>
                      <td class="whitespace-nowrap text-right text-base font-bold tabular-nums text-stone-900">{{ s.total | currency: 'PEN' : 'S/ ' }}</td>
                      <td (click)="$event.stopPropagation()">
                        <div class="flex justify-end gap-0.5">
                          <button class="icon-btn" appTooltip="Ver cuotas pendientes" (click)="openCustomer(s)"><app-admin-icon name="doc" cls="h-4 w-4" /></button>
                          <button class="icon-btn hover:!text-emerald-700" appTooltip="Cobrar (Yape, Plin, efectivo…)" (click)="openCustomer(s, true)"><app-admin-icon name="cash" cls="h-4 w-4" /></button>
                          <button class="icon-btn" appTooltip="Estado de cuenta (deudas y cobros)" (click)="openLedger(s.customerId)"><app-admin-icon name="list" cls="h-4 w-4" /></button>
                          @if (s.phone) {
                            <a class="icon-btn" [href]="'tel:' + s.phone" [appTooltip]="'Llamar al ' + s.phone"><app-admin-icon name="phone" cls="h-4 w-4" /></a>
                          }
                        </div>
                      </td>
                    </tr>
                  } @empty {
                    <tr>
                      <td colspan="8">
                        <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                          <span class="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><app-admin-icon name="check-circle" cls="h-6 w-6" /></span>
                          <p class="font-semibold text-stone-800">{{ data()!.customers.length ? 'Ningún cliente coincide' : 'Ningún cliente te debe' }}</p>
                          <p class="text-sm text-stone-500">{{ data()!.customers.length ? 'Prueba con otra búsqueda o filtro.' : 'Las ventas al crédito aparecerán aquí.' }}</p>
                        </div>
                      </td>
                    </tr>
                  }
                }
              </tbody>
            </table>
          </div>

          @if (data()) {
            <div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-4 py-3 text-sm">
              <span class="text-stone-600">
                @if (filtered().length) {
                  Mostrando <b class="text-stone-900">{{ page() * size + 1 }}–{{ min((page() + 1) * size, filtered().length) }}</b> de <b class="text-stone-900">{{ filtered().length }}</b> cliente(s)
                  · deuda <b class="text-stone-900">{{ filteredTotal() | currency: 'PEN' : 'S/ ' }}</b>
                } @else { Sin resultados }
              </span>
              @if (totalPages() > 1) {
                <nav class="flex items-center gap-1" aria-label="Paginación">
                  <button class="pg" [disabled]="page() === 0" (click)="page.set(page() - 1)" appTooltip="Página anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
                  @for (n of pageNumbers(); track n) {
                    <button class="pg" [class.pg-on]="n === page()" (click)="page.set(n)">{{ n + 1 }}</button>
                  }
                  <button class="pg" [disabled]="page() >= totalPages() - 1" (click)="page.set(page() + 1)" appTooltip="Página siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
                </nav>
              }
            </div>
          }
        </div>
      </div>
    }

    <!-- ====================== Calendario ====================== -->
    @if (tab() === 'calendar') {
      <div animate.enter="anim-fade-in">
        <div class="card p-4">
          <div class="mb-4 flex flex-wrap items-center gap-2">
            <button class="pg" (click)="shiftMonth(-1)" appTooltip="Mes anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
            <h2 class="min-w-44 text-center text-lg font-bold first-letter:uppercase">{{ month() | date: 'MMMM yyyy' }}</h2>
            <button class="pg" (click)="shiftMonth(1)" appTooltip="Mes siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
            <button class="quick" (click)="goToday()">Hoy</button>
            <p class="ml-auto text-sm text-stone-500">
              {{ monthSummary().count }} cuota(s) este mes · <b class="text-stone-900">{{ monthSummary().total | currency: 'PEN' : 'S/ ' }}</b>
            </p>
          </div>
          <div class="grid grid-cols-7 gap-1 text-center text-[10.5px] font-semibold uppercase tracking-wider text-stone-400">
            @for (d of weekDays; track d) { <div class="py-1">{{ d }}</div> }
          </div>
          <div class="grid grid-cols-7 gap-1">
            @for (cell of cells(); track cell.iso) {
              <button type="button" class="flex min-h-16 flex-col items-stretch rounded border p-1 text-left transition sm:min-h-24 sm:p-1.5"
                      [class]="cellClass(cell)" [disabled]="!cell.items.length"
                      (click)="selectedDay.set(selectedDay() === cell.iso ? null : cell.iso)">
                <span class="text-xs font-bold">
                  @if (cell.iso === today()) { <span class="rounded-full bg-stone-900 px-1.5 text-white">{{ cell.day }}</span> } @else { {{ cell.day }} }
                </span>
                @if (cell.items.length) {
                  <span class="mt-auto hidden truncate text-[11px] leading-tight sm:block">{{ cell.items[0].customerName }}</span>
                  @if (cell.items.length > 1) { <span class="hidden text-[11px] opacity-70 sm:block">+{{ cell.items.length - 1 }} más</span> }
                  <span class="mt-auto truncate text-[11px] font-bold tabular-nums sm:mt-0 sm:text-xs">{{ cell.total | currency: 'PEN' : 'S/ ' : '1.0-0' }}</span>
                }
              </button>
            }
          </div>
          <div class="mt-3 flex flex-wrap gap-4 text-xs text-stone-500">
            <span class="flex items-center gap-1"><span class="h-3 w-3 rounded-sm bg-red-100 ring-1 ring-red-300"></span> Vencida</span>
            <span class="flex items-center gap-1"><span class="h-3 w-3 rounded-sm bg-amber-50 ring-1 ring-amber-300"></span> Vence en 7 días</span>
            <span class="flex items-center gap-1"><span class="h-3 w-3 rounded-sm bg-blue-50 ring-1 ring-blue-200"></span> Por vencer</span>
          </div>
        </div>

        @if (selectedDay(); as day) {
          <div class="card mt-4 divide-y divide-stone-100" animate.enter="anim-rise-in">
            <p class="px-4 py-3 font-semibold first-letter:uppercase">{{ day | date: "EEEE d 'de' MMMM" }} <span class="text-sm font-normal text-stone-500">· {{ selectedItems().length }} cuota(s)</span></p>
            @for (c of selectedItems(); track c.orderId + '-' + c.number) {
              <div class="flex flex-wrap items-center gap-3 px-4 py-3">
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-stone-900">{{ c.customerName }}</p>
                  <p class="text-xs text-stone-500">{{ quotaLabel(c) }} · {{ c.document }} · <span class="font-mono">{{ c.orderCode }}</span>
                    @if (c.daysOverdue) { <b class="text-red-700"> · {{ c.daysOverdue }} día(s) de atraso</b> }</p>
                </div>
                <p class="text-lg font-bold tabular-nums">{{ c.balance | currency: 'PEN' : 'S/ ' }}</p>
                <button class="btn-primary" (click)="openCustomerById(c.customerId, true)"><app-admin-icon name="cash" cls="h-4 w-4" /> Cobrar</button>
              </div>
            }
          </div>
        } @else if (schedule().length) {
          <p class="mt-4 text-center text-sm text-stone-500">Toca un día con cuotas para verlas y cobrarlas.</p>
        }
      </div>
    }

    <!-- ====================== Estado de cuenta (partida doble) ====================== -->
    @if (tab() === 'ledger') {
      <div animate.enter="anim-fade-in">
        <div class="card mb-4">
          <div class="flex flex-wrap items-end gap-3 p-3">
            <div class="w-72">
              <span class="label">Cliente</span>
              <app-autocomplete [items]="customers()" [label]="customerLabel" [sublabel]="customerSub" placeholder="Todos los clientes"
                                [ngModel]="ledgerCustomer()" (ngModelChange)="ledgerCustomer.set($event); loadLedger()" />
            </div>
            <div>
              <span class="label">Periodo</span>
              <div class="flex flex-wrap items-center gap-2">
                <input class="input w-40" type="date" aria-label="Desde" [ngModel]="ledgerFrom()" (ngModelChange)="ledgerFrom.set($event ?? ''); loadLedger()" />
                <span class="text-stone-400">–</span>
                <input class="input w-40" type="date" aria-label="Hasta" [ngModel]="ledgerTo()" (ngModelChange)="ledgerTo.set($event ?? ''); loadLedger()" [max]="today()" />
                @for (r of ranges; track r.label) {
                  <button type="button" class="quick" [class.quick-on]="ledgerFrom() === r.from() && ledgerTo() === r.to()" (click)="setLedgerRange(r.from(), r.to())">{{ r.label }}</button>
                }
              </div>
            </div>
            <button class="btn-ghost ml-auto" appTooltip="Descargar el estado de cuenta en CSV" (click)="exportLedger()" [disabled]="!ledger()">
              <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
            </button>
          </div>
        </div>

        @if (ledger(); as l) {
          <!-- Resumen: saldo anterior + deudas − cobros = saldo -->
          <div class="card mb-4 grid grid-cols-2 text-center sm:grid-cols-5 sm:divide-x sm:divide-stone-100">
            <div class="p-3"><p class="lbl">Saldo anterior</p><p class="mt-0.5 font-bold tabular-nums">{{ l.openingBalance | currency: 'PEN' : 'S/ ' }}</p></div>
            <div class="p-3"><p class="lbl">+ Deudas</p><p class="mt-0.5 font-bold tabular-nums text-stone-900">{{ l.totalDebts | currency: 'PEN' : 'S/ ' }}</p></div>
            <div class="p-3"><p class="lbl">− Cobros</p><p class="mt-0.5 font-bold tabular-nums text-emerald-700">{{ l.totalReceipts | currency: 'PEN' : 'S/ ' }}</p></div>
            <div class="p-3"><p class="lbl">= Saldo por cobrar</p><p class="mt-0.5 text-lg font-bold tabular-nums" [class.text-red-700]="l.closingBalance > 0">{{ l.closingBalance | currency: 'PEN' : 'S/ ' }}</p></div>
            <div class="col-span-2 flex flex-col items-center justify-center p-3 sm:col-span-1">
              @if (!checkable()) {
                <span class="tag tag-stone" appTooltip="Solo se compara con el saldo de hoy cuando el periodo llega hasta hoy">Periodo cerrado</span>
              } @else if (l.balanced) {
                <span class="tag tag-green" [appTooltip]="'Coincide con el saldo por cobrar del sistema: S/ ' + l.systemBalance.toFixed(2)"><app-admin-icon name="check-circle" cls="h-3.5 w-3.5" /> Cuadra</span>
              } @else {
                <span class="tag tag-red" [appTooltip]="'El sistema dice S/ ' + l.systemBalance.toFixed(2)"><app-admin-icon name="warning" cls="h-3.5 w-3.5" /> No cuadra</span>
              }
              <span class="mt-1 text-[11px] text-stone-500">
                @if (l.maxDaysLate) { <b class="text-red-700">{{ l.overdue | currency: 'PEN' : 'S/ ' }}</b> vencido · hasta {{ l.maxDaysLate }} d }
                @else { Sin cuotas vencidas }
              </span>
            </div>
          </div>

          <!-- Cuenta T: Debe (deudas) | Haber (cobros) -->
          <div class="grid gap-4 xl:grid-cols-2">
            <section class="card flex flex-col overflow-hidden">
              <header class="flex items-center justify-between border-b border-stone-200 bg-red-50/50 px-4 py-2.5">
                <p class="font-semibold text-stone-900"><span class="text-[10.5px] font-bold uppercase tracking-[0.14em] text-red-700">Debe</span> · Deudas (cuotas)</p>
                <span class="text-xs text-stone-500">{{ l.debts.length }} cuota(s) · {{ lateDebts(l) }} con atraso</span>
              </header>
              <div class="max-h-[32rem] flex-1 overflow-auto" (scroll)="pop.set(null)">
                <table class="table">
                  <thead><tr><th>Vence</th><th>Venta</th><th>Estado · pagado con</th><th class="text-right">Atraso</th><th class="text-right">Importe</th></tr></thead>
                  <tbody>
                    @if (l.openingBalance) {
                      <tr class="bg-stone-50"><td colspan="4" class="text-xs font-semibold text-stone-600">Saldo anterior al {{ ledgerFrom() | date: 'dd/MM/yyyy' }}</td>
                        <td class="text-right font-semibold tabular-nums">{{ l.openingBalance | currency: 'PEN' : 'S/ ' }}</td></tr>
                    }
                    @for (d of l.debts; track d.orderId + '-' + d.number) {
                      <tr>
                        <td class="whitespace-nowrap tabular-nums">{{ d.dueDate | date: 'dd/MM/yyyy' }}</td>
                        <td class="max-w-48 text-xs">
                          @if (!ledgerCustomer()) { <span class="block truncate font-medium text-stone-800" [appTooltip]="d.customerName">{{ d.customerName }}</span> }
                          <span class="whitespace-nowrap"><span class="font-mono font-semibold text-stone-800" [appTooltip]="d.document">{{ d.orderCode }}</span>
                            <span class="text-stone-500"> · {{ debtLabel(d) }}</span></span>
                        </td>
                        <td class="whitespace-nowrap text-xs">
                          <span class="tag" [class]="debtTag[d.status]">{{ debtStatus[d.status] }}</span>
                          @if (d.payments.length) {
                            <button type="button" class="pay-chip ml-1" [class.pay-chip-on]="pop()?.debt === d"
                                    (mouseenter)="showPays($event, d)" (mouseleave)="hidePays()" (click)="togglePays($event, d)"
                                    [attr.aria-label]="'Ver con qué se pagó ' + d.orderCode">
                              <app-admin-icon name="cash" cls="h-3 w-3" />
                              {{ d.payments[0].method }}{{ distinctMethods(d) > 1 ? ' +' + (distinctMethods(d) - 1) : '' }}
                            </button>
                          }
                        </td>
                        <td class="whitespace-nowrap text-right text-xs" [appTooltip]="d.paidOn ? 'Días entre el vencimiento y el cobro' : 'Días vencida hasta hoy'">
                          @if (d.daysLate > 0) { <span class="font-semibold text-red-700">{{ d.daysLate }} d</span> }
                          @else if (d.status === 'PAGADA') { <span class="text-emerald-700">a tiempo</span> }
                          @else { <span class="text-stone-400">{{ inLabel(d.dueDate) }}</span> }
                        </td>
                        <td class="whitespace-nowrap text-right font-semibold tabular-nums">{{ d.amount | currency: 'PEN' : 'S/ ' }}</td>
                      </tr>
                    } @empty {
                      @if (!l.openingBalance) { <tr><td colspan="5" class="py-8 text-center text-stone-400">Sin deudas en el periodo</td></tr> }
                    }
                  </tbody>
                </table>
              </div>
              @if (paidByMethod(l).length) {
                <div class="flex flex-wrap items-center gap-1.5 border-t border-stone-200 px-4 py-2.5 text-xs">
                  <span class="text-stone-500">Cuotas cobradas con:</span>
                  @for (m of paidByMethod(l); track m.method) {
                    <span class="pay-chip"><b>{{ m.method }}</b> {{ m.amount | currency: 'PEN' : 'S/ ' }} <span class="text-stone-400">· {{ m.count }}</span></span>
                  }
                </div>
              }
              <dl class="t-foot">
                <dt>Saldo anterior</dt><dd>{{ l.openingBalance | currency: 'PEN' : 'S/ ' }}</dd>
                <dt>Suma de deudas</dt><dd>{{ l.totalDebts | currency: 'PEN' : 'S/ ' }}</dd>
                <dt class="t-total">Total</dt><dd class="t-total">{{ l.openingBalance + l.totalDebts | currency: 'PEN' : 'S/ ' }}</dd>
              </dl>
            </section>

            <section class="card flex flex-col overflow-hidden">
              <header class="flex items-center justify-between border-b border-stone-200 bg-emerald-50/60 px-4 py-2.5">
                <p class="font-semibold text-stone-900"><span class="text-[10.5px] font-bold uppercase tracking-[0.14em] text-emerald-700">Haber</span> · Cobros recibidos</p>
                <span class="text-xs text-stone-500">{{ activePayments(l) }} cobro(s)
                  @if (avgPayLate(l); as avg) { · atraso promedio <b class="text-red-700">{{ avg }} d</b> }</span>
              </header>
              <div class="max-h-[32rem] flex-1 overflow-auto" (scroll)="pop.set(null)">
                <table class="table">
                  <thead><tr><th>Fecha</th><th>Cobro</th><th>Aplicado a</th><th class="text-right">Atraso</th><th class="text-right">Importe</th></tr></thead>
                  <tbody>
                    @for (p of l.receipts; track p.id) {
                      <tr [class.row-off]="!p.active">
                        <td class="whitespace-nowrap tabular-nums">{{ p.receiptDate | date: 'dd/MM/yyyy' }}</td>
                        <td class="text-xs">
                          <span class="font-mono font-semibold text-stone-800">{{ p.code }}</span>
                          <span class="block text-stone-500">{{ p.method }}{{ p.reference ? ' · Op. ' + p.reference : '' }}</span>
                          @if (!p.active) { <span class="tag tag-stone mt-0.5">Anulado</span> }
                          @else { <button type="button" class="mt-0.5 text-[11px] text-red-600 underline-offset-2 hover:underline" (click)="voidReceipt(p)">Anular</button> }
                        </td>
                        <td class="text-xs">
                          @if (!ledgerCustomer()) { <span class="block font-medium text-stone-800">{{ p.customerName }}</span> }
                          <span class="font-mono">{{ p.orderCode }}</span>{{ p.appliedTo ? ' · ' + p.appliedTo : '' }}
                        </td>
                        <td class="whitespace-nowrap text-right text-xs">
                          @if (p.active && p.daysLate > 0) { <span class="font-semibold text-red-700">{{ p.daysLate }} d</span> }
                          @else if (p.active) { <span class="text-emerald-700">a tiempo</span> }
                        </td>
                        <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class.line-through]="!p.active">{{ p.amount | currency: 'PEN' : 'S/ ' }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="5" class="py-8 text-center text-stone-400">Sin cobros en el periodo</td></tr>
                    }
                  </tbody>
                </table>
              </div>
              <dl class="t-foot">
                <dt>Suma de cobros</dt><dd>{{ l.totalReceipts | currency: 'PEN' : 'S/ ' }}</dd>
                <dt class="text-red-700">Saldo por cobrar</dt><dd class="text-red-700">{{ l.closingBalance | currency: 'PEN' : 'S/ ' }}</dd>
                <dt class="t-total">Total</dt><dd class="t-total">{{ l.totalReceipts + l.closingBalance | currency: 'PEN' : 'S/ ' }}</dd>
              </dl>
            </section>
          </div>
          <p class="mt-3 text-center text-xs text-stone-500">
            Cuenta 12 · Clientes: las deudas van al <b>Debe</b> y los cobros al <b>Haber</b>. El saldo por cobrar completa el Haber para que ambos lados sumen lo mismo.
          </p>
        } @else {
          <div class="card p-10 text-center"><span class="mx-auto block h-6 w-6 rounded-full border-2 border-stone-200 border-t-stone-600 anim-spin"></span></div>
        }
      </div>
    }

    <!-- ====================== Detalle del cliente (panel lateral) ====================== -->
    @if (selected(); as s) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="closeCustomer()"></div>
        <aside class="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" [attr.aria-label]="'Deuda de ' + s.customerName">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Cuenta por cobrar</p>
              <h2 class="text-lg font-bold text-stone-900">{{ s.customerName }}</h2>
              <p class="text-sm text-stone-600"><span class="font-mono">{{ s.documentNumber }}</span>{{ s.phone ? ' · ' + s.phone : '' }}</p>
            </div>
            <div class="flex gap-1">
              <button class="icon-btn" appTooltip="Estado de cuenta" (click)="openLedger(s.customerId)"><app-admin-icon name="list" cls="h-4 w-4" /></button>
              <a class="icon-btn" routerLink="/admin/orders" appTooltip="Ver ventas"><app-admin-icon name="cart" cls="h-4 w-4" /></a>
              <button class="icon-btn" appTooltip="Cerrar (Esc)" (click)="closeCustomer()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
            </div>
          </header>

          <div class="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm">
            <div class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded border border-stone-200 p-2.5"><p class="lbl">Deuda</p><p class="mt-0.5 text-base font-bold tabular-nums">{{ s.total | currency: 'PEN' : 'S/ ' }}</p></div>
              <div class="rounded border p-2.5" [class.border-red-200]="s.overdue > 0" [class.bg-red-50]="s.overdue > 0" [class.border-stone-200]="!s.overdue">
                <p class="lbl">Vencido</p><p class="mt-0.5 text-base font-bold tabular-nums" [class.text-red-700]="s.overdue > 0">{{ s.overdue | currency: 'PEN' : 'S/ ' }}</p></div>
              <div class="rounded border border-stone-200 p-2.5"><p class="lbl">Mayor atraso</p>
                <p class="mt-0.5 text-base font-bold" [class.text-red-700]="s.maxDaysLate > 0" [class.text-emerald-700]="!s.maxDaysLate">{{ s.maxDaysLate ? s.maxDaysLate + ' día(s)' : 'Al día' }}</p></div>
            </div>

            @if (s.overdue > 0) {
              <div class="grid grid-cols-4 gap-1 text-center text-[11px]">
                <div class="rounded bg-stone-50 p-1.5"><p class="text-stone-500">Por vencer</p><p class="font-semibold tabular-nums">{{ s.current | currency: 'PEN' : 'S/ ' }}</p></div>
                <div class="rounded bg-amber-50 p-1.5"><p class="text-amber-700">1–30 d</p><p class="font-semibold tabular-nums">{{ s.overdue1to30 | currency: 'PEN' : 'S/ ' }}</p></div>
                <div class="rounded bg-orange-50 p-1.5"><p class="text-orange-700">31–60 d</p><p class="font-semibold tabular-nums">{{ s.overdue31to60 | currency: 'PEN' : 'S/ ' }}</p></div>
                <div class="rounded bg-red-50 p-1.5"><p class="text-red-700">+60 d</p><p class="font-semibold tabular-nums">{{ s.overdueOver60 | currency: 'PEN' : 'S/ ' }}</p></div>
              </div>
            }

            <!-- Cuotas por cobrar -->
            <section>
              <p class="sec">Cuotas por cobrar · {{ pending().length }} cuota(s)</p>
              <div class="space-y-1">
                @for (c of pending(); track c.orderId + '-' + c.number; let i = $index) {
                  @let cover = coverage()[i];
                  <div class="flex items-center gap-3 rounded border px-2.5 py-2 transition-colors"
                       [class.border-emerald-300]="cover >= c.balance" [class.bg-emerald-50]="cover >= c.balance"
                       [class.border-sky-300]="cover > 0 && cover < c.balance" [class.bg-sky-50]="cover > 0 && cover < c.balance"
                       [class.border-stone-200]="!cover">
                    <div class="flex w-12 shrink-0 flex-col items-center rounded py-1" [class]="c.daysOverdue ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-700'">
                      <span class="text-base font-bold leading-none">{{ c.dueDate | date: 'dd' }}</span>
                      <span class="text-[10px] uppercase">{{ c.dueDate | date: 'MMM yy' }}</span>
                    </div>
                    <div class="min-w-0 flex-1">
                      <p class="text-stone-900"><span class="font-mono font-semibold">{{ c.orderCode }}</span> · {{ quotaLabel(c) }}</p>
                      <p class="text-xs text-stone-500">{{ c.document }}
                        @if (c.daysOverdue) { · <b class="text-red-700">{{ c.daysOverdue }} día(s) de atraso</b> }
                        @else { · {{ inLabel(c.dueDate) }} }
                      </p>
                    </div>
                    <div class="text-right">
                      <p class="font-bold tabular-nums">{{ c.balance | currency: 'PEN' : 'S/ ' }}</p>
                      @if (c.balance < c.amount) { <p class="text-[11px] text-stone-400">de {{ c.amount | currency: 'PEN' : 'S/ ' }}</p> }
                      @if (cover > 0) {
                        <p class="text-[11px] font-semibold" [class.text-emerald-700]="cover >= c.balance" [class.text-sky-700]="cover < c.balance">
                          {{ cover >= c.balance ? '✓ se cobra' : 'abona ' + (cover | currency: 'PEN' : 'S/ ') }}
                        </p>
                      }
                    </div>
                  </div>
                }
              </div>
            </section>

            <!-- Cobro con varias formas -->
            <form class="space-y-3 rounded border border-stone-300 bg-stone-50 p-4" [formGroup]="payForm" (ngSubmit)="pay(s)">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="cash" cls="h-4 w-4" /> Registrar cobro</p>
                <input class="input w-40" type="date" formControlName="paymentDate" [max]="today()" aria-label="Fecha de cobro" />
              </div>
              <div class="flex flex-wrap gap-1.5">
                @if (overdueOf() > 0) { <button type="button" class="quick" (click)="setTarget(overdueOf())">Lo vencido ({{ overdueOf() | currency: 'PEN' : 'S/ ' }})</button> }
                @if (pending().length) { <button type="button" class="quick" (click)="setTarget(pending()[0].balance)">Próxima cuota ({{ pending()[0].balance | currency: 'PEN' : 'S/ ' }})</button> }
                <button type="button" class="quick" (click)="setTarget(s.total)">Toda la deuda</button>
              </div>

              <div formArrayName="lines" class="space-y-2">
                @for (g of lines.controls; track g; let i = $index) {
                  <div class="grid grid-cols-[1fr_7rem_1fr_auto] items-start gap-2" [formGroupName]="i" animate.enter="anim-rise-in" animate.leave="anim-fade-out">
                    <select class="input" formControlName="paymentMethodId" aria-label="Forma de pago" (change)="g.controls['reference'].updateValueAndValidity()">
                      @for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
                    </select>
                    <input class="input text-right tabular-nums" [id]="'sp-amount-' + i" type="number" step="0.01" min="0.01" formControlName="amount" aria-label="Monto" />
                    <div>
                      <input class="input font-mono" formControlName="reference" [placeholder]="needsRef(g) ? 'N.° operación *' : 'N.° operación (no aplica)'"
                             [class.!border-red-500]="!!refError(g)" aria-label="N.° de operación" />
                      @if (g.controls['reference'].pending) { <p class="mt-1 text-xs text-stone-500">Verificando…</p> }
                      @if (refError(g); as e) { <p class="mt-1 text-xs text-red-600" animate.enter="anim-rise-in">{{ e }}</p> }
                    </div>
                    <button type="button" class="icon-btn hover:!bg-red-50 hover:!text-red-700" appTooltip="Quitar esta forma de pago" [disabled]="lines.length === 1" (click)="removeLine(i)">
                      <app-admin-icon name="trash" cls="h-4 w-4" />
                    </button>
                  </div>
                }
              </div>
              @if (lines.errors?.['duplicateOperation']; as dup) { <p class="text-xs text-red-600">El n.° de operación {{ dup }} está repetido.</p> }
              <button type="button" class="text-xs font-semibold text-stone-700 underline underline-offset-2 hover:text-stone-950" (click)="addLine()" [disabled]="lines.length >= 10">
                + Agregar otra forma de pago (Yape, Plin, efectivo…)
              </button>

              <div class="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3">
                <div class="text-xs text-stone-600">
                  Total a cobrar <b class="text-base tabular-nums text-stone-900">{{ payTotal() | currency: 'PEN' : 'S/ ' }}</b>
                  @if (payTotal() > s.total + 0.005) { <span class="block font-semibold text-red-600">Supera la deuda ({{ s.total | currency: 'PEN' : 'S/ ' }})</span> }
                  @else if (payTotal() > 0) { <span class="block">Quedará debiendo {{ s.total - payTotal() | currency: 'PEN' : 'S/ ' }}</span> }
                </div>
                <button class="btn-primary" [disabled]="payForm.invalid || payForm.pending || busy() || payTotal() <= 0 || payTotal() > s.total + 0.005">
                  @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                  @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
                  Registrar cobro
                </button>
              </div>
              <p class="text-[11px] text-stone-500">Se aplica primero a la cuota que vence antes. Si una forma de pago cubre cuotas de varias ventas, se registra en cada una con el mismo n.° de operación.</p>
            </form>

            @if (error()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}</p>
            }
          </div>
        </aside>
      </div>
    }

    <!-- Detalle de con qué se pagó una cuota (al pasar el mouse o tocar) -->
    @if (pop(); as p) {
      <div class="pay-pop" [style.top.px]="p.top" [style.left.px]="p.left" [class.pay-pop-up]="p.up" role="tooltip"
           (mouseenter)="keepPays()" (mouseleave)="hidePays()" (click)="$event.stopPropagation()" animate.enter="anim-fade-in" animate.leave="anim-fade-out">
        <div class="flex items-start justify-between gap-2 border-b border-stone-100 pb-2">
          <div>
            <p class="font-mono text-xs font-semibold text-stone-900">{{ p.debt.orderCode }} <span class="font-sans font-normal text-stone-500">· {{ debtLabel(p.debt) }}</span></p>
            <p class="text-[11px] text-stone-500">{{ p.debt.customerName }} · vence {{ p.debt.dueDate | date: 'dd/MM/yyyy' }}</p>
          </div>
          <span class="tag" [class]="debtTag[p.debt.status]">{{ debtStatus[p.debt.status] }}</span>
        </div>
        <ul class="divide-y divide-stone-100">
          @for (x of p.debt.payments; track $index) {
            <li class="flex items-center gap-2 py-1.5">
              <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><app-admin-icon name="cash" cls="h-3.5 w-3.5" /></span>
              <span class="min-w-0 flex-1">
                <span class="block text-xs font-semibold text-stone-900">{{ x.method }}</span>
                <span class="block truncate text-[11px] text-stone-500">{{ x.receiptCode }} · {{ x.receiptDate | date: 'dd/MM/yyyy' }}{{ x.reference ? ' · Op. ' + x.reference : '' }}</span>
              </span>
              <span class="text-xs font-semibold tabular-nums">{{ x.amount | currency: 'PEN' : 'S/ ' }}</span>
            </li>
          }
        </ul>
        <dl class="grid grid-cols-[1fr_auto] gap-x-3 border-t border-stone-200 pt-2 text-[11px]">
          <dt class="text-stone-500">Pagado</dt><dd class="text-right font-semibold tabular-nums text-emerald-700">{{ p.debt.paid | currency: 'PEN' : 'S/ ' }}</dd>
          @if (p.debt.balance > 0) { <dt class="text-stone-500">Falta</dt><dd class="text-right font-semibold tabular-nums text-red-700">{{ p.debt.balance | currency: 'PEN' : 'S/ ' }}</dd> }
          @else if (p.debt.paidOn) { <dt class="text-stone-500">Terminó de pagarse</dt><dd class="text-right tabular-nums">{{ p.debt.paidOn | date: 'dd/MM/yyyy' }}{{ p.debt.daysLate ? ' · ' + p.debt.daysLate + ' d tarde' : '' }}</dd> }
        </dl>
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
    .kpi { padding: 1rem 1.1rem; transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s; }
    .kpi:hover { border-color: #a8a29e; transform: translateY(-1px); }
    .kpi-on { border-color: #1c1917 !important; box-shadow: inset 0 0 0 1px #1c1917 !important; }
    .icon-btn {
      display: inline-flex; height: 2rem; width: 2rem; align-items: center; justify-content: center;
      border-radius: 4px; color: #57534e; transition: background 0.15s, color 0.15s;
    }
    .icon-btn:hover:not(:disabled) { background: #f5f5f4; color: #0c0a09; }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .tag {
      display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 999px; padding: 0.15rem 0.6rem;
      font-size: 11.5px; font-weight: 500; white-space: nowrap;
    }
    .tag-green { background: #ecfdf5; color: #047857; }
    .tag-stone { background: #f5f5f4; color: #57534e; }
    .tag-blue { background: #eff6ff; color: #1d4ed8; }
    .tag-amber { background: #fffbeb; color: #b45309; }
    .tag-red { background: #fef2f2; color: #b91c1c; }
    .row-off td { color: #a8a29e; }
    .row-sel td { background: #fafaf9; }
    .row-sel td:first-child { box-shadow: inset 3px 0 0 #1c1917; }
    .seg { display: inline-flex; width: 100%; border: 1px solid #d6d3d1; border-radius: 4px; overflow: hidden; background: #fff; }
    .seg button { flex: 1; padding: 0.45rem 0.8rem; font-size: 12.5px; color: #44403c; white-space: nowrap; transition: background 0.15s, color 0.15s; }
    .seg button + button { border-left: 1px solid #d6d3d1; }
    .seg button:hover:not(.seg-on) { background: #fafaf9; }
    .seg .seg-on { background: #1c1917; color: #fff; }
    .quick { border: 1px solid #d6d3d1; border-radius: 999px; padding: 0.25rem 0.65rem; font-size: 12px; color: #44403c; background: #fff; transition: all 0.15s; }
    .quick:hover { border-color: #78716c; }
    .quick-on { background: #1c1917; border-color: #1c1917; color: #fff; }
    .sec { margin-bottom: 0.5rem; font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.12em; color: #78716c; }
    .lbl { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: #78716c; }
    .pay-chip {
      display: inline-flex; align-items: center; gap: 0.25rem; border-radius: 999px; border: 1px solid #bbf7d0;
      background: #f0fdf4; padding: 0.1rem 0.5rem; font-size: 11px; color: #166534; white-space: nowrap; font-variant-numeric: tabular-nums;
      transition: background 0.15s, border-color 0.15s;
    }
    button.pay-chip { cursor: help; }
    button.pay-chip:hover, .pay-chip-on { background: #dcfce7; border-color: #4ade80; }
    .pay-pop {
      position: fixed; z-index: 80; width: 18rem; border: 1px solid #e7e5e4; border-radius: 6px; background: #fff;
      padding: 0.75rem; box-shadow: 0 12px 32px rgba(28, 25, 23, 0.18);
    }
    .pay-pop-up { transform: translateY(-100%); }
    .aging { display: flex; width: 5rem; height: 4px; border-radius: 2px; overflow: hidden; gap: 1px; }
    .t-foot { display: grid; grid-template-columns: 1fr auto; gap: 0.2rem 1rem; border-top: 1px solid #e7e5e4; background: #fafaf9; padding: 0.75rem 1rem; font-size: 13px; }
    .t-foot dd { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    .t-foot .t-total { border-top: 2px solid #1c1917; padding-top: 0.3rem; font-weight: 700; color: #0c0a09; }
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
export class ReceivablesPage implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);
  private destroyRef = inject(DestroyRef);

  /** ?customerId= abre el detalle de ese cliente. */
  readonly customerId = input<string>();

  protected readonly debtTag = DEBT_TAG;
  protected readonly debtStatus = DEBT_LABEL;
  protected readonly weekDays = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  protected readonly size = 10;
  protected readonly min = Math.min;
  protected readonly customerLabel = (s: Customer) => s.fullName;
  protected readonly customerSub = (s: Customer) => s.documentNumber;
  protected readonly ranges = [
    { label: 'Todo', from: () => '', to: () => '' },
    { label: 'Este mes', from: () => todayIso().slice(0, 8) + '01', to: () => todayIso() },
    { label: '30 días', from: () => inDays(-29), to: () => todayIso() },
    { label: 'Este año', from: () => todayIso().slice(0, 5) + '01-01', to: () => todayIso() },
  ];

  protected readonly today = signal(todayIso());
  protected readonly tab = signal<Tab>('customers');
  protected readonly data = signal<Receivables | null>(null);
  protected readonly schedule = signal<ScheduledReceivable[]>([]);
  protected readonly methods = signal<PaymentMethodConfig[]>([]);
  protected readonly customers = signal<Customer[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly toast = signal<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  private toastTimer?: ReturnType<typeof setTimeout>;

  // ---- lista por cliente
  protected readonly search = signal('');
  protected readonly state = signal<'all' | 'overdue' | 'current'>('all');
  protected readonly sort = signal<CustomerSort>('debt');
  protected readonly page = signal(0);

  protected readonly filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    const st = this.state();
    const rows = (this.data()?.customers ?? []).filter((s) =>
      (!q || s.customerName.toLowerCase().includes(q) || s.documentNumber.includes(q) || (s.phone ?? '').includes(q))
      && (st === 'all' || (st === 'overdue' ? s.overdue > 0 : s.overdue <= 0)));
    const by: Record<CustomerSort, (a: ReceivableCustomer, b: ReceivableCustomer) => number> = {
      debt: (a, b) => b.total - a.total,
      late: (a, b) => b.maxDaysLate - a.maxDaysLate || b.overdue - a.overdue,
      due: (a, b) => b.maxDaysLate - a.maxDaysLate || (a.nextDueDate ?? '9').localeCompare(b.nextDueDate ?? '9'),
      name: (a, b) => a.customerName.localeCompare(b.customerName),
    };
    return [...rows].sort(by[this.sort()]);
  });
  protected readonly filteredTotal = computed(() => this.filtered().reduce((t, s) => t + s.total, 0));
  protected readonly totalPages = computed(() => Math.ceil(this.filtered().length / this.size));
  protected readonly pageNumbers = computed(() => Array.from({ length: this.totalPages() }, (_, i) => i));
  protected readonly pageRows = computed(() => this.filtered().slice(this.page() * this.size, (this.page() + 1) * this.size));

  protected readonly kpis = computed(() => {
    const d = this.data();
    const list = d?.customers ?? [];
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const worst = [...list].sort((a, b) => b.maxDaysLate - a.maxDaysLate)[0];
    const late = list.filter((s) => s.overdue > 0).length;
    const toCustomers = (state: 'all' | 'overdue', sort: CustomerSort) => () => {
      this.tab.set('customers');
      this.state.set(this.state() === state ? 'all' : state);
      this.sort.set(sort);
      this.page.set(0);
    };
    return [
      { key: 'debt', label: 'Por cobrar', icon: 'cash', value: money.format(d?.totalDue ?? 0), color: 'text-stone-900',
        sub: `${list.length} cliente(s) · ${list.reduce((t, s) => t + s.pendingInstallments, 0)} cuota(s)`, tip: 'Ver todos los clientes',
        on: this.tab() === 'customers' && this.state() === 'all', apply: toCustomers('all', 'debt') },
      { key: 'overdue', label: 'Vencido', icon: 'warning', value: money.format(d?.totalOverdue ?? 0), color: 'text-red-700',
        sub: `${late} cliente(s) con atraso`, tip: 'Ver solo los clientes con cuotas vencidas',
        on: this.tab() === 'customers' && this.state() === 'overdue', apply: toCustomers('overdue', 'late') },
      { key: 'soon', label: 'Vence en 7 días', icon: 'calendar', value: money.format(d?.dueNext7Days ?? 0), color: 'text-blue-700',
        sub: 'Míralo en el calendario', tip: 'Abrir el calendario de cobros', on: this.tab() === 'calendar',
        apply: () => { this.tab.set('calendar'); this.goToday(); } },
      { key: 'late', label: 'Mayor atraso', icon: 'clock', value: worst?.maxDaysLate ? `${worst.maxDaysLate} días` : 'Al día',
        color: worst?.maxDaysLate ? 'text-red-700' : 'text-emerald-700', sub: worst?.maxDaysLate ? worst.customerName : 'Ninguna cuota vencida',
        tip: worst?.maxDaysLate ? 'Abrir la deuda de ' + worst.customerName : 'Todo al día', on: false,
        apply: () => { if (worst?.maxDaysLate) this.openCustomer(worst); } },
    ];
  });

  // ---- calendario
  protected readonly month = signal(firstOfMonth(new Date()));
  protected readonly selectedDay = signal<string | null>(null);
  private readonly byDay = computed(() => {
    const map = new Map<string, ScheduledReceivable[]>();
    for (const c of this.schedule()) map.set(c.dueDate, [...(map.get(c.dueDate) ?? []), c]);
    return map;
  });
  protected readonly cells = computed(() => {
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
  protected readonly monthSummary = computed(() => {
    const items = this.cells().filter((c) => c.inMonth).flatMap((c) => c.items);
    return { count: items.length, total: items.reduce((t, c) => t + c.balance, 0) };
  });
  protected readonly selectedItems = computed(() => this.byDay().get(this.selectedDay() ?? '') ?? []);

  // ---- estado de cuenta
  protected readonly ledger = signal<Ledger | null>(null);
  protected readonly ledgerCustomer = signal<number | null>(null);
  protected readonly ledgerFrom = signal('');
  protected readonly ledgerTo = signal('');
  protected readonly checkable = computed(() => !this.ledgerTo() || this.ledgerTo() >= this.today());
  private ledgerReq = 0;

  // ---- detalle y pago
  protected readonly selected = signal<ReceivableCustomer | null>(null);
  /** Cuotas con saldo del cliente, en el orden en que se pagan (vence antes → venta → n.° de cuota). */
  protected readonly pending = computed(() => {
    const id = this.selected()?.customerId;
    return this.schedule().filter((c) => c.customerId === id)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.orderId - b.orderId || a.number - b.number);
  });
  protected readonly overdueOf = computed(() => round2(this.pending().filter((c) => c.daysOverdue).reduce((t, c) => t + c.balance, 0)));
  protected readonly payTotal = signal(0);
  /** Cuánto del pago en curso cubre cada cuota pendiente. */
  protected readonly coverage = computed(() => {
    let left = this.payTotal();
    return this.pending().map((c) => {
      const take = round2(Math.max(0, Math.min(left, c.balance)));
      left = round2(left - take);
      return take;
    });
  });

  protected readonly payForm = this.fb.group({
    paymentDate: this.fb.nonNullable.control(todayIso(), Validators.required),
    lines: this.fb.array<FormGroup>([], distinctOperations),
  });
  protected get lines() {
    return this.payForm.controls.lines as FormArray<FormGroup>;
  }

  ngOnInit() {
    this.payForm.valueChanges.subscribe(() => {
      this.payTotal.set(round2(this.lines.controls.reduce((t, g) => t + (Number(g.value.amount) || 0), 0)));
    });
    this.api.paymentMethods(true).subscribe((m) => this.methods.set(m));
    this.api.customers({ size: 500 }).subscribe((p) => this.customers.set(p.content));
    this.reload(true);
    this.destroyRef.onDestroy(() => clearTimeout(this.toastTimer));
  }

  protected reload(first = false) {
    this.today.set(todayIso());
    this.loading.set(true);
    this.api.receivablesSchedule().subscribe((s) => this.schedule.set(s));
    this.api.receivables().subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
        const sel = this.selected();
        if (sel) this.selected.set(d.customers.find((s) => s.customerId === sel.customerId) ?? null);
        if (first && this.customerId()) this.openCustomerById(Number(this.customerId()));
        if (this.page() >= this.totalPages()) this.page.set(Math.max(0, this.totalPages() - 1));
      },
      error: (e) => {
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
    if (this.tab() === 'ledger') this.loadLedger();
  }

  // ---------------------------------------------------------------- lista

  protected setState(s: 'all' | 'overdue' | 'current') {
    this.state.set(s);
    this.page.set(0);
  }

  protected inLabel(iso: string) {
    const days = Math.round((Date.parse(iso) - Date.parse(this.today())) / 86_400_000);
    if (days < 0) return `venció hace ${-days} d`;
    return days === 0 ? 'vence hoy' : days === 1 ? 'vence mañana' : `en ${days} días`;
  }

  protected agingTip(s: ReceivableCustomer) {
    return `1–30 d: S/ ${s.overdue1to30.toFixed(2)} · 31–60 d: S/ ${s.overdue31to60.toFixed(2)} · +60 d: S/ ${s.overdueOver60.toFixed(2)}`;
  }

  protected quotaLabel(c: ScheduledReceivable) {
    return c.number < 1 ? 'Pago inicial' : c.of > 1 ? `Cuota ${c.number} de ${c.of}` : 'Pago único';
  }

  // ---------------------------------------------------------------- calendario

  protected cellClass(cell: CalendarCell): string {
    const faded = cell.inMonth ? '' : ' opacity-40';
    if (!cell.items.length) return 'border-stone-100 bg-white text-stone-400 cursor-default' + faded;
    const sel = this.selectedDay() === cell.iso ? ' ring-2 ring-stone-900' : '';
    const tone = cell.iso < this.today() ? 'border-red-300 bg-red-100 text-red-800 hover:bg-red-200'
      : cell.iso <= inDays(7) ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
      : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100';
    return tone + sel + faded;
  }

  protected shiftMonth(delta: number) {
    const m = this.month();
    this.month.set(new Date(m.getFullYear(), m.getMonth() + delta, 1));
    this.selectedDay.set(null);
  }

  protected goToday() {
    this.month.set(firstOfMonth(new Date()));
    this.selectedDay.set(this.byDay().has(this.today()) ? this.today() : null);
  }

  // ---------------------------------------------------------------- estado de cuenta

  protected openLedger(customerId: number | null) {
    this.selected.set(null);
    this.ledgerCustomer.set(customerId);
    this.tab.set('ledger');
    this.loadLedger();
  }

  protected setLedgerRange(from: string, to: string) {
    this.ledgerFrom.set(from);
    this.ledgerTo.set(to);
    this.loadLedger();
  }

  protected loadLedger() {
    if (this.ledgerFrom() && this.ledgerTo() && this.ledgerFrom() > this.ledgerTo()) {
      this.notify('warn', '«Desde» no puede ser posterior a «Hasta»');
      return;
    }
    const id = ++this.ledgerReq;
    this.api.receivablesLedger({ customerId: this.ledgerCustomer(), from: this.ledgerFrom(), to: this.ledgerTo() }).subscribe({
      next: (l) => { if (id === this.ledgerReq) this.ledger.set(l); },
      error: (e) => { if (id === this.ledgerReq) this.error.set(errorMessage(e)); },
    });
  }

  protected debtLabel(d: LedgerDebt) {
    return d.advance ? 'Pago inicial' : d.of > 1 ? `Cuota ${d.number} de ${d.of}` : 'Pago único';
  }

  // ---- detalle flotante de con qué se pagó una cuota
  protected readonly pop = signal<{ debt: LedgerDebt; top: number; left: number; up: boolean; pinned: boolean } | null>(null);
  private popTimer?: ReturnType<typeof setTimeout>;

  protected distinctMethods(d: LedgerDebt) {
    return new Set(d.payments.map((x) => x.method)).size;
  }

  private place(ev: Event, debt: LedgerDebt, pinned: boolean) {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const width = 288;
    const up = r.bottom + 260 > window.innerHeight && r.top > 260;
    this.pop.set({ debt, pinned, up, top: up ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) });
  }

  protected showPays(ev: Event, d: LedgerDebt) {
    clearTimeout(this.popTimer);
    if (this.pop()?.pinned) return;
    this.place(ev, d, false);
  }

  /** Se cierra con una pequeña pausa para poder pasar el mouse al detalle. */
  protected hidePays() {
    clearTimeout(this.popTimer);
    if (this.pop()?.pinned) return;
    this.popTimer = setTimeout(() => this.pop.set(null), 150);
  }

  protected keepPays() {
    clearTimeout(this.popTimer);
  }

  /** Tocar el chip lo fija (en celular no hay mouse); tocarlo otra vez o fuera lo cierra. */
  protected togglePays(ev: Event, d: LedgerDebt) {
    ev.stopPropagation();
    clearTimeout(this.popTimer);
    const p = this.pop();
    if (p?.debt === d && p.pinned) this.pop.set(null);
    else this.place(ev, d, true);
  }

  protected closePinned() {
    if (this.pop()?.pinned) this.pop.set(null);
  }

  /** Total aplicado a las cuotas del periodo por forma de pago (Yape, Plin, transferencia…). */
  protected paidByMethod(l: Ledger) {
    const map = new Map<string, { method: string; amount: number; count: number }>();
    for (const d of l.debts) {
      for (const x of d.payments ?? []) {
        const m = map.get(x.method) ?? { method: x.method, amount: 0, count: 0 };
        m.amount = round2(m.amount + x.amount);
        m.count++;
        map.set(x.method, m);
      }
    }
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  }

  protected activePayments(l: Ledger) {
    return l.receipts.filter((p) => p.active).length;
  }

  protected lateDebts(l: Ledger) {
    return l.debts.filter((d) => d.daysLate > 0).length;
  }

  /** Días de atraso promedio de los pagos, ponderado por el monto (0 = siempre a tiempo). */
  protected avgPayLate(l: Ledger): number {
    const act = l.receipts.filter((p) => p.active);
    const total = act.reduce((t, p) => t + p.amount, 0);
    return total ? Math.round(act.reduce((t, p) => t + p.daysLate * p.amount, 0) / total) : 0;
  }

  protected exportLedger() {
    const l = this.ledger();
    if (!l) return;
    const rows: (string | number)[][] = [];
    if (l.openingBalance) rows.push(['', 'Saldo anterior', '', '', '', '', l.openingBalance, 0, '']);
    for (const d of l.debts) {
      const how = (d.payments ?? []).map((x) => `${x.method} ${x.amount.toFixed(2)}${x.reference ? ' (Op. ' + x.reference + ')' : ''}`).join(' + ');
      rows.push([d.dueDate, 'Deuda', d.customerName, d.orderCode, this.debtLabel(d) + ' · ' + d.document, DEBT_LABEL[d.status], d.amount, 0, d.daysLate, how]);
    }
    for (const p of l.receipts) {
      rows.push([p.receiptDate, p.active ? 'Cobro' : 'Cobro anulado', p.customerName, p.orderCode,
        `${p.code} · ${p.method}${p.reference ? ' · Op. ' + p.reference : ''} · ${p.appliedTo}`, '', 0, p.active ? p.amount : 0, p.daysLate]);
    }
    rows.push(['', 'Totales', '', '', '', '', round2(l.openingBalance + l.totalDebts), l.totalReceipts, '']);
    rows.push(['', 'Saldo por cobrar', '', '', '', '', '', l.closingBalance, '']);
    const who = this.customers().find((s) => s.id === this.ledgerCustomer())?.documentNumber ?? 'todos';
    downloadCsv(`estado-cuenta_${who}_${this.ledgerFrom() || 'inicio'}_${this.ledgerTo() || todayIso()}.csv`,
      ['Fecha', 'Tipo', 'Cliente', 'Venta', 'Detalle', 'Estado', 'Debe (deudas)', 'Haber (cobros)', 'Días de atraso', 'Cobrado con'], rows);
  }

  // ---------------------------------------------------------------- detalle y pago

  protected openCustomer(s: ReceivableCustomer, focusPay = false) {
    this.error.set(null);
    this.selected.set(s);
    this.resetPay();
    if (focusPay) setTimeout(() => document.getElementById('sp-amount-0')?.focus(), 250);
  }

  protected openCustomerById(id: number, focusPay = false) {
    const s = this.data()?.customers.find((x) => x.customerId === id);
    if (s) this.openCustomer(s, focusPay);
    else this.notify('ok', 'Ese cliente no tiene deudas pendientes');
  }

  protected closeCustomer() {
    this.selected.set(null);
    this.error.set(null);
  }

  protected onEscape() {
    if (this.pop()) this.pop.set(null);
    else if (this.selected()) this.closeCustomer();
  }

  private lineGroup(methodId: number | null, amount: number) {
    return this.fb.group({
      paymentMethodId: this.fb.control<number | null>(methodId, Validators.required),
      amount: this.fb.control<number | null>(amount > 0 ? amount : null, [Validators.required, Validators.min(0.01)]),
      reference: this.fb.nonNullable.control('', {
        validators: [operationRequired(() => this.methods())],
        asyncValidators: [operationAvailable(this.api, () => this.methods())],
      }),
    });
  }

  /** Primera forma de pago que no es efectivo (el efectivo pide la caja abierta). */
  private defaultMethod(exclude: number[] = []) {
    const m = this.methods().filter((x) => !exclude.includes(x.id));
    return (m.find((x) => x.kind !== 'EFECTIVO') ?? m[0] ?? this.methods()[0])?.id ?? null;
  }

  /** Propone cobrar lo vencido o, si no hay, la próxima cuota. */
  private resetPay() {
    this.lines.clear();
    const first = this.pending()[0];
    this.lines.push(this.lineGroup(this.defaultMethod(), this.overdueOf() || first?.balance || 0));
    this.payForm.controls.paymentDate.setValue(todayIso());
  }

  protected addLine() {
    const s = this.selected();
    const used = this.lines.controls.map((g) => Number(g.value.paymentMethodId));
    const left = s ? Math.max(0, round2(s.total - this.payTotal())) : 0;
    this.lines.push(this.lineGroup(this.defaultMethod(used), left));
    setTimeout(() => document.getElementById('sp-amount-' + (this.lines.length - 1))?.focus(), 50);
  }

  protected removeLine(i: number) {
    if (this.lines.length > 1) this.lines.removeAt(i);
  }

  /** Ajusta el monto de la última forma de pago para que el total sea el indicado. */
  protected setTarget(total: number) {
    const last = this.lines.at(this.lines.length - 1);
    const others = this.lines.controls.slice(0, -1).reduce((t, g) => t + (Number(g.value.amount) || 0), 0);
    last.controls['amount'].setValue(Math.max(0.01, round2(total - others)));
  }

  protected needsRef(g: FormGroup) {
    return !!this.methods().find((m) => m.id === Number(g.value.paymentMethodId))?.requiresReference;
  }

  protected refError(g: FormGroup) {
    return operationError(g.controls['reference']);
  }

  protected pay(s: ReceivableCustomer) {
    if (this.payForm.invalid || this.payForm.pending) return;
    this.error.set(null);
    this.busy.set(true);
    const v = this.payForm.getRawValue();
    const lines = this.lines.controls.map((g) => ({
      paymentMethodId: Number(g.value.paymentMethodId),
      amount: round2(Number(g.value.amount)),
      reference: String(g.value.reference ?? '').trim() || undefined,
    }));
    this.api.collectFromCustomer(s.customerId, { receiptDate: v.paymentDate, payments: lines }).subscribe({
      next: (r) => {
        this.busy.set(false);
        const how = lines.map((l) => this.methods().find((m) => m.id === l.paymentMethodId)?.name).join(' + ');
        this.notify('ok', `Cobro de S/ ${r.collected.toFixed(2)} a ${r.customerName} (${how})` + (r.balance > 0 ? ` · aún debe S/ ${r.balance.toFixed(2)}` : ' · ¡deuda saldada!'));
        if (r.balance <= 0) this.selected.set(null);
        else this.lines.clear();
        this.reload();
        if (r.balance > 0) setTimeout(() => this.resetPay(), 400);
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  /** Anula un cobro: devuelve el dinero en caja (si fue en efectivo) y extorna el asiento. */
  protected voidReceipt(p: CustomerLedgerReceipt) {
    if (!confirm(`¿Anular el cobro ${p.code} por S/ ${p.amount.toFixed(2)}? Se registrará la devolución en caja y el extorno contable.`)) return;
    this.api.voidReceipt(p.id).subscribe({
      next: () => {
        this.notify('ok', `Cobro ${p.code} anulado`);
        this.reload();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  private notify(kind: 'ok' | 'warn', text: string) {
    clearTimeout(this.toastTimer);
    this.toast.set({ kind, text });
    this.toastTimer = setTimeout(() => this.toast.set(null), 3600);
  }
}

function firstOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
