import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, OnInit, signal, untracked } from '@angular/core';
import { FormArray, FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { localIso, todayIso } from '../../../core/dates';
import {
  Bale,
  DOCUMENT_TYPES,
  Installment,
  InstallmentStatus,
  PAYMENT_METHODS,
  PaymentCondition,
  Purchase,
  PURCHASE_STATUSES,
  PurchaseStatus,
  Supplier,
} from '../../../core/models';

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

type Every = 'MES' | 'QUINCENA' | 'SEMANA';
interface PlanRow {
  dueDate: string;
  amount: number;
}

const today = todayIso;

/** Fecha ISO + n periodos. Por mes respeta el fin de mes (31 ene → 28/29 feb). */
function addPeriods(iso: string, n: number, every: Every): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (every === 'MES') {
    const target = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(d, last));
    return target.toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(y, m - 1, d + n * (every === 'QUINCENA' ? 15 : 7))).toISOString().slice(0, 10);
}

/** Reparte el total en n cuotas iguales; los céntimos que sobran van a la última. */
function buildPlan(total: number, n: number, first: string, every: Every): PlanRow[] {
  if (!first || !(n >= 1) || n > 36 || total <= 0) return [];
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, k) => ({
    dueDate: addPeriods(first, k, every),
    amount: (k === n - 1 ? cents - base * (n - 1) : base) / 100,
  }));
}

@Component({
  selector: 'app-purchases-page',
  imports: [ReactiveFormsModule, FormsModule, CurrencyPipe, DatePipe, RouterLink],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Compras</h1>
        <p class="text-sm text-slate-500">Lo que compras entra a tu stock. Si pagas al crédito, lo divides en cuotas y te avisamos cuándo pagar.</p>
      </div>
      @if (!showForm()) { <button class="btn-primary" (click)="newPurchase()">+ Registrar compra</button> }
    </div>

    @if (message()) { <p class="mb-4 rounded-lg bg-green-50 p-2 text-sm text-green-700">{{ message() }}</p> }

    <!-- ====================== Nueva compra ====================== -->
    @if (showForm()) {
      <form class="card mb-6 space-y-4 p-4" [formGroup]="form" (ngSubmit)="save()">
        <div class="grid gap-3 md:grid-cols-4">
          <div class="md:col-span-2">
            <label class="label">Proveedor *</label>
            <select class="input" formControlName="supplierId" (change)="onSupplier()">
              <option [ngValue]="0" disabled>Selecciona…</option>
              @for (s of activeSuppliers(); track s.id) { <option [ngValue]="s.id">{{ s.name }} · {{ s.documentNumber }}</option> }
            </select>
            @if (!activeSuppliers().length) { <a routerLink="/admin/suppliers" class="text-xs text-brand-700 underline">Primero registra un proveedor</a> }
          </div>
          <div>
            <label class="label">Comprobante *</label>
            <select class="input" formControlName="documentType">
              @for (d of documentTypes; track d) { <option [value]="d">{{ d.replace('_', ' ') }}</option> }
            </select>
          </div>
          <div><label class="label">Serie-número</label><input class="input" formControlName="documentNumber" placeholder="F001-000123" /></div>
          <div><label class="label">Fecha de emisión *</label><input class="input" type="date" formControlName="issueDate" [max]="todayStr" (change)="onSupplier()" /></div>

          <div class="md:col-span-3">
            <span class="label">Condición de pago *</span>
            <div class="flex gap-2">
              @for (c of conditions; track c) {
                <button type="button" class="btn flex-1 border" (click)="setCondition(c)"
                        [class]="form.controls.paymentCondition.value === c ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-300'">
                  {{ c === 'CONTADO' ? '💵 Al contado' : '🗓️ Al crédito' }}
                </button>
              }
            </div>
          </div>
          @if (form.controls.paymentCondition.value === 'CONTADO') {
            <div><label class="label">Medio de pago *</label>
              <select class="input" formControlName="paymentMethod">
                @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
              </select></div>
            <div><label class="label">N.° operación</label><input class="input" formControlName="paymentReference" /></div>
          }
        </div>

        @if (form.controls.paymentCondition.value === 'CREDITO') {
          <div class="rounded-2xl border border-brand-100 bg-brand-50/40 p-4">
            <p class="mb-3 font-semibold text-brand-700">🗓️ ¿Cómo le vas a pagar al proveedor?</p>
            <div class="grid gap-3 sm:grid-cols-3">
              <div>
                <label class="label">Número de cuotas</label>
                <div class="flex items-center gap-2">
                  <button type="button" class="btn-ghost border border-slate-300 px-3" (click)="stepCount(-1)">−</button>
                  <input class="input text-center text-lg font-bold" type="number" min="1" max="36" formControlName="installmentCount" />
                  <button type="button" class="btn-ghost border border-slate-300 px-3" (click)="stepCount(1)">+</button>
                </div>
              </div>
              <div><label class="label">{{ count() > 1 ? 'Primera cuota vence el' : 'Vence el' }}</label>
                <input class="input" type="date" formControlName="dueDate" [min]="form.controls.issueDate.value" /></div>
              @if (count() > 1) {
                <div><label class="label">Cada</label>
                  <select class="input" formControlName="every">
                    <option value="MES">mes</option><option value="QUINCENA">15 días</option><option value="SEMANA">semana</option>
                  </select></div>
              }
            </div>

            @if (plan().length) {
              <div class="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                @for (c of plan(); track $index; let i = $index) {
                  <div class="flex items-center gap-2 rounded-xl bg-white p-2 shadow-sm">
                    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-700">{{ i + 1 }}</span>
                    <input class="input py-1 text-sm" type="date" [ngModel]="c.dueDate" [ngModelOptions]="{ standalone: true }" (ngModelChange)="editPlan(i, 'dueDate', $event)" />
                    <input class="input w-28 py-1 text-right text-sm" type="number" step="0.01" min="0.01" [ngModel]="c.amount" [ngModelOptions]="{ standalone: true }" (ngModelChange)="editPlan(i, 'amount', $event)" />
                  </div>
                }
              </div>
              <p class="mt-2 text-sm" [class.text-red-600]="!planOk()" [class.text-slate-500]="planOk()">
                @if (planOk()) { ✓ Las cuotas suman {{ planSum() | currency: 'PEN' : 'S/' }}. Puedes cambiar fechas o montos si el proveedor te dio otro calendario. }
                @else { Las cuotas suman {{ planSum() | currency: 'PEN' : 'S/' }} y la compra es de {{ formTotal() + formIgv() | currency: 'PEN' : 'S/' }}. Ajusta los montos. }
              </p>
            }
          </div>
        }

        <div>
          <span class="label">Detalle</span>
          <table class="table">
            <thead><tr><th>Fardo</th><th class="w-28">Cantidad</th><th class="w-40">Costo unit. sin IGV</th><th class="w-32 text-right">Subtotal</th><th class="w-10"></th></tr></thead>
            <tbody formArrayName="items">
              @for (row of items.controls; track $index; let i = $index) {
                <tr [formGroupName]="i">
                  <td>
                    <select class="input" formControlName="baleId">
                      <option [ngValue]="0" disabled>Selecciona un fardo…</option>
                      @for (b of bales(); track b.id) {
                        <option [ngValue]="b.id" [disabled]="!opened().has(b.id)">
                          {{ b.code }} · {{ b.name }}{{ opened().has(b.id) ? '' : ' (sin saldo inicial)' }}
                        </option>
                      }
                    </select>
                  </td>
                  <td><input class="input" type="number" min="1" formControlName="quantity" /></td>
                  <td><input class="input" type="number" min="0.01" step="0.01" formControlName="unitCost" /></td>
                  <td class="text-right font-semibold">{{ (row.value.quantity ?? 0) * (row.value.unitCost ?? 0) | currency: 'PEN' : 'S/' }}</td>
                  <td><button type="button" class="btn-ghost text-red-600" (click)="items.removeAt(i)" [disabled]="items.length === 1">✕</button></td>
                </tr>
                @if (hasLots(row.value.baleId)) {
                  <tr [formGroupName]="i" class="bg-lilac-100/30">
                    <td colspan="5">
                      <div class="flex flex-wrap items-center gap-2 text-sm">
                        <span class="font-semibold text-lilac-600">🔖 Lote</span>
                        <input class="input w-44 py-1 font-mono uppercase" formControlName="lotCode" placeholder="Se genera solo" />
                        <span class="ml-2 text-slate-500">Vence el</span>
                        <input class="input w-44 py-1" type="date" formControlName="expiresAt" [min]="form.controls.issueDate.value" />
                        <span class="text-xs text-slate-400">(opcional)</span>
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
          <div class="mt-2 flex items-center justify-between">
            <button type="button" class="btn-ghost border border-slate-300" (click)="addItem()">+ Agregar fardo</button>
            <p class="text-right">
              <span class="text-sm text-slate-500">Valor sin IGV {{ formTotal() | currency: 'PEN' : 'S/' }}
                @if (isInvoice()) { + IGV 18 % {{ formIgv() | currency: 'PEN' : 'S/' }} }</span><br />
              <span class="text-lg font-extrabold">Total a pagar: {{ formTotal() + formIgv() | currency: 'PEN' : 'S/' }}</span>
            </p>
          </div>
          @if (bales().length && opened().size < bales().length) {
            <p class="mt-2 text-xs text-amber-700">Los fardos sin saldo inicial no se pueden comprar hasta abrir su kardex en
              <a routerLink="/admin/kardex" class="underline">Kardex valorizado</a>.</p>
          }
        </div>

        <textarea class="input" rows="2" formControlName="notes" placeholder="Notas (opcional)"></textarea>
        @if (error()) { <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
        <div class="flex gap-2">
          <button class="btn-primary" [disabled]="form.invalid || busy() || !planOk()">{{ busy() ? 'Registrando…' : 'Registrar compra' }}</button>
          <button type="button" class="btn-ghost" (click)="showForm.set(false)">Cancelar</button>
        </div>
      </form>
    }

    <!-- ====================== Filtros y lista ====================== -->
    <div class="mb-3 flex flex-wrap items-end gap-2 text-sm">
      <select class="input w-56" [(ngModel)]="fSupplier" (ngModelChange)="load()">
        <option [ngValue]="null">Todos los proveedores</option>
        @for (s of suppliers(); track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }
      </select>
      <select class="input w-40" [(ngModel)]="fStatus" (ngModelChange)="load()">
        <option [ngValue]="null">Todo estado</option>
        @for (s of statuses; track s) { <option [ngValue]="s">{{ s }}</option> }
      </select>
      <select class="input w-40" [(ngModel)]="fCondition" (ngModelChange)="load()">
        <option [ngValue]="null">Contado y crédito</option>
        <option value="CONTADO">Contado</option><option value="CREDITO">Crédito</option>
      </select>
      <input class="input w-40" type="date" [(ngModel)]="fFrom" (change)="load()" title="Desde" />
      <input class="input w-40" type="date" [(ngModel)]="fTo" (change)="load()" title="Hasta" />
      <span class="ml-auto text-slate-500">{{ list().length }} compras · {{ listTotal() | currency: 'PEN' : 'S/' }}</span>
    </div>

    <div class="grid gap-6" [class.xl:grid-cols-[1fr_28rem]]="selected()">
      <div class="card overflow-x-auto">
        <table class="table">
          <thead><tr><th>Código</th><th>Emisión</th><th>Proveedor</th><th>Comprobante</th><th>Condición</th><th class="text-right">Total</th><th class="text-right">Saldo</th><th>Estado</th></tr></thead>
          <tbody>
            @for (p of list(); track p.id) {
              <tr class="cursor-pointer hover:bg-slate-50" [class.bg-brand-50]="selected()?.id === p.id" (click)="open(p.id)">
                <td class="font-mono text-xs">{{ p.code }}</td>
                <td>{{ p.issueDate | date: 'dd/MM/yyyy' }}</td>
                <td>{{ p.supplierName }}</td>
                <td class="text-xs">{{ p.documentType.replace('_', ' ') }} {{ p.documentNumber }}</td>
                <td class="text-xs">
                  {{ p.paymentCondition === 'CONTADO' ? 'Contado' : p.installments.length > 1 ? 'Crédito · ' + p.installments.length + ' cuotas' : 'Crédito' }}
                  @if (p.dueDate && p.status !== 'PAGADA' && p.status !== 'ANULADA') {
                    <br /><span [class.font-bold]="p.daysOverdue" [class.text-red-600]="p.daysOverdue">vence {{ p.dueDate | date: 'dd/MM' }}{{ p.daysOverdue ? ' (' + p.daysOverdue + ' d vencida)' : '' }}</span>
                  }
                </td>
                <td class="text-right">{{ p.total | currency: 'PEN' : 'S/' }}</td>
                <td class="text-right font-semibold">{{ p.status === 'ANULADA' ? '—' : (p.balance | currency: 'PEN' : 'S/') }}</td>
                <td><span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="style[p.status]">{{ p.status }}</span></td>
              </tr>
            } @empty {
              <tr><td colspan="8" class="py-8 text-center text-slate-400">Sin compras</td></tr>
            }
          </tbody>
        </table>
      </div>

      <!-- ====================== Detalle ====================== -->
      @if (selected(); as p) {
        <aside class="card h-fit p-4 text-sm">
          <div class="mb-3 flex items-start justify-between">
            <div>
              <p class="font-mono text-lg font-bold">{{ p.code }}</p>
              <p class="text-slate-500">{{ p.supplierName }} · {{ p.supplierDocument }}</p>
              <p class="text-slate-500">{{ p.documentType.replace('_', ' ') }} {{ p.documentNumber }} · {{ p.issueDate | date: 'dd/MM/yyyy' }}</p>
            </div>
            <button class="btn-ghost" (click)="selected.set(null)">✕</button>
          </div>

          <table class="table mb-3">
            <thead><tr><th>Fardo</th><th class="text-right">Cant.</th><th class="text-right">C. unit.</th><th class="text-right">Subtotal</th></tr></thead>
            <tbody>
              @for (i of p.items; track i.baleId) {
                <tr><td>{{ i.baleCode }}<br /><span class="text-xs text-slate-500">{{ i.baleName }}</span>
                  @if (i.lotCode) { <br /><span class="text-xs text-lilac-600">🔖 {{ i.lotCode }}{{ i.expiresAt ? ' · vence ' + (i.expiresAt | date: 'dd/MM/yyyy') : '' }}</span> }</td>
                  <td class="text-right">{{ i.quantity }}</td><td class="text-right">{{ i.unitCost | currency: 'PEN' : 'S/' : '1.2-4' }}</td>
                  <td class="text-right">{{ i.subtotal | currency: 'PEN' : 'S/' }}</td></tr>
              }
            </tbody>
          </table>

          <p class="mb-2 text-right text-xs text-slate-500">Valor {{ p.subtotal | currency: 'PEN' : 'S/' }} + IGV {{ p.igv | currency: 'PEN' : 'S/' }}</p>
          <div class="mb-4 grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-slate-50 p-2"><p class="text-xs text-slate-500">Total</p><p class="font-bold">{{ p.total | currency: 'PEN' : 'S/' }}</p></div>
            <div class="rounded-lg bg-green-50 p-2"><p class="text-xs text-slate-500">Pagado</p><p class="font-bold text-green-700">{{ p.paid | currency: 'PEN' : 'S/' }}</p></div>
            <div class="rounded-lg bg-amber-50 p-2"><p class="text-xs text-slate-500">Saldo</p><p class="font-bold text-amber-700">{{ p.balance | currency: 'PEN' : 'S/' }}</p></div>
          </div>
          @if (p.installments.length) {
            <p class="label">Cuotas</p>
            <div class="mb-4 space-y-1">
              @for (c of p.installments; track c.number) {
                <div class="flex items-center gap-2 rounded-lg border border-slate-100 p-2">
                  <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold">{{ c.number }}</span>
                  <div class="flex-1">
                    <p><b>{{ c.amount | currency: 'PEN' : 'S/' }}</b> · vence {{ c.dueDate | date: 'dd/MM/yyyy' }}</p>
                    @if (c.paid > 0 && c.balance > 0) { <p class="text-xs text-slate-500">Pagado {{ c.paid | currency: 'PEN' : 'S/' }} · falta {{ c.balance | currency: 'PEN' : 'S/' }}</p> }
                  </div>
                  <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="instStyle[c.status]">{{ instLabel(c) }}</span>
                </div>
              }
            </div>
          } @else if (p.dueDate) { <p class="mb-3 text-xs">Vencimiento: <b>{{ p.dueDate | date: 'dd/MM/yyyy' }}</b>{{ p.daysOverdue ? ' · ' + p.daysOverdue + ' días vencida' : '' }}</p> }

          <p class="label">Pagos</p>
          @for (pay of p.payments; track pay.id) {
            <div class="mb-1 flex items-center gap-2 rounded-lg border border-slate-100 p-2" [class.opacity-50]="!pay.active">
              <div class="flex-1">
                <p [class.line-through]="!pay.active"><b>{{ pay.amount | currency: 'PEN' : 'S/' }}</b> · {{ pay.method.replace('_', ' / ') }}</p>
                <p class="text-xs text-slate-500">{{ pay.code }} · {{ pay.paymentDate | date: 'dd/MM/yyyy' }}{{ pay.reference ? ' · ' + pay.reference : '' }}{{ pay.active ? '' : ' · ANULADO' }}</p>
              </div>
              @if (pay.active && p.status !== 'ANULADA') { <button class="btn-ghost text-xs text-red-600" (click)="voidPayment(pay.id, pay.code)">Anular</button> }
            </div>
          } @empty { <p class="mb-2 text-xs text-slate-400">Sin pagos</p> }

          @if (p.balance > 0 && p.status !== 'ANULADA') {
            <form class="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-brand-50/40 p-3" [formGroup]="payForm" (ngSubmit)="pay(p)">
              <p class="col-span-2 font-semibold">Registrar pago</p>
              <input class="input" type="number" step="0.01" min="0.01" [max]="p.balance" formControlName="amount" placeholder="Monto" />
              <input class="input" type="date" formControlName="paymentDate" [max]="todayStr" />
              <select class="input" formControlName="method">
                @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
              </select>
              <input class="input" formControlName="reference" placeholder="N.° operación" />
              <div class="col-span-2 flex gap-2">
                <button class="btn-primary flex-1" [disabled]="payForm.invalid">Pagar</button>
                @if (nextInstallment(p); as c) {
                  <button type="button" class="btn-ghost text-xs" (click)="payForm.controls.amount.setValue(c.balance)">Cuota {{ c.number }}</button>
                }
                <button type="button" class="btn-ghost text-xs" (click)="payForm.controls.amount.setValue(p.balance)">Todo</button>
              </div>
            </form>
          }

          @if (error() && !showForm()) { <p class="mt-3 rounded-lg bg-red-50 p-2 text-red-700">{{ error() }}</p> }
          @if (p.status !== 'ANULADA') {
            <button class="btn-ghost mt-4 w-full text-red-600" (click)="voidPurchase(p)">Anular compra</button>
          }
        </aside>
      }
    </div>
  `,
})
export class PurchasesPage implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);

  /** ?supplierId= (desde Proveedores). */
  readonly supplierId = input<string>();

  readonly documentTypes = DOCUMENT_TYPES;
  readonly methods = PAYMENT_METHODS;
  readonly statuses = PURCHASE_STATUSES;
  readonly conditions: PaymentCondition[] = ['CREDITO', 'CONTADO'];
  readonly style = PURCHASE_STATUS_STYLE;
  readonly instStyle = INSTALLMENT_STYLE;
  readonly instLabel = installmentLabel;
  readonly todayStr = today();

  readonly suppliers = signal<Supplier[]>([]);
  readonly activeSuppliers = computed(() => this.suppliers().filter((s) => s.active));
  readonly bales = signal<Bale[]>([]);
  readonly opened = signal(new Set<number>());
  readonly list = signal<Purchase[]>([]);
  readonly listTotal = computed(() => this.list().filter((p) => p.status !== 'ANULADA').reduce((t, p) => t + p.total, 0));
  readonly selected = signal<Purchase | null>(null);
  readonly showForm = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);

  fSupplier: number | null = null;
  fStatus: PurchaseStatus | null = null;
  fCondition: PaymentCondition | null = null;
  fFrom = '';
  fTo = '';

  readonly form = this.fb.group({
    supplierId: this.fb.nonNullable.control(0, Validators.min(1)),
    documentType: this.fb.nonNullable.control('FACTURA'),
    documentNumber: this.fb.nonNullable.control(''),
    issueDate: this.fb.nonNullable.control(today(), Validators.required),
    paymentCondition: this.fb.nonNullable.control<PaymentCondition>('CREDITO'),
    dueDate: this.fb.nonNullable.control(''),
    installmentCount: this.fb.nonNullable.control(1, [Validators.min(1), Validators.max(36)]),
    every: this.fb.nonNullable.control<Every>('MES'),
    paymentMethod: this.fb.nonNullable.control('TRANSFERENCIA'),
    paymentReference: this.fb.nonNullable.control(''),
    notes: this.fb.nonNullable.control(''),
    items: this.fb.array([this.itemGroup()]),
  });

  readonly payForm = this.fb.nonNullable.group({
    amount: [0, [Validators.required, Validators.min(0.01)]],
    paymentDate: [today(), Validators.required],
    method: ['TRANSFERENCIA', Validators.required],
    reference: [''],
  });

  private readonly formValue = signal(this.form.getRawValue());
  readonly formTotal = computed(() =>
    this.formValue().items.reduce((t, i) => t + (Number(i.quantity) || 0) * (Number(i.unitCost) || 0), 0),
  );

  readonly isInvoice = computed(() => this.formValue().documentType === 'FACTURA');
  /** Solo la factura lleva IGV (crédito fiscal); los costos se ingresan sin IGV. */
  readonly formIgv = computed(() => (this.isInvoice() ? Math.round(this.formTotal() * 18) / 100 : 0));

  readonly count = computed(() => Number(this.formValue().installmentCount) || 0);
  /** Solo cambia cuando hay que rehacer el calendario (no al editar una cuota a mano). */
  private readonly planKey = computed(() => {
    const v = this.formValue();
    return [this.formTotal() + this.formIgv(), this.count(), v.dueDate, v.every].join('|');
  });
  readonly plan = signal<PlanRow[]>([]);
  readonly planSum = computed(() => Math.round(this.plan().reduce((t, c) => t + (Number(c.amount) || 0), 0) * 100) / 100);
  readonly planOk = computed(() => {
    if (this.formValue().paymentCondition !== 'CREDITO') return true;
    const p = this.plan();
    return p.length > 0 && p.every((c) => c.dueDate && c.amount > 0)
      && Math.abs(this.planSum() - (this.formTotal() + this.formIgv())) <= 0.05;
  });

  get items() {
    return this.form.controls.items as FormArray;
  }

  constructor() {
    this.form.valueChanges.subscribe(() => this.formValue.set(this.form.getRawValue()));
    effect(() => {
      this.planKey();
      untracked(() => {
        const v = this.formValue();
        this.plan.set(buildPlan(this.formTotal() + this.formIgv(), this.count(), v.dueDate, v.every));
      });
    });
  }

  stepCount(delta: number) {
    const c = this.form.controls.installmentCount;
    c.setValue(Math.min(36, Math.max(1, (Number(c.value) || 1) + delta)));
  }

  editPlan(i: number, field: keyof PlanRow, value: string | number) {
    this.plan.update((rows) => rows.map((r, k) => (k === i ? { ...r, [field]: field === 'amount' ? Number(value) : value } : r)));
  }

  /** El fardo tiene control por lotes (pide código y vencimiento al comprar). */
  hasLots(baleId: number): boolean {
    return !!this.bales().find((b) => b.id === baleId)?.lotControl;
  }

  /** Próxima cuota con saldo (la que se paga primero). */
  nextInstallment(p: Purchase): Installment | undefined {
    return p.installments.find((c) => c.balance > 0);
  }

  ngOnInit() {
    this.fSupplier = this.supplierId() ? Number(this.supplierId()) : null;
    this.api.suppliers().subscribe((s) => this.suppliers.set(s));
    this.api.bales({ size: 100 }).subscribe((p) => this.bales.set(p.content));
    this.loadOpened();
    this.load();
  }

  load() {
    this.api
      .purchases({ supplierId: this.fSupplier, status: this.fStatus, condition: this.fCondition, from: this.fFrom, to: this.fTo })
      .subscribe((p) => this.list.set(p));
  }

  private loadOpened() {
    this.api.valuation().subscribe((v) => this.opened.set(new Set(v.rows.filter((r) => r.opened).map((r) => r.baleId))));
  }

  open(id: number) {
    this.error.set(null);
    this.api.purchase(id).subscribe((p) => {
      this.selected.set(p);
      this.payForm.reset({ amount: this.nextInstallment(p)?.balance ?? p.balance, paymentDate: today(), method: 'TRANSFERENCIA', reference: '' });
    });
  }

  // ---- formulario de compra
  itemGroup() {
    return this.fb.nonNullable.group({
      baleId: [0, Validators.min(1)],
      quantity: [1, [Validators.required, Validators.min(1)]],
      unitCost: [0, [Validators.required, Validators.min(0.01)]],
      lotCode: [''],
      expiresAt: [''],
    });
  }

  addItem() {
    this.items.push(this.itemGroup());
  }

  newPurchase() {
    this.form.reset({
      issueDate: today(), paymentCondition: 'CREDITO', documentType: 'FACTURA', paymentMethod: 'TRANSFERENCIA',
      installmentCount: 1, every: 'MES',
    });
    this.items.clear();
    this.addItem();
    this.error.set(null);
    this.message.set(null);
    this.showForm.set(true);
  }

  setCondition(c: PaymentCondition) {
    this.form.controls.paymentCondition.setValue(c);
    this.onSupplier();
  }

  /** Vencimiento sugerido = emisión + días de crédito del proveedor. */
  onSupplier() {
    const s = this.suppliers().find((x) => x.id === this.form.controls.supplierId.value);
    const issue = this.form.controls.issueDate.value;
    if (s && issue && this.form.controls.paymentCondition.value === 'CREDITO') {
      const d = new Date(issue + 'T00:00:00');
      d.setDate(d.getDate() + s.creditDays);
      this.form.controls.dueDate.setValue(localIso(d));
    }
  }

  save() {
    const v = this.form.getRawValue();
    const cash = v.paymentCondition === 'CONTADO';
    this.busy.set(true);
    this.error.set(null);
    this.api
      .createPurchase({
        supplierId: v.supplierId,
        documentType: v.documentType as Purchase['documentType'],
        documentNumber: v.documentNumber || undefined,
        issueDate: v.issueDate,
        paymentCondition: v.paymentCondition,
        dueDate: cash ? null : v.dueDate || null,
        installments: cash ? undefined : this.plan().map((c) => ({ dueDate: c.dueDate, amount: Number(c.amount) })),
        paymentMethod: cash ? (v.paymentMethod as Purchase['payments'][number]['method']) : null,
        paymentReference: cash ? v.paymentReference || undefined : undefined,
        notes: v.notes || undefined,
        items: v.items.map((i: { baleId: number; quantity: number; unitCost: number; lotCode: string; expiresAt: string }) => ({
          baleId: i.baleId,
          quantity: Number(i.quantity),
          unitCost: Number(i.unitCost),
          ...(this.hasLots(i.baleId) ? { lotCode: i.lotCode || undefined, expiresAt: i.expiresAt || null } : {}),
        })),
      })
      .subscribe({
        next: (p) => {
          this.busy.set(false);
          this.showForm.set(false);
          this.message.set(`Compra ${p.code} registrada por S/ ${p.total}${cash ? ' (pagada)' : ' — pendiente de pago'}`);
          this.selected.set(p);
          this.load();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(errorMessage(e));
        },
      });
  }

  // ---- pagos y anulaciones
  pay(p: Purchase) {
    this.error.set(null);
    const v = this.payForm.getRawValue();
    this.api.payPurchase(p.id, { ...v, amount: Number(v.amount), method: v.method as never, reference: v.reference || undefined }).subscribe({
      next: (x) => this.afterChange(x, `Pago registrado. Saldo: S/ ${x.balance}`),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  voidPayment(id: number, code: string) {
    if (!confirm(`¿Anular el pago ${code}? El saldo de la compra vuelve a quedar pendiente.`)) return;
    this.api.voidSupplierPayment(id).subscribe({
      next: (x) => this.afterChange(x, `Pago ${code} anulado`),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  voidPurchase(p: Purchase) {
    if (!confirm(`¿Anular la compra ${p.code}? Se sacará del kardex y del stock lo comprado.`)) return;
    this.api.voidPurchase(p.id).subscribe({
      next: (x) => this.afterChange(x, `Compra ${x.code} anulada`),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  private afterChange(p: Purchase, msg: string) {
    this.selected.set(p);
    this.message.set(msg);
    this.payForm.reset({ amount: this.nextInstallment(p)?.balance ?? p.balance, paymentDate: today(), method: 'TRANSFERENCIA', reference: '' });
    this.load();
  }
}
