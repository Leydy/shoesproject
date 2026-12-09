import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { AuthService } from '../../../core/auth/auth.service';
import { TAX_REGIMES, TaxBooks, TaxRegime } from '../../../core/models';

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

/** SUNAT del mes: lo necesario para el Formulario 621 (IGV y pago a cuenta de renta), explicado en simple. */
@Component({
  selector: 'app-sunat-page',
  imports: [CurrencyPipe, DatePipe, DecimalPipe],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-2xl font-bold">SUNAT del mes</h1>
        <p class="text-slate-500">Lo que le toca pagar a tu empresa según su régimen, ya calculado.</p>
      </div>
      <!-- Selector de mes -->
      <div class="flex items-center gap-1 rounded-2xl border border-pink-100 bg-white p-1 shadow-sm">
        <button class="btn-ghost px-3 text-lg" (click)="move(-1)" aria-label="Mes anterior">‹</button>
        <span class="min-w-40 text-center font-semibold capitalize">{{ monthName() }} {{ year() }}</span>
        <button class="btn-ghost px-3 text-lg" (click)="move(1)" [disabled]="isCurrentMonth()" aria-label="Mes siguiente">›</button>
      </div>
    </div>

    @if (error()) { <p class="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }

    @if (data(); as d) {
      <!-- Régimen de la empresa -->
      <section class="mb-6">
        <p class="label">¿En qué régimen está tu empresa?</p>
        <div class="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          @for (r of regimes; track r.value) {
            <button type="button" (click)="setRegime(r.value)" [disabled]="!auth.isAdmin() || saving()"
                    class="rounded-2xl border p-3 text-left transition disabled:cursor-default"
                    [class]="d.regime === r.value ? 'border-brand-400 bg-brand-50 ring-2 ring-brand-200' : 'border-pink-100 bg-white hover:border-brand-200'">
              <span class="flex items-center gap-2 font-semibold" [class.text-brand-700]="d.regime === r.value">
                <span class="flex h-5 w-5 items-center justify-center rounded-full border-2 text-xs"
                      [class]="d.regime === r.value ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300'">{{ d.regime === r.value ? '✓' : '' }}</span>
                {{ r.label }}
              </span>
              <span class="mt-1 block text-xs text-slate-500">{{ r.hint }}</span>
            </button>
          }
        </div>
        <p class="mt-1 text-xs text-slate-400">¿No sabes cuál es? Está en tu Ficha RUC de SUNAT, o pregúntale a tu contador.</p>
      </section>

      @for (w of d.warnings; track w) {
        <p class="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">⚠️ {{ w }}</p>
      }
      <!-- Total a pagar -->
      <div class="mb-6 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-500 to-lilac-600 p-6 text-white shadow-lg shadow-brand-200">
        <p class="text-white/80">
          {{ isCurrentMonth() ? 'Lo que llevas de ' + monthName() + ' (mes en curso: se declara a inicios del próximo mes)' : 'Por ' + monthName() + ' pagas a SUNAT' }}</p>
        <p class="mt-1 text-5xl font-extrabold tracking-tight">S/ {{ d.totalToPay | number: '1.0-0' }}</p>
        <div class="mt-4 flex flex-wrap gap-2 text-sm">
          @if (d.paysIgv) {
            <span class="rounded-full bg-white/20 px-3 py-1">IGV: S/ {{ d.igvToPay | number: '1.0-0' }}</span>
            <span class="rounded-full bg-white/20 px-3 py-1">Renta ({{ d.incomeTaxRate }} %): S/ {{ d.incomeTax | number: '1.0-0' }}</span>
          } @else {
            <span class="rounded-full bg-white/20 px-3 py-1">Cuota fija · categoría {{ d.nrusCategory }}</span>
          }
          <span class="rounded-full bg-white/20 px-3 py-1">{{ d.regimeLabel }} · Formulario {{ d.form }}</span>
        </div>
        @if (d.creditForNextMonth > 0) {
          <p class="mt-3 text-sm text-white/90">✨ Este mes no pagas IGV: te queda un saldo a favor de {{ d.creditForNextMonth | currency: 'PEN' : 'S/' }} para el próximo mes.</p>
        }
      </div>

      <!-- Tres pasos -->
      <div class="grid gap-4 lg:grid-cols-3">
        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">1</span><h2 class="font-bold">Lo que vendiste</h2></div>
          <dl class="space-y-1.5 text-sm">
            <div class="flex justify-between"><dt>Ventas sin IGV</dt><dd class="font-semibold">{{ d.sales.base | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between"><dt>IGV que cobraste</dt><dd class="font-semibold text-brand-700">{{ d.sales.igv | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between border-t border-pink-100 pt-1.5"><dt>Total vendido</dt><dd class="font-bold">{{ d.sales.total | currency: 'PEN' : 'S/' }}</dd></div>
          </dl>
          <ul class="mt-3 space-y-1 text-xs text-slate-500">
            @for (t of d.sales.byType; track t.type) { <li>{{ t.label }}: {{ t.count }} · {{ t.total | currency: 'PEN' : 'S/' }}</li> }
            @if (d.sales.cancelled) { <li>Anuladas (no cuentan): {{ d.sales.cancelled }}</li> }
          </ul>
          @if (d.sales.internalNotes) {
            <p class="mt-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-800">
              💡 {{ d.sales.internalNotes }} venta(s) no tienen boleta ni factura, pero igual se declaran. Para las próximas, emite boleta o factura.</p>
          }
        </section>

        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">2</span><h2 class="font-bold">Lo que compraste</h2></div>
          <dl class="space-y-1.5 text-sm">
            <div class="flex justify-between"><dt>Compras sin IGV</dt><dd class="font-semibold">{{ d.purchases.base | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between"><dt>IGV que pagaste</dt><dd class="font-semibold text-emerald-700">{{ d.purchases.igv | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between border-t border-pink-100 pt-1.5"><dt>Total comprado</dt><dd class="font-bold">{{ d.purchases.total | currency: 'PEN' : 'S/' }}</dd></div>
          </dl>
          <p class="mt-3 text-xs text-slate-500">{{ d.purchases.withCredit }} con factura (su IGV te lo descuentan).</p>
          @if (d.purchases.withoutCredit) {
            <p class="mt-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-800">
              💡 {{ d.purchases.withoutCredit }} compra(s) sin factura: su IGV no se puede descontar. Pide siempre factura a tu proveedor.</p>
          }
        </section>

        <section class="card p-5">
          <div class="mb-3 flex items-center gap-2"><span class="step">3</span><h2 class="font-bold">Lo que pagas</h2></div>
          @if (!d.paysIgv) {
            <dl class="space-y-1.5 text-sm">
              <div class="flex justify-between"><dt>Categoría del mes</dt><dd class="font-semibold">{{ d.nrusCategory }}</dd></div>
              <div class="flex justify-between rounded-xl bg-brand-50 px-2 py-1.5 text-base font-bold text-brand-700"><dt>Cuota Nuevo RUS</dt><dd>S/ {{ d.nrusQuota | number: '1.0-0' }}</dd></div>
            </dl>
            <p class="mt-3 text-xs text-slate-500">{{ d.incomeTaxNote }}</p>
          } @else {
          <dl class="space-y-1.5 text-sm">
            <div class="flex justify-between"><dt>IGV que cobraste</dt><dd>{{ d.igvSales | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between"><dt>− IGV que pagaste</dt><dd>{{ d.igvPurchases | currency: 'PEN' : 'S/' }}</dd></div>
            @if (d.previousCredit > 0) {
              <div class="flex justify-between"><dt>− Saldo a favor anterior</dt><dd>{{ d.previousCredit | currency: 'PEN' : 'S/' }}</dd></div>
            }
            <div class="flex justify-between border-t border-pink-100 pt-1.5 font-semibold"><dt>IGV a pagar</dt><dd>S/ {{ d.igvToPay | number: '1.0-0' }}</dd></div>
            <div class="flex justify-between font-semibold"><dt>Renta ({{ d.incomeTaxRate }} % de tus ventas)</dt><dd>S/ {{ d.incomeTax | number: '1.0-0' }}</dd></div>
            <div class="flex justify-between rounded-xl bg-brand-50 px-2 py-1.5 text-base font-bold text-brand-700"><dt>Total</dt><dd>S/ {{ d.totalToPay | number: '1.0-0' }}</dd></div>
          </dl>
          <p class="mt-3 text-xs text-slate-500">{{ d.incomeTaxNote }}</p>
          }
        </section>
      </div>

      <!-- Cómo declarar -->
      <section class="card mt-6 p-5">
        <h2 class="mb-3 font-bold">📝 {{ d.paysIgv ? 'Cómo declararlo' : 'Cómo pagarlo' }}</h2>
        <div class="mb-4 grid gap-2 sm:grid-cols-3">
          @for (b of d.boxes; track b.code) {
            <div class="rounded-2xl bg-brand-50/60 p-3">
              <p class="text-xs text-slate-500">{{ d.paysIgv ? 'Casilla ' + b.code : b.code }}</p>
              <p class="text-2xl font-bold text-brand-700">{{ b.code === 'Categoría' ? b.value : (b.value | number: '1.0-0') }}</p>
              <p class="text-xs text-slate-500">{{ b.label }}</p>
            </div>
          }
        </div>
        <ol class="space-y-2 text-sm text-slate-600">
          @for (st of d.steps; track $index) {
            <li class="flex gap-3"><span class="step shrink-0">{{ $index + 1 }}</span><span class="pt-0.5">{{ st }}</span></li>
          }
        </ol>
        <p class="mt-3 text-xs text-slate-400">Este resumen sale de tus ventas y compras registradas. Revísalo con tu contador antes de presentar.</p>
      </section>

      <!-- Registros -->
      <section class="mt-6">
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <h2 class="mr-auto text-lg font-bold">Detalle del mes</h2>
          <div class="flex rounded-xl bg-white p-1 shadow-sm">
            <button class="rounded-lg px-3 py-1.5 text-sm font-medium" [class]="tab() === 'sales' ? 'bg-brand-100 text-brand-700' : 'text-slate-500'" (click)="tab.set('sales')">Ventas ({{ d.books.sales.length }})</button>
            <button class="rounded-lg px-3 py-1.5 text-sm font-medium" [class]="tab() === 'purchases' ? 'bg-brand-100 text-brand-700' : 'text-slate-500'" (click)="tab.set('purchases')">Compras ({{ d.books.purchases.length }})</button>
          </div>
          <button class="btn-ghost text-sm" (click)="download(d)">⬇ Descargar Excel</button>
        </div>
        <div class="card overflow-x-auto">
          @if (tab() === 'sales') {
            <table class="table">
              <thead><tr><th>Fecha</th><th>Comprobante</th><th>Cliente</th><th class="text-right">Sin IGV</th><th class="text-right">IGV</th><th class="text-right">Total</th></tr></thead>
              <tbody>
                @for (s of d.books.sales; track s.code) {
                  <tr [class.text-slate-400]="s.status === 'ANULADO'" [class.line-through]="s.status === 'ANULADO'">
                    <td>{{ s.date | date: 'dd/MM' }}</td>
                    <td><span class="font-mono text-xs">{{ s.code }}</span><div class="text-[11px] text-slate-400">{{ s.documentType }}</div></td>
                    <td>{{ s.customerName }}<div class="text-[11px] text-slate-400">{{ s.customerDocument }}</div></td>
                    <td class="text-right">{{ s.base | number: '1.2-2' }}</td><td class="text-right">{{ s.igv | number: '1.2-2' }}</td>
                    <td class="text-right font-semibold">{{ s.total | number: '1.2-2' }}</td>
                  </tr>
                } @empty { <tr><td colspan="6" class="py-8 text-center text-slate-400">No hubo ventas este mes</td></tr> }
              </tbody>
            </table>
          } @else {
            <table class="table">
              <thead><tr><th>Fecha</th><th>Comprobante</th><th>Proveedor</th><th class="text-right">Sin IGV</th><th class="text-right">IGV</th><th class="text-right">Total</th></tr></thead>
              <tbody>
                @for (p of d.books.purchases; track p.code) {
                  <tr [class.text-slate-400]="p.status === 'ANULADA'" [class.line-through]="p.status === 'ANULADA'">
                    <td>{{ p.date | date: 'dd/MM' }}</td>
                    <td><span class="font-mono text-xs">{{ p.documentNumber }}</span><div class="text-[11px] text-slate-400">{{ p.documentType }}</div></td>
                    <td>{{ p.supplierName }}<div class="text-[11px] text-slate-400">{{ p.supplierDocument }}</div></td>
                    <td class="text-right">{{ p.base | number: '1.2-2' }}</td><td class="text-right">{{ p.igv | number: '1.2-2' }}</td>
                    <td class="text-right font-semibold">{{ p.total | number: '1.2-2' }}</td>
                  </tr>
                } @empty { <tr><td colspan="6" class="py-8 text-center text-slate-400">No hubo compras este mes</td></tr> }
              </tbody>
            </table>
          }
        </div>
      </section>
    } @else if (!error()) {
      <p class="text-slate-400">Calculando…</p>
    }
  `,
  styles: `
    .step {
      display: inline-flex; height: 1.75rem; width: 1.75rem; align-items: center; justify-content: center;
      border-radius: 9999px; background: var(--color-brand-100); color: var(--color-brand-700); font-weight: 700; font-size: 0.875rem;
    }
  `,
})
export class SunatPage implements OnInit {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  readonly regimes = TAX_REGIMES;
  readonly saving = signal(false);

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

  /** Cambia el régimen de la empresa y recalcula el mes. */
  setRegime(r: TaxRegime) {
    if (this.data()?.regime === r) return;
    this.saving.set(true);
    this.api.setTaxRegime(r).subscribe({
      next: () => {
        this.saving.set(false);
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
    this.load();
  }

  load() {
    this.error.set(null);
    this.data.set(null);
    this.api.sunatMonthly<MonthlyTax>(this.year(), this.month()).subscribe({
      next: (d) => this.data.set(d),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  download(d: MonthlyTax) {
    const p = `${d.year}-${String(d.month).padStart(2, '0')}`;
    if (this.tab() === 'sales') {
      downloadCsv(`ventas_${p}.csv`, ['Fecha', 'Tipo', 'Comprobante', 'DNI/RUC', 'Cliente', 'Sin IGV', 'IGV', 'Total', 'Estado'],
        d.books.sales.map((s) => [s.date, s.documentType, s.code, s.customerDocument, s.customerName, s.base, s.igv, s.total, s.status]));
    } else {
      downloadCsv(`compras_${p}.csv`, ['Fecha', 'Tipo', 'Comprobante', 'RUC', 'Proveedor', 'Sin IGV', 'IGV', 'Total', 'Estado'],
        d.books.purchases.map((x) => [x.date, x.documentType, x.documentNumber, x.supplierDocument, x.supplierName, x.base, x.igv, x.total, x.status]));
    }
  }
}
