import { CurrencyPipe, DatePipe, DecimalPipe } from '@angular/common';
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { Kardex, MovementType, ValuationRow } from '../../../core/models';

/** Kardex valorizado por fardo (costo promedio ponderado). */
@Component({
  selector: 'app-kardex-page',
  imports: [FormsModule, CurrencyPipe, DatePipe, DecimalPipe],
  template: `
    <div class="no-print mb-6 flex flex-wrap items-end gap-3">
      <div class="flex-1">
        <h1 class="text-2xl font-bold">Kardex valorizado</h1>
        <p class="text-sm text-slate-500">Método: costo promedio ponderado · Unidad: fardo · Moneda: soles</p>
      </div>
      <div>
        <label class="label">Fardo</label>
        <select class="input w-80" [(ngModel)]="baleId" (ngModelChange)="load()">
          <option [ngValue]="null" disabled>Selecciona un fardo…</option>
          @for (r of rows(); track r.baleId) {
            <option [ngValue]="r.baleId">{{ r.opened ? '🟢' : '⚪' }} {{ r.code }} · {{ r.name }}</option>
          }
        </select>
      </div>
      <div><label class="label">Desde</label><input class="input" type="date" [(ngModel)]="from" (change)="load()" /></div>
      <div><label class="label">Hasta</label><input class="input" type="date" [(ngModel)]="to" (change)="load()" /></div>
    </div>

    @if (pending().length) {
      <div class="no-print mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        ⚠️ {{ pending().length }} fardo(s) sin saldo inicial: {{ pendingCodes() }}. Ábrelos para valorizarlos y poder registrar compras.
      </div>
    }
    @if (message()) { <p class="no-print mb-4 rounded-lg bg-green-50 p-2 text-sm text-green-700">{{ message() }}</p> }
    @if (error()) { <p class="no-print mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }

    @if (kardex(); as k) {
      @if (!k.opened) {
        <!-- Saldo inicial -->
        <div class="card max-w-xl p-5">
          <p class="text-lg font-bold">Abrir kardex de {{ k.baleCode }}</p>
          <p class="mt-1 text-sm text-slate-600">Se registrará el stock físico actual (<b>{{ physical() }} fardos</b>, incluye reservas activas)
            como <b>saldo inicial</b> al costo unitario que indiques. Usa el costo real de compra o importación.</p>
          <div class="mt-4 flex items-end gap-3">
            <div class="flex-1">
              <label class="label">Costo unitario (S/ por fardo)</label>
              <input class="input" type="number" min="0" step="0.01" [(ngModel)]="openingCost" />
            </div>
            <p class="pb-2 text-sm">Total: <b>{{ (openingCost || 0) * physical() | currency: 'PEN' : 'S/' }}</b></p>
          </div>
          <button class="btn-primary mt-4" [disabled]="openingCost === null || openingCost < 0" (click)="openKardex(k)">Registrar saldo inicial</button>
        </div>
      } @else {
        <!-- Encabezado imprimible -->
        <div class="card mb-4 grid gap-2 p-4 text-sm sm:grid-cols-4">
          <div><p class="label">Artículo</p><p class="font-semibold">{{ k.baleCode }} · {{ k.baleName }}</p></div>
          <div><p class="label">Periodo</p><p>{{ k.from ? (k.from | date: 'dd/MM/yyyy') : 'Inicio' }} – {{ k.to | date: 'dd/MM/yyyy' }}</p></div>
          <div><p class="label">Método</p><p>{{ k.method }}</p></div>
          <div class="no-print flex items-start justify-end gap-2">
            <button class="btn-ghost border border-slate-300" (click)="exportCsv(k)">⬇ CSV / Excel</button>
            <button class="btn-ghost border border-slate-300" (click)="print()">🖨 Imprimir</button>
          </div>
        </div>

        <div class="card overflow-x-auto">
          <table class="kardex">
            <thead>
              <tr>
                <th rowspan="2">Fecha</th><th rowspan="2">Operación</th><th rowspan="2">Documento</th>
                <th colspan="3" class="bg-emerald-50">Entradas</th><th colspan="3" class="bg-rose-50">Salidas</th><th colspan="3" class="bg-sky-50">Saldo</th>
              </tr>
              <tr>
                <th class="bg-emerald-50">Cant.</th><th class="bg-emerald-50">C. unit.</th><th class="bg-emerald-50">Total</th>
                <th class="bg-rose-50">Cant.</th><th class="bg-rose-50">C. unit.</th><th class="bg-rose-50">Total</th>
                <th class="bg-sky-50">Cant.</th><th class="bg-sky-50">C. unit.</th><th class="bg-sky-50">Total</th>
              </tr>
            </thead>
            <tbody>
              @if (k.from) {
                <tr class="bg-slate-50 italic">
                  <td colspan="9">Saldo anterior al {{ k.from | date: 'dd/MM/yyyy' }}</td>
                  <td>{{ k.previousQty }}</td><td>{{ k.previousUnitCost | number: '1.2-4' }}</td><td>{{ k.previousTotal | number: '1.2-2' }}</td>
                </tr>
              }
              @for (l of k.lines; track l.id) {
                <tr>
                  <td class="whitespace-nowrap">{{ l.date | date: 'dd/MM/yy HH:mm' }}</td>
                  <td class="text-left"><span class="tag" [class]="tagStyle(l.type)">{{ l.typeLabel }}</span>
                    <p class="max-w-56 truncate text-[11px] text-slate-500" [title]="l.description ?? ''">{{ l.description }}</p></td>
                  <td class="font-mono text-[11px]">{{ l.documentRef }}</td>
                  <td>{{ l.inQty ?? '' }}</td><td>{{ l.inUnitCost != null ? (l.inUnitCost | number: '1.2-4') : '' }}</td><td>{{ l.inTotal != null ? (l.inTotal | number: '1.2-2') : '' }}</td>
                  <td>{{ l.outQty ?? '' }}</td><td>{{ l.outUnitCost != null ? (l.outUnitCost | number: '1.2-4') : '' }}</td><td>{{ l.outTotal != null ? (l.outTotal | number: '1.2-2') : '' }}</td>
                  <td class="font-semibold">{{ l.balanceQty }}</td><td>{{ l.balanceUnitCost | number: '1.2-4' }}</td><td class="font-semibold">{{ l.balanceTotal | number: '1.2-2' }}</td>
                </tr>
              } @empty {
                <tr><td colspan="12" class="py-6 text-center text-slate-400">Sin movimientos en el periodo</td></tr>
              }
            </tbody>
            <tfoot>
              <tr class="font-bold">
                <td colspan="3" class="text-right">Totales</td>
                <td>{{ k.totalInQty }}</td><td></td><td>{{ k.totalIn | number: '1.2-2' }}</td>
                <td>{{ k.totalOutQty }}</td><td></td><td>{{ k.totalOut | number: '1.2-2' }}</td>
                <td>{{ k.finalQty }}</td><td>{{ k.finalUnitCost | number: '1.2-4' }}</td><td>{{ k.finalTotal | number: '1.2-2' }}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Ajuste -->
        <details class="no-print card mt-6 max-w-2xl p-4">
          <summary class="cursor-pointer font-semibold">⚖️ Registrar ajuste de inventario (merma, faltante o sobrante)</summary>
          <div class="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label">Tipo</label>
              <select class="input" [(ngModel)]="adjType">
                <option value="AJUSTE_SALIDA">Salida: merma / faltante / daño</option>
                <option value="AJUSTE_ENTRADA">Entrada: sobrante / hallazgo</option>
              </select>
            </div>
            <div><label class="label">Cantidad (fardos)</label><input class="input" type="number" min="1" [(ngModel)]="adjQty" /></div>
            @if (adjType === 'AJUSTE_ENTRADA') {
              <div><label class="label">Costo unitario (vacío = promedio actual)</label>
                <input class="input" type="number" min="0" step="0.01" [(ngModel)]="adjCost" [placeholder]="(k.finalUnitCost | number: '1.2-4') ?? ''" /></div>
            }
            <div [class.sm:col-span-2]="adjType !== 'AJUSTE_ENTRADA'"><label class="label">Motivo *</label>
              <input class="input" [(ngModel)]="adjReason" maxlength="200" placeholder="Ej.: inventario físico del 30/11, fardo mojado" /></div>
          </div>
          <button class="btn-primary mt-3" [disabled]="!adjQty || adjQty < 1 || !adjReason.trim()" (click)="adjust(k)">Registrar ajuste</button>
        </details>
      }
    } @else if (!baleId) {
      <div class="card p-10 text-center text-slate-400">Selecciona un fardo para ver su kardex. 🟢 = con kardex, ⚪ = sin saldo inicial.</div>
    }
  `,
  styles: `
    .kardex { width: 100%; border-collapse: collapse; font-size: 0.78rem; }
    .kardex th, .kardex td { border: 1px solid var(--color-slate-200); padding: 0.3rem 0.45rem; text-align: right; }
    .kardex th { font-size: 0.68rem; text-transform: uppercase; color: var(--color-slate-600); text-align: center; }
    .kardex td:nth-child(-n + 3) { text-align: left; }
    .tag { border-radius: 9999px; padding: 0.05rem 0.45rem; font-size: 0.68rem; font-weight: 700; }
    @media print {
      .no-print { display: none !important; }
    }
  `,
})
export class KardexPage implements OnInit {
  private api = inject(ApiService);

  /** ?bale= para abrir directo un fardo (desde Inventario). */
  readonly bale = input<string>();

  readonly rows = signal<ValuationRow[]>([]);
  readonly pending = signal<ValuationRow[]>([]);
  readonly kardex = signal<Kardex | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  baleId: number | null = null;
  from = '';
  to = '';
  openingCost: number | null = null;
  adjType: MovementType = 'AJUSTE_SALIDA';
  adjQty = 1;
  adjCost: number | null = null;
  adjReason = '';

  ngOnInit() {
    this.baleId = this.bale() ? Number(this.bale()) : null;
    this.loadRows();
    if (this.baleId) this.load();
  }

  pendingCodes() {
    return this.pending().map((r) => r.code).join(', ');
  }

  physical() {
    return this.rows().find((r) => r.baleId === this.baleId)?.physicalQty ?? 0;
  }

  private loadRows() {
    this.api.valuation().subscribe((v) => {
      this.rows.set(v.rows);
      this.pending.set(v.rows.filter((r) => !r.opened && r.active));
    });
  }

  load() {
    if (!this.baleId) return;
    this.error.set(null);
    this.api.kardex(this.baleId, { from: this.from, to: this.to }).subscribe({
      next: (k) => this.kardex.set(k),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  openKardex(k: Kardex) {
    this.run(this.api.openKardex(k.baleId, Number(this.openingCost)), `Kardex de ${k.baleCode} abierto`);
  }

  adjust(k: Kardex) {
    this.run(
      this.api.adjustInventory({
        baleId: k.baleId,
        type: this.adjType,
        quantity: Number(this.adjQty),
        unitCost: this.adjType === 'AJUSTE_ENTRADA' && this.adjCost !== null ? Number(this.adjCost) : null,
        reason: this.adjReason.trim(),
      }),
      'Ajuste registrado',
      () => {
        this.adjQty = 1;
        this.adjCost = null;
        this.adjReason = '';
      },
    );
  }

  private run(obs: ReturnType<ApiService['openKardex']>, msg: string, after?: () => void) {
    this.error.set(null);
    this.message.set(null);
    obs.subscribe({
      next: () => {
        this.message.set(msg);
        after?.();
        this.loadRows();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  tagStyle(t: MovementType): string {
    if (t === 'SALDO_INICIAL') return 'bg-slate-200 text-slate-700';
    if (t === 'COMPRA' || t === 'AJUSTE_ENTRADA' || t === 'DEVOLUCION_VENTA') return 'bg-emerald-100 text-emerald-700';
    return 'bg-rose-100 text-rose-700';
  }

  print() {
    window.print();
  }

  exportCsv(k: Kardex) {
    downloadCsv(
      `kardex_${k.baleCode}_${k.to}.csv`,
      ['Fecha', 'Operación', 'Documento', 'Detalle', 'Ent. cant', 'Ent. c.unit', 'Ent. total', 'Sal. cant', 'Sal. c.unit',
        'Sal. total', 'Saldo cant', 'Saldo c.unit', 'Saldo total'],
      [
        ...(k.from ? [[k.from, 'Saldo anterior', '', '', '', '', '', '', '', '', k.previousQty, k.previousUnitCost, k.previousTotal]] : []),
        ...k.lines.map((l) => [l.date.replace('T', ' ').slice(0, 16), l.typeLabel, l.documentRef, l.description, l.inQty,
          l.inUnitCost, l.inTotal, l.outQty, l.outUnitCost, l.outTotal, l.balanceQty, l.balanceUnitCost, l.balanceTotal]),
        ['', 'TOTALES', '', '', k.totalInQty, '', k.totalIn, k.totalOutQty, '', k.totalOut, k.finalQty, k.finalUnitCost, k.finalTotal],
      ],
    );
  }
}
