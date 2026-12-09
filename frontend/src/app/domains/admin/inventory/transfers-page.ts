import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { Bale, BranchStockRow, StockTransfer } from '../../../core/models';

/** Pasar fardos de una sucursal a otra (no cambia el costo ni el total de la empresa). */
@Component({
  selector: 'app-transfers-page',
  imports: [FormsModule, DatePipe, RouterLink],
  template: `
    <h1 class="text-2xl font-bold">Pasar a otra sucursal</h1>
    <p class="mb-6 text-sm text-slate-500">Cuando llevas fardos de una tienda a otra, regístralo aquí para que el stock de cada una cuadre.</p>

    @if (!branch.multi()) {
      <div class="card px-6 py-10 text-center">
        <p class="text-4xl">🏬</p>
        <p class="mt-2 font-semibold">Por ahora tienes una sola sucursal.</p>
        <p class="text-sm text-slate-500">Cuando abras otra, agrégala en <a routerLink="/admin/company" class="font-semibold text-brand-700 underline">Mi empresa</a> y aquí podrás pasarle fardos.</p>
      </div>
    } @else {
      @if (message()) { <p class="mb-4 rounded-xl bg-green-50 p-3 text-sm text-green-700">{{ message() }}</p> }

      <div class="card mb-8 p-5">
        <div class="grid items-end gap-3 sm:grid-cols-[1fr_auto_1fr]">
          <div><label class="label">Sale de</label>
            <select class="input" [ngModel]="from()" (ngModelChange)="setFrom($event)">
              @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
            </select></div>
          <button type="button" class="btn-ghost mb-0.5 text-xl" title="Invertir" (click)="swap()">⇄</button>
          <div><label class="label">Llega a</label>
            <select class="input" [ngModel]="to()" (ngModelChange)="toSel.set($event)">
              @for (b of branch.active(); track b.id) { <option [ngValue]="b.id" [disabled]="b.id === from()">{{ b.name }}</option> }
            </select></div>
        </div>

        <p class="label mt-5">¿Cuántos fardos pasas de cada modelo?</p>
        <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          @for (b of available(); track b.bale.id) {
            <div class="flex items-center gap-3 rounded-xl border p-3" [class]="(qty()[b.bale.id] ?? 0) > 0 ? 'border-brand-300 bg-brand-50/50' : 'border-slate-100'">
              <div class="min-w-0 flex-1">
                <p class="truncate font-medium">{{ b.bale.name }}</p>
                <p class="text-xs text-slate-500"><span class="font-mono">{{ b.bale.code }}</span> · hay {{ b.stock }}</p>
              </div>
              <button type="button" class="btn-ghost border border-slate-200 px-2" (click)="step(b.bale.id, -1, b.stock)">−</button>
              <span class="w-6 text-center font-bold">{{ qty()[b.bale.id] ?? 0 }}</span>
              <button type="button" class="btn-ghost border border-slate-200 px-2" (click)="step(b.bale.id, 1, b.stock)">+</button>
            </div>
          } @empty {
            <p class="text-sm text-slate-500">{{ branch.name(from()) }} no tiene fardos en stock.</p>
          }
        </div>

        <input class="input mt-4" [(ngModel)]="notes" placeholder="Nota (opcional): quién los llevó, en qué carro…" />
        @if (error()) { <p class="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
        <button class="btn-primary mt-4" [disabled]="!units() || busy() || from() === to()" (click)="save()">
          🔁 Pasar {{ units() }} fardo(s) a {{ branch.name(to()) }}
        </button>
      </div>

      <h2 class="mb-3 text-lg font-bold">Traslados anteriores</h2>
      <div class="card divide-y divide-pink-50">
        @for (t of history(); track t.id) {
          <div class="flex flex-wrap items-center gap-3 px-4 py-3">
            <span class="font-mono text-xs text-slate-400">{{ t.code }}</span>
            <span class="font-semibold">{{ t.fromBranchName }} → {{ t.toBranchName }}</span>
            <span class="flex-1 text-sm text-slate-500">
              @for (i of t.items; track i.baleId; let last = $last) { {{ i.quantity }} × {{ i.baleName }}{{ last ? '' : ', ' }} }
            </span>
            <span class="text-xs text-slate-400">{{ t.createdAt | date: 'dd/MM/yyyy HH:mm' }}{{ t.createdBy ? ' · ' + t.createdBy : '' }}</span>
          </div>
        } @empty {
          <p class="px-4 py-6 text-center text-slate-500">Aún no pasaste fardos entre sucursales.</p>
        }
      </div>
    }
  `,
})
export class TransfersPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);

  private readonly bales = signal<Bale[]>([]);
  private readonly stock = signal<BranchStockRow[]>([]);
  readonly history = signal<StockTransfer[]>([]);
  readonly fromSel = signal<number | null>(null);
  readonly toSel = signal<number | null>(null);
  /** Por defecto sale de la sucursal en la que se trabaja y llega a otra. */
  readonly from = computed(() => this.fromSel() ?? this.branch.currentId());
  readonly to = computed(() => {
    const t = this.toSel();
    return t !== null && t !== this.from() ? t : (this.branch.active().find((b) => b.id !== this.from())?.id ?? null);
  });
  readonly qty = signal<Partial<Record<number, number>>>({});
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  notes = '';

  /** Fardos con stock en la sucursal de origen. */
  readonly available = computed(() => {
    const from = this.from();
    return this.bales()
      .map((bale) => ({ bale, stock: this.stock().find((r) => r.baleId === bale.id && r.branchId === from)?.stock ?? 0 }))
      .filter((b) => b.stock > 0);
  });
  readonly units = computed(() => Object.values(this.qty()).reduce((t: number, n) => t + (n ?? 0), 0));

  ngOnInit() {
    this.api.bales({ size: 200 }).subscribe((p) => this.bales.set(p.content));
    this.reload();
  }

  private reload() {
    this.api.allBranchStock().subscribe((s) => this.stock.set(s));
    this.api.transfers().subscribe((t) => this.history.set(t));
  }

  setFrom(id: number) {
    this.fromSel.set(id);
    this.qty.set({});
  }

  swap() {
    const f = this.from();
    this.setFrom(this.to()!);
    this.toSel.set(f);
  }

  step(baleId: number, delta: number, max: number) {
    const next = Math.min(max, Math.max(0, (this.qty()[baleId] ?? 0) + delta));
    this.qty.update((q) => ({ ...q, [baleId]: next }));
  }

  save() {
    const items = Object.entries(this.qty()).filter(([, n]) => (n ?? 0) > 0).map(([baleId, quantity]) => ({ baleId: Number(baleId), quantity: quantity ?? 0 }));
    this.busy.set(true);
    this.error.set(null);
    this.api.createTransfer({ fromBranchId: this.from()!, toBranchId: this.to()!, notes: this.notes || undefined, items }).subscribe({
      next: (t) => {
        this.busy.set(false);
        this.qty.set({});
        this.notes = '';
        this.message.set(`✓ ${t.totalUnits} fardo(s) pasaron de ${t.fromBranchName} a ${t.toBranchName}.`);
        this.reload();
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
