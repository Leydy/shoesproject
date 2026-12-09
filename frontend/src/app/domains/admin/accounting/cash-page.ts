import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { CashMovementType, CashSession, PAYMENT_METHODS, PaymentMethod } from '../../../core/models';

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

@Component({
  selector: 'app-cash-page',
  imports: [FormsModule, CurrencyPipe, DatePipe],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Caja{{ branch.multi() ? ' de ' + (branch.current()?.name ?? '') : '' }}</h1>
        <p class="text-sm text-slate-500">Los cobros y pagos en efectivo exigen caja abierta. Otros medios (transferencia, Yape) se muestran aparte.</p>
      </div>
      @if (session(); as s) {
        <span class="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-700">🟢 {{ s.code }} abierta por {{ s.openedBy }} · {{ s.openedAt | date: 'dd/MM HH:mm' }}</span>
      } @else if (loaded()) {
        <span class="rounded-full bg-slate-200 px-3 py-1 text-sm font-bold text-slate-600">⚫ Caja cerrada</span>
      }
    </div>

    @if (message()) { <p class="mb-4 rounded-lg bg-green-50 p-2 text-sm text-green-700">{{ message() }}</p> }
    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }

    @if (loaded() && !session()) {
      <div class="card mb-8 max-w-md p-5">
        <p class="text-lg font-bold">Abrir caja</p>
        <p class="mb-3 text-sm text-slate-500">Cuenta el efectivo con que empiezas el turno (fondo / sencillo).</p>
        <label class="label">Fondo inicial (S/)</label>
        <input class="input mb-3" type="number" min="0" step="0.1" [(ngModel)]="openingAmount" />
        <input class="input mb-3" [(ngModel)]="openNotes" placeholder="Notas (opcional)" />
        <button class="btn-primary w-full" [disabled]="openingAmount === null || openingAmount < 0" (click)="open()">Abrir caja</button>
      </div>
    }

    @if (session(); as s) {
      <div class="mb-4 grid gap-4 sm:grid-cols-4">
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Fondo inicial</p><p class="text-xl font-bold">{{ s.openingAmount | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Ingresos efectivo</p><p class="text-xl font-bold text-emerald-600">{{ s.cashIn | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card p-4"><p class="text-xs uppercase text-slate-500">Egresos efectivo</p><p class="text-xl font-bold text-rose-600">{{ s.cashOut | currency: 'PEN' : 'S/' }}</p></div>
        <div class="card bg-slate-900 p-4 text-white"><p class="text-xs uppercase text-slate-300">Efectivo en caja</p><p class="text-2xl font-extrabold">{{ s.currentCash | currency: 'PEN' : 'S/' }}</p></div>
      </div>
      <div class="mb-6 flex flex-wrap gap-2 text-sm">
        @for (m of methodKeys(s); track m) {
          <span class="rounded-full border border-slate-200 bg-white px-3 py-1">{{ m.replace('_', ' / ') }}: <b>{{ s.netByMethod[m] | currency: 'PEN' : 'S/' }}</b></span>
        }
      </div>

      <div class="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section>
          <div class="card overflow-x-auto">
            <table class="table">
              <thead><tr><th>Hora</th><th>Tipo</th><th>Detalle</th><th>Medio</th><th class="text-right">Ingreso</th><th class="text-right">Egreso</th><th></th></tr></thead>
              <tbody>
                @for (m of s.movements; track m.id) {
                  <tr [class.opacity-50]="!m.active">
                    <td class="text-xs">{{ m.date | date: 'HH:mm' }}</td>
                    <td class="text-xs font-semibold">{{ typeLabel[m.type] }}</td>
                    <td class="text-xs">{{ m.description }}{{ m.reference ? ' · ' + m.reference : '' }}{{ m.accountCode ? ' · cta ' + m.accountCode : '' }}</td>
                    <td class="text-xs">{{ m.method.replace('_', ' / ') }}</td>
                    <td class="text-right text-emerald-700">{{ m.direction === 'I' ? (m.amount | currency: 'PEN' : 'S/') : '' }}</td>
                    <td class="text-right text-rose-700">{{ m.direction === 'E' ? (m.amount | currency: 'PEN' : 'S/') : '' }}</td>
                    <td>@if (m.active && (m.type === 'GASTO' || m.type === 'INGRESO')) {
                      <button class="btn-ghost text-xs text-red-600" (click)="voidMovement(m.id)">Anular</button> }</td>
                  </tr>
                } @empty {
                  <tr><td colspan="7" class="py-6 text-center text-slate-400">Sin movimientos en este turno</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>

        <aside class="space-y-4">
          <!-- Gasto / ingreso -->
          <div class="card p-4">
            <div class="mb-3 flex gap-2">
              <button class="btn flex-1 border" [class]="mvType === 'GASTO' ? 'border-rose-400 bg-rose-50 text-rose-700' : 'border-slate-300'" (click)="mvType = 'GASTO'">➖ Gasto</button>
              <button class="btn flex-1 border" [class]="mvType === 'INGRESO' ? 'border-emerald-400 bg-emerald-50 text-emerald-700' : 'border-slate-300'" (click)="mvType = 'INGRESO'">➕ Ingreso</button>
            </div>
            <div class="grid gap-2">
              <input class="input" [(ngModel)]="mvDescription" placeholder="Descripción (ej. flete a Arequipa)" maxlength="200" />
              <div class="grid grid-cols-2 gap-2">
                <input class="input" type="number" min="0.01" step="0.1" [(ngModel)]="mvAmount" placeholder="Monto" />
                <select class="input" [(ngModel)]="mvMethod">
                  @for (m of methods; track m) { <option [value]="m">{{ m.replace('_', ' / ') }}</option> }
                </select>
              </div>
              @if (mvType === 'GASTO') {
                <select class="input" [(ngModel)]="mvAccount">
                  @for (a of expenseAccounts; track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.label }}</option> }
                </select>
                <select class="input" [(ngModel)]="mvDestination">
                  <option value="94">Destino 94 · Gasto administrativo</option>
                  <option value="95">Destino 95 · Gasto de ventas</option>
                </select>
              }
              <input class="input" [(ngModel)]="mvReference" placeholder="Comprobante / referencia" />
              <button class="btn-primary" [disabled]="!mvDescription.trim() || !mvAmount || mvAmount <= 0" (click)="addMovement()">Registrar {{ mvType === 'GASTO' ? 'gasto' : 'ingreso' }}</button>
            </div>
          </div>

          <!-- Arqueo -->
          <div class="card p-4">
            <p class="mb-2 font-bold">Arqueo y cierre</p>
            <div class="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              @for (d of denominations; track d; let i = $index) {
                <label class="flex items-center gap-2">
                  <span class="w-16 text-right text-xs text-slate-500">{{ d >= 10 ? '💵' : '🪙' }} S/ {{ d }}</span>
                  <input class="input py-1" type="number" min="0" [ngModel]="counts()[i]" (ngModelChange)="setCount(i, $event)" />
                </label>
              }
            </div>
            <div class="mt-3 space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              <div class="flex justify-between"><span>Esperado</span><b>{{ s.currentCash | currency: 'PEN' : 'S/' }}</b></div>
              <div class="flex justify-between"><span>Contado</span><b>{{ counted() | currency: 'PEN' : 'S/' }}</b></div>
              <div class="flex justify-between border-t border-slate-200 pt-1" [class.text-red-600]="counted() - s.currentCash < -0.001" [class.text-emerald-700]="counted() - s.currentCash > 0.001">
                <span>Diferencia</span><b>{{ counted() - s.currentCash | currency: 'PEN' : 'S/' }}</b>
              </div>
            </div>
            <input class="input mt-2" [(ngModel)]="closeNotes" placeholder="Observaciones del cierre" />
            <button class="btn mt-2 w-full bg-slate-900 text-white hover:bg-slate-700" (click)="close(s)">Cerrar caja</button>
            <p class="mt-1 text-xs text-slate-500">La diferencia se contabiliza como faltante (6592) o sobrante (7592).</p>
          </div>
        </aside>
      </div>
    }

    <!-- Historial -->
    <h2 class="mb-3 mt-10 text-lg font-bold">Historial de turnos (30 días)</h2>
    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Turno</th><th>Apertura</th><th>Cierre</th><th class="text-right">Fondo</th><th class="text-right">Esperado</th><th class="text-right">Contado</th><th class="text-right">Diferencia</th><th></th></tr></thead>
        <tbody>
          @for (h of history(); track h.id) {
            <tr>
              <td class="font-mono text-xs">{{ h.code }}</td>
              <td class="text-xs">{{ h.openedAt | date: 'dd/MM HH:mm' }} · {{ h.openedBy }}</td>
              <td class="text-xs">{{ h.closedAt ? (h.closedAt | date: 'dd/MM HH:mm') + ' · ' + h.closedBy : 'ABIERTA' }}</td>
              <td class="text-right">{{ h.openingAmount | currency: 'PEN' : 'S/' }}</td>
              <td class="text-right">{{ h.expectedCash != null ? (h.expectedCash | currency: 'PEN' : 'S/') : '—' }}</td>
              <td class="text-right">{{ h.countedCash != null ? (h.countedCash | currency: 'PEN' : 'S/') : '—' }}</td>
              <td class="text-right font-semibold" [class.text-red-600]="(h.difference ?? 0) < 0" [class.text-emerald-700]="(h.difference ?? 0) > 0">
                {{ h.difference != null ? (h.difference | currency: 'PEN' : 'S/') : '—' }}</td>
              <td><button class="btn-ghost text-xs" (click)="viewSession(h.id)">Ver</button></td>
            </tr>
          } @empty {
            <tr><td colspan="8" class="py-6 text-center text-slate-400">Sin turnos</td></tr>
          }
        </tbody>
      </table>
    </div>

    @if (detail(); as d) {
      <div class="card mt-4 p-4 text-sm">
        <div class="mb-2 flex items-center justify-between">
          <p class="font-bold">{{ d.code }} · {{ d.movements.length }} movimientos</p>
          <button class="btn-ghost" (click)="detail.set(null)">✕</button>
        </div>
        @if (d.countDetail) { <p class="mb-2 text-xs text-slate-500">Conteo: {{ d.countDetail }}</p> }
        @for (m of d.movements; track m.id) {
          <p class="border-b border-slate-100 py-1 text-xs">{{ m.date | date: 'HH:mm' }} · {{ typeLabel[m.type] }} · {{ m.description }} ·
            <b [class.text-emerald-700]="m.direction === 'I'" [class.text-rose-700]="m.direction === 'E'">{{ m.direction === 'I' ? '+' : '−' }}{{ m.amount | currency: 'PEN' : 'S/' }}</b> ({{ m.method }})</p>
        }
      </div>
    }
  `,
})
export class CashPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);

  readonly methods = PAYMENT_METHODS;
  readonly expenseAccounts = EXPENSE_ACCOUNTS;
  readonly denominations = DENOMINATIONS;
  readonly typeLabel = TYPE_LABEL;

  readonly session = signal<CashSession | null>(null);
  readonly loaded = signal(false);
  readonly history = signal<CashSession[]>([]);
  readonly detail = signal<CashSession | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  readonly counts = signal<number[]>(DENOMINATIONS.map(() => 0));
  readonly counted = computed(() =>
    Math.round(this.counts().reduce((t, n, i) => t + (Number(n) || 0) * DENOMINATIONS[i], 0) * 100) / 100,
  );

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
    this.api.cashCurrent().subscribe((s) => {
      this.session.set(s);
      this.loaded.set(true);
    });
    this.api.cashSessions().subscribe((h) => this.history.set(h));
  }

  methodKeys(s: CashSession): PaymentMethod[] {
    return Object.keys(s.netByMethod) as PaymentMethod[];
  }

  setCount(i: number, v: number) {
    this.counts.update((c) => c.map((x, idx) => (idx === i ? Number(v) || 0 : x)));
  }

  open() {
    this.run(this.api.cashOpen(Number(this.openingAmount), this.openNotes || undefined), 'Caja abierta');
  }

  addMovement() {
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
      },
    );
  }

  voidMovement(id: number) {
    if (!confirm('¿Anular este movimiento? Se registrará el movimiento inverso y su extorno contable.')) return;
    this.run(this.api.cashVoidMovement(id), 'Movimiento anulado');
  }

  close(s: CashSession) {
    const diff = this.counted() - s.currentCash;
    const msg = Math.abs(diff) < 0.005 ? 'La caja cuadra exacto.' : `Hay una ${diff < 0 ? 'FALTANTE' : 'SOBRANTE'} de S/ ${Math.abs(diff).toFixed(2)}.`;
    if (!confirm(`${msg} ¿Cerrar la caja ${s.code}?`)) return;
    const detail = this.counts().map((n, i) => (n ? `${DENOMINATIONS[i]}x${n}` : '')).filter(Boolean).join(';');
    this.run(this.api.cashClose(this.counted(), detail || undefined, this.closeNotes || undefined), 'Caja cerrada', () => {
      this.counts.set(DENOMINATIONS.map(() => 0));
      this.closeNotes = '';
    });
  }

  viewSession(id: number) {
    this.api.cashSession(id).subscribe((d) => this.detail.set(d));
  }

  private run(obs: Observable<unknown>, msg: string, after?: () => void) {
    this.error.set(null);
    this.message.set(null);
    obs.subscribe({
      next: () => {
        this.message.set(msg);
        after?.();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
