import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { inDays } from '../../../core/dates';
import {
  Bale,
  Customer,
  DocumentSeries,
  PAYMENT_LABELS,
  PAYMENT_METHODS,
  PaymentCondition,
  PaymentMethod,
  SALE_DOCUMENT_LABELS,
  SaleDocumentType,
} from '../../../core/models';

interface Line {
  bale: Bale;
  quantity: number;
  unitPrice: number;
}

interface PaymentLine {
  method: PaymentMethod;
  amount: number;
  reference: string;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const isRuc = (doc?: string) => !!doc && /^(10|15|17|20)\d{9}$/.test(doc);

/** Nueva venta (punto de venta): comprobante con serie, cliente, fardos con precio negociado y pagos mixtos. */
@Component({
  selector: 'app-new-sale-page',
  imports: [FormsModule, CurrencyPipe, DatePipe, RouterLink],
  template: `
    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div>
        <a routerLink="/admin/orders" class="text-sm text-slate-500 hover:underline">← Mis ventas</a>
        <h1 class="text-2xl font-bold">Nueva venta</h1>
      </div>
      <div class="rounded-2xl bg-gradient-to-br from-brand-500 to-lilac-600 px-5 py-2 text-right text-white shadow-md shadow-brand-200">
        <div class="text-xs uppercase tracking-wide text-white/80">{{ docLabel() }}</div>
        <div class="font-mono text-lg font-bold">{{ selectedSeries()?.nextDocument ?? '—' }}</div>
      </div>
    </div>

    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }

    <div class="grid gap-5 xl:grid-cols-[1fr_380px]">
      <div class="space-y-5">
        <!-- Comprobante -->
        <section class="card p-4">
          <h2 class="mb-3 font-semibold">🧾 Comprobante</h2>
          <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div class="lg:col-span-2">
              <label class="label">Tipo de comprobante</label>
              <div class="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm">
                @for (t of docTypes; track t) {
                  <button type="button" class="rounded-md px-2 py-1.5 font-medium"
                          [class.bg-white]="docType() === t" [class.shadow]="docType() === t" [class.text-slate-500]="docType() !== t"
                          (click)="setDocType(t)">{{ tabLabel[t] }}</button>
                }
              </div>
            </div>
            <div>
              <label class="label">Serie</label>
              <select class="input font-mono" [ngModel]="seriesId()" (ngModelChange)="seriesId.set($event)">
                @for (s of seriesOfType(); track s.id) { <option [ngValue]="s.id">{{ s.series }}</option> }
              </select>
              @if (!seriesOfType().length) {
                <p class="mt-1 text-xs text-red-600">Sin series activas. <a routerLink="/admin/document-series" class="underline">Crear</a></p>
              }
            </div>
            <div>
              <label class="label">Fecha de emisión</label>
              <input class="input" [value]="today | date: 'dd/MM/yyyy'" disabled />
            </div>
            <div>
              <label class="label">Condición</label>
              <select class="input" [ngModel]="condition()" (ngModelChange)="setCondition($event)">
                <option value="CONTADO">Contado</option>
                <option value="CREDITO">Crédito</option>
              </select>
            </div>
            @if (condition() === 'CREDITO') {
              <div>
                <label class="label">Vence el</label>
                <input class="input" type="date" [min]="todayIso" [(ngModel)]="dueDate" />
              </div>
            }
          </div>
        </section>

        <!-- Cliente -->
        <section class="card p-4">
          <div class="mb-3 flex items-center justify-between">
            <h2 class="font-semibold"><span class="step">1</span> ¿A quién le vendes?</h2>
            @if (!newCustomer()) {
              <button type="button" class="btn-ghost text-sm" (click)="startNewCustomer()">+ Nuevo cliente</button>
            }
          </div>

          @if (newCustomer()) {
            <div class="grid gap-3 sm:grid-cols-4">
              <div><label class="label">DNI / RUC</label><input class="input font-mono" [(ngModel)]="nc.documentNumber" maxlength="11" /></div>
              <div class="sm:col-span-2"><label class="label">Nombre o razón social</label><input class="input" [(ngModel)]="nc.fullName" /></div>
              <div><label class="label">Teléfono</label><input class="input" [(ngModel)]="nc.phone" /></div>
              <div class="sm:col-span-3"><label class="label">Dirección</label><input class="input" [(ngModel)]="nc.address" /></div>
              <div class="flex items-end gap-2">
                <button type="button" class="btn-primary flex-1" [disabled]="!nc.documentNumber || !nc.fullName" (click)="saveCustomer()">Guardar</button>
                <button type="button" class="btn-ghost" (click)="newCustomer.set(false)">✕</button>
              </div>
            </div>
          } @else if (customer(); as c) {
            <div class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
              <div>
                <div class="font-semibold">{{ c.fullName }}</div>
                <div class="text-sm text-slate-500">
                  <span class="font-mono">{{ isRuc(c.documentNumber) ? 'RUC' : 'DNI' }} {{ c.documentNumber }}</span>
                  @if (c.address) { · {{ c.address }} }
                  @if (c.phone) { · {{ c.phone }} }
                </div>
              </div>
              <button type="button" class="btn-ghost text-sm" (click)="clearCustomer()">Cambiar</button>
            </div>
            @if (docType() === 'FACTURA' && !isRuc(c.documentNumber)) {
              <p class="mt-2 text-sm text-red-600">La factura exige un cliente con RUC. Elige boleta o nota de venta, o cambia el cliente.</p>
            }
          } @else {
            <div class="relative">
              <input class="input" placeholder="🔍 Escribe su DNI, RUC o nombre…" [ngModel]="customerQuery"
                     (ngModelChange)="customerQuery = $event; customerSearch$.next($event)" />
              @if (customerResults().length) {
                <ul class="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  @for (c of customerResults(); track c.id) {
                    <li><button type="button" class="w-full px-3 py-2 text-left hover:bg-slate-50" (click)="pickCustomer(c)">
                      <span class="font-medium">{{ c.fullName }}</span>
                      <span class="ml-2 font-mono text-xs text-slate-500">{{ c.documentNumber }}</span>
                    </button></li>
                  }
                </ul>
              }
            </div>
          }
        </section>

        <!-- Fardos -->
        <section class="card p-4">
          <h2 class="mb-3 font-semibold"><span class="step">2</span> ¿Qué fardos lleva?</h2>
          <div class="relative mb-3">
            <input class="input" placeholder="🔍 Escribe el código o nombre del fardo…" [ngModel]="baleQuery"
                   (ngModelChange)="baleQuery = $event; baleSearch$.next($event)" />
            @if (baleResults().length) {
              <ul class="absolute z-10 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                @for (b of baleResults(); track b.id) {
                  <li><button type="button" class="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:opacity-40"
                              [disabled]="b.stock === 0" (click)="addBale(b)">
                    <span><span class="font-mono text-xs text-slate-500">{{ b.code }}</span> {{ b.name }}
                      <span class="text-xs text-slate-400">· {{ b.grade }}</span></span>
                    <span class="whitespace-nowrap text-sm">{{ b.price | currency: 'PEN' : 'S/' }}
                      <span class="ml-2 text-xs" [class.text-red-600]="b.stock === 0" [class.text-slate-500]="b.stock > 0">stock {{ b.stock }}</span></span>
                  </button></li>
                }
              </ul>
            }
          </div>

          <div class="overflow-x-auto">
            <table class="table">
              <thead><tr><th>Fardo</th><th class="w-24">Cant.</th><th class="text-right">P. lista</th><th class="w-32">P. unit.</th><th class="text-right">Desc.</th><th class="text-right">Importe</th><th></th></tr></thead>
              <tbody>
                @for (l of lines(); track l.bale.id) {
                  <tr>
                    <td><span class="font-mono text-xs text-slate-500">{{ l.bale.code }}</span> {{ l.bale.name }}
                      <div class="text-xs text-slate-400">Stock {{ l.bale.stock }}</div></td>
                    <td><input class="input w-20" type="number" min="1" [max]="l.bale.stock" [(ngModel)]="l.quantity" (ngModelChange)="syncPayment()" /></td>
                    <td class="text-right text-slate-500">{{ l.bale.price | currency: 'PEN' : 'S/' }}</td>
                    <td><input class="input w-28" type="number" min="0.01" step="0.01" [(ngModel)]="l.unitPrice" (ngModelChange)="syncPayment()" /></td>
                    <td class="text-right text-xs" [class.text-amber-700]="lineDiscount(l) > 0">{{ lineDiscount(l) > 0 ? (lineDiscount(l) | currency: 'PEN' : 'S/') : '' }}</td>
                    <td class="text-right font-semibold">{{ l.quantity * l.unitPrice | currency: 'PEN' : 'S/' }}</td>
                    <td><button type="button" class="btn-ghost text-red-600" (click)="removeLine(l)">✕</button></td>
                  </tr>
                  @if (l.quantity > l.bale.stock) {
                    <tr><td colspan="7" class="text-xs text-red-600">Solo hay {{ l.bale.stock }} en stock de {{ l.bale.code }}</td></tr>
                  }
                } @empty {
                  <tr><td colspan="7" class="py-6 text-center text-slate-400">Busca un fardo para agregarlo</td></tr>
                }
              </tbody>
            </table>
          </div>
          <div class="mt-3">
            <label class="label">Observaciones</label>
            <input class="input" [(ngModel)]="notes" maxlength="500" placeholder="Opcional (aparece en el comprobante)" />
          </div>
        </section>
      </div>

      <!-- Resumen y pagos -->
      <aside class="space-y-5 xl:sticky xl:top-4 xl:self-start">
        <section class="card p-4">
          <h2 class="mb-3 font-semibold">Resumen</h2>
          <dl class="space-y-1 text-sm">
            @if (totals().discount > 0) {
              <div class="flex justify-between text-amber-700"><dt>Descuento</dt><dd>- {{ totals().discount | currency: 'PEN' : 'S/' }}</dd></div>
            }
            <div class="flex justify-between"><dt>Op. gravada</dt><dd>{{ totals().taxable | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between"><dt>IGV 18 %</dt><dd>{{ totals().igv | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between border-t border-slate-200 pt-2 text-xl font-bold"><dt>Total</dt><dd>{{ totals().total | currency: 'PEN' : 'S/' }}</dd></div>
          </dl>
        </section>

        <section class="card p-4">
          <div class="mb-3 flex items-center justify-between">
            <h2 class="font-semibold"><span class="step">3</span> {{ condition() === 'CREDITO' ? 'Pago inicial (opcional)' : '¿Cómo te paga?' }}</h2>
            <button type="button" class="btn-ghost text-sm" (click)="addPayment()">+ Otro medio</button>
          </div>
          @for (p of payments(); track $index) {
            <div class="mb-2 grid grid-cols-[1fr_110px_auto] gap-2">
              <select class="input" [(ngModel)]="p.method" (ngModelChange)="paymentEdited()">
                @for (m of methods; track m) { <option [value]="m">{{ paymentLabels[m] }}</option> }
              </select>
              <input class="input" type="number" min="0" step="0.01" [(ngModel)]="p.amount" (ngModelChange)="paymentEdited()" />
              <button type="button" class="btn-ghost text-red-600" (click)="removePayment($index)">✕</button>
              @if (p.method !== 'EFECTIVO') {
                <input class="input col-span-3 text-sm" placeholder="N.° de operación" [(ngModel)]="p.reference" maxlength="60" />
              }
            </div>
          }
          @if (hasCash()) {
            <div class="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2 text-sm">
              <div><label class="label">Efectivo recibido</label>
                <input class="input" type="number" min="0" step="0.01" [(ngModel)]="cashReceived" (ngModelChange)="touch()" /></div>
              <div class="text-right"><div class="label">Vuelto</div>
                <div class="text-lg font-bold" [class.text-red-600]="change() < 0">{{ change() | currency: 'PEN' : 'S/' }}</div></div>
              <p class="col-span-2 text-xs text-slate-500">El efectivo entra a la caja abierta.</p>
            </div>
          }
          <dl class="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
            <div class="flex justify-between"><dt>Pagado</dt><dd>{{ paidTotal() | currency: 'PEN' : 'S/' }}</dd></div>
            <div class="flex justify-between font-semibold" [class.text-amber-700]="pending() > 0" [class.text-red-600]="pending() < 0">
              <dt>{{ pending() < 0 ? 'Exceso' : 'Saldo' }}</dt><dd>{{ (pending() < 0 ? -pending() : pending()) | currency: 'PEN' : 'S/' }}</dd></div>
          </dl>
          @if (condition() === 'CONTADO' && pending() > 0 && lines().length) {
            <p class="mt-2 text-xs text-amber-700">La venta quedará PENDIENTE hasta cobrar el saldo.</p>
          }
        </section>

        <div class="flex gap-2">
          <a routerLink="/admin/orders" class="btn-ghost flex-1 text-center">Cancelar</a>
          <button type="button" class="btn-primary flex-[2] py-3 text-base" [disabled]="!canSubmit() || saving()" (click)="submit()">
            {{ saving() ? 'Emitiendo…' : 'Emitir ' + shortLabel[docType()].toLowerCase() }}
          </button>
        </div>
      </aside>
    </div>
  `,
  styles: `
    .step {
      display: inline-flex; height: 1.6rem; width: 1.6rem; align-items: center; justify-content: center; margin-right: 0.35rem;
      border-radius: 9999px; background: var(--color-brand-100); color: var(--color-brand-700); font-weight: 700; font-size: 0.8rem;
    }
  `,
})
export class NewSalePage implements OnInit {
  private api = inject(ApiService);
  private branch = inject(BranchService);
  private router = inject(Router);

  readonly isRuc = isRuc;
  readonly today = new Date();
  readonly todayIso = inDays(0);
  readonly methods = PAYMENT_METHODS;
  readonly docTypes: SaleDocumentType[] = ['BOLETA', 'FACTURA', 'NOTA_VENTA'];
  readonly shortLabel: Record<SaleDocumentType, string> = { BOLETA: 'Boleta', FACTURA: 'Factura', NOTA_VENTA: 'Nota de venta' };
  readonly tabLabel: Record<SaleDocumentType, string> = { BOLETA: 'Boleta', FACTURA: 'Factura', NOTA_VENTA: 'Nota' };
  readonly paymentLabels = PAYMENT_LABELS;

  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  // Comprobante
  readonly series = signal<DocumentSeries[]>([]);
  readonly docType = signal<SaleDocumentType>('BOLETA');
  readonly seriesId = signal<number | null>(null);
  readonly condition = signal<PaymentCondition>('CONTADO');
  dueDate = inDays(30);
  notes = '';
  /** Fardos disponibles en la sucursal actual (por id de fardo). */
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

  // Fardos
  readonly lines = signal<Line[]>([]);
  readonly baleResults = signal<Bale[]>([]);
  readonly baleSearch$ = new Subject<string>();
  baleQuery = '';

  // Pagos
  readonly payments = signal<PaymentLine[]>([{ method: 'EFECTIVO', amount: 0, reference: '' }]);
  cashReceived = 0;
  private readonly version = signal(0);
  /** El usuario editó los montos a mano: ya no se autocompleta el pago con el total. */
  private paymentsTouched = false;

  readonly totals = computed(() => {
    this.version();
    const total = round2(this.lines().reduce((s, l) => s + (l.quantity || 0) * (l.unitPrice || 0), 0));
    const discount = round2(this.lines().reduce((s, l) => s + Math.max(0, this.lineDiscount(l)), 0));
    const taxable = round2(total / 1.18);
    return { total, discount, taxable, igv: round2(total - taxable) };
  });
  readonly paidTotal = computed(() => {
    this.version();
    return round2(this.payments().reduce((s, p) => s + (Number(p.amount) || 0), 0));
  });
  readonly pending = computed(() => round2(this.totals().total - this.paidTotal()));
  readonly hasCash = computed(() => {
    this.version();
    return this.payments().some((p) => p.method === 'EFECTIVO' && p.amount > 0);
  });
  readonly change = computed(() => {
    this.version();
    const cash = this.payments().filter((p) => p.method === 'EFECTIVO').reduce((s, p) => s + (Number(p.amount) || 0), 0);
    return round2((Number(this.cashReceived) || 0) - cash);
  });
  readonly canSubmit = computed(() => {
    this.version();
    const c = this.customer();
    return (
      !!c &&
      this.seriesId() !== null &&
      this.lines().length > 0 &&
      this.lines().every((l) => l.quantity >= 1 && l.quantity <= l.bale.stock && l.unitPrice > 0) &&
      this.pending() >= 0 &&
      !(this.docType() === 'FACTURA' && !isRuc(c.documentNumber)) &&
      !(this.hasCash() && this.cashReceived > 0 && this.change() < 0)
    );
  });

  ngOnInit() {
    this.api.documentSeries().subscribe((s) => {
      this.series.set(s);
      this.pickDefaultSeries();
    });
    this.customerSearch$
      .pipe(debounceTime(250), distinctUntilChanged(), switchMap((q) => this.api.customers({ q, size: 8 })))
      .subscribe((p) => this.customerResults.set(this.customerQuery.trim() ? p.content.filter((c) => c.active) : []));
    this.baleSearch$
      .pipe(debounceTime(250), distinctUntilChanged(), switchMap((q) => this.api.bales({ q, active: true, size: 10 })))
      // El stock que se muestra y se controla es el de la sucursal en la que se vende
      .subscribe((p) => this.baleResults.set(this.baleQuery.trim()
        ? p.content.map((b) => ({ ...b, stock: this.branchStock().get(b.id) ?? 0 })) : []));
    this.api.branchStock().subscribe((rows) => this.branchStock.set(new Map(rows.map((r) => [r.baleId, r.stock]))));
  }

  methodLabel(m: PaymentMethod) {
    return m.replace('_', ' / ');
  }

  lineDiscount(l: Line) {
    return round2((l.bale.price - (l.unitPrice || 0)) * (l.quantity || 0));
  }

  touch() {
    this.version.update((v) => v + 1);
  }

  paymentEdited() {
    this.paymentsTouched = true;
    this.touch();
  }

  setDocType(t: SaleDocumentType) {
    this.docType.set(t);
    this.pickDefaultSeries();
  }

  setCondition(c: PaymentCondition) {
    this.condition.set(c);
    // Al crédito no se cobra por defecto; al contado se propone cobrar todo
    this.payments.set(c === 'CREDITO' ? [] : [{ method: 'EFECTIVO', amount: this.totals().total, reference: '' }]);
    this.paymentsTouched = false;
    this.touch();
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
  }

  startNewCustomer() {
    this.nc = { documentNumber: this.customerQuery.replace(/\D/g, '').slice(0, 11), fullName: '', phone: '', address: '' };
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

  // ---- fardos
  addBale(b: Bale) {
    const existing = this.lines().find((l) => l.bale.id === b.id);
    if (existing) {
      existing.quantity = Math.min(existing.quantity + 1, b.stock);
    } else {
      this.lines.update((ls) => [...ls, { bale: b, quantity: 1, unitPrice: b.price }]);
    }
    this.baleQuery = '';
    this.baleResults.set([]);
    this.syncPayment();
  }

  removeLine(l: Line) {
    this.lines.update((ls) => ls.filter((x) => x !== l));
    this.syncPayment();
  }

  // ---- pagos
  addPayment() {
    this.paymentsTouched = true;
    this.payments.update((ps) => [...ps, { method: 'YAPE_PLIN', amount: Math.max(0, this.pending()), reference: '' }]);
    this.touch();
  }

  removePayment(i: number) {
    this.paymentsTouched = true;
    this.payments.update((ps) => ps.filter((_, idx) => idx !== i));
    this.touch();
  }

  /** Mientras haya un solo medio y no se haya tocado, cobra el total (lo más común al contado). */
  syncPayment() {
    this.touch();
    const ps = this.payments();
    if (this.condition() === 'CONTADO' && ps.length === 1 && !this.paymentsTouched) {
      ps[0].amount = this.totals().total;
      this.touch();
    }
  }

  submit() {
    const c = this.customer();
    if (!c) return;
    this.error.set(null);
    this.saving.set(true);
    this.api
      .createOrder({
        customerId: c.id,
        notes: this.notes.trim() || undefined,
        documentType: this.docType(),
        seriesId: this.seriesId(),
        paymentCondition: this.condition(),
        dueDate: this.condition() === 'CREDITO' ? this.dueDate : null,
        items: this.lines().map((l) => ({ baleId: l.bale.id, quantity: l.quantity, unitPrice: round2(l.unitPrice) })),
        payments: this.payments()
          .filter((p) => Number(p.amount) > 0)
          .map((p) => ({ method: p.method, amount: round2(Number(p.amount)), reference: p.reference.trim() || undefined })),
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
