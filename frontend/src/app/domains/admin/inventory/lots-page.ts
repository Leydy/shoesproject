import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../../core/api.service';
import { Lot, LotStatus, LotTrace } from '../../../core/models';

const STATUS: Record<LotStatus, { label: string; style: string }> = {
  VENCIDO: { label: 'Vencido', style: 'bg-rose-100 text-rose-700' },
  POR_VENCER: { label: 'Por vencer', style: 'bg-amber-100 text-amber-800' },
  VIGENTE: { label: 'Vigente', style: 'bg-green-100 text-green-700' },
  AGOTADO: { label: 'Agotado', style: 'bg-slate-100 text-slate-500' },
};

type Filter = 'stock' | 'expiring' | 'all';

/** Lotes: cuánto queda de cada uno, dónde está, cuándo vence y a quién se vendió. */
@Component({
  selector: 'app-lots-page',
  imports: [FormsModule, DatePipe, RouterLink],
  template: `
    <h1 class="text-2xl font-bold">Lotes</h1>
    <p class="mb-6 text-sm text-slate-500">Cada compra de un producto con <b>control por lotes</b> entra como un lote. Al vender, el sistema saca solo del que vence antes (o del más antiguo).</p>

    <div class="mb-4 flex flex-wrap items-center gap-2">
      @for (f of filters; track f.key) {
        <button class="rounded-full px-4 py-1.5 text-sm font-medium transition" (click)="filter.set(f.key)"
                [class]="filter() === f.key ? 'bg-brand-500 text-white shadow-sm' : 'bg-white text-slate-600 hover:bg-brand-50'">
          {{ f.label }}@if (f.key === 'expiring' && expiringCount()) { <span class="ml-1 rounded-full bg-white/30 px-1.5">{{ expiringCount() }}</span> }
        </button>
      }
      <input class="input ml-auto w-60" placeholder="Buscar fardo o lote…" [(ngModel)]="q" />
    </div>

    @if (!lots().length && loaded()) {
      <div class="card px-6 py-10 text-center">
        <p class="text-4xl">🔖</p>
        <p class="mt-2 font-semibold">Todavía no hay lotes.</p>
        <p class="text-sm text-slate-500">Activa <b>Control por lotes</b> en el fardo (en <a routerLink="/admin/bales" class="font-semibold text-brand-700 underline">Fardos</a>) y registra una compra.</p>
      </div>
    } @else {
      <div class="grid gap-6" [class.xl:grid-cols-[1fr_26rem]]="selected()">
        <div class="card divide-y divide-pink-50">
          @for (l of shown(); track l.id) {
            <button class="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-brand-50/40" [class.bg-brand-50]="selected()?.id === l.id" (click)="open(l)">
              <div class="min-w-0 flex-1">
                <p class="font-semibold">
                  <span class="font-mono" [class.text-slate-400]="l.noLot">{{ l.noLot ? 'Sin lote' : l.code }}</span>
                  <span class="font-normal text-slate-500"> · {{ l.baleName }}</span>
                </p>
                <p class="text-xs text-slate-500">
                  {{ l.noLot ? 'Stock que había antes de activar los lotes' : 'Llegó el ' + (l.receivedDate | date: 'dd/MM/yyyy') }}
                  {{ l.supplierName ? ' · ' + l.supplierName : '' }}
                  @for (b of l.branches; track b.branchId) { · 📍 {{ b.branchName }}: {{ b.stock }} }
                </p>
              </div>
              @if (l.expiresAt) {
                <span class="text-sm" [class.text-rose-600]="l.status === 'VENCIDO'" [class.text-amber-700]="l.status === 'POR_VENCER'">
                  vence {{ l.expiresAt | date: 'dd/MM/yyyy' }}
                  @if (l.status === 'POR_VENCER') { (en {{ l.daysToExpire }} d) }
                </span>
              }
              <span class="w-20 text-right"><b class="text-lg">{{ l.stock }}</b><span class="text-xs text-slate-400"> de {{ l.initialQty || l.stock }}</span></span>
              <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" [class]="status[l.status].style">{{ status[l.status].label }}</span>
            </button>
          } @empty {
            <p class="px-4 py-8 text-center text-slate-500">{{ filter() === 'expiring' ? '🌸 Ningún lote por vencer.' : 'No hay lotes con ese filtro.' }}</p>
          }
        </div>

        @if (selected(); as l) {
          <aside class="card h-fit p-5 text-sm">
            <div class="mb-3 flex items-start justify-between">
              <div>
                <p class="font-mono text-lg font-bold">{{ l.noLot ? 'Sin lote' : l.code }}</p>
                <p class="text-slate-500">{{ l.baleCode }} · {{ l.baleName }}</p>
                @if (l.purchaseCode) { <p class="text-slate-500">Compra {{ l.purchaseCode }}{{ l.supplierName ? ' a ' + l.supplierName : '' }}</p> }
              </div>
              <button class="btn-ghost" (click)="selected.set(null)">✕</button>
            </div>
            <p class="label">¿A dónde se fue?</p>
            @for (t of trace(); track $index) {
              <div class="mb-1 flex items-center gap-2 rounded-lg border border-slate-100 p-2" [class.opacity-50]="t.returned">
                <span class="text-lg">{{ icon(t.type) }}</span>
                <div class="flex-1">
                  <p [class.line-through]="t.returned"><b>{{ t.quantity }}</b> · {{ t.who }}</p>
                  <p class="text-xs text-slate-500">{{ t.reference }} · {{ t.branchName }} · {{ t.date | date: 'dd/MM/yyyy HH:mm' }}{{ t.returned ? ' · devuelto' : '' }}</p>
                </div>
              </div>
            } @empty {
              <p class="text-slate-400">Todavía no sale nada de este lote.</p>
            }
          </aside>
        }
      </div>
    }
  `,
})
export class LotsPage implements OnInit {
  private api = inject(ApiService);
  readonly status = STATUS;
  readonly filters: { key: Filter; label: string }[] = [
    { key: 'stock', label: 'Con stock' },
    { key: 'expiring', label: '⏰ Por vencer o vencidos' },
    { key: 'all', label: 'Todos' },
  ];

  readonly lots = signal<Lot[]>([]);
  readonly loaded = signal(false);
  readonly filter = signal<Filter>('stock');
  readonly selected = signal<Lot | null>(null);
  readonly trace = signal<LotTrace[]>([]);
  private readonly query = signal('');
  get q() {
    return this.query();
  }
  set q(v: string) {
    this.query.set(v);
  }

  readonly expiringCount = computed(() => this.lots().filter((l) => l.status === 'POR_VENCER' || l.status === 'VENCIDO').length);
  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.lots().filter((l) => {
      if (this.filter() === 'stock' && l.stock === 0) return false;
      if (this.filter() === 'expiring' && l.status !== 'POR_VENCER' && l.status !== 'VENCIDO') return false;
      return !q || [l.code, l.baleCode, l.baleName, l.supplierName ?? ''].some((x) => x.toLowerCase().includes(q));
    });
  });

  ngOnInit() {
    this.api.lots().subscribe((l) => {
      this.lots.set(l);
      this.loaded.set(true);
    });
  }

  open(l: Lot) {
    this.selected.set(l);
    this.trace.set([]);
    this.api.lotTrace(l.id).subscribe((t) => this.trace.set(t));
  }

  icon(type: string): string {
    return ({ VENTA: '🛒', RESERVA: '📌', TRASLADO: '🔁', ANULA_COMPRA: '↩️' } as Record<string, string>)[type] ?? '📋';
  }
}
