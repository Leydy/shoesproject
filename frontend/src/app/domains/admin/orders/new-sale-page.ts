import { CurrencyPipe, DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, ElementRef, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { forkJoin, of, Subject, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs';
import { lookupableDocument } from '../../../core/validators/peru-documents';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { inDays, todayIso } from '../../../core/dates';
import { buildPlan, calendarMonths, Every, PlanRow, WEEK } from '../../../core/installments';
import {
  Bale,
  Customer,
  DocumentSeries,
  PaymentCondition,
  PaymentMethodConfig,
  PriceOption,
  SALE_DOCUMENT_LABELS,
  SaleDocumentType,
  SaleLot,
  TaxAffectation,
} from '../../../core/models';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

/** Una línea de la venta. El precio es con IGV (lo que paga el cliente). */
interface Line {
  bale: Bale;
  quantity: number;
  unitPrice: number;
  /** Precios asignados al producto (listas vigentes y base), del más caro al más barato. null = cargando. */
  prices: PriceOption[] | null;
  taxAffectationCode: string;
  /** Con control por lotes: lotes con stock en la tienda (FEFO). null = cargando. */
  lots: SaleLot[] | null;
  /** Elección a mano: lote → cantidad. */
  picks: Record<number, number>;
  manual: boolean;
}

interface PayLine {
  methodId: number | null;
  amount: number | null;
  reference: string;
  /** Verificación del n.° de operación contra lo ya registrado. */
  refState: 'idle' | 'checking' | 'ok' | 'taken';
  refMsg: string | null;
  touched: boolean;
  /** Un pago único que no se tocó sigue al total. */
  auto: boolean;
}

interface Use {
  lot: SaleLot;
  qty: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const isRuc = (doc?: string) => !!doc && /^(10|15|17|20)\d{9}$/.test(doc);

/** Nueva venta, con la misma estructura que el registro de compras: cliente y comprobante, detalle y cobro (contado o cuotas). */
@Component({
  selector: 'app-new-sale-page',
  imports: [FormsModule, CurrencyPipe, DatePipe, NgTemplateOutlet, RouterLink, AdminIcon, Tooltip],
  template: `
    <form class="card mb-6 overflow-visible" (ngSubmit)="submit()" novalidate animate.enter="anim-rise-in">
      <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
        <div>
          <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Nueva venta</p>
          <h2 class="text-lg font-bold text-stone-900">Emitir comprobante de venta</h2>
        </div>
        <div class="flex items-start gap-3">
          <div class="rounded border border-stone-300 bg-stone-50 px-3 py-1.5 text-right">
            <div class="text-[10px] font-semibold uppercase tracking-[0.12em] text-stone-500">{{ docLabel() }}</div>
            <div class="font-mono text-sm font-bold text-stone-900">{{ selectedSeries()?.nextDocument ?? '—' }}</div>
          </div>
          <a routerLink="/admin/orders" class="icon-btn" appTooltip="Cerrar sin emitir"><app-admin-icon name="x" cls="h-5 w-5" /></a>
        </div>
      </header>

      <div class="space-y-8 px-5 py-6">
        <!-- 1. Cliente y comprobante -->
        <section>
          <h3 class="step"><span>1</span> Cliente y comprobante</h3>
          <div class="grid gap-4 md:grid-cols-12">
            <div class="md:col-span-6">
              <label class="label" for="ns-customer">Cliente <span class="text-red-600">*</span></label>
              @if (newCustomer()) {
                <div class="grid gap-3 rounded border border-stone-200 bg-stone-50 p-3 sm:grid-cols-4" animate.enter="anim-rise-in">
                  <div><label class="label">DNI / RUC</label><input class="input font-mono" name="ncDoc" [ngModel]="nc.documentNumber" (ngModelChange)="onNcDocument($event)" maxlength="11" /></div>
                  <div class="sm:col-span-3"><label class="label">Nombre o razón social</label><input class="input" name="ncName" [(ngModel)]="nc.fullName" /></div>
                  <div><label class="label">Teléfono</label><input class="input" name="ncPhone" [(ngModel)]="nc.phone" /></div>
                  <div class="sm:col-span-3"><label class="label">Dirección</label><input class="input" name="ncAddress" [(ngModel)]="nc.address" /></div>
                  <div class="flex justify-end gap-2 sm:col-span-4">
                    <button type="button" class="btn-ghost" (click)="newCustomer.set(false)">Cancelar</button>
                    <button type="button" class="btn-primary" [disabled]="!nc.documentNumber || !nc.fullName" (click)="saveCustomer()">Guardar cliente</button>
                  </div>
                </div>
              } @else if (customer(); as c) {
                <div class="flex items-center justify-between gap-3 rounded border border-stone-300 bg-white px-3 py-2">
                  <div class="min-w-0">
                    <div class="truncate font-semibold text-stone-900">{{ c.fullName }}</div>
                    <div class="truncate text-xs text-stone-500">
                      <span class="font-mono">{{ isRuc(c.documentNumber) ? 'RUC' : 'DNI' }} {{ c.documentNumber }}</span>
                      @if (c.address) { · {{ c.address }} } @if (c.phone) { · {{ c.phone }} }
                    </div>
                  </div>
                  <button type="button" class="btn-ghost text-xs" (click)="clearCustomer()">Cambiar</button>
                </div>
                @if (docType() === 'FACTURA' && !isRuc(c.documentNumber)) {
                  <p class="msg">La factura exige un cliente con RUC: elige boleta o nota de venta, o cambia el cliente.</p>
                }
              } @else {
                <div class="relative flex gap-2">
                  <div class="relative flex-1">
                    <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                    <input id="ns-customer" name="customerQuery" class="input pl-9" placeholder="DNI, RUC o nombre (si no está, se busca en SUNAT)" [ngModel]="customerQuery"
                           [class.is-invalid]="tried() && !customer()"
                           (ngModelChange)="customerQuery = $event; customerNotice.set(null); customerSearch$.next($event)" autocomplete="off" />
                    @if (customerResults().length) {
                      <ul class="dropdown">
                        @for (c of customerResults(); track c.id) {
                          <li><button type="button" (click)="pickCustomer(c)">
                            <span class="font-medium text-stone-900">{{ c.fullName }}</span>
                            <span class="font-mono text-xs text-stone-500">{{ c.documentNumber }}</span>
                          </button></li>
                        }
                      </ul>
                    }
                  </div>
                  <button type="button" class="btn-ghost !px-3" appTooltip="Registrar nuevo cliente" (click)="startNewCustomer()"><app-admin-icon name="plus" cls="h-4 w-4" /></button>
                </div>
                @if (tried() && !customer()) { <p class="msg" animate.enter="anim-rise-in">Elige el cliente (o regístralo con el botón +).</p> }
              }
              @if (customerNotice(); as n) {
                <p class="mt-1 flex items-start gap-1.5 text-xs" [class.text-blue-700]="n.kind === 'busy'" [class.text-emerald-700]="n.kind === 'ok'"
                   [class.text-amber-700]="n.kind === 'warn'" animate.enter="anim-rise-in">
                  @if (n.kind === 'busy') { <span class="h-3.5 w-3.5 rounded-full border-2 border-blue-200 border-t-blue-600 anim-spin"></span> }
                  @else { <app-admin-icon [name]="n.kind === 'ok' ? 'check-circle' : 'warning'" cls="mt-px h-3.5 w-3.5 shrink-0" /> }
                  {{ n.text }}
                </p>
              }
            </div>
            <div class="md:col-span-2">
              <label class="label" for="ns-doctype">Comprobante <span class="text-red-600">*</span></label>
              <select id="ns-doctype" name="docType" class="input" [ngModel]="docType()" (ngModelChange)="setDocType($event)">
                @for (t of docTypes; track t) { <option [value]="t">{{ shortLabel[t] }}</option> }
              </select>
            </div>
            <div class="md:col-span-2">
              <label class="label" for="ns-series">Serie <span class="text-red-600">*</span></label>
              <select id="ns-series" name="series" class="input font-mono" [ngModel]="seriesId()" (ngModelChange)="seriesId.set($event)" [class.is-invalid]="!seriesOfType().length">
                @for (s of seriesOfType(); track s.id) { <option [ngValue]="s.id">{{ s.series }}</option> }
              </select>
              @if (!seriesOfType().length) { <p class="msg">Sin series activas. <a routerLink="/admin/document-series" class="underline">Crear</a></p> }
            </div>
            <div class="md:col-span-2">
              <label class="label">Emisión</label>
              <input class="input" [value]="today | date: 'dd/MM/yyyy'" disabled />
            </div>
          </div>
          @if (docType() === 'NOTA_VENTA') {
            <p class="mt-2 flex items-center gap-1.5 text-xs text-stone-500" animate.enter="anim-fade-in"><app-admin-icon name="warning" cls="h-3.5 w-3.5 text-amber-600" /> La nota de venta es un comprobante interno: no se envía a SUNAT.</p>
          }
        </section>

        <!-- 2. Detalle -->
        <section>
          <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h3 class="step !mb-0"><span>2</span> Detalle de productos</h3>
            <div class="scan">
              <app-admin-icon name="barcode" cls="h-4 w-4 shrink-0 text-stone-500" />
              <input #scanBox class="min-w-0 flex-1 bg-transparent font-mono text-sm outline-none" placeholder="Escanea el código de barras o el lote y Enter"
                     (keydown.enter)="$event.preventDefault(); scan(scanBox)" aria-label="Escanear código de barras" />
              @if (scanning()) { <span class="h-3.5 w-3.5 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
            </div>
          </div>
          @if (scanMsg(); as m) {
            <p class="-mt-1 mb-2 text-xs" [class.text-emerald-700]="m.ok" [class.text-red-600]="!m.ok" animate.enter="anim-rise-in">{{ m.text }}</p>
          }
          <div class="rounded border border-stone-200">
            <div class="hidden grid-cols-[minmax(0,1fr)_6rem_11rem_13rem_6.5rem_7rem_2.5rem] gap-3 border-b border-stone-200 bg-stone-50 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500 lg:grid">
              <span>Producto</span><span>Cantidad</span>
              <span class="flex items-center gap-1">Precio unit. con IGV <span class="cursor-help normal-case" appTooltip="Por defecto el más caro de los precios asignados al producto (listas vigentes y precio base). Puedes elegir otro o escribirlo.">ⓘ</span></span>
              <span class="flex items-center gap-1">Afectación IGV <span class="cursor-help normal-case" appTooltip="Tipo de afectación SUNAT (Catálogo 07). Se toma del producto; puedes cambiarla para esta venta.">ⓘ</span></span>
              <span class="text-right">IGV</span><span class="text-right">Subtotal</span><span></span>
            </div>
            @for (l of lines(); track l.bale.id; let i = $index) {
              <div class="border-b border-stone-100 px-3 py-3 last:border-b-0" animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_6rem_11rem_13rem_6.5rem_7rem_2.5rem] lg:items-start">
                  <div class="min-w-0 lg:pt-1">
                    <span class="label lg:hidden">Producto</span>
                    <div class="truncate"><span class="font-mono text-xs text-stone-500">{{ l.bale.code }}</span><span class="ml-1.5 font-medium text-stone-900">{{ l.bale.name }}</span></div>
                    <div class="text-xs text-stone-500">Stock aquí {{ l.bale.stock }}{{ l.bale.barcode ? ' · ' + l.bale.barcode : '' }}</div>
                  </div>
                  <div>
                    <span class="label lg:hidden">Cantidad</span>
                    <input class="input text-right" type="number" min="1" step="1" [max]="l.bale.stock" [ngModel]="l.quantity" [ngModelOptions]="{ standalone: true }"
                           (ngModelChange)="setQty(l, $event)" [class.is-invalid]="l.quantity < 1 || l.quantity > l.bale.stock" [attr.aria-label]="'Cantidad de ' + l.bale.name" />
                    @if (l.quantity > l.bale.stock) { <p class="msg" animate.enter="anim-rise-in">Solo hay {{ l.bale.stock }}.</p> }
                  </div>
                  <div>
                    <span class="label lg:hidden">Precio unit. con IGV</span>
                    <div class="relative">
                      <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                      <input class="input pl-7 text-right" type="number" min="0.01" step="0.01" [ngModel]="l.unitPrice" [ngModelOptions]="{ standalone: true }"
                             (ngModelChange)="setPrice(l, $event)" [class.is-invalid]="!(l.unitPrice > 0)" [attr.aria-label]="'Precio de ' + l.bale.name" />
                    </div>
                    @if (l.prices === null) {
                      <p class="hint">Cargando precios…</p>
                    } @else {
                      <select class="price-pick" [ngModel]="optionIndex(l)" [ngModelOptions]="{ standalone: true }" (ngModelChange)="pickPrice(l, $event)"
                              [attr.aria-label]="'Precios asignados a ' + l.bale.name">
                        @for (o of l.prices; track $index) { <option [ngValue]="$index">{{ o.price | currency: 'PEN' : 'S/ ' }} · {{ optionLabel(o) }}</option> }
                        @if (optionIndex(l) === -1) { <option [ngValue]="-1">Precio escrito a mano</option> }
                      </select>
                      @if (lineDiscount(l) > 0) { <p class="hint !text-amber-700">Desc. {{ lineDiscount(l) | currency: 'PEN' : 'S/ ' }} sobre {{ listPrice(l) | currency: 'PEN' : 'S/ ' }}</p> }
                    }
                  </div>
                  <div>
                    <span class="label lg:hidden">Afectación IGV</span>
                    <select class="input text-sm" [ngModel]="l.taxAffectationCode" [ngModelOptions]="{ standalone: true }" (ngModelChange)="l.taxAffectationCode = $event; touch()">
                      @for (a of affectations(); track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.description }}</option> }
                    </select>
                    <p class="mt-0.5 text-[11px]" [class.text-stone-400]="l.taxAffectationCode === defaultAffectation(l.bale)" [class.text-amber-700]="l.taxAffectationCode !== defaultAffectation(l.bale)">
                      {{ l.taxAffectationCode === defaultAffectation(l.bale) ? 'Del producto' : 'Cambiada (el producto dice ' + defaultAffectation(l.bale) + ')' }}</p>
                  </div>
                  <div class="text-right tabular-nums lg:pt-2.5">
                    <span class="label lg:hidden">IGV</span>
                    <span [class.text-stone-400]="!calc()[i]?.igv">{{ calc()[i]?.igv ?? 0 | currency: 'PEN' : 'S/ ' }}</span>
                  </div>
                  <div class="text-right font-semibold tabular-nums lg:pt-2.5">
                    <span class="label lg:hidden">Subtotal</span>
                    {{ calc()[i]?.subtotal ?? 0 | currency: 'PEN' : 'S/ ' }}
                  </div>
                  <div class="flex justify-end lg:pt-1">
                    <button type="button" class="icon-btn hover:!text-red-700" appTooltip="Quitar este producto" (click)="removeLine(l)"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                  </div>
                </div>

                <!-- Lote que sale -->
                @if (l.bale.lotControl) {
                  <div class="lots mt-3">
                    @if (l.lots === null) {
                      <p class="text-xs text-stone-500">Cargando lotes…</p>
                    } @else if (!l.lots.length) {
                      <p class="text-xs text-red-600">No hay lotes con stock en esta tienda.</p>
                    } @else {
                      <div class="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span class="flex items-center gap-1.5 font-semibold text-violet-800">
                          <app-admin-icon name="layers" cls="h-3.5 w-3.5" /> Sale del lote
                          @if (l.manual) {
                            <span class="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">elegido por ti</span>
                            <button type="button" class="font-medium text-violet-700 underline hover:text-violet-950" (click)="setAuto(l)">Volver a automático</button>
                          } @else {
                            <span class="rounded-full bg-violet-100 px-2 py-0.5 font-semibold text-violet-800">automático · primero en vencer</span>
                            <span class="cursor-help font-normal text-stone-500" appTooltip="Sale primero el que vence antes; si no vencen, el más antiguo. Para elegir otro, cambia las cantidades.">ⓘ</span>
                          }
                        </span>
                        <span class="tabular-nums" [class.text-red-700]="!!lotError(l)" [class.text-stone-500]="!lotError(l)">{{ lotSum(l) }} de {{ l.quantity || 0 }} unid. asignadas</span>
                      </div>
                      <div class="grid gap-1.5 sm:grid-cols-2 2xl:grid-cols-3">
                        @for (x of l.lots; track x.lotId) {
                          <label class="lot" [class.lot-on]="taken(l, x) > 0" [class.lot-exp]="(x.daysToExpire ?? 1) < 0">
                            <span class="min-w-0 flex-1">
                              <span class="flex items-center gap-1.5">
                                <span class="font-mono text-xs font-bold text-violet-800">{{ x.code === 'SIN-LOTE' ? 'Sin lote' : x.code }}</span>
                                @if (x.first) { <span class="rounded bg-emerald-100 px-1 text-[9.5px] font-bold uppercase text-emerald-800">sale primero</span> }
                              </span>
                              <span class="block truncate text-[11px] text-stone-500">
                                @if (x.expiresAt) {
                                  <span [class.font-semibold]="(x.daysToExpire ?? 99) <= 30" [class.text-red-700]="(x.daysToExpire ?? 1) < 0" [class.text-amber-700]="(x.daysToExpire ?? 99) >= 0 && (x.daysToExpire ?? 99) <= 30">
                                    {{ (x.daysToExpire ?? 1) < 0 ? 'venció' : 'vence' }} {{ x.expiresAt | date: 'dd/MM/yy' }}
                                  </span> ·
                                } @else if (x.code !== 'SIN-LOTE') { ingresó {{ x.receivedDate | date: 'dd/MM/yy' }} · }
                                quedan {{ x.stock }}
                              </span>
                            </span>
                            <input class="lot-qty" type="number" min="0" [max]="x.stock" [ngModel]="taken(l, x)" [ngModelOptions]="{ standalone: true }"
                                   (ngModelChange)="pick(l, x, $event)" [attr.aria-label]="'Cantidad del lote ' + x.code" />
                          </label>
                        }
                      </div>
                      @if (lotError(l); as e) { <p class="msg">{{ e }}</p> }
                      @else if (skipWarning(l); as w) { <p class="mt-1.5 flex items-center gap-1 text-xs text-amber-700"><app-admin-icon name="warning" cls="h-3.5 w-3.5" /> {{ w }}</p> }
                    }
                  </div>
                }
              </div>
            } @empty {
              <div class="px-3 py-10 text-center text-sm" [class.text-stone-400]="!tried()" [class.text-red-600]="tried()">Escanea un código de barras o busca un producto para agregarlo.</div>
            }
          </div>

          <div class="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div class="relative w-full max-w-md">
              <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input class="input pl-9" name="baleQuery" placeholder="Agregar producto: código, nombre o código de barras" [ngModel]="baleQuery"
                     (ngModelChange)="baleQuery = $event; baleSearch$.next($event)" autocomplete="off" aria-label="Buscar producto" />
              @if (baleResults().length) {
                <ul class="dropdown">
                  @for (b of baleResults(); track b.id) {
                    <li><button type="button" [disabled]="b.stock === 0" (click)="addBale(b)">
                      <span class="min-w-0">
                        <span class="font-mono text-xs text-stone-500">{{ b.code }}</span>
                        <span class="ml-1 font-medium text-stone-900">{{ b.name }}</span>
                        @if (b.lotControl) { <span class="ml-1 rounded-full bg-violet-50 px-1.5 text-[10px] font-semibold text-violet-700">lotes</span> }
                      </span>
                      <span class="whitespace-nowrap text-xs" [class.text-red-600]="b.stock === 0" [class.text-stone-500]="b.stock > 0">
                        {{ b.price | currency: 'PEN' : 'S/ ' }} · stock {{ b.stock }}
                      </span>
                    </button></li>
                  }
                </ul>
              }
            </div>
            <dl class="totals">
              @if (sums().discount > 0) { <dt class="text-amber-700">Descuento</dt><dd class="!text-amber-700">− {{ sums().discount | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().taxed) { <dt>Op. gravadas</dt><dd>{{ sums().taxed | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().exempt) { <dt>Op. exoneradas</dt><dd>{{ sums().exempt | currency: 'PEN' : 'S/ ' }}</dd> }
              @if (sums().unaffected) { <dt>Op. inafectas</dt><dd>{{ sums().unaffected | currency: 'PEN' : 'S/ ' }}</dd> }
              <dt>IGV</dt><dd>{{ sums().igv | currency: 'PEN' : 'S/ ' }}</dd>
              <dt class="total">Total a cobrar</dt><dd class="total">{{ total() | currency: 'PEN' : 'S/ ' }}</dd>
            </dl>
          </div>
        </section>

        <!-- 3. Pago -->
        <section>
          <h3 class="step"><span>3</span> ¿Cómo te va a pagar el cliente?</h3>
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
              <!-- Pago inicial opcional -->
              <div class="rounded border border-stone-200 bg-stone-50/60 p-4">
                <label class="flex cursor-pointer items-center justify-between gap-4">
                  <span>
                    <span class="block text-sm font-semibold text-stone-900">Pago inicial (adelanto)</span>
                    <span class="block text-xs text-stone-500">Opcional. Lo que el cliente paga hoy; el resto queda como deuda.</span>
                  </span>
                  <input type="checkbox" class="peer sr-only" name="hasAdvance" [ngModel]="hasAdvance()" (ngModelChange)="toggleAdvance($event)" />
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
                      <label class="label" for="ns-due">Vence el</label>
                      <input id="ns-due" name="due" class="input" type="date" [min]="todayIso" [ngModel]="firstDue()" (ngModelChange)="firstDue.set($event)"
                             [class.is-invalid]="total() > 0 && !planOk()" />
                    </div>
                    <p class="pb-2 text-sm text-stone-500">
                      @if (dueDays() !== null) { {{ dueDays() === 0 ? 'Hoy' : 'En ' + dueDays() + ' días' }} · {{ firstDue() | date: 'EEEE d MMM' }} }
                    </p>
                  </div>
                  @if (total() > 0 && !planOk() && firstDue()) { <p class="msg">La fecha no puede ser antes de hoy.</p> }
                } @else {
                  <div animate.enter="anim-fade-in">
                    <div class="grid gap-4 sm:grid-cols-4">
                      <div>
                        <label class="label" for="ns-count">Número de cuotas</label>
                        <div class="flex items-center gap-1.5">
                          <button type="button" class="btn-ghost !px-3" (click)="stepCount(-1)" [disabled]="count() <= 1">−</button>
                          <input id="ns-count" name="count" class="input text-center font-bold" type="number" min="1" max="36" [ngModel]="count()" (ngModelChange)="setCount($event)" />
                          <button type="button" class="btn-ghost !px-3" (click)="stepCount(1)" [disabled]="count() >= 36">+</button>
                        </div>
                      </div>
                      <div>
                        <label class="label" for="ns-first">{{ count() > 1 ? 'Primera cuota vence' : 'Vence el' }}</label>
                        <input id="ns-first" name="first" class="input" type="date" [min]="todayIso" [ngModel]="firstDue()" (ngModelChange)="firstDue.set($event)" />
                      </div>
                      @if (count() > 1) {
                        <div animate.enter="anim-fade-in">
                          <label class="label" for="ns-every">Frecuencia</label>
                          <select id="ns-every" name="every" class="input" [ngModel]="every()" (ngModelChange)="every.set($event)">
                            <option value="MES">Mensual</option><option value="QUINCENA">Cada 15 días</option>
                            <option value="SEMANA">Semanal</option><option value="DIAS">Cada N días…</option>
                          </select>
                        </div>
                        @if (every() === 'DIAS') {
                          <div animate.enter="anim-fade-in">
                            <label class="label" for="ns-days">Cada cuántos días</label>
                            <input id="ns-days" name="everyDays" class="input" type="number" min="1" max="365" [ngModel]="everyDays()" (ngModelChange)="everyDays.set(+$event || 30)" />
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
                                <input class="input !py-1 text-sm" type="date" [value]="c.dueDate" [min]="todayIso" (change)="editPlan(i, 'dueDate', $any($event.target).value)" />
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
                            <a routerLink="/admin/receivables" class="normal-case tracking-normal text-blue-700 hover:underline">Ver cuentas por cobrar →</a></p>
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
                                            [appTooltip]="d.due ? 'Cuota ' + d.due.n + ': S/ ' + d.due.amount.toFixed(2) : d.issue ? 'Fecha de la venta' : ''">{{ d.day }}</span>
                                    } @else { <span></span> }
                                  }
                                </div>
                              </div>
                            }
                          </div>
                          <p class="mt-1 flex gap-3 text-[11px] text-stone-500">
                            <span class="flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-sm bg-stone-900"></span> Cuota</span>
                            <span class="flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-sm ring-1 ring-orange-400"></span> Venta</span>
                          </p>
                        </div>
                      </div>
                    } @else if (total() <= 0) {
                      <p class="mt-4 text-sm text-stone-500">Agrega productos para armar el calendario de cuotas.</p>
                    }
                  </div>
                }
              </div>
            </div>
          }

          <ng-template #payList>
            <div class="space-y-2">
              @for (p of payments(); track p; let i = $index) {
                <div class="grid gap-2 rounded border border-stone-200 bg-white p-3 sm:grid-cols-[12rem_9rem_minmax(0,1fr)_auto] sm:items-start"
                     animate.enter="anim-rise-in" animate.leave="anim-collapse-out">
                  <div>
                    <span class="label">Forma de pago</span>
                    <select class="input" [ngModel]="p.methodId" [ngModelOptions]="{ standalone: true }" (ngModelChange)="setMethod(p, $event)"
                            [class.is-invalid]="(p.touched || tried()) && !p.methodId" aria-label="Forma de pago">
                      <option [ngValue]="null" disabled>Elige…</option>
                      @for (m of methods(); track m.id) { <option [ngValue]="m.id">{{ m.name }}</option> }
                    </select>
                  </div>
                  <div>
                    <span class="label">Monto</span>
                    <div class="relative">
                      <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                      <input class="input pl-7 text-right" type="number" min="0.01" step="0.01" [ngModel]="p.amount" [ngModelOptions]="{ standalone: true }"
                             (ngModelChange)="setAmount(p, $event)" [class.is-invalid]="(p.touched || tried()) && !((p.amount ?? 0) > 0)" aria-label="Monto" />
                    </div>
                  </div>
                  <div>
                    <span class="label">N.° de operación @if (needsRef(p)) { <span class="text-red-600">*</span> }</span>
                    <div class="relative">
                      <input class="input pr-8 font-mono" maxlength="60" [ngModel]="p.reference" [ngModelOptions]="{ standalone: true }" (ngModelChange)="setReference(p, $event)"
                             [placeholder]="needsRef(p) ? 'Ej. 00123456' : 'No aplica'" [class.is-invalid]="!!refError(p)" aria-label="N.° de operación" />
                      <span class="absolute right-2.5 top-1/2 -translate-y-1/2">
                        @if (p.refState === 'checking') { <span class="block h-4 w-4 rounded-full border-2 border-stone-300 border-t-blue-600 anim-spin"></span> }
                        @else if (needsRef(p) && p.refState === 'ok' && p.reference.trim()) {
                          <span class="text-emerald-600" appTooltip="N.° de operación disponible" animate.enter="anim-pop-in"><app-admin-icon name="check-circle" cls="h-4 w-4" /></span>
                        }
                      </span>
                    </div>
                    @if (refError(p); as e) { <p class="msg" animate.enter="anim-rise-in">{{ e }}</p> }
                  </div>
                  <div class="flex gap-1 sm:pt-6">
                    @if (condition() === 'CONTADO') {
                      <button type="button" class="icon-btn" appTooltip="Completar con lo que falta" (click)="fillRemaining(p)" [disabled]="remaining() <= 0">
                        <app-admin-icon name="check" cls="h-4 w-4" />
                      </button>
                    }
                    <button type="button" class="icon-btn hover:!text-red-700" appTooltip="Quitar este pago" (click)="removePayment(i)" [disabled]="payments().length === 1">
                      <app-admin-icon name="trash" cls="h-4 w-4" />
                    </button>
                  </div>
                </div>
              }
            </div>
            @if (duplicateRef(); as d) { <p class="msg mt-2" animate.enter="anim-rise-in">El n.° de operación {{ d }} está repetido en esta venta.</p> }

            <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
              <button type="button" class="btn-ghost" (click)="addPayment()" [disabled]="payments().length >= 10">
                <app-admin-icon name="plus" cls="h-4 w-4" /> Agregar otra forma de pago
              </button>
              @if (condition() === 'CREDITO') {
                <p class="text-sm" [class.text-red-700]="paidSum() >= total() && total() > 0">
                  Adelanto <b>{{ paidSum() | currency: 'PEN' : 'S/ ' }}</b> · saldo a crédito <b>{{ balance() | currency: 'PEN' : 'S/ ' }}</b>
                  @if (paidSum() >= total() && total() > 0) { <span class="block text-xs">El adelanto debe ser menor al total; si paga todo, es una venta al contado.</span> }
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
              <div class="mt-3 flex flex-wrap items-end gap-4 rounded border border-stone-200 bg-stone-50 p-3" animate.enter="anim-rise-in">
                <div class="w-44">
                  <label class="label" for="ns-cash">Efectivo recibido</label>
                  <div class="relative">
                    <span class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-stone-400">S/</span>
                    <input id="ns-cash" name="cash" class="input pl-7 text-right" type="number" min="0" step="0.01" [ngModel]="cashReceived()" (ngModelChange)="cashReceived.set(+$event || 0)" />
                  </div>
                </div>
                <div class="pb-1.5 text-sm">
                  Vuelto
                  @if (cashReceived() > 0) {
                    <b class="ml-1 text-lg tabular-nums" [class.text-red-600]="change() < 0">{{ change() | currency: 'PEN' : 'S/ ' }}</b>
                    @if (change() < 0) { <span class="ml-1 text-xs text-red-600">falta efectivo</span> }
                  } @else { <span class="ml-1 text-stone-400">—</span> }
                </div>
              </div>
              <p class="mt-2 text-xs text-stone-500">El cobro en efectivo entra a la caja: debe haber una caja abierta en esta sucursal.</p>
            }
          </ng-template>
        </section>

        <div>
          <label class="label" for="ns-notes">Observaciones</label>
          <textarea id="ns-notes" name="notes" class="input" rows="2" [(ngModel)]="notes" maxlength="500" placeholder="Opcional (aparece en el comprobante)"></textarea>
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
          <a routerLink="/admin/orders" class="btn-ghost">Cancelar</a>
          <button type="submit" class="btn-primary min-w-40" [disabled]="saving() || checking()">
            @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> Emitiendo… }
            @else { <app-admin-icon name="check" cls="h-4 w-4" /> Emitir {{ shortLabel[docType()].toLowerCase() }} }
          </button>
        </div>
      </footer>
    </form>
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
    .dropdown {
      position: absolute; z-index: 20; margin-top: 0.25rem; max-height: 18rem; width: 100%; overflow: auto;
      border: 1px solid #d6d3d1; border-radius: 4px; background: #fff; box-shadow: 0 12px 28px rgba(28, 25, 23, 0.14);
    }
    .dropdown button { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 0.75rem; text-align: left; font-size: 13.5px; }
    .dropdown button:hover:not(:disabled) { background: #f5f5f4; }
    .dropdown button:disabled { opacity: 0.4; cursor: not-allowed; }
    .price-pick {
      margin-top: 0.3rem; width: 100%; border: 1px solid #e7e5e4; border-radius: 4px; background: #fafaf9;
      padding: 0.2rem 0.35rem; font-size: 11.5px; color: #44403c; cursor: pointer;
    }
    .price-pick:hover, .price-pick:focus { border-color: #a8a29e; background: #fff; outline: none; }
    .lots { border-radius: 4px; border: 1px solid #ede9fe; background: rgba(245, 243, 255, 0.55); padding: 0.55rem 0.75rem; }
    .lot {
      display: flex; align-items: center; gap: 0.5rem; border: 1px solid #e7e5e4; border-radius: 4px; background: #fff;
      padding: 0.35rem 0.4rem 0.35rem 0.6rem; cursor: pointer; transition: border-color 0.15s, box-shadow 0.15s;
    }
    .lot:hover { border-color: #a78bfa; }
    .lot-on { border-color: #7c3aed; box-shadow: inset 3px 0 0 #7c3aed; }
    .lot-exp { background: #fef2f2; }
    .lot-qty {
      width: 3.6rem; height: 1.9rem; border: 1px solid #a8a29e; border-radius: 4px; padding: 0 0.35rem; text-align: right;
      font-weight: 700; font-variant-numeric: tabular-nums; outline: none;
    }
    .lot-qty:focus { border-color: #7c3aed; box-shadow: 0 0 0 3px rgba(124, 58, 237, 0.18); }
    .totals { display: grid; min-width: 18rem; grid-template-columns: 1fr auto; gap: 0.25rem 1.5rem; font-size: 13.5px; color: #57534e; }
    .totals dd { text-align: right; font-variant-numeric: tabular-nums; color: #1c1917; }
    .totals .total { margin-top: 0.35rem; border-top: 1px solid #e7e5e4; padding-top: 0.45rem; font-size: 1.05rem; font-weight: 700; color: #0c0a09; }
  `,
})
export class NewSalePage implements OnInit {
  private api = inject(ApiService);
  private branch = inject(BranchService);
  private router = inject(Router);
  private readonly scanBox = viewChild<ElementRef<HTMLInputElement>>('scanBox');

  protected readonly Math = Math;
  protected readonly week = WEEK;
  readonly isRuc = isRuc;
  readonly today = new Date();
  readonly todayIso = todayIso();
  readonly docTypes: SaleDocumentType[] = ['BOLETA', 'FACTURA', 'NOTA_VENTA'];
  readonly shortLabel: Record<SaleDocumentType, string> = { BOLETA: 'Boleta', FACTURA: 'Factura', NOTA_VENTA: 'Nota de venta' };

  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  /** Se intentó emitir: se marcan en rojo los campos que faltan. */
  readonly tried = signal(false);
  /** Cambia con cada edición de líneas o pagos (los objetos se editan en su lugar). */
  private readonly version = signal(0);

  // Comprobante
  readonly series = signal<DocumentSeries[]>([]);
  readonly docType = signal<SaleDocumentType>('BOLETA');
  readonly seriesId = signal<number | null>(null);
  notes = '';
  /** Stock en la sucursal actual (por id de fardo). */
  private readonly branchStock = signal(new Map<number, number>());
  readonly seriesOfType = computed(() => this.series().filter((s) =>
    s.active && s.documentType === this.docType() && (this.branch.currentId() === null || s.branchId === this.branch.currentId())));
  readonly selectedSeries = computed(() => this.series().find((s) => s.id === this.seriesId()) ?? null);
  readonly docLabel = computed(() => SALE_DOCUMENT_LABELS[this.docType()]);

  // Cliente
  readonly customer = signal<Customer | null>(null);
  readonly customerResults = signal<Customer[]>([]);
  readonly newCustomer = signal(false);
  readonly customerSearch$ = new Subject<string>();
  customerQuery = '';
  nc = { documentNumber: '', fullName: '', phone: '', address: '' };

  // Productos
  readonly lines = signal<Line[]>([]);
  readonly affectations = signal<TaxAffectation[]>([]);
  readonly baleResults = signal<Bale[]>([]);
  readonly baleSearch$ = new Subject<string>();
  baleQuery = '';
  readonly scanning = signal(false);
  readonly scanMsg = signal<{ ok: boolean; text: string } | null>(null);

  private readonly affMap = computed(() => new Map(this.affectations().map((a) => [a.code, a])));

  /** Subtotal e IGV por línea según su afectación (el precio ya incluye IGV si es gravado). */
  readonly calc = computed(() => {
    this.version();
    return this.lines().map((l) => {
      const subtotal = round2((l.quantity || 0) * (l.unitPrice || 0));
      const a = this.affMap().get(l.taxAffectationCode);
      const type = a?.igvType ?? 'GRAVADO';
      const igv = type === 'GRAVADO' ? round2(subtotal - subtotal / (1 + (a?.rate ?? 18) / 100)) : 0;
      return { subtotal, igv, type };
    });
  });
  readonly sums = computed(() => {
    const s = { taxed: 0, exempt: 0, unaffected: 0, igv: 0, discount: 0 };
    for (const c of this.calc()) {
      if (c.type === 'GRAVADO') s.taxed += c.subtotal - c.igv;
      else if (c.type === 'EXONERADO') s.exempt += c.subtotal;
      else s.unaffected += c.subtotal;
      s.igv += c.igv;
    }
    for (const l of this.lines()) s.discount += Math.max(0, this.lineDiscount(l));
    return { taxed: round2(s.taxed), exempt: round2(s.exempt), unaffected: round2(s.unaffected), igv: round2(s.igv), discount: round2(s.discount) };
  });
  readonly total = computed(() => round2(this.calc().reduce((t, c) => t + c.subtotal, 0)));

  // Pago
  readonly methods = signal<PaymentMethodConfig[]>([]);
  readonly condition = signal<PaymentCondition>('CONTADO');
  readonly payments = signal<PayLine[]>([this.payLine(null, null)]);
  readonly cashReceived = signal(0);
  readonly hasAdvance = signal(false);
  readonly split = signal(false);
  readonly count = signal(3);
  readonly firstDue = signal(inDays(30));
  readonly every = signal<Every>('MES');
  readonly everyDays = signal(30);

  readonly paidSum = computed(() => {
    this.version();
    return round2(this.payments().reduce((t, p) => t + (Number(p.amount) || 0), 0));
  });
  readonly remaining = computed(() => round2(this.total() - this.paidSum()));
  readonly paidPct = computed(() => (this.total() > 0 ? Math.min(100, (this.paidSum() / this.total()) * 100) : 0));
  /** Se cobra algo al emitir: al contado, o al crédito con adelanto. */
  readonly withPayments = computed(() => this.condition() === 'CONTADO' || this.hasAdvance());
  /** Lo que queda como deuda: el total menos el adelanto. */
  readonly balance = computed(() => round2(this.total() - (this.hasAdvance() ? this.paidSum() : 0)));
  readonly dueDays = computed(() => {
    const due = this.firstDue();
    if (!due) return null;
    return Math.round((new Date(due + 'T00:00:00').getTime() - new Date(this.todayIso + 'T00:00:00').getTime()) / 86400000);
  });
  readonly hasCash = computed(() => {
    this.version();
    return this.payments().some((p) => this.method(p)?.kind === 'EFECTIVO' && (p.amount ?? 0) > 0);
  });
  readonly change = computed(() => {
    this.version();
    const cash = this.payments().filter((p) => this.method(p)?.kind === 'EFECTIVO').reduce((t, p) => t + (Number(p.amount) || 0), 0);
    return round2(this.cashReceived() - cash);
  });
  readonly duplicateRef = computed(() => {
    this.version();
    const seen = new Set<string>();
    for (const p of this.payments()) {
      const ref = p.reference.trim().toUpperCase();
      if (!ref) continue;
      const key = p.methodId + '|' + ref;
      if (seen.has(key)) return p.reference.trim();
      seen.add(key);
    }
    return null;
  });
  readonly checking = computed(() => {
    this.version();
    return this.payments().some((p) => p.refState === 'checking');
  });

  // Cuotas
  readonly plan = signal<PlanRow[]>([]);
  readonly planSum = computed(() => round2(this.plan().reduce((t, c) => t + (Number(c.amount) || 0), 0)));
  readonly planOrderBad = computed(() => this.plan().some((c, i, a) => i > 0 && c.dueDate < a[i - 1].dueDate));
  readonly planOk = computed(() => {
    const p = this.plan();
    return p.length > 0 && p.every((c) => c.dueDate && c.amount > 0 && c.dueDate >= this.todayIso)
      && !this.planOrderBad() && Math.abs(this.planSum() - this.balance()) <= 0.05;
  });
  readonly months = computed(() => calendarMonths(this.plan(), this.todayIso));
  private readonly planKey = computed(() =>
    [this.balance(), this.count(), this.firstDue(), this.every(), this.everyDays(), this.condition(), this.split()].join('|'));

  constructor() {
    // Rehace el calendario solo si cambian saldo, cuotas, fechas o frecuencia (no al editar una cuota a mano)
    effect(() => {
      this.planKey();
      untracked(() => {
        const balance = this.balance();
        this.plan.set(this.condition() !== 'CREDITO' || balance <= 0 ? []
          : this.split() ? buildPlan(balance, this.count(), this.firstDue(), this.every(), this.everyDays())
          : this.firstDue() ? [{ dueDate: this.firstDue(), amount: balance }] : []);
      });
    });
    // Al contado, un único pago que no se tocó sigue al total
    effect(() => {
      const total = this.total();
      untracked(() => {
        const ps = this.payments();
        if (this.condition() === 'CONTADO' && ps.length === 1 && ps[0].auto && ps[0].amount !== (total || null)) {
          ps[0].amount = total || null;
          this.touch();
        }
      });
    });
  }

  ngOnInit() {
    forkJoin({
      series: this.api.documentSeries(),
      methods: this.api.paymentMethods(true),
      affectations: this.api.taxAffectations(true),
      stock: this.api.branchStock(),
    }).subscribe({
      next: (r) => {
        this.series.set(r.series);
        this.pickDefaultSeries();
        this.methods.set(r.methods);
        this.affectations.set(r.affectations.filter((a) => a.onerous));
        this.branchStock.set(new Map(r.stock.map((x) => [x.baleId, x.stock])));
        const first = r.methods.find((m) => m.kind === 'EFECTIVO') ?? r.methods[0];
        const p = this.payments()[0];
        if (first && p && p.methodId === null) p.methodId = first.id;
        this.touch();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
    this.customerSearch$
      .pipe(debounceTime(250), distinctUntilChanged(), switchMap((q) => this.api.customers({ q, size: 8 }).pipe(map((p) => ({ q, p })))))
      .subscribe(({ q, p }) => {
        const list = this.customerQuery.trim() ? p.content.filter((c) => c.active) : [];
        this.customerResults.set(list);
        // Un DNI/RUC que no está en la base: se busca en SUNAT y se registra
        const doc = lookupableDocument(q);
        if (!list.length && doc && q === this.customerQuery) this.lookupCustomer(doc);
      });
    this.baleSearch$
      .pipe(debounceTime(250), distinctUntilChanged(), switchMap((q) => this.api.bales({ q, active: true, size: 10 })))
      // El stock que se muestra y se controla es el de la sucursal en la que se vende
      .subscribe((p) => this.baleResults.set(this.baleQuery.trim() ? p.content.map((b) => this.here(b)) : []));
    setTimeout(() => this.scanBox()?.nativeElement.focus(), 300);
  }

  private here(b: Bale): Bale {
    return { ...b, stock: this.branchStock().get(b.id) ?? 0 };
  }

  touch() {
    this.version.update((v) => v + 1);
  }

  setDocType(t: SaleDocumentType) {
    this.docType.set(t);
    this.pickDefaultSeries();
  }

  private pickDefaultSeries() {
    const list = this.seriesOfType();
    this.seriesId.set((list.find((s) => s.isDefault) ?? list[0])?.id ?? null);
  }

  // ---- cliente
  pickCustomer(c: Customer) {
    this.customer.set(c);
    this.customerResults.set([]);
    this.customerQuery = '';
    if (isRuc(c.documentNumber) && this.docType() === 'BOLETA') this.setDocType('FACTURA');
    if (!isRuc(c.documentNumber) && this.docType() === 'FACTURA') this.setDocType('BOLETA');
  }

  clearCustomer() {
    this.customer.set(null);
    this.customerNotice.set(null);
  }

  readonly customerNotice = signal<{ kind: 'busy' | 'ok' | 'warn'; text: string } | null>(null);
  private lookupDoc = '';

  private lookupCustomer(doc: string) {
    this.lookupDoc = doc;
    this.customerNotice.set({ kind: 'busy', text: `Buscando ${doc.length === 11 ? 'RUC' : 'DNI'} ${doc} en SUNAT…` });
    this.api.lookupCustomer(doc).subscribe({
      next: (r) => {
        if (this.lookupDoc !== doc) return;
        const c = r.entity;
        if (r.found && c) {
          if (c.active === false) {
            this.customerNotice.set({ kind: 'warn', text: `${c.fullName} está desactivado: actívalo en Clientes.` });
            return;
          }
          this.pickCustomer(c);
          const how = r.source === 'SUNAT' ? `Traído de SUNAT y registrado: ${c.fullName}` : `Ya estaba registrado: ${c.fullName}`;
          this.customerNotice.set({ kind: r.warning ? 'warn' : 'ok', text: how + (r.warning ? ` · ${r.warning}` : '') });
        } else {
          this.startNewCustomer();
          this.customerNotice.set({ kind: 'warn', text: r.message ?? 'No se encontró en SUNAT: completa sus datos.' });
        }
      },
      error: (e) => {
        if (this.lookupDoc === doc) this.customerNotice.set({ kind: 'warn', text: errorMessage(e) });
      },
    });
  }

  /** En el formulario de nuevo cliente: con un DNI/RUC válido se completan nombre y dirección desde SUNAT. */
  onNcDocument(value: string) {
    this.nc.documentNumber = value;
    const doc = lookupableDocument(value);
    if (!doc || this.nc.fullName.trim() || this.lookupDoc === 'nc:' + doc) return;
    this.lookupDoc = 'nc:' + doc;
    this.customerNotice.set({ kind: 'busy', text: 'Buscando en SUNAT…' });
    this.api.consultDocument(doc).subscribe({
      next: (r) => {
        if (this.lookupDoc !== 'nc:' + doc || this.nc.documentNumber !== doc) return;
        if (r.found && r.data) {
          this.nc.fullName = r.data.name.slice(0, 150);
          if (r.data.address && !this.nc.address) this.nc.address = r.data.address.slice(0, 255);
          this.customerNotice.set({ kind: r.warning ? 'warn' : 'ok', text: 'Datos traídos de SUNAT' + (r.warning ? ` · ${r.warning}` : '') });
        } else {
          this.customerNotice.set({ kind: 'warn', text: r.message ?? 'No se encontró en SUNAT: completa sus datos.' });
        }
      },
      error: () => this.customerNotice.set({ kind: 'warn', text: 'No se pudo consultar SUNAT: completa sus datos.' }),
    });
  }

  startNewCustomer() {
    this.nc = { documentNumber: this.customerQuery.replace(/\D/g, '').slice(0, 11), fullName: '', phone: '', address: '' };
    this.customerNotice.set(null);
    this.newCustomer.set(true);
  }

  saveCustomer() {
    this.error.set(null);
    this.api
      .saveCustomer({
        documentNumber: this.nc.documentNumber.trim(),
        fullName: this.nc.fullName.trim(),
        phone: this.nc.phone || undefined,
        address: this.nc.address || undefined,
        active: true,
      })
      .subscribe({
        next: (c) => {
          this.newCustomer.set(false);
          this.pickCustomer(c);
        },
        error: (e) => this.error.set(errorMessage(e)),
      });
  }

  // ---- lectora de código de barras
  scan(box: HTMLInputElement) {
    const code = box.value.trim();
    if (!code || this.scanning()) return;
    this.scanning.set(true);
    this.api.scanCode(code).subscribe({
      next: (r) => {
        this.scanning.set(false);
        box.value = '';
        const b = this.here(r.bale);
        if (!b.active) {
          this.scanMsg.set({ ok: false, text: `${b.code} está inactivo.` });
          return;
        }
        const added = this.addBale(b, r.lotId);
        if (added) this.scanMsg.set({ ok: true, text: `${b.code} · ${b.name}${r.lotCode ? ' · lote ' + r.lotCode : ''}: ${added.quantity} unidad(es)` });
        box.focus();
      },
      error: (e) => {
        this.scanning.set(false);
        box.select();
        this.scanMsg.set({ ok: false, text: errorMessage(e) });
      },
    });
  }

  // ---- productos
  /** Afectación por defecto del producto (si no se usa en ventas, la del grupo; si no, gravado). */
  defaultAffectation(b: Bale) {
    const c = b.taxAffectationCode ?? '10';
    const ok = (x: string) => this.affMap().has(x);
    if (ok(c)) return c;
    const group = c[0] + '0';
    return ok(group) ? group : '10';
  }

  /** Agrega el producto (o suma 1 si ya está). Con {@code lotId} (lote escaneado) esa unidad sale de ese lote. */
  addBale(b: Bale, lotId: number | null = null): Line | null {
    this.baleQuery = '';
    this.baleResults.set([]);
    const existing = this.lines().find((l) => l.bale.id === b.id);
    if (existing) {
      if (existing.quantity >= existing.bale.stock) {
        this.scanMsg.set({ ok: false, text: `Solo hay ${existing.bale.stock} de ${b.code} en esta tienda.` });
        return null;
      }
      if (lotId && existing.lots) {
        if (!existing.manual) this.freeze(existing);
        existing.picks[lotId] = (existing.picks[lotId] ?? 0) + 1;
      }
      existing.quantity += 1;
      this.changed();
      return existing;
    }
    if (b.stock <= 0) {
      this.scanMsg.set({ ok: false, text: `No hay stock de ${b.code} en esta tienda.` });
      return null;
    }
    const line: Line = {
      bale: b, quantity: 1, unitPrice: b.price, prices: null, taxAffectationCode: this.defaultAffectation(b),
      lots: b.lotControl ? null : [], picks: {}, manual: false,
    };
    this.lines.update((ls) => [...ls, line]);
    forkJoin({
      prices: this.api.priceOptions(b.id),
      lots: b.lotControl ? this.api.lotsForSale(b.id) : of([] as SaleLot[]),
    }).subscribe({
      next: ({ prices, lots }) => {
        line.prices = prices;
        // Por defecto, el más caro de los precios asignados
        if (prices.length && line.unitPrice === b.price) line.unitPrice = prices[0].price;
        line.lots = lots;
        if (lotId && lots.some((x) => x.lotId === lotId)) {
          line.manual = true;
          line.picks = { [lotId]: line.quantity };
        }
        this.changed();
      },
      error: (e) => {
        line.prices = [];
        line.lots = [];
        this.error.set(errorMessage(e));
        this.changed();
      },
    });
    return line;
  }

  removeLine(l: Line) {
    this.lines.update((ls) => ls.filter((x) => x !== l));
  }

  setQty(l: Line, v: number) {
    l.quantity = Math.max(0, Math.floor(Number(v) || 0));
    if (l.manual) {
      // si la cantidad bajó por debajo de lo elegido, se recorta desde el último lote
      let extra = Object.values(l.picks).reduce((t, q) => t + q, 0) - l.quantity;
      for (const x of [...(l.lots ?? [])].reverse()) {
        if (extra <= 0) break;
        const q = Math.min(extra, l.picks[x.lotId] ?? 0);
        l.picks[x.lotId] = (l.picks[x.lotId] ?? 0) - q;
        extra -= q;
      }
    }
    this.changed();
  }

  setPrice(l: Line, v: number) {
    l.unitPrice = Number(v) || 0;
    this.changed();
  }

  // ---- precios asignados
  optionLabel(o: PriceOption) {
    if (o.source === 'BASE') return 'Precio base del producto';
    return (o.source === 'LOTE' ? 'lote ' + o.lotCode + ' · ' : '') + o.priceListCode + ' ' + (o.priceListName ?? '');
  }

  optionIndex(l: Line) {
    return (l.prices ?? []).findIndex((o) => Math.abs(o.price - l.unitPrice) < 0.005);
  }

  pickPrice(l: Line, i: number) {
    const o = l.prices?.[i];
    if (!o) return;
    l.unitPrice = o.price;
    this.changed();
  }

  /** Precio de referencia: el asignado que se cobra o, si se escribió otro, el más caro (el de por defecto). */
  listPrice(l: Line) {
    const i = this.optionIndex(l);
    return i >= 0 ? l.prices![i].price : (l.prices?.[0]?.price ?? l.bale.price);
  }

  lineDiscount(l: Line) {
    return round2((this.listPrice(l) - (l.unitPrice || 0)) * (l.quantity || 0));
  }

  // ---- lotes (FEFO: primero el que vence antes; si no vencen, el más antiguo)
  private auto(l: Line): Use[] {
    let left = l.quantity;
    const out: Use[] = [];
    for (const lot of l.lots ?? []) {
      if (left <= 0) break;
      const q = Math.min(left, lot.stock);
      if (q > 0) out.push({ lot, qty: q });
      left -= q;
    }
    return out;
  }

  /** Lo que sale de cada lote: lo elegido a mano o el reparto automático. */
  uses(l: Line): Use[] {
    if (!l.manual) return this.auto(l);
    return (l.lots ?? []).filter((x) => (l.picks[x.lotId] ?? 0) > 0).map((x) => ({ lot: x, qty: l.picks[x.lotId] }));
  }

  taken(l: Line, x: SaleLot) {
    return this.uses(l).find((u) => u.lot.lotId === x.lotId)?.qty ?? 0;
  }

  lotSum(l: Line) {
    return this.uses(l).reduce((t, u) => t + u.qty, 0);
  }

  /** Cambiar la cantidad de un lote pasa a elección manual (se parte del reparto automático). */
  pick(l: Line, x: SaleLot, v: number) {
    if (!l.manual) this.freeze(l);
    l.picks[x.lotId] = Math.max(0, Math.floor(Number(v) || 0));
    this.changed();
  }

  private freeze(l: Line) {
    l.picks = Object.fromEntries(this.auto(l).map((u) => [u.lot.lotId, u.qty]));
    l.manual = true;
  }

  setAuto(l: Line) {
    l.manual = false;
    l.picks = {};
    this.changed();
  }

  lotError(l: Line): string | null {
    if (!l.bale.lotControl || !l.lots) return null;
    const over = this.uses(l).find((u) => u.qty > u.lot.stock);
    if (over) return `Del lote ${over.lot.code} solo quedan ${over.lot.stock}.`;
    const sum = this.lotSum(l);
    if (sum !== l.quantity) return l.manual
      ? `Los lotes suman ${sum} y la línea tiene ${l.quantity}: ajusta las cantidades.`
      : `En los lotes de esta tienda solo hay ${sum}.`;
    return null;
  }

  /** Aviso si se vende de un lote dejando otro que vence antes. */
  skipWarning(l: Line): string | null {
    if (!l.manual || !l.lots) return null;
    const used = this.uses(l);
    if (!used.length) return null;
    const lastIdx = Math.max(...used.map((u) => l.lots!.indexOf(u.lot)));
    const skipped = l.lots.slice(0, lastIdx).find((x) => this.taken(l, x) < x.stock);
    if (!skipped) return null;
    return skipped.expiresAt
      ? `El lote ${skipped.code} vence antes (${skipped.expiresAt.split('-').reverse().join('/')}): lo normal es venderlo primero.`
      : `El lote ${skipped.code} es más antiguo: lo normal es venderlo primero.`;
  }

  private changed() {
    this.lines.update((ls) => [...ls]);
    this.touch();
  }

  // ---- pagos
  private payLine(methodId: number | null, amount: number | null, auto = true): PayLine {
    return { methodId, amount, reference: '', refState: 'idle', refMsg: null, touched: false, auto };
  }

  private method(p: PayLine) {
    return this.methods().find((m) => m.id === p.methodId);
  }

  needsRef(p: PayLine) {
    return !!this.method(p)?.requiresReference;
  }

  refError(p: PayLine): string | null {
    if (p.refState === 'taken') return p.refMsg;
    if (this.needsRef(p) && !p.reference.trim() && (p.touched || this.tried())) return 'Ingresa el n.° de operación.';
    return null;
  }

  setMethod(p: PayLine, id: number) {
    p.methodId = id;
    p.touched = true;
    this.checkRef(p);
    this.touch();
  }

  setAmount(p: PayLine, v: number | string | null) {
    p.amount = v === null || v === '' ? null : Number(v);
    p.touched = true;
    p.auto = false;
    this.touch();
  }

  private refTimer = new Map<PayLine, ReturnType<typeof setTimeout>>();

  setReference(p: PayLine, v: string) {
    p.reference = v;
    p.touched = true;
    this.checkRef(p);
    this.touch();
  }

  /** Verifica (con una pausa) que el n.° de operación no se haya registrado antes con esa forma de pago. */
  private checkRef(p: PayLine) {
    clearTimeout(this.refTimer.get(p));
    const ref = p.reference.trim();
    const m = this.method(p);
    if (!ref || !m?.requiresReference) {
      p.refState = 'idle';
      p.refMsg = null;
      return;
    }
    p.refState = 'checking';
    this.refTimer.set(p, setTimeout(() => {
      this.api.checkOperationNumber(m.id, ref).subscribe({
        next: (r) => {
          if (p.reference.trim() !== ref || p.methodId !== m.id) return;
          p.refState = r.exists ? 'taken' : 'ok';
          p.refMsg = r.exists ? (r.message ?? null) : null;
          this.touch();
        },
        error: () => {
          p.refState = 'ok';
          this.touch();
        },
      });
    }, 400));
  }

  addPayment() {
    // La nueva forma de pago propone lo que falta y una forma distinta a las ya usadas
    const used = new Set(this.payments().map((p) => p.methodId));
    const next = this.methods().find((m) => !used.has(m.id)) ?? this.methods()[0];
    const missing = this.condition() === 'CONTADO' ? this.remaining() : 0;
    this.payments().forEach((p) => (p.auto = false));
    this.payments.update((ps) => [...ps, this.payLine(next?.id ?? null, missing > 0 ? missing : null, false)]);
    this.touch();
  }

  removePayment(i: number) {
    if (this.payments().length > 1) this.payments.update((ps) => ps.filter((_, k) => k !== i));
    this.touch();
  }

  fillRemaining(p: PayLine) {
    p.amount = round2((Number(p.amount) || 0) + this.remaining());
    p.auto = false;
    this.touch();
  }

  // ---- condición y cuotas
  setCondition(c: PaymentCondition) {
    this.condition.set(c);
    const ps = this.payments();
    if (c === 'CONTADO' && ps.length === 1) {
      // Al volver al contado, un solo pago vuelve a seguir al total
      ps[0].amount = this.total() || null;
      ps[0].auto = true;
    }
    if (c === 'CREDITO' && this.hasAdvance() && ps.length === 1 && (ps[0].amount ?? 0) >= this.total()) ps[0].amount = null;
    this.touch();
  }

  toggleAdvance(on: boolean) {
    this.hasAdvance.set(on);
    if (!on) return;
    // El adelanto parte vacío: no es el total de la venta
    const ps = this.payments();
    if (ps.length === 1 && (Number(ps[0].amount) || 0) >= this.total()) ps[0].amount = null;
    ps.forEach((p) => (p.auto = false));
    this.touch();
  }

  setSplit(on: boolean) {
    this.split.set(on);
    if (on && this.count() < 2) this.count.set(3);
  }

  setCount(v: number) {
    this.count.set(Math.min(36, Math.max(1, Math.floor(Number(v) || 1))));
  }

  stepCount(delta: number) {
    this.setCount(this.count() + delta);
  }

  editPlan(i: number, field: keyof PlanRow, value: string) {
    this.plan.update((rows) => rows.map((r, k) => (k === i ? { ...r, [field]: field === 'amount' ? Number(value) : value } : r)));
  }

  // ---- emitir
  /** Primer problema que impide emitir (null = se puede). */
  private problem(): string | null {
    const c = this.customer();
    if (!c) return 'Elige el cliente.';
    if (this.docType() === 'FACTURA' && !isRuc(c.documentNumber)) return 'La factura necesita un cliente con RUC.';
    if (this.seriesId() === null) return 'Falta una serie activa para el comprobante.';
    if (!this.lines().length) return 'Agrega al menos un producto.';
    if (this.lines().some((l) => !(l.quantity >= 1) || l.quantity > l.bale.stock || !(l.unitPrice > 0))) return 'Revisa cantidades y precios marcados en rojo.';
    if (this.lines().some((l) => l.bale.lotControl && (l.lots === null || !!this.lotError(l)))) return 'Revisa los lotes.';
    if (this.withPayments()) {
      const ps = this.payments();
      if (ps.some((p) => !p.methodId || !((p.amount ?? 0) > 0))) return 'Completa la forma de pago y el monto de cada pago.';
      if (ps.some((p) => this.needsRef(p) && !p.reference.trim())) return 'Ingresa el n.° de operación de los pagos que lo piden.';
      if (ps.some((p) => p.refState === 'taken')) return 'Hay un n.° de operación que ya se registró antes.';
      if (this.duplicateRef()) return `El n.° de operación ${this.duplicateRef()} está repetido.`;
    }
    if (this.condition() === 'CONTADO') {
      if (this.remaining() < -0.01) return `Los pagos exceden el total en S/ ${(-this.remaining()).toFixed(2)}.`;
      if (this.remaining() > 0.01) return `Faltan S/ ${this.remaining().toFixed(2)} por asignar a una forma de pago (o elige «Al crédito»).`;
      if (this.hasCash() && this.cashReceived() > 0 && this.change() < 0) return 'El efectivo recibido no alcanza.';
    } else {
      if (this.hasAdvance() && this.balance() <= 0) return 'El adelanto debe ser menor al total. Si paga todo hoy, elige «Al contado».';
      if (!this.planOk()) return this.split() ? 'Revisa las cuotas: deben sumar el saldo y estar en orden.' : 'Indica la fecha de vencimiento del saldo.';
    }
    return null;
  }

  submit() {
    this.tried.set(true);
    this.error.set(null);
    const problem = this.problem();
    const c = this.customer();
    if (problem || !c) {
      this.error.set(problem);
      return;
    }
    const credit = this.condition() === 'CREDITO';
    this.saving.set(true);
    this.api
      .createOrder({
        customerId: c.id,
        notes: this.notes.trim() || undefined,
        documentType: this.docType(),
        seriesId: this.seriesId(),
        paymentCondition: this.condition(),
        dueDate: credit ? this.plan()[0]?.dueDate : null,
        installments: credit ? this.plan().map((r) => ({ dueDate: r.dueDate, amount: Number(r.amount) })) : undefined,
        items: this.lines().map((l) => ({
          baleId: l.bale.id,
          quantity: l.quantity,
          unitPrice: round2(l.unitPrice),
          taxAffectationCode: l.taxAffectationCode,
          // Solo se mandan los lotes elegidos a mano; si no, el sistema saca el que vence antes
          lots: l.manual ? this.uses(l).map((u) => ({ lotId: u.lot.lotId, quantity: u.qty })) : undefined,
        })),
        payments: this.withPayments()
          ? this.payments().map((p) => ({ paymentMethodId: p.methodId!, amount: round2(Number(p.amount)), reference: p.reference.trim() || undefined }))
          : [],
      })
      .subscribe({
        next: (o) => this.router.navigate(['/admin/orders', o.id, 'print'], { queryParams: { nuevo: 1 } }),
        error: (e) => {
          this.saving.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }
}
