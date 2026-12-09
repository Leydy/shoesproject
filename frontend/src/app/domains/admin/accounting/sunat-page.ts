import { CurrencyPipe, DatePipe, DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { AuthService } from '../../../core/auth/auth.service';
import { TAX_REGIMES, TaxBooks, TaxRegime } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

interface MonthlyTax {
  year: number;
  month: number;
  regime: string;
  regimeLabel: string;
  ruc?: string;
  legalName: string;
  sales: {
    count: number; base: number; igv: number; total: number; internalNotes: number; cancelled: number;
    byType: { type: string; label: string; count: number; total: number }[];
  };
  purchases: { count: number; base: number; igv: number; total: number; withCredit: number; withoutCredit: number };
  igvSales: number;
  igvPurchases: number;
  previousCredit: number;
  igvToPay: number;
  creditForNextMonth: number;
  incomeTaxRate: number;
  incomeTax: number;
  totalToPay: number;
  /** '621' o '1611' (Nuevo RUS). */
  form: string;
  paysIgv: boolean;
  yearIncome: number;
  uit: number;
  incomeTaxNote: string;
  nrusCategory?: number;
  nrusQuota?: number;
  boxes: { code: string; label: string; value: number }[];
  steps: string[];
  warnings: string[];
  books: TaxBooks;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];


type SaleRow = TaxBooks['sales'][number];
type PurchaseRow = TaxBooks['purchases'][number];
type BookSort = 'date' | 'code' | 'name' | 'base' | 'igv' | 'total';
interface BookFilter { docType: string; status: '' | 'valid' | 'void' }
const EMPTY_BOOK: BookFilter = { docType: '', status: '' };
const isVoid = (status: string) => status?.startsWith('ANULAD');

/** SUNAT del mes: lo necesario para el Formulario 621 (IGV y pago a cuenta de renta), explicado en simple. */
@Component({
  selector: 'app-sunat-page',
  imports: [FormsModule, NgTemplateOutlet, CurrencyPipe, DatePipe, DecimalPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>SUNAT del mes</h1>
        <p class="mt-1 text-sm text-stone-500">Lo que le toca pagar a tu empresa según su régimen, ya calculado.</p>
      </div>
      <div class="flex items-center gap-2">
        <!-- Selector de mes -->
        <div class="card flex items-center gap-1 p-1">
          <button class="icon-btn" (click)="move(-1)" appTooltip="Mes anterior" aria-label="Mes anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
          <span class="flex min-w-40 items-center justify-center gap-2 text-center text-sm font-semibold capitalize text-stone-900">
            <app-admin-icon name="calendar" cls="h-4 w-4 text-stone-400" /> {{ monthName() }} {{ year() }}
          </span>
          <button class="icon-btn" (click)="move(1)" [disabled]="isCurrentMonth()" appTooltip="Mes siguiente" aria-label="Mes siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
        </div>
        <button class="icon-btn" appTooltip="Recalcular" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
      </div>
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    @if (data(); as d) {
      <!-- Régimen de la empresa -->
      <section class="mb-6">
        <p class="label">¿En qué régimen está tu empresa?</p>
        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          @for (r of regimes; track r.value) {
            <button type="button" (click)="setRegime(r.value)" [disabled]="!auth.isAdmin() || saving()"
                    class="card p-3 text-left transition disabled:cursor-default"
                    [class]="d.regime === r.value ? '!border-stone-900 ring-1 ring-stone-900' : 'hover:!border-stone-400'">
              <span class="flex items-center gap-2 text-sm font-semibold text-stone-900">
                <span class="flex h-5 w-5 items-center justify-center rounded-full border-2"
                      [class]="d.regime === r.value ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300'">
                  @if (d.regime === r.value) { <app-admin-icon name="check" cls="h-3 w-3" /> }
                </span>
                {{ r.label }}
              </span>
              <span class="mt-1 block text-xs text-stone-500">{{ r.hint }}</span>
            </button>
          }
        </div>
        <p class="mt-1 text-xs text-stone-400">¿No sabes cuál es? Está en tu Ficha RUC de SUNAT, o pregúntale a tu contador.</p>
      </section>

      @for (w of d.warnings; track w) {
        <p class="mb-3 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><app-admin-icon name="warning" cls="mt-0.5 h-4 w-4 shrink-0" /> {{ w }}</p>
      }

      <!-- Total a pagar -->
      <div class="mb-6 overflow-hidden rounded-md bg-stone-900 p-6 text-white shadow-lg" animate.enter="anim-rise-in">
        <p class="text-sm text-stone-300">
          {{ isCurrentMonth() ? 'Lo que llevas de ' + monthName() + ' (mes en curso: se declara a inicios del próximo mes)' : 'Por ' + monthName() + ' pagas a SUNAT' }}</p>
        <p class="mt-1 text-5xl font-extrabold tracking-tight tabular-nums">S/ {{ d.totalToPay | number: '1.0-0' }}</p>
        <div class="mt-4 flex flex-wrap gap-2 text-sm">
          @if (d.paysIgv) {
            <span class="rounded-full bg-white/10 px-3 py-1">IGV: S/ {{ d.igvToPay | number: '1.0-0' }}</span>
            <span class="rounded-full bg-white/10 px-3 py-1">Renta ({{ d.incomeTaxRate }} %): S/ {{ d.incomeTax | number: '1.0-0' }}</span>
          } @else {
            <span class="rounded-full bg-white/10 px-3 py-1">Cuota fija · categoría {{ d.nrusCategory }}</span>
          }
          <span class="rounded-full bg-white/10 px-3 py-1">{{ d.regimeLabel }} · Formulario {{ d.form }}</span>
        </div>
        @if (d.creditForNextMonth > 0) {
          <p class="mt-3 flex items-center gap-2 text-sm text-emerald-300"><app-admin-icon name="check-circle" cls="h-4 w-4" />
            Este mes no pagas IGV: te queda un saldo a favor de {{ d.creditForNextMonth | currency: 'PEN' : 'S/ ' }} para el próximo mes.</p>
        }
      </div>

      <!-- Tres pasos -->
      <div class="grid gap-4 lg:grid-cols-3">
        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">1</span><h2 class="font-bold text-stone-900">Lo que vendiste</h2></div>
          <dl class="space-y-1.5 text-sm">
            <div class="flex justify-between"><dt class="text-stone-600">Ventas sin IGV</dt><dd class="font-semibold tabular-nums">{{ d.sales.base | currency: 'PEN' : 'S/ ' }}</dd></div>
            <div class="flex justify-between"><dt class="text-stone-600">IGV que cobraste</dt><dd class="font-semibold tabular-nums text-orange-700">{{ d.sales.igv | currency: 'PEN' : 'S/ ' }}</dd></div>
            <div class="flex justify-between border-t border-stone-100 pt-1.5"><dt>Total vendido</dt><dd class="font-bold tabular-nums">{{ d.sales.total | currency: 'PEN' : 'S/ ' }}</dd></div>
          </dl>
          <ul class="mt-3 space-y-1 text-xs text-stone-500">
            @for (t of d.sales.byType; track t.type) { <li>{{ t.label }}: {{ t.count }} · {{ t.total | currency: 'PEN' : 'S/ ' }}</li> }
            @if (d.sales.cancelled) { <li>Anuladas (no cuentan): {{ d.sales.cancelled }}</li> }
          </ul>
          @if (d.sales.internalNotes) {
            <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900"><app-admin-icon name="warning" cls="h-4 w-4 shrink-0" />
              {{ d.sales.internalNotes }} venta(s) no tienen boleta ni factura, pero igual se declaran. Para las próximas, emite boleta o factura.</p>
          }
        </section>

        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">2</span><h2 class="font-bold text-stone-900">Lo que compraste</h2></div>
          <dl class="space-y-1.5 text-sm">
            <div class="flex justify-between"><dt class="text-stone-600">Compras sin IGV</dt><dd class="font-semibold tabular-nums">{{ d.purchases.base | currency: 'PEN' : 'S/ ' }}</dd></div>
            <div class="flex justify-between"><dt class="text-stone-600">IGV que pagaste</dt><dd class="font-semibold tabular-nums text-emerald-700">{{ d.purchases.igv | currency: 'PEN' : 'S/ ' }}</dd></div>
            <div class="flex justify-between border-t border-stone-100 pt-1.5"><dt>Total comprado</dt><dd class="font-bold tabular-nums">{{ d.purchases.total | currency: 'PEN' : 'S/ ' }}</dd></div>
          </dl>
          <p class="mt-3 text-xs text-stone-500">{{ d.purchases.withCredit }} con factura (su IGV te lo descuentan).</p>
          @if (d.purchases.withoutCredit) {
            <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900"><app-admin-icon name="warning" cls="h-4 w-4 shrink-0" />
              {{ d.purchases.withoutCredit }} compra(s) sin factura: su IGV no se puede descontar. Pide siempre factura a tu proveedor.</p>
          }
        </section>

        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">3</span><h2 class="font-bold text-stone-900">Lo que pagas</h2></div>
          @if (!d.paysIgv) {
            <dl class="space-y-1.5 text-sm">
              <div class="flex justify-between"><dt class="text-stone-600">Categoría del mes</dt><dd class="font-semibold">{{ d.nrusCategory }}</dd></div>
              <div class="flex justify-between rounded bg-stone-100 px-2 py-1.5 text-base font-bold text-stone-900"><dt>Cuota Nuevo RUS</dt><dd>S/ {{ d.nrusQuota | number: '1.0-0' }}</dd></div>
            </dl>
            <p class="mt-3 text-xs text-stone-500">{{ d.incomeTaxNote }}</p>
          } @else {
            <dl class="space-y-1.5 text-sm">
              <div class="flex justify-between"><dt class="text-stone-600">IGV que cobraste</dt><dd class="tabular-nums">{{ d.igvSales | currency: 'PEN' : 'S/ ' }}</dd></div>
              <div class="flex justify-between"><dt class="text-stone-600">− IGV que pagaste</dt><dd class="tabular-nums">{{ d.igvPurchases | currency: 'PEN' : 'S/ ' }}</dd></div>
              @if (d.previousCredit > 0) {
                <div class="flex justify-between"><dt class="text-stone-600">− Saldo a favor anterior</dt><dd class="tabular-nums">{{ d.previousCredit | currency: 'PEN' : 'S/ ' }}</dd></div>
              }
              <div class="flex justify-between border-t border-stone-100 pt-1.5 font-semibold"><dt>IGV a pagar</dt><dd>S/ {{ d.igvToPay | number: '1.0-0' }}</dd></div>
              <div class="flex justify-between font-semibold"><dt>Renta ({{ d.incomeTaxRate }} % de tus ventas)</dt><dd>S/ {{ d.incomeTax | number: '1.0-0' }}</dd></div>
              <div class="flex justify-between rounded bg-stone-100 px-2 py-1.5 text-base font-bold text-stone-900"><dt>Total</dt><dd>S/ {{ d.totalToPay | number: '1.0-0' }}</dd></div>
            </dl>
            <p class="mt-3 text-xs text-stone-500">{{ d.incomeTaxNote }}</p>
          }
        </section>
      </div>

      <!-- Cómo declarar -->
      <section class="card mt-6 p-5">
        <h2 class="mb-3 flex items-center gap-2 font-bold text-stone-900"><app-admin-icon name="doc" cls="h-4 w-4 text-stone-400" /> {{ d.paysIgv ? 'Cómo declararlo' : 'Cómo pagarlo' }}</h2>
        <div class="mb-4 grid gap-2 sm:grid-cols-3">
          @for (b of d.boxes; track b.code) {
            <div class="rounded border border-stone-200 bg-stone-50 p-3">
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{{ d.paysIgv ? 'Casilla ' + b.code : b.code }}</p>
              <p class="mt-1 text-2xl font-bold tabular-nums text-stone-900">{{ b.code === 'Categoría' ? b.value : (b.value | number: '1.0-0') }}</p>
              <p class="text-xs text-stone-500">{{ b.label }}</p>
            </div>
          }
        </div>
        <ol class="space-y-2 text-sm text-stone-600">
          @for (st of d.steps; track $index) {
            <li class="flex gap-3"><span class="step shrink-0">{{ $index + 1 }}</span><span class="pt-0.5">{{ st }}</span></li>
          }
        </ol>
        <p class="mt-3 text-xs text-stone-400">Este resumen sale de tus ventas y compras registradas. Revísalo con tu contador antes de presentar.</p>
      </section>

      <!-- Registros -->
      <section class="mt-10">
        <div class="mb-4 flex flex-wrap items-end gap-3">
          <div class="mr-auto">
            <h2 class="text-lg font-bold text-stone-900">Detalle del mes</h2>
            <p class="text-sm text-stone-500">Registro de ventas y de compras del periodo {{ period() }}.</p>
          </div>
          <div class="seg">
            <button type="button" [class.seg-on]="tab() === 'sales'" (click)="tab.set('sales')">Ventas ({{ d.books.sales.length }})</button>
            <button type="button" [class.seg-on]="tab() === 'purchases'" (click)="tab.set('purchases')">Compras ({{ d.books.purchases.length }})</button>
          </div>
          <button class="btn-ghost" appTooltip="Descargar las filas filtradas en CSV (Excel)" (click)="download(d)" [disabled]="!book().total()">
            <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
          </button>
        </div>

        <app-kpi-cards [items]="bookKpis()" />

        <!-- Barra de filtros -->
        <div class="card mb-4">
          <div class="flex flex-wrap items-center gap-2 p-3">
            <app-search-box [placeholder]="tab() === 'sales' ? 'Buscar por comprobante, cliente o DNI/RUC' : 'Buscar por comprobante, proveedor o RUC'"
                            [value]="book().search()" (valueChange)="book().setSearch($event)" />
            <select class="input w-auto" [ngModel]="filter().docType" (ngModelChange)="setFilter('docType', $event)" aria-label="Tipo de comprobante">
              <option value="">Todos los comprobantes</option>
              @for (t of docTypes(); track t) { <option [value]="t">{{ t }}</option> }
            </select>
            <select class="input w-auto" [ngModel]="filter().status" (ngModelChange)="setFilter('status', $event)" aria-label="Estado">
              <option value="">Vigentes y anulados</option>
              <option value="valid">Solo vigentes</option>
              <option value="void">Solo anulados</option>
            </select>
            <div class="ml-auto flex items-center gap-2">
              <label class="text-xs text-stone-500" for="sn-sort">Ordenar</label>
              <select id="sn-sort" class="input w-auto" [ngModel]="book().sortKey()" (ngModelChange)="book().setSortKey($event)">
                <option value="date:asc">Fecha (antiguas primero)</option>
                <option value="date:desc">Fecha (recientes primero)</option>
                <option value="total:desc">Total (mayor)</option>
                <option value="name:asc">{{ tab() === 'sales' ? 'Cliente' : 'Proveedor' }} (A–Z)</option>
                <option value="code:asc">Comprobante</option>
              </select>
            </div>
          </div>
          <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
        </div>

        <div class="card relative overflow-hidden">
          @if (loading()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
          <div class="overflow-x-auto">
            <table class="table">
              <thead>
                <tr>
                  <th><button class="th-sort" (click)="book().toggleSort('date')">Fecha <app-admin-icon [name]="book().sortIcon('date')" cls="h-3.5 w-3.5" /></button></th>
                  <th><button class="th-sort" (click)="book().toggleSort('code')">Comprobante <app-admin-icon [name]="book().sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
                  <th><button class="th-sort" (click)="book().toggleSort('name')">{{ tab() === 'sales' ? 'Cliente' : 'Proveedor' }} <app-admin-icon [name]="book().sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
                  <th class="text-right"><button class="th-sort ml-auto" (click)="book().toggleSort('base', 'desc')">Sin IGV <app-admin-icon [name]="book().sortIcon('base')" cls="h-3.5 w-3.5" /></button></th>
                  <th class="text-right"><button class="th-sort ml-auto" (click)="book().toggleSort('igv', 'desc')">IGV <app-admin-icon [name]="book().sortIcon('igv')" cls="h-3.5 w-3.5" /></button></th>
                  <th class="text-right"><button class="th-sort ml-auto" (click)="book().toggleSort('total', 'desc')">Total <app-admin-icon [name]="book().sortIcon('total')" cls="h-3.5 w-3.5" /></button></th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                @if (tab() === 'sales') {
                  @for (s of sales.rows(); track s.code; let i = $index) {
                    <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20" [class.row-off]="isVoid(s.status)">
                      <td class="whitespace-nowrap text-xs text-stone-600">{{ s.date | date: 'dd/MM' }}</td>
                      <td><span class="font-mono text-[13px] text-stone-800" [class.line-through]="isVoid(s.status)">{{ s.code }}</span><div class="text-[11px] text-stone-500">{{ s.documentType }}</div></td>
                      <td>{{ s.customerName }}<div class="text-[11px] text-stone-500">{{ s.customerDocument }}</div></td>
                      <td class="text-right tabular-nums">{{ s.base | number: '1.2-2' }}</td>
                      <td class="text-right tabular-nums">{{ s.igv | number: '1.2-2' }}</td>
                      <td class="text-right font-semibold tabular-nums">{{ s.total | number: '1.2-2' }}</td>
                      <td><span class="tag" [class]="isVoid(s.status) ? 'tag-red' : 'tag-green'">{{ s.status }}</span></td>
                    </tr>
                  } @empty {
                    <ng-container *ngTemplateOutlet="empty" />
                  }
                } @else {
                  @for (p of purchases.rows(); track p.code; let i = $index) {
                    <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20" [class.row-off]="isVoid(p.status)">
                      <td class="whitespace-nowrap text-xs text-stone-600">{{ p.date | date: 'dd/MM' }}</td>
                      <td><span class="font-mono text-[13px] text-stone-800" [class.line-through]="isVoid(p.status)">{{ p.documentNumber }}</span><div class="text-[11px] text-stone-500">{{ p.documentType }}</div></td>
                      <td>{{ p.supplierName }}<div class="text-[11px] text-stone-500">{{ p.supplierDocument }}</div></td>
                      <td class="text-right tabular-nums">{{ p.base | number: '1.2-2' }}</td>
                      <td class="text-right tabular-nums">{{ p.igv | number: '1.2-2' }}</td>
                      <td class="text-right font-semibold tabular-nums">{{ p.total | number: '1.2-2' }}</td>
                      <td><span class="tag" [class]="isVoid(p.status) ? 'tag-red' : 'tag-green'">{{ p.status }}</span></td>
                    </tr>
                  } @empty {
                    <ng-container *ngTemplateOutlet="empty" />
                  }
                }
              </tbody>
            </table>
          </div>
          <app-pager [page]="book().page()" [size]="book().size()" [total]="book().total()" [noun]="tab() === 'sales' ? 'venta(s)' : 'compra(s)'"
                     (pageChange)="book().go($event)" (sizeChange)="book().setSize($event)" />
        </div>

        <ng-template #empty>
          <tr>
            <td colspan="7">
              <div class="flex flex-col items-center gap-2 py-12 text-center" animate.enter="anim-fade-in">
                <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon [name]="tab() === 'sales' ? 'receipt' : 'bag'" cls="h-6 w-6" /></span>
                <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún comprobante coincide con los filtros' : (tab() === 'sales' ? 'No hubo ventas este mes' : 'No hubo compras este mes') }}</p>
                @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
              </div>
            </td>
          </tr>
        </ng-template>
      </section>
    } @else if (!error()) {
      <div class="grid gap-4 lg:grid-cols-3">
        <div class="card col-span-full p-6"><span class="skeleton block h-4 w-48"></span><span class="skeleton mt-3 block h-10 w-40"></span></div>
        @for (i of [1, 2, 3]; track i) { <div class="card p-5"><span class="skeleton block h-4 w-32"></span><span class="skeleton mt-3 block h-4 w-full"></span><span class="skeleton mt-2 block h-4 w-3/4"></span></div> }
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .step {
      display: inline-flex; height: 1.75rem; width: 1.75rem; align-items: center; justify-content: center;
      border-radius: 9999px; background: var(--color-stone-100); color: var(--color-stone-700); font-weight: 700; font-size: 0.875rem;
    }
  `,
})
export class SunatPage implements OnInit {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  protected readonly toast = new Toaster();
  readonly regimes = TAX_REGIMES;
  readonly saving = signal(false);
  readonly loading = signal(false);
  readonly isVoid = isVoid;

  readonly year = signal(0);
  readonly month = signal(0);
  readonly data = signal<MonthlyTax | null>(null);
  readonly error = signal<string | null>(null);
  readonly tab = signal<'sales' | 'purchases'>('sales');
  readonly monthName = computed(() => MONTHS[this.month() - 1] ?? '');
  readonly period = computed(() => `${String(this.month()).padStart(2, '0')}/${this.year()}`);
  /** Se puede ver el mes en curso (como avance), pero no meses futuros. */
  readonly isCurrentMonth = computed(() => {
    const now = new Date();
    return this.year() > now.getFullYear() || (this.year() === now.getFullYear() && this.month() >= now.getMonth() + 1);
  });

  // ---------------------------------------------------------------- registros (filtros por pestaña)
  private readonly filters = signal<Record<'sales' | 'purchases', BookFilter>>({ sales: { ...EMPTY_BOOK }, purchases: { ...EMPTY_BOOK } });
  readonly filter = computed(() => this.filters()[this.tab()]);
  private readonly saleRows = computed(() => this.data()?.books.sales ?? []);
  private readonly purchaseRows = computed(() => this.data()?.books.purchases ?? []);

  readonly sales = new ClientList<SaleRow, BookSort>({
    items: this.saleRows,
    text: (s) => [s.code, s.customerName, s.customerDocument, s.documentType],
    filter: (s) => this.match(this.filters().sales, s.documentType, s.status),
    sorters: { date: (s) => s.date, code: (s) => s.code, name: (s) => s.customerName, base: (s) => s.base, igv: (s) => s.igv, total: (s) => s.total },
    sort: 'date',
    dir: 'asc',
  });
  readonly purchases = new ClientList<PurchaseRow, BookSort>({
    items: this.purchaseRows,
    text: (p) => [p.code, p.documentNumber, p.supplierName, p.supplierDocument, p.documentType],
    filter: (p) => this.match(this.filters().purchases, p.documentType, p.status),
    sorters: { date: (p) => p.date, code: (p) => p.documentNumber ?? p.code, name: (p) => p.supplierName, base: (p) => p.base, igv: (p) => p.igv, total: (p) => p.total },
    sort: 'date',
    dir: 'asc',
  });
  /** Lista de la pestaña visible. */
  readonly book = computed<ClientList<SaleRow | PurchaseRow, BookSort>>(() =>
    (this.tab() === 'sales' ? this.sales : this.purchases) as ClientList<SaleRow | PurchaseRow, BookSort>);

  readonly docTypes = computed(() => {
    const rows: { documentType: string }[] = this.tab() === 'sales' ? this.saleRows() : this.purchaseRows();
    return [...new Set(rows.map((r) => r.documentType).filter(Boolean))].sort();
  });

  readonly chips = computed(() => {
    const f = this.filter();
    const out: FilterChip[] = [];
    const q = this.book().search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (f.docType) out.push({ key: 'docType', label: f.docType });
    if (f.status) out.push({ key: 'status', label: f.status === 'valid' ? 'Solo vigentes' : 'Solo anulados' });
    return out;
  });

  readonly bookKpis = computed<Kpi[]>(() => {
    const rows: { base: number; igv: number; total: number; status: string }[] = this.tab() === 'sales' ? this.saleRows() : this.purchaseRows();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    const valid = rows.filter((r) => !isVoid(r.status));
    const voided = rows.length - valid.length;
    const sum = (k: 'base' | 'igv' | 'total') => valid.reduce((t, r) => t + (r[k] || 0), 0);
    const sales = this.tab() === 'sales';
    return [
      { key: 'count', label: sales ? 'Comprobantes de venta' : 'Comprobantes de compra', icon: sales ? 'receipt' : 'bag', value: rows.length,
        sub: `${valid.length} vigente(s)`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'base', label: 'Base sin IGV', icon: 'hash', value: money.format(sum('base')), sub: 'Solo vigentes',
        tip: 'Filtrar solo vigentes', on: f.status === 'valid', apply: () => this.setFilter('status', f.status === 'valid' ? '' : 'valid') },
      { key: 'igv', label: sales ? 'IGV cobrado' : 'IGV pagado', icon: 'chart', value: money.format(sum('igv')), color: sales ? 'text-orange-700' : 'text-emerald-700',
        sub: `Total ${money.format(sum('total'))}` },
      { key: 'void', label: 'Anulados', icon: 'x-circle', value: voided, color: voided ? 'text-red-700' : 'text-stone-400', sub: 'No cuentan para SUNAT',
        tip: 'Filtrar anulados', on: f.status === 'void', apply: () => this.setFilter('status', f.status === 'void' ? '' : 'void') },
    ];
  });

  private match(f: BookFilter, docType: string, status: string) {
    return (!f.docType || docType === f.docType) && (!f.status || (f.status === 'void') === isVoid(status));
  }

  setFilter<K extends keyof BookFilter>(key: K, value: BookFilter[K]) {
    const t = this.tab();
    if (this.filters()[t][key] === value) return;
    this.filters.update((all) => ({ ...all, [t]: { ...all[t], [key]: value } }));
    this.book().reset();
  }

  clear(key: keyof BookFilter | 'q') {
    if (key === 'q') this.book().setSearch('');
    else this.setFilter(key, '' as never);
  }

  clearAll() {
    const t = this.tab();
    this.book().setSearch('');
    this.filters.update((all) => ({ ...all, [t]: { ...EMPTY_BOOK } }));
    this.book().reset();
  }

  /** Cambia el régimen de la empresa y recalcula el mes. */
  setRegime(r: TaxRegime) {
    if (this.data()?.regime === r) return;
    this.saving.set(true);
    this.api.setTaxRegime(r).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.ok('Régimen actualizado: se recalculó el mes');
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  ngOnInit() {
    // Se declara el mes anterior
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    this.year.set(d.getFullYear());
    this.month.set(d.getMonth() + 1);
    this.load();
  }

  move(delta: number) {
    let m = this.month() + delta;
    let y = this.year();
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    this.year.set(y);
    this.month.set(m);
    this.data.set(null);
    this.sales.reset();
    this.purchases.reset();
    this.load();
  }

  load() {
    this.error.set(null);
    this.loading.set(true);
    this.api.sunatMonthly<MonthlyTax>(this.year(), this.month()).subscribe({
      next: (d) => {
        this.data.set(d);
        this.loading.set(false);
      },
      error: (e) => {
        this.data.set(null);
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  /** Descarga las filas filtradas de la pestaña visible. */
  download(d: MonthlyTax) {
    const p = `${d.year}-${String(d.month).padStart(2, '0')}`;
    if (this.tab() === 'sales') {
      const rows = this.sales.filtered();
      downloadCsv(`ventas_${p}.csv`, ['Fecha', 'Tipo', 'Comprobante', 'DNI/RUC', 'Cliente', 'Sin IGV', 'IGV', 'Total', 'Estado'],
        rows.map((s) => [s.date, s.documentType, s.code, s.customerDocument, s.customerName, s.base, s.igv, s.total, s.status]));
      this.toast.ok(`${rows.length} venta(s) exportadas`);
    } else {
      const rows = this.purchases.filtered();
      downloadCsv(`compras_${p}.csv`, ['Fecha', 'Tipo', 'Comprobante', 'RUC', 'Proveedor', 'Sin IGV', 'IGV', 'Total', 'Estado'],
        rows.map((x) => [x.date, x.documentType, x.documentNumber, x.supplierDocument, x.supplierName, x.base, x.igv, x.total, x.status]));
      this.toast.ok(`${rows.length} compra(s) exportadas`);
    }
  }
}
