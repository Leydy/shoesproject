import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, OnInit, output, signal, untracked } from '@angular/core';
import { AbstractControl, FormArray, FormBuilder, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { filter, forkJoin, take } from 'rxjs';
import { distinctLots, LOT_CODE_PATTERN, lotCode, lotCodeAvailable, lotCodeError, lotNumber, lotsMatchQuantity } from '../../../core/validators/lots';
import { ApiService, errorMessage } from '../../../core/api.service';
import { localIso, todayIso } from '../../../core/dates';
import { buildPlan, calendarMonths, Every, PlanRow, WEEK } from '../../../core/installments';
import { lookupableDocument } from '../../../core/validators/peru-documents';
import { Bale, DOCUMENT_TYPES, PaymentCondition, PaymentMethodConfig, Purchase, Supplier, TaxAffectation } from '../../../core/models';
import { distinctOperations, operationAvailable, operationError, operationRequired } from '../../../core/validators/payments';
import { Autocomplete } from '../../../shared/ui/autocomplete';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';
import { SupplierForm } from './supplier-form';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Registro de una compra: proveedor y fardos con autocompletado, IGV por afectación, pagos mixtos o cuotas. */
@Component({
  selector: 'app-purchase-form',
  imports: [ReactiveFormsModule, CurrencyPipe, DatePipe, NgTemplateOutlet, RouterLink, AdminIcon, Tooltip, Autocomplete, SupplierForm],
  template: `
    <form class="card mb-6 overflow-visible" [formGroup]="form" (ngSubmit)="save()" novalidate animate.enter="anim-rise-in">
      <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
        <div>
          <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Nueva compra</p>
          <h2 class="text-lg font-bold text-stone-900">Registrar compra a proveedor</h2>
        </div>
        <button type="button" class="icon-btn" appTooltip="Cerrar sin guardar" (click)="cancelled.emit()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
      </header>

      <div class="space-y-8 px-5 py-6">
        <!-- 1. Proveedor y comprobante -->
        <section>
          <h3 class="step"><span>1</span> Proveedor y comprobante</h3>
          <div class="grid gap-4 md:grid-cols-12">
            <div class="md:col-span-6">
              <label class="label" for="pf-supplier">Proveedor <span class="text-red-600">*</span></label>
              <app-autocomplete #supplierAc inputId="pf-supplier" formControlName="supplierId" [items]="suppliers()"
                                [label]="supplierLabel" [sublabel]="supplierSub" [disabledReason]="supplierOff"
                                placeholder="Razón social o RUC/DNI (si no está, se busca en SUNAT)" createText="Registrar nuevo proveedor"
                                [searching]="sunatSearching()" (typed)="onSupplierTyped($event)"
                                [invalid]="bad(f.supplierId)" (picked)="onSupplier($event)" (create)="newSupplier($event)" />
              @if (bad(f.supplierId)) { <p class="msg" animate.enter="anim-rise-in" animate.leave="anim-fade-out">Elige el proveedor (o regístralo con el botón +).</p> }
              @else if (supplier(); as s) {
                <p class="hint" animate.enter="anim-fade-in">{{ s.documentNumber.length === 11 ? 'RUC' : 'DNI' }} {{ s.documentNumber }} ·
                  {{ s.creditDays ? 'Crédito habitual ' + s.creditDays + ' días' : 'Suele cobrar al contado' }}
                  @if (s.balanceDue > 0) { · <b class="text-red-700">le debes {{ s.balanceDue | currency: 'PEN' : 'S/ ' }}</b> }</p>
              }
              @if (supplierNotice(); as n) {
                <p class="mt-1 flex items-start gap-1.5 text-xs" [class.text-emerald-700]="n.kind === 'ok'" [class.text-amber-700]="n.kind === 'warn'"
                   animate.enter="anim-rise-in" animate.leave="anim-fade-out">
                  <app-admin-icon [name]="n.kind === 'ok' ? 'check-circle' : 'warning'" cls="mt-px h-3.5 w-3.5 shrink-0" /> {{ n.text }}
                </p>
              }
            </div>
            <div class="md:col-span-2">
              <label class="label" for="pf-doctype">Comprobante <span class="text-red-600">*</span></label>
              <select id="pf-doctype" class="input" formControlName="documentType">
                @for (d of documentTypes; track d) { <option [value]="d">{{ d.replace('_', ' ') }}</option> }
              </select>
            </div>
            <div class="md:col-span-2">
              <label class="label" for="pf-docnum">Serie-número @if (isInvoice()) { <span class="text-red-600">*</span> }</label>
              <input id="pf-docnum" class="input font-mono uppercase" formControlName="documentNumber" placeholder="F001-000123"
                     maxlength="20" [class.is-invalid]="bad(f.documentNumber)" />
              @if (bad(f.documentNumber)) { <p class="msg" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ f.documentNumber.errors?.['required'] ? 'La factura necesita su serie y número.' : 'Formato: SERIE-NÚMERO (ej. F001-123).' }}</p> }
            </div>
            <div class="md:col-span-2">
              <label class="label" for="pf-date">Emisión <span class="text-red-600">*</span></label>
              <input id="pf-date" class="input" type="date" formControlName="issueDate" [max]="today" [class.is-invalid]="bad(f.issueDate)" />
              @if (bad(f.issueDate)) { <p class="msg" animate.enter="anim-rise-in">Fecha no válida (no puede ser futura).</p> }
            </div>
          </div>
          @if (!isInvoice()) {
            <p class="mt-2 flex items-center gap-1.5 text-xs text-stone-500" animate.enter="anim-fade-in"><app-admin-icon name="warning" cls="h-3.5 w-3.5 text-amber-600" /> Solo la factura da crédito fiscal: con {{ f.documentType.value.replace('_', ' ').toLowerCase() }} no se suma IGV.</p>
          }
        </section>

        <!-- 2. Detalle -->
        <section>
          <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 class="step !mb-0"><span>2</span> Detalle de fardos</h3>
            <div class="scan">
              <app-admin-icon name="barcode" cls="h-4 w-4 shrink-0 text-stone-500" />
              <input #scanBox class="min-w-0 flex-1 bg-transparent font-mono text-sm outline-none" placeholder="Escanea el código de barras y Enter"
                     (keydown.enter)="$event.preventDefault(); scan(scanBox)" aria-label="Escanear código de barras" />
              @if (scanning()) { <span class="h-3.5 w-3.5 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
            </div>
          </div>
          @if (scanMsg(); as m) {
            <p class="-mt-1 mb-2 text-xs" [class.text-emerald-700]="m.ok" [class.text-red-600]="!m.ok" animate.enter="anim-rise-in">{{ m.text }}</p>
          }
          <div class="rounded border border-stone-200">
            <div class="hidden grid-cols-[minmax(0,1fr)_6rem_8rem_13rem_6.5rem_7rem_2.5rem] gap-3 border-b border-stone-200 bg-stone-50 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500 lg:grid">
              <span>Fardo</span><span>Cantidad</span><span>Costo unit. sin IGV</span>
              <span class="flex items-center gap-1">Afectación IGV <span class="cursor-help normal-case" appTooltip="Tipo de afectación SUNAT (Catálogo 07). Se toma del fardo; puedes cambiarla para esta compra.">ⓘ</span></span>
              <span class="text-right">IGV</span><span class="text-right">Subtotal</span><span></span>
            </div>
            <div formArrayName="items">
              @for (row of items.controls; track row; let i = $index) {
                <div [formGroupName]="i" class="border-b border-stone-100 px-3 py-3 last:border-b-0" animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                  <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_6rem_8rem_13rem_6.5rem_7rem_2.5rem] lg:items-start">
                    <div>
                      <span class="label lg:hidden">Fardo</span>
                      <app-autocomplete formControlName="baleId" [items]="bales()" [label]="baleLabel" [sublabel]="baleSub"
                                        [disabledReason]="baleOff" placeholder="Código, nombre, categoría…"
                                        [invalid]="bad(row.get('baleId')!)" (picked)="onBale(i, $event)" />
                      @if (bad(row.get('baleId')!)) { <p class="msg" animate.enter="anim-rise-in">Elige un fardo.</p> }
                    </div>
                    <div>
                      <span class="label lg:hidden">Cantidad</span>
                      <input class="input text-right" type="number" min="1" step="1" formControlName="quantity" [class.is-invalid]="bad(row.get('quantity')!)" />
                      @if (bad(row.get('quantity')!)) { <p class="msg" animate.enter="anim-rise-in">Mínimo 1, entero.</p> }
                    </div>
                    <div>
                      <span class="label lg:hidden">Costo unit. sin IGV</span>
                      <div class="relative">
                        <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                        <input class="input pl-7 text-right" type="number" min="0.01" step="0.01" formControlName="unitCost" placeholder="0.00" [class.is-invalid]="bad(row.get('unitCost')!)" />
                      </div>
                      @if (bad(row.get('unitCost')!)) { <p class="msg" animate.enter="anim-rise-in">Mayor a 0.</p> }
                    </div>
                    <div>
                      <span class="label lg:hidden">Afectación IGV</span>
                      <select class="input text-sm" formControlName="taxAffectationCode">
                        @for (a of affectations(); track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.description }}</option> }
                      </select>
                      @if (affectationHint(row); as h) {
                        <p class="mt-0.5 text-[11px]" [class.text-stone-400]="h === 'Del fardo'" [class.text-amber-700]="h !== 'Del fardo'">{{ h }}</p>
                      }
                    </div>
                    <div class="text-right tabular-nums lg:pt-2.5">
                      <span class="label lg:hidden">IGV</span>
                      <span [class.text-stone-400]="!lines()[i]?.igv">{{ lines()[i]?.igv ?? 0 | currency: 'PEN' : 'S/ ' }}</span>
                    </div>
                    <div class="text-right font-semibold tabular-nums lg:pt-2.5">
                      <span class="label lg:hidden">Subtotal</span>
                      {{ lines()[i]?.base ?? 0 | currency: 'PEN' : 'S/ ' }}
                    </div>
                    <div class="flex justify-end lg:pt-1">
                      <button type="button" class="icon-btn hover:!text-red-700" [disabled]="items.length === 1" (click)="removeItem(i)"
                              [appTooltip]="items.length === 1 ? 'La compra necesita al menos un fardo' : 'Quitar este fardo'">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <!-- Lotes de la línea -->
                  <div formArrayName="lots" class="lots mt-3">
                    <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span class="flex items-center gap-1.5 font-semibold text-violet-800">
                        <app-admin-icon name="layers" cls="h-3.5 w-3.5" /> Lotes
                        <span class="cursor-help font-normal text-stone-500" appTooltip="Cada lote se identifica en el almacén (etiqueta del fardo). Al vender sale primero el que vence antes o, si no tiene vencimiento, el más antiguo.">ⓘ</span>
                      </span>
                      <span class="tabular-nums" [class.text-red-700]="row.errors?.['lotsSum']" [class.text-stone-500]="!row.errors?.['lotsSum']">
                        {{ lotSum(i) }} de {{ row.get('quantity')!.value || 0 }} unid. asignadas
                      </span>
                    </div>
                    @for (lot of lotsOf(i).controls; track lot; let j = $index) {
                      <div [formGroupName]="j" class="grid grid-cols-[1.75rem_minmax(0,13rem)_5.5rem_minmax(0,10.5rem)_auto] items-start gap-2 py-0.5" animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                        <span class="mt-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-violet-100 text-[11px] font-bold text-violet-800">{{ j + 1 }}</span>
                        <div>
                          <div class="relative">
                            <input class="input !py-1.5 pr-7 font-mono text-sm uppercase" formControlName="code" maxlength="40" placeholder="L-000001"
                                   aria-label="Código de lote" [class.is-invalid]="!!lotErr(lot.get('code')!)" />
                            <span class="absolute right-2 top-1/2 -translate-y-1/2">
                              @if (lot.get('code')!.pending) { <span class="block h-3.5 w-3.5 rounded-full border-2 border-stone-300 border-t-violet-600 anim-spin"></span> }
                            </span>
                          </div>
                          @if (lotErr(lot.get('code')!); as e) { <p class="msg" animate.enter="anim-rise-in">{{ e }}</p> }
                        </div>
                        <div>
                          <input class="input !py-1.5 text-right text-sm" type="number" min="1" step="1" formControlName="quantity" aria-label="Unidades del lote"
                                 [class.is-invalid]="bad(lot.get('quantity')!)" />
                        </div>
                        <div>
                          <input class="input !py-1.5 text-sm" type="date" formControlName="expiresAt" [min]="f.issueDate.value" aria-label="Vencimiento (opcional)"
                                 [class.is-invalid]="bad(lot.get('expiresAt')!)" [appTooltip]="'Vence (opcional)'" />
                          @if (bad(lot.get('expiresAt')!)) { <p class="msg">Antes de la compra.</p> }
                        </div>
                        <button type="button" class="icon-btn !h-8 !w-8 hover:!text-red-700" (click)="removeLot(i, j)" [disabled]="lotsOf(i).length === 1"
                                [appTooltip]="lotsOf(i).length === 1 ? 'Cada línea entra al menos en un lote' : 'Quitar lote'">
                          <app-admin-icon name="x" cls="h-4 w-4" />
                        </button>
                      </div>
                    }
                    <div class="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <button type="button" class="text-xs font-medium text-violet-700 hover:underline disabled:opacity-40" (click)="addLot(i)"
                              [disabled]="lotsOf(i).length >= 50 || (Number(row.get('quantity')!.value) || 0) <= lotsOf(i).length">+ Agregar lote</button>
                      @if (row.errors?.['lotsSum']; as e) {
                        <span class="text-xs text-red-700" animate.enter="anim-rise-in">
                          Los lotes suman {{ e.sum }} y la línea tiene {{ e.qty }}.
                          <button type="button" class="font-semibold underline" (click)="fitLots(i)">Ajustar el último</button>
                        </span>
                      }
                      @if (lotsOf(i).errors?.['duplicateLot']; as d) { <span class="text-xs text-red-700">El lote {{ d }} está repetido.</span> }
                      @if (row.get('baleId')!.value && !hasLots(row.get('baleId')!.value)) {
                        <span class="text-[11px] text-stone-500">Este fardo pasará a controlarse por lotes (su stock actual queda en «SIN-LOTE»).</span>
                      }
                    </div>
                  </div>
                </div>
              }
            </div>
          </div>

          <div class="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div>
              <button type="button" class="btn-ghost" (click)="addItem()"><app-admin-icon name="plus" cls="h-4 w-4" /> Agregar fardo</button>
              @if (unopenedCount()) {
                <p class="mt-2 text-xs text-amber-800">{{ unopenedCount() }} fardo(s) sin saldo inicial no se pueden comprar hasta abrir su kardex en
                  <a routerLink="/admin/kardex" class="underline">Kardex valorizado</a>.</p>
              }
            </div>
            <dl class="totals">
              @if (sums().taxed) { <dt>Op. gravadas</dt><dd>{{ sums().taxed | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().exempt) { <dt>Op. exoneradas</dt><dd>{{ sums().exempt | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().unaffected) { <dt>Op. inafectas</dt><dd>{{ sums().unaffected | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().export) { <dt>Op. exportación</dt><dd>{{ sums().export | currency: 'PEN' : 'S/ ' }}</dd> }
              <dt>IGV</dt><dd>{{ sums().igv | currency: 'PEN' : 'S/ ' }}</dd>
              <dt class="total">Total a pagar</dt><dd class="total">{{ total() | currency: 'PEN' : 'S/ ' }}</dd>
            </dl>
          </div>
        </section>

        <!-- 3. Pago -->
        <section>
          <h3 class="step"><span>3</span> ¿Cómo le vas a pagar al proveedor?</h3>
          <div class="seg mb-5 max-w-md">
            <button type="button" [class.seg-on]="condition() === 'CONTADO'" (click)="setCondition('CONTADO')"><app-admin-icon name="cash" cls="h-4 w-4" /> Al contado</button>
            <button type="button" [class.seg-on]="condition() === 'CREDITO'" (click)="setCondition('CREDITO')"><app-admin-icon name="calendar" cls="h-4 w-4" /> Al crédito</button>
          </div>

          @if (condition() === 'CONTADO') {
            <div animate.enter="anim-fade-in">
              <p class="mb-3 text-sm text-stone-600">Puedes combinar varias formas de pago (ej. Plin S/ 20 + Efectivo S/ 20 + Yape S/ 60).</p>
              <ng-container *ngTemplateOutlet="payList" />
            </div>
          } @else {
            <div class="space-y-5" animate.enter="anim-fade-in">
              <!-- Adelanto opcional -->
              <div class="rounded border border-stone-200 bg-stone-50/60 p-4">
                <label class="flex cursor-pointer items-center justify-between gap-4">
                  <span>
                    <span class="block text-sm font-semibold text-stone-900">Pago inicial (adelanto)</span>
                    <span class="block text-xs text-stone-500">Opcional. Lo que le pagas hoy al proveedor; el resto queda como deuda.</span>
                  </span>
                  <input type="checkbox" class="peer sr-only" formControlName="hasAdvance" (change)="onAdvanceToggle()" />
                  <span class="switch" aria-hidden="true"></span>
                </label>
                @if (hasAdvance()) {
                  <div class="mt-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
                    <ng-container *ngTemplateOutlet="payList" />
                  </div>
                }
              </div>

              <!-- Saldo -->
              <div>
                <p class="mb-2 text-sm text-stone-700">Saldo a crédito: <b class="text-stone-900">{{ balance() | currency: 'PEN' : 'S/ ' }}</b></p>
                <div class="seg mb-4 max-w-md">
                  <button type="button" [class.seg-on]="!split()" (click)="setSplit(false)"><app-admin-icon name="clock" cls="h-4 w-4" /> En una sola fecha</button>
                  <button type="button" [class.seg-on]="split()" (click)="setSplit(true)"><app-admin-icon name="layers" cls="h-4 w-4" /> En cuotas</button>
                </div>

                @if (!split()) {
                  <div class="flex flex-wrap items-end gap-4" animate.enter="anim-fade-in">
                    <div class="w-56">
                      <label class="label" for="pf-due">Vence el</label>
                      <input id="pf-due" class="input" type="date" formControlName="firstDueDate" [min]="f.issueDate.value" [class.is-invalid]="bad(f.firstDueDate) || (total() > 0 && !planOk())" />
                    </div>
                    <p class="pb-2 text-sm text-stone-500">
                      @if (dueDays() !== null) { {{ dueDays() === 0 ? 'Hoy' : 'En ' + dueDays() + ' días' }} · {{ f.firstDueDate.value | date: 'EEEE d MMM' }} }
                      @if (supplier()?.creditDays) { · el proveedor da {{ supplier()!.creditDays }} días de crédito }
                    </p>
                  </div>
                  @if (total() > 0 && !planOk() && f.firstDueDate.value) { <p class="msg">La fecha no puede ser antes de la emisión.</p> }
                } @else {
              <div animate.enter="anim-fade-in">
              <div class="grid gap-4 sm:grid-cols-4">
                <div>
                  <label class="label" for="pf-count">Número de cuotas</label>
                  <div class="flex items-center gap-1.5">
                    <button type="button" class="btn-ghost !px-3" (click)="stepCount(-1)" [disabled]="count() <= 1">−</button>
                    <input id="pf-count" class="input text-center font-bold" type="number" min="1" max="36" formControlName="installmentCount" [class.is-invalid]="bad(f.installmentCount)" />
                    <button type="button" class="btn-ghost !px-3" (click)="stepCount(1)" [disabled]="count() >= 36">+</button>
                  </div>
                  @if (bad(f.installmentCount)) { <p class="msg">Entre 1 y 36 cuotas.</p> }
                </div>
                <div>
                  <label class="label" for="pf-first">{{ count() > 1 ? 'Primera cuota vence' : 'Vence el' }}</label>
                  <input id="pf-first" class="input" type="date" formControlName="firstDueDate" [min]="f.issueDate.value" [class.is-invalid]="bad(f.firstDueDate)" />
                  @if (bad(f.firstDueDate)) { <p class="msg">No puede ser antes de la emisión.</p> }
                </div>
                @if (count() > 1) {
                  <div animate.enter="anim-fade-in">
                    <label class="label" for="pf-every">Frecuencia</label>
                    <select id="pf-every" class="input" formControlName="every">
                      <option value="MES">Mensual</option><option value="QUINCENA">Cada 15 días</option>
                      <option value="SEMANA">Semanal</option><option value="DIAS">Cada N días…</option>
                    </select>
                  </div>
                  @if (f.every.value === 'DIAS') {
                    <div animate.enter="anim-fade-in">
                      <label class="label" for="pf-days">Cada cuántos días</label>
                      <input id="pf-days" class="input" type="number" min="1" max="365" formControlName="everyDays" />
                    </div>
                  }
                }
              </div>

              @if (plan().length) {
                <div class="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                  <div>
                    <p class="label">Cuotas (puedes editar fechas y montos)</p>
                    <div class="space-y-1.5">
                      @for (c of plan(); track $index; let i = $index) {
                        <div class="flex items-center gap-2 rounded border border-stone-200 bg-white px-2 py-1.5" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 30">
                          <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-stone-900 text-xs font-bold text-white">{{ i + 1 }}</span>
                          <input class="input !py-1 text-sm" type="date" [value]="c.dueDate" [min]="f.issueDate.value" (change)="editPlan(i, 'dueDate', $any($event.target).value)" />
                          <span class="text-xs text-stone-500">{{ c.dueDate | date: 'EEE' }}</span>
                          <div class="relative w-32 shrink-0">
                            <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                            <input class="input !py-1 pl-6 text-right text-sm" type="number" step="0.01" min="0.01" [value]="c.amount" (change)="editPlan(i, 'amount', $any($event.target).value)" />
                          </div>
                        </div>
                      }
                    </div>
                    <p class="mt-2 text-sm" [class.text-red-700]="!planOk()" [class.text-emerald-700]="planOk()">
                      @if (planOk()) { ✓ Las cuotas suman {{ planSum() | currency: 'PEN' : 'S/ ' }}. }
                      @else if (planOrderBad()) { Ordena las fechas de la más próxima a la más lejana. }
                      @else { Las cuotas suman {{ planSum() | currency: 'PEN' : 'S/ ' }} y el saldo es {{ balance() | currency: 'PEN' : 'S/ ' }}. }
                    </p>
                  </div>

                  <!-- Calendario de pagos -->
                  <div>
                    <p class="label flex items-center justify-between">Calendario de pagos
                      <a routerLink="/admin/payables" class="normal-case tracking-normal text-blue-700 hover:underline">Ver todas las cuotas →</a></p>
                    <div class="flex gap-3 overflow-x-auto pb-1">
                      @for (m of months(); track m.key) {
                        <div class="w-56 shrink-0 rounded border border-stone-200 bg-white p-2" animate.enter="anim-scale-in">
                          <p class="mb-1 text-center text-xs font-semibold first-letter:uppercase">{{ m.date | date: 'MMMM yyyy' }}</p>
                          <div class="grid grid-cols-7 gap-0.5 text-center text-[10px] text-stone-400">
                            @for (w of week; track $index) { <span>{{ w }}</span> }
                          </div>
                          <div class="grid grid-cols-7 gap-0.5 text-center text-[11px]">
                            @for (d of m.cells; track $index) {
                              @if (d.day) {
                                <span class="relative flex h-6 items-center justify-center rounded"
                                      [class]="d.due ? 'bg-stone-900 font-bold text-white' : d.issue ? 'ring-1 ring-orange-400' : 'text-stone-600'"
                                      [appTooltip]="d.due ? 'Cuota ' + d.due.n + ': S/ ' + d.due.amount.toFixed(2) : d.issue ? 'Fecha de la compra' : ''">{{ d.day }}</span>
                              } @else { <span></span> }
                            }
                          </div>
                        </div>
                      }
                    </div>
                    <p class="mt-1 flex gap-3 text-[11px] text-stone-500">
                      <span class="flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-sm bg-stone-900"></span> Cuota</span>
                      <span class="flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-sm ring-1 ring-orange-400"></span> Compra</span>
                    </p>
                  </div>
                </div>
              } @else if (total() <= 0) {
                <p class="mt-4 text-sm text-stone-500">Agrega fardos para armar el calendario de cuotas.</p>
              }
              </div>
                }
              </div>
            </div>
          }

          <ng-template #payList>
              <div formArrayName="payments" class="space-y-2">
                @for (pg of payments.controls; track pg; let i = $index) {
                  <div [formGroupName]="i" class="grid gap-2 rounded border border-stone-200 bg-white p-3 sm:grid-cols-[12rem_9rem_minmax(0,1fr)_auto] sm:items-start"
                       animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                    <div>
                      <span class="label">Forma de pago</span>
                      <select class="input" formControlName="paymentMethodId" (change)="refreshReference(i)" [class.is-invalid]="bad(pg.get('paymentMethodId')!)">
                        <option [ngValue]="null" disabled>Elige…</option>
                        @for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
                      </select>
                    </div>
                    <div>
                      <span class="label">Monto</span>
                      <div class="relative">
                        <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                        <input class="input pl-7 text-right" type="number" min="0.01" step="0.01" formControlName="amount" [class.is-invalid]="bad(pg.get('amount')!)" />
                      </div>
                    </div>
                    <div>
                      <span class="label">N.° de operación @if (needsRef(i)) { <span class="text-red-600">*</span> }</span>
                      <div class="relative">
                        <input class="input pr-8 font-mono" formControlName="reference" maxlength="60"
                               [placeholder]="needsRef(i) ? 'Ej. 00123456' : 'No aplica'" [class.is-invalid]="!!opError(pg.get('reference')!)" />
                        <span class="absolute right-2.5 top-1/2 -translate-y-1/2">
                          @if (pg.get('reference')!.pending) { <span class="block h-4 w-4 rounded-full border-2 border-stone-300 border-t-blue-600 anim-spin"></span> }
                          @else if (needsRef(i) && pg.get('reference')!.valid && pg.get('reference')!.value) {
                            <span class="text-emerald-600" appTooltip="N.° de operación disponible" animate.enter="anim-pop-in"><app-admin-icon name="check-circle" cls="h-4 w-4" /></span>
                          }
                        </span>
                      </div>
                      @if (opError(pg.get('reference')!); as e) { <p class="msg" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
                    </div>
                    <div class="flex gap-1 sm:pt-6">
                      @if (condition() === 'CONTADO') {
                        <button type="button" class="icon-btn" appTooltip="Completar con lo que falta" (click)="fillRemaining(i)" [disabled]="remaining() <= 0">
                          <app-admin-icon name="check" cls="h-4 w-4" />
                        </button>
                      }
                      <button type="button" class="icon-btn hover:!text-red-700" appTooltip="Quitar este pago" (click)="removePayment(i)" [disabled]="payments.length === 1">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                }
              </div>
              @if (payments.errors?.['duplicateOperation']; as d) {
                <p class="msg mt-2" animate.enter="anim-rise-in">El n.° de operación {{ d }} está repetido en esta compra.</p>
              }

              <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
                <button type="button" class="btn-ghost" (click)="addPayment()" [disabled]="payments.length >= 10">
                  <app-admin-icon name="plus" cls="h-4 w-4" /> Agregar otra forma de pago
                </button>
                @if (condition() === 'CREDITO') {
                  <p class="text-sm" [class.text-red-700]="paidSum() >= total()">
                    Adelanto <b>{{ paidSum() | currency: 'PEN' : 'S/ ' }}</b> · saldo a crédito <b>{{ balance() | currency: 'PEN' : 'S/ ' }}</b>
                    @if (paidSum() >= total() && total() > 0) { <span class="block text-xs">El adelanto debe ser menor al total; si pagas todo, es una compra al contado.</span> }
                  </p>
                } @else {
                <div class="min-w-72 flex-1 sm:max-w-sm">
                  <div class="h-2 overflow-hidden rounded-full bg-stone-100">
                    <div class="h-full rounded-full transition-all duration-300" [style.width.%]="paidPct()"
                         [class]="Math.abs(remaining()) <= 0.01 ? 'bg-emerald-500' : remaining() < 0 ? 'bg-red-500' : 'bg-blue-600'"></div>
                  </div>
                  <p class="mt-1.5 flex justify-between text-sm">
                    <span>Pagado <b>{{ paidSum() | currency: 'PEN' : 'S/ ' }}</b></span>
                    @if (Math.abs(remaining()) <= 0.01) { <span class="font-semibold text-emerald-700">✓ Cuadra con el total</span> }
                    @else if (remaining() > 0) { <span class="font-semibold text-blue-700">Falta {{ remaining() | currency: 'PEN' : 'S/ ' }}</span> }
                    @else { <span class="font-semibold text-red-700">Excede en {{ -remaining() | currency: 'PEN' : 'S/ ' }}</span> }
                  </p>
                </div>
                }
              </div>
              @if (hasCash()) {
                <p class="mt-2 text-xs text-stone-500">El pago en efectivo sale de la caja: debe haber una caja abierta en esta sucursal.</p>
              }
          </ng-template>
        </section>

        <div>
          <label class="label" for="pf-notes">Notas</label>
          <textarea id="pf-notes" class="input" rows="2" formControlName="notes" maxlength="500" placeholder="Opcional"></textarea>
        </div>

        @if (error()) {
          <div class="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert" animate.enter="anim-scale-in" animate.leave="anim-fade-out">
            <app-admin-icon name="warning" cls="mt-0.5 h-4 w-4" /> {{ error() }}
          </div>
        }
      </div>

      <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-5 py-4">
        <p class="text-sm text-stone-600">Total <b class="text-lg text-stone-900">{{ total() | currency: 'PEN' : 'S/ ' }}</b>
          · {{ condition() === 'CONTADO' ? 'al contado' : (hasAdvance() ? 'adelanto ' + (paidSum() | currency: 'PEN' : 'S/ ') + ' + ' : '') + (split() ? plan().length + ' cuota(s)' : 'saldo en una fecha') }}</p>
        <div class="flex gap-2">
          <button type="button" class="btn-ghost" (click)="cancelled.emit()">Cancelar</button>
          <button type="submit" class="btn-primary min-w-40" [disabled]="busy() || form.pending">
            @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> Registrando… }
            @else { <app-admin-icon name="check" cls="h-4 w-4" /> Registrar compra }
          </button>
        </div>
      </footer>
    </form>

    @if (creatingSupplier() !== null) {
      <app-supplier-form [modal]="true" [prefill]="creatingSupplier()!" (saved)="onSupplierCreated($event)"
                         (closed)="creatingSupplier.set(null)" (openExisting)="pickExisting($event)" animate.leave="anim-fade-out" />
    }
  `,
  styles: `
    .step { display: flex; align-items: center; gap: 0.6rem; margin-bottom: 1rem; font-size: 15px; font-weight: 700; color: #0c0a09; }
    .step span { display: inline-flex; height: 1.5rem; width: 1.5rem; align-items: center; justify-content: center; border-radius: 999px; background: #1c1917; font-size: 12px; color: #fff; }
    .msg { margin-top: 0.3rem; font-size: 12px; color: #dc2626; }
    .hint { margin-top: 0.3rem; font-size: 12px; color: #78716c; }
    .input.is-invalid { border-color: #dc2626 !important; box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.1) !important; }
    .icon-btn { display: inline-flex; height: 2.1rem; width: 2.1rem; align-items: center; justify-content: center; border-radius: 4px; color: #57534e; }
    .icon-btn:hover:not(:disabled) { background: #f5f5f4; color: #0c0a09; }
    .icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .seg { display: flex; border: 1px solid #d6d3d1; border-radius: 4px; overflow: hidden; }
    .seg button { display: inline-flex; flex: 1; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.6rem; font-size: 13.5px; font-weight: 500; color: #44403c; transition: all 0.15s; }
    .seg button + button { border-left: 1px solid #d6d3d1; }
    .seg .seg-on { background: #1c1917; color: #fff; }
    .switch { position: relative; height: 1.4rem; width: 2.5rem; flex-shrink: 0; border-radius: 999px; background: #d6d3d1; transition: background 0.2s; }
    .switch::after { content: ''; position: absolute; top: 3px; left: 3px; height: calc(1.4rem - 6px); width: calc(1.4rem - 6px); border-radius: 999px; background: #fff; transition: transform 0.2s; }
    .peer:checked + .switch { background: #059669; } .peer:checked + .switch::after { transform: translateX(1.1rem); }
    .scan {
      display: flex; width: 22rem; max-width: 100%; align-items: center; gap: 0.5rem; border: 1px dashed #a8a29e;
      border-radius: 4px; background: #fafaf9; padding: 0.45rem 0.65rem;
    }
    .scan:focus-within { border-style: solid; border-color: #1c1917; background: #fff; }
    .lots { border-radius: 4px; border: 1px solid #ede9fe; background: rgba(245, 243, 255, 0.55); padding: 0.55rem 0.75rem; }
    .totals { display: grid; min-width: 18rem; grid-template-columns: 1fr auto; gap: 0.25rem 1.5rem; font-size: 13.5px; color: #57534e; }
    .totals dd { text-align: right; font-variant-numeric: tabular-nums; color: #1c1917; }
    .totals .total { margin-top: 0.35rem; border-top: 1px solid #e7e5e4; padding-top: 0.45rem; font-size: 1.05rem; font-weight: 700; color: #0c0a09; }
  `,
})
export class PurchaseForm implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);

  readonly saved = output<Purchase>();
  readonly cancelled = output<void>();

  protected readonly Math = Math;
  protected readonly Number = Number;
  protected readonly week = WEEK;
  protected readonly today = todayIso();
  protected readonly documentTypes = DOCUMENT_TYPES;

  protected readonly suppliers = signal<Supplier[]>([]);
  protected readonly bales = signal<Bale[]>([]);
  protected readonly opened = signal(new Set<number>());
  protected readonly methods = signal<PaymentMethodConfig[]>([]);
  protected readonly affectations = signal<TaxAffectation[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly creatingSupplier = signal<string | null>(null);

  // ---- etiquetas del autocompletado
  protected readonly supplierLabel = (s: Supplier) => s.name;
  protected readonly supplierSub = (s: Supplier) =>
    `${s.documentNumber.length === 11 ? 'RUC' : 'DNI'} ${s.documentNumber}${s.contactName ? ' · ' + s.contactName : ''}`;
  protected readonly supplierOff = (s: Supplier) => (s.active ? null : 'Inactivo');
  protected readonly baleLabel = (b: Bale) => `${b.code} · ${b.name}`;
  protected readonly baleSub = (b: Bale) =>
    `${b.categoryName} · ${b.grade} · stock ${b.stock} · afect. ${b.taxAffectationCode ?? '10'}`;
  protected readonly baleOff = (b: Bale) => (this.opened().has(b.id) ? null : 'Sin saldo inicial');

  protected readonly form = this.fb.group({
    supplierId: this.fb.control<number | null>(null, Validators.required),
    documentType: this.fb.nonNullable.control<string>('FACTURA'),
    documentNumber: this.fb.nonNullable.control('', Validators.pattern(/^[A-Za-z0-9]{1,4}-\d{1,8}$/)),
    issueDate: this.fb.nonNullable.control(todayIso(), [Validators.required, (c: AbstractControl) => (c.value && c.value > todayIso() ? { future: true } : null)]),
    notes: this.fb.nonNullable.control(''),
    items: this.fb.array([this.itemGroup()]),
    paymentCondition: this.fb.nonNullable.control<PaymentCondition>('CONTADO'),
    payments: this.fb.array([this.paymentGroup()], { validators: distinctOperations }),
    installmentCount: this.fb.nonNullable.control(1, [Validators.required, Validators.min(1), Validators.max(36)]),
    firstDueDate: this.fb.nonNullable.control(''),
    every: this.fb.nonNullable.control<Every>('MES'),
    everyDays: this.fb.nonNullable.control(30, [Validators.min(1), Validators.max(365)]),
    hasAdvance: this.fb.nonNullable.control(false),
    split: this.fb.nonNullable.control(false),
  });
  protected readonly f = this.form.controls;

  get items() {
    return this.f.items as FormArray<FormGroup>;
  }
  get payments() {
    return this.f.payments as FormArray<FormGroup>;
  }

  /** Copia del formulario como señal para los cálculos. */
  private readonly v = signal(this.form.getRawValue());

  protected readonly condition = computed(() => this.v().paymentCondition);
  protected readonly isInvoice = computed(() => this.v().documentType === 'FACTURA');
  protected readonly supplier = computed(() => this.suppliers().find((s) => s.id === this.v().supplierId) ?? null);
  protected readonly unopenedCount = computed(() => this.bales().filter((b) => !this.opened().has(b.id)).length);
  private readonly affMap = computed(() => new Map(this.affectations().map((a) => [a.code, a])));

  /** Base e IGV por línea según su afectación (solo factura y gravado oneroso llevan IGV). */
  protected readonly lines = computed(() =>
    this.v().items.map((i) => {
      const base = round2((Number(i['quantity']) || 0) * (Number(i['unitCost']) || 0));
      const a = this.affMap().get(i['taxAffectationCode']);
      const igv = this.isInvoice() && a?.igvType === 'GRAVADO' && a.onerous ? round2((base * a.rate) / 100) : 0;
      return { base, igv, type: a?.igvType ?? 'GRAVADO' };
    }),
  );
  protected readonly sums = computed(() => {
    const s = { taxed: 0, exempt: 0, unaffected: 0, export: 0, igv: 0 };
    for (const l of this.lines()) {
      if (l.type === 'GRAVADO') s.taxed += l.base;
      else if (l.type === 'EXONERADO') s.exempt += l.base;
      else if (l.type === 'INAFECTO') s.unaffected += l.base;
      else s.export += l.base;
      s.igv += l.igv;
    }
    return { taxed: round2(s.taxed), exempt: round2(s.exempt), unaffected: round2(s.unaffected), export: round2(s.export), igv: round2(s.igv) };
  });
  protected readonly total = computed(() => round2(this.lines().reduce((t, l) => t + l.base + l.igv, 0)));

  // ---- pagos al contado
  protected readonly paidSum = computed(() => round2(this.v().payments.reduce((t, p) => t + (Number(p['amount']) || 0), 0)));
  protected readonly remaining = computed(() => round2(this.total() - this.paidSum()));
  protected readonly paidPct = computed(() => (this.total() > 0 ? Math.min(100, (this.paidSum() / this.total()) * 100) : 0));
  protected readonly hasAdvance = computed(() => this.condition() === 'CREDITO' && this.v().hasAdvance);
  protected readonly split = computed(() => this.v().split);
  /** Lo que queda como deuda: el total menos el adelanto (si lo hay). */
  protected readonly balance = computed(() => round2(this.total() - (this.hasAdvance() ? this.paidSum() : 0)));
  protected readonly dueDays = computed(() => {
    const due = this.v().firstDueDate, issue = this.v().issueDate;
    if (!due || !issue) return null;
    return Math.round((new Date(due + 'T00:00:00').getTime() - new Date(issue + 'T00:00:00').getTime()) / 86400000);
  });
  protected readonly hasCash = computed(() =>
    this.v().payments.some((p) => this.methods().find((m) => m.id === p['paymentMethodId'])?.kind === 'EFECTIVO'));

  // ---- cuotas
  protected readonly count = computed(() => Number(this.v().installmentCount) || 0);
  private readonly planKey = computed(() => {
    const v = this.v();
    return [this.balance(), this.count(), v.firstDueDate, v.every, v.everyDays, v.paymentCondition, v.split].join('|');
  });
  protected readonly plan = signal<PlanRow[]>([]);
  protected readonly planSum = computed(() => round2(this.plan().reduce((t, c) => t + (Number(c.amount) || 0), 0)));
  protected readonly planOrderBad = computed(() => this.plan().some((c, i, a) => i > 0 && c.dueDate < a[i - 1].dueDate));
  protected readonly planOk = computed(() => {
    const p = this.plan();
    return p.length > 0 && p.every((c) => c.dueDate && c.amount > 0 && c.dueDate >= this.v().issueDate)
      && !this.planOrderBad() && Math.abs(this.planSum() - this.balance()) <= 0.05;
  });

  /** Meses del calendario con las cuotas marcadas. */
  protected readonly months = computed(() => calendarMonths(this.plan(), this.v().issueDate));

  constructor() {
    this.form.valueChanges.subscribe(() => this.v.set(this.form.getRawValue()));
    // Rehace el calendario solo si cambian total, cuotas, fechas o frecuencia (no al editar una cuota a mano)
    effect(() => {
      this.planKey();
      untracked(() => {
        const v = this.v();
        const balance = this.balance();
        this.plan.set(v.paymentCondition !== 'CREDITO' || balance <= 0 ? []
          : v.split ? buildPlan(balance, this.count(), v.firstDueDate, v.every, Number(v.everyDays) || 30)
          : v.firstDueDate ? [{ dueDate: v.firstDueDate, amount: balance }] : []);
      });
    });
    // Con un solo pago que no se tocó, su monto sigue al total
    effect(() => {
      const total = this.total();
      untracked(() => {
        if (this.f.paymentCondition.value !== 'CONTADO') return; // un adelanto no sigue al total
        const only = this.payments.length === 1 ? this.payments.at(0).get('amount')! : null;
        if (only && only.pristine && Number(only.value) !== total) only.setValue(total || null);
      });
    });
  }

  ngOnInit() {
    forkJoin({
      suppliers: this.api.suppliers(),
      bales: this.api.bales({ size: 500 }),
      valuation: this.api.valuation(),
      methods: this.api.paymentMethods(true),
      affectations: this.api.taxAffectations(true),
      lotCodes: this.api.nextLotCodes(1),
    }).subscribe({
      next: (r) => {
        this.lotBase = lotNumber(r.lotCodes[0] ?? '') ?? 1;
        for (const g of this.items.controls) {
          for (const l of (g.get('lots') as FormArray).controls) {
            if (!l.get('code')!.value) l.get('code')!.setValue(this.nextLotCode());
          }
        }
        this.suppliers.set(r.suppliers);
        this.bales.set(r.bales.content);
        this.opened.set(new Set(r.valuation.rows.filter((x) => x.opened).map((x) => x.baleId)));
        this.methods.set(r.methods);
        this.affectations.set(r.affectations.filter((a) => a.onerous));
        const first = r.methods[0];
        if (first) this.payments.at(0).patchValue({ paymentMethodId: first.id }, { emitEvent: false });
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
    this.f.documentType.valueChanges.subscribe(() => this.syncDocRequired());
    this.syncDocRequired();
    this.f.issueDate.valueChanges.subscribe(() => {
      this.suggestDueDate();
      this.items.controls.forEach((g) => (g.get('lots') as FormArray).controls.forEach((l) => l.get('expiresAt')!.updateValueAndValidity()));
    });
  }

  // ---- grupos
  private itemGroup() {
    const g = this.fb.group({
      baleId: this.fb.control<number | null>(null, Validators.required),
      quantity: this.fb.control<number | null>(1, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]),
      unitCost: this.fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
      taxAffectationCode: this.fb.nonNullable.control('10'),
      lots: this.fb.array([this.lotGroup(this.nextLotCode(), 1)], { validators: distinctLots }),
    }, { validators: lotsMatchQuantity });
    // Con un solo lote, su cantidad sigue a la de la línea
    g.controls.quantity.valueChanges.subscribe((q) => {
      const lots = g.controls.lots as FormArray;
      if (lots.length === 1) lots.at(0).get('quantity')!.setValue(Number(q) || null, { emitEvent: false });
      g.updateValueAndValidity({ emitEvent: false });
    });
    return g;
  }

  private lotGroup(code: string, quantity: number | null) {
    return this.fb.group({
      code: this.fb.nonNullable.control(code, {
        validators: [Validators.required, Validators.maxLength(40), Validators.pattern(LOT_CODE_PATTERN)],
        asyncValidators: [lotCodeAvailable(this.api)],
      }),
      quantity: this.fb.control<number | null>(quantity, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]),
      expiresAt: this.fb.nonNullable.control('', (c: AbstractControl): ValidationErrors | null => {
        const issue: string | undefined = c.root.get('issueDate')?.value;
        return c.value && issue && c.value < issue ? { beforeIssue: true } : null;
      }),
    });
  }

  // ---- lotes
  /** Primer número de lote libre según el servidor; los siguientes se numeran de uno en uno. */
  private lotBase = 0;

  protected lotsOf(i: number) {
    return this.items.at(i).get('lots') as FormArray<FormGroup>;
  }

  private allLotCodes(): Set<string> {
    const items = (this as unknown as { form?: FormGroup }).form?.get('items') as FormArray<FormGroup> | undefined;
    return new Set(items?.controls
      .flatMap((g) => (g.get('lots') as FormArray).controls.map((l) => String(l.get('code')!.value).trim().toUpperCase())) ?? []);
  }

  /** Siguiente código automático que no esté usado en el formulario. */
  private nextLotCode(): string {
    if (!this.lotBase) return '';
    const used = this.allLotCodes();
    let n = this.lotBase;
    for (const c of used) {
      const k = lotNumber(c);
      if (k !== null && k >= n) n = k + 1;
    }
    while (used.has(lotCode(n))) n++;
    return lotCode(n);
  }

  protected lotSum(i: number) {
    return this.lotsOf(i).controls.reduce((t, l) => t + (Number(l.get('quantity')!.value) || 0), 0);
  }

  protected addLot(i: number) {
    const row = this.items.at(i);
    const left = (Number(row.get('quantity')!.value) || 0) - this.lotSum(i);
    this.lotsOf(i).push(this.lotGroup(this.nextLotCode(), left > 0 ? left : null));
    if (left <= 0) {
      // Sin unidades libres: se toma una del lote anterior para que siga cuadrando
      const prev = this.lotsOf(i).at(this.lotsOf(i).length - 2).get('quantity')!;
      if ((Number(prev.value) || 0) > 1) {
        prev.setValue(Number(prev.value) - 1);
        this.lotsOf(i).at(this.lotsOf(i).length - 1).get('quantity')!.setValue(1);
      }
    }
    row.updateValueAndValidity();
  }

  protected removeLot(i: number, j: number) {
    const lots = this.lotsOf(i);
    if (lots.length === 1) return;
    const qty = Number(lots.at(j).get('quantity')!.value) || 0;
    lots.removeAt(j);
    // Las unidades del lote quitado vuelven al anterior
    const target = lots.at(Math.max(0, j - 1)).get('quantity')!;
    target.setValue((Number(target.value) || 0) + qty);
    this.items.at(i).updateValueAndValidity();
  }

  /** Ajusta el último lote para que los lotes sumen la cantidad de la línea. */
  protected fitLots(i: number) {
    const lots = this.lotsOf(i);
    const last = lots.at(lots.length - 1).get('quantity')!;
    const diff = (Number(this.items.at(i).get('quantity')!.value) || 0) - this.lotSum(i);
    const v = (Number(last.value) || 0) + diff;
    if (v >= 1) last.setValue(v);
    else this.error.set('Quita un lote: no alcanzan las unidades.');
    this.items.at(i).updateValueAndValidity();
  }

  protected lotErr(c: AbstractControl) {
    return lotCodeError(c);
  }

  private paymentGroup(methodId: number | null = null, amount: number | null = null) {
    const methods = () => this.methods();
    return this.fb.group({
      paymentMethodId: this.fb.control<number | null>(methodId, Validators.required),
      amount: this.fb.control<number | null>(amount, [Validators.required, Validators.min(0.01)]),
      reference: this.fb.nonNullable.control('', {
        validators: [operationRequired(methods), Validators.maxLength(60)],
        asyncValidators: [operationAvailable(this.api, methods)],
      }),
    });
  }

  protected addItem() {
    this.items.push(this.itemGroup());
  }

  // ---- lectora de código de barras: cada lectura suma 1 al fardo (o agrega la línea)
  protected readonly scanning = signal(false);
  protected readonly scanMsg = signal<{ ok: boolean; text: string } | null>(null);

  protected scan(box: HTMLInputElement) {
    const code = box.value.trim();
    if (!code || this.scanning()) return;
    this.scanning.set(true);
    this.api.scanCode(code).subscribe({
      next: (r) => {
        this.scanning.set(false);
        box.value = '';
        const b = r.bale;
        if (!this.bales().some((x) => x.id === b.id)) this.bales.update((l) => [...l, b]);
        let i = this.items.controls.findIndex((g) => g.get('baleId')!.value === b.id);
        if (i >= 0) {
          const q = this.items.at(i).get('quantity')!;
          q.setValue((Number(q.value) || 0) + 1);
        } else {
          i = this.items.controls.findIndex((g) => !g.get('baleId')!.value);
          if (i < 0) {
            this.items.push(this.itemGroup());
            i = this.items.length - 1;
          }
          this.items.at(i).get('baleId')!.setValue(b.id);
          this.onBale(i, b);
        }
        this.scanMsg.set({ ok: true, text: `${b.code} · ${b.name}: ${this.items.at(i).get('quantity')!.value} unidad(es)` });
        box.focus();
      },
      error: (e) => {
        this.scanning.set(false);
        box.select();
        this.scanMsg.set({ ok: false, text: errorMessage(e) });
      },
    });
  }

  protected removeItem(i: number) {
    if (this.items.length > 1) this.items.removeAt(i);
  }

  protected addPayment() {
    // La nueva forma de pago propone lo que falta y una forma distinta a la ya usada
    const used = new Set(this.payments.controls.map((g) => g.get('paymentMethodId')!.value));
    const next = this.methods().find((m) => !used.has(m.id)) ?? this.methods()[0];
    this.payments.push(this.paymentGroup(next?.id ?? null, this.remaining() > 0 ? this.remaining() : null));
    this.payments.controls.forEach((g) => g.get('amount')!.markAsDirty()); // ya no se sincroniza solo
  }

  protected removePayment(i: number) {
    if (this.payments.length > 1) this.payments.removeAt(i);
  }

  protected fillRemaining(i: number) {
    const c = this.payments.at(i).get('amount')!;
    c.setValue(round2((Number(c.value) || 0) + this.remaining()));
    c.markAsDirty();
  }

  protected needsRef(i: number) {
    const id = this.payments.at(i)?.get('paymentMethodId')?.value;
    return !!this.methods().find((m) => m.id === id)?.requiresReference;
  }

  protected refreshReference(i: number) {
    this.payments.at(i).get('reference')!.updateValueAndValidity();
  }

  protected opError(c: AbstractControl) {
    return operationError(c);
  }

  protected bad(c: AbstractControl) {
    return c.invalid && (c.touched || c.dirty);
  }

  protected hasLots(baleId: number | null) {
    return !!this.bales().find((b) => b.id === baleId)?.lotControl;
  }

  // ---- proveedor
  protected onSupplier(s: Supplier | null) {
    if (s) this.suggestDueDate();
  }

  protected newSupplier(text: string) {
    this.creatingSupplier.set(text);
  }

  // ---- búsqueda en SUNAT: si lo escrito es un RUC/DNI que no está en la lista, se trae de SUNAT y se registra
  protected readonly sunatSearching = signal<string | null>(null);
  protected readonly supplierNotice = signal<{ kind: 'ok' | 'warn'; text: string } | null>(null);
  private lookupTimer?: ReturnType<typeof setTimeout>;
  private lookupDoc = '';

  protected onSupplierTyped(text: string) {
    clearTimeout(this.lookupTimer);
    this.lookupDoc = '';
    this.sunatSearching.set(null);
    this.supplierNotice.set(null);
    const doc = lookupableDocument(text);
    if (!doc || this.suppliers().some((s) => s.documentNumber === doc)) return;
    this.lookupTimer = setTimeout(() => this.lookupSupplier(doc), 450);
  }

  private lookupSupplier(doc: string) {
    this.lookupDoc = doc;
    this.sunatSearching.set(`Buscando ${doc.length === 11 ? 'RUC' : 'DNI'} ${doc} en SUNAT…`);
    this.api.lookupSupplier(doc).subscribe({
      next: (r) => {
        if (this.lookupDoc !== doc) return; // ya se escribió otra cosa
        this.sunatSearching.set(null);
        const s = r.entity;
        if (r.found && s) {
          if (!this.suppliers().some((x) => x.id === s.id)) {
            this.suppliers.update((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name)));
          }
          if (!s.active) {
            this.supplierNotice.set({ kind: 'warn', text: `${s.name} está desactivado: actívalo en Proveedores para comprarle.` });
            return;
          }
          this.f.supplierId.setValue(s.id);
          this.suggestDueDate();
          const how = r.source === 'SUNAT' ? `Traído de SUNAT y registrado: ${s.name}` : `Ya estaba registrado: ${s.name}`;
          this.supplierNotice.set({ kind: r.warning ? 'warn' : 'ok', text: how + (r.warning ? ` · ${r.warning}` : '') });
        } else {
          // No está en SUNAT (o no respondió): se abre el formulario con el documento puesto
          this.supplierNotice.set({ kind: 'warn', text: r.message ?? 'No se encontró en SUNAT' });
          this.creatingSupplier.set(doc);
        }
      },
      error: (e) => {
        if (this.lookupDoc !== doc) return;
        this.sunatSearching.set(null);
        this.supplierNotice.set({ kind: 'warn', text: errorMessage(e) });
      },
    });
  }

  protected onSupplierCreated(s: Supplier) {
    this.creatingSupplier.set(null);
    this.supplierNotice.set({ kind: 'ok', text: `Proveedor registrado: ${s.name}` });
    this.suppliers.update((list) => [...list, s].sort((a, b) => a.name.localeCompare(b.name)));
    this.f.supplierId.setValue(s.id);
    this.suggestDueDate();
  }

  /** El documento escrito ya existe: se elige ese proveedor. */
  protected pickExisting(id: number) {
    this.creatingSupplier.set(null);
    if (this.suppliers().some((s) => s.id === id)) {
      this.f.supplierId.setValue(id);
      this.suggestDueDate();
    }
  }

  /**
   * La afectación IGV de la línea se toma del fardo. Si el fardo tiene una que no es de compra onerosa
   * (transferencias gratuitas 11–37), se usa la onerosa de su grupo: 1x → 10, 2x → 20, 3x → 30.
   */
  protected onBale(i: number, b: Bale | null) {
    if (b) this.items.at(i).patchValue({ taxAffectationCode: this.purchaseAffectation(b.taxAffectationCode) });
  }

  private purchaseAffectation(code?: string | null) {
    const c = code ?? '10';
    const ok = (x: string) => this.affectations().some((a) => a.code === x);
    if (ok(c)) return c;
    const group = c[0] + '0';
    return ok(group) ? group : '10';
  }

  /** Si la afectación de la línea es la del fardo (o la cambiaron a mano). */
  protected affectationHint(row: AbstractControl): string | null {
    const b = this.bales().find((x) => x.id === row.get('baleId')?.value);
    if (!b) return null;
    const def = this.purchaseAffectation(b.taxAffectationCode);
    return row.get('taxAffectationCode')?.value === def ? 'Del fardo' : `Cambiada (el fardo dice ${def})`;
  }

  // ---- condición y cuotas
  protected setCondition(c: PaymentCondition) {
    this.f.paymentCondition.setValue(c);
    if (c === 'CONTADO' && this.payments.length === 1) {
      // Al volver al contado, un solo pago vuelve a seguir al total
      this.payments.at(0).get('amount')!.setValue(this.total() || null);
      this.payments.at(0).get('amount')!.markAsPristine();
    }
    if (c === 'CREDITO') this.suggestDueDate();
  }

  /** Primera cuota sugerida = emisión + días de crédito del proveedor (30 si suele cobrar al contado). */
  private suggestDueDate() {
    const issue = this.f.issueDate.value;
    if (!issue) return;
    const days = this.supplier()?.creditDays || 30;
    const d = new Date(issue + 'T00:00:00');
    d.setDate(d.getDate() + days);
    if (!this.f.firstDueDate.dirty || this.f.firstDueDate.value < issue) this.f.firstDueDate.setValue(localIso(d));
  }

  protected setSplit(on: boolean) {
    this.f.split.setValue(on);
    if (on && this.count() < 2) this.f.installmentCount.setValue(3);
  }

  protected onAdvanceToggle() {
    if (!this.f.hasAdvance.value) return;
    // El adelanto parte vacío: no es el total de la compra
    const amount = this.payments.at(0).get('amount')!;
    if (this.payments.length === 1 && Number(amount.value) >= this.total()) amount.setValue(null);
    amount.markAsDirty();
  }

  protected stepCount(delta: number) {
    const c = this.f.installmentCount;
    c.setValue(Math.min(36, Math.max(1, (Number(c.value) || 1) + delta)));
  }

  protected editPlan(i: number, field: keyof PlanRow, value: string) {
    this.plan.update((rows) => rows.map((r, k) => (k === i ? { ...r, [field]: field === 'amount' ? Number(value) : value } : r)));
  }

  private syncDocRequired() {
    const c = this.f.documentNumber;
    c.setValidators(this.f.documentType.value === 'FACTURA'
      ? [Validators.required, Validators.pattern(/^[A-Za-z0-9]{1,4}-\d{1,8}$/)]
      : [Validators.pattern(/^[A-Za-z0-9]{1,4}-\d{1,8}$/)]);
    c.updateValueAndValidity();
  }

  // ---- guardar
  protected save() {
    this.error.set(null);
    const cash = this.condition() === 'CONTADO';
    const withPayments = cash || this.hasAdvance();
    // Las partes que no aplican no deben bloquear el envío. enable() vuelve a lanzar las
    // validaciones asíncronas, así que solo se cambia el estado si hace falta.
    if (withPayments && this.payments.disabled) this.payments.enable({ emitEvent: false });
    if (!withPayments && this.payments.enabled) this.payments.disable({ emitEvent: false });

    if (this.form.pending) {
      // Aún se verifica algún n.° de operación: guardar en cuanto termine
      this.error.set('Verificando los n.° de operación…');
      this.form.statusChanges.pipe(filter((st) => st !== 'PENDING'), take(1)).subscribe(() => this.save());
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.items.controls.forEach((g) => Object.values(g.controls).forEach((c) => c.markAsDirty()));
      if (!withPayments) this.payments.enable({ emitEvent: false });
      this.error.set('Revisa los campos marcados en rojo.');
      return;
    }
    if (!withPayments) this.payments.enable({ emitEvent: false });
    if (this.total() <= 0) return this.error.set('La compra no tiene importe.');
    if (cash && Math.abs(this.remaining()) > 0.01) {
      return this.error.set(this.remaining() > 0
        ? `Faltan S/ ${this.remaining().toFixed(2)} por asignar a una forma de pago.`
        : `Los pagos exceden el total en S/ ${(-this.remaining()).toFixed(2)}.`);
    }
    if (!cash && this.hasAdvance() && this.balance() <= 0) {
      return this.error.set('El adelanto debe ser menor al total. Si pagas todo hoy, elige «Al contado».');
    }
    if (!cash && !this.planOk()) {
      return this.error.set(this.split() ? 'Revisa las cuotas: deben sumar el saldo y estar en orden.' : 'Indica la fecha de vencimiento del saldo.');
    }

    const v = this.form.getRawValue();
    this.busy.set(true);
    this.api.createPurchase({
      supplierId: v.supplierId!,
      documentType: v.documentType as Purchase['documentType'],
      documentNumber: v.documentNumber.trim().toUpperCase() || undefined,
      issueDate: v.issueDate,
      paymentCondition: v.paymentCondition,
      dueDate: cash ? null : this.plan()[0]?.dueDate ?? null,
      installments: cash ? undefined : this.plan().map((c) => ({ dueDate: c.dueDate, amount: Number(c.amount) })),
      payments: withPayments ? v.payments.map((p) => ({
        paymentMethodId: Number(p['paymentMethodId']), amount: Number(p['amount']), reference: String(p['reference'] ?? '').trim() || undefined,
      })) : undefined,
      notes: v.notes.trim() || undefined,
      items: v.items.map((i) => ({
        baleId: Number(i['baleId']),
        quantity: Number(i['quantity']),
        unitCost: Number(i['unitCost']),
        taxAffectationCode: i['taxAffectationCode'],
        lots: (i['lots'] as { code: string; quantity: number; expiresAt: string }[]).map((l) => ({
          code: l.code.trim().toUpperCase() || undefined, quantity: Number(l.quantity), expiresAt: l.expiresAt || null,
        })),
      })),
    }).subscribe({
      next: (p) => {
        this.busy.set(false);
        this.saved.emit(p);
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
