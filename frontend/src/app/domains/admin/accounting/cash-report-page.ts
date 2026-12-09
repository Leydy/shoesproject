import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { localIso, todayIso } from '../../../core/dates';
import { CashDayReport, CashDaySummary, CashMovementType, CashSession, PaymentMethod } from '../../../core/models';
import { Kpi, KpiCards } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const TYPE_LABEL: Record<CashMovementType, string> = {
  COBRO: 'Cobros', PAGO_PROVEEDOR: 'Pagos a proveedores', GASTO: 'Gastos', INGRESO: 'Otros ingresos', ANULACION: 'Anulaciones',
};
const TYPE_TAG: Record<CashMovementType, string> = {
  COBRO: 'tag-green', PAGO_PROVEEDOR: 'tag-blue', GASTO: 'tag-red', INGRESO: 'tag-violet', ANULACION: 'tag-stone',
};
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const methodLabel = (m: string) => m.replace('_', ' / ');

interface Denomination { value: number; count: number; total: number }

/** Reporte de cajas por día: qué turnos hubo, cuánto entró y salió y cómo se cerró cada uno (arqueo). */
@Component({
  selector: 'app-cash-report-page',
  imports: [FormsModule, CurrencyPipe, DatePipe, AdminIcon, Tooltip, KpiCards],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Reporte de cajas</h1>
        <p class="mt-1 text-sm text-stone-500">Elige un día para ver sus turnos, lo que entró y salió y cómo se cerró cada caja.</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex items-center overflow-hidden rounded-lg border border-stone-300 bg-white">
          <button class="px-2.5 py-2 hover:bg-stone-100" (click)="shift(-1)" appTooltip="Día anterior" aria-label="Día anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
          <input type="date" class="border-x border-stone-200 px-2 py-1.5 text-sm outline-none" [max]="today" [ngModel]="date()" (ngModelChange)="pick($event)" aria-label="Día" />
          <button class="px-2.5 py-2 hover:bg-stone-100 disabled:opacity-40" (click)="shift(1)" [disabled]="date() >= today" appTooltip="Día siguiente" aria-label="Día siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
        </div>
        <button class="btn-ghost" (click)="pick(yesterday)" [class.!bg-stone-900]="date() === yesterday" [class.!text-white]="date() === yesterday">Ayer</button>
        <button class="btn-ghost" (click)="pick(today)" [class.!bg-stone-900]="date() === today" [class.!text-white]="date() === today">Hoy</button>
        @if (branch.multi()) {
          <select class="input w-auto" [ngModel]="branchId()" (ngModelChange)="branchId.set($event); load()" aria-label="Sucursal">
            <option [ngValue]="null">Todas las sucursales</option>
            @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
          </select>
        }
        <button class="btn-ghost" (click)="export()" [disabled]="!report()?.sessions" appTooltip="Descargar los movimientos del día en CSV (Excel)">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
      </div>
    </div>

    @if (error()) { <div class="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{{ error() }}</div> }

    <!-- Calendario del mes -->
    <div class="card mb-5 p-4">
      <div class="mb-3 flex items-center justify-between">
        <div class="flex items-center gap-1">
          <button class="icon-btn" (click)="shiftMonth(-1)" appTooltip="Mes anterior" aria-label="Mes anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
          <p class="w-36 text-center font-semibold capitalize text-stone-900">{{ date() + 'T12:00' | date: 'MMMM yyyy' }}</p>
          <button class="icon-btn" (click)="shiftMonth(1)" [disabled]="date().slice(0, 7) >= today.slice(0, 7)" appTooltip="Mes siguiente" aria-label="Mes siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
        </div>
        <div class="flex flex-wrap gap-3 text-[11.5px] text-stone-500">
          <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-emerald-500"></span> Cuadró</span>
          <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-red-500"></span> Faltante</span>
          <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-sky-500"></span> Sobrante</span>
          <span class="flex items-center gap-1"><span class="h-2 w-2 rounded-full bg-amber-500"></span> Abierta</span>
        </div>
      </div>
      <div class="grid grid-cols-7 gap-1.5 text-center">
        @for (w of weekdays; track w) { <span class="pb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-400">{{ w }}</span> }
        @for (blank of leading(); track $index) { <span></span> }
        @for (d of month(); track d.date) {
          <button class="day" [class.on]="d.date === date()" [class.empty]="!d.sessions" [disabled]="d.date > today" (click)="pick(d.date)"
                  [appTooltip]="d.sessions ? d.sessions + ' turno(s) · ingresos ' + money(d.income) + (d.difference ? ' · diferencia ' + money(d.difference) : '') : 'Sin turnos'">
            <span class="text-[13px] font-semibold">{{ +d.date.slice(8) }}</span>
            @if (d.sessions) {
              <span class="mt-0.5 flex items-center justify-center gap-1 text-[10.5px] text-stone-500">
                <span class="h-1.5 w-1.5 rounded-full" [class]="dot(d)"></span>{{ d.sessions }}
              </span>
            }
          </button>
        }
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="loading() && !report()" />

    @if (report(); as r) {
      @if (!r.sessions) {
        <div class="card mt-5 flex flex-col items-center gap-2 py-14 text-center">
          <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="calendar" cls="h-6 w-6" /></span>
          <p class="font-semibold text-stone-800">No hubo turnos de caja el {{ r.date + 'T12:00' | date: "EEEE d 'de' MMMM" }}</p>
          <p class="text-sm text-stone-500">Elige otro día en el calendario (los días con punto tienen turnos).</p>
        </div>
      } @else {
        <!-- Resultado del día por medio de pago y por tipo -->
        <div class="mt-5 grid gap-4 lg:grid-cols-2">
          <div class="card p-4">
            <p class="mb-3 text-sm font-semibold text-stone-900">Neto por medio de pago</p>
            @for (m of methods(); track m.key) {
              <div class="mb-2">
                <div class="flex justify-between text-sm"><span>{{ label(m.key) }}</span><b class="tabular-nums" [class.text-red-700]="m.value < 0">{{ m.value | currency: 'PEN' : 'S/ ' }}</b></div>
                <div class="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-100"><div class="h-full rounded-full" [class]="m.value < 0 ? 'bg-red-400' : 'bg-emerald-500'" [style.width.%]="m.pct"></div></div>
              </div>
            }
          </div>
          <div class="card p-4">
            <p class="mb-3 text-sm font-semibold text-stone-900">Por tipo de movimiento</p>
            @for (t of types(); track t.key) {
              <div class="flex items-center justify-between border-b border-stone-100 py-2 text-sm last:border-0">
                <span class="tag" [class]="typeTag[t.key]">{{ typeLabel[t.key] }}</span>
                <b class="tabular-nums" [class.text-red-700]="t.value < 0">{{ t.value | currency: 'PEN' : 'S/ ' }}</b>
              </div>
            }
          </div>
        </div>

        <!-- Turnos del día -->
        <h2 class="mb-3 mt-6 text-lg font-bold text-stone-900">Turnos del día ({{ r.sessions }})</h2>
        <div class="space-y-4">
          @for (s of r.sessionList; track s.id) {
            <article class="card overflow-hidden">
              <header class="flex flex-wrap items-center gap-3 border-b border-stone-200 px-4 py-3">
                <span class="font-mono text-[15px] font-bold text-stone-900">{{ s.code }}</span>
                @if (branch.multi()) { <span class="tag tag-stone">{{ s.branchName }}</span> }
                <span class="tag" [class]="s.status === 'ABIERTA' ? 'tag-amber' : 'tag-green'">{{ s.status === 'ABIERTA' ? 'Abierta' : 'Cerrada' }}</span>
                @if (s.status === 'CERRADA') {
                  <span class="tag" [class]="diffTag(s.difference)">{{ diffLabel(s.difference) }}</span>
                }
                <span class="ml-auto text-xs text-stone-500">
                  <app-admin-icon name="clock" cls="inline h-3.5 w-3.5" />
                  {{ s.openedAt | date: 'HH:mm' }} – {{ s.closedAt ? (s.closedAt | date: 'HH:mm') : 'sigue abierta' }}
                  @if (s.closedAt) { · {{ duration(s) }} }
                </span>
              </header>
              <div class="grid gap-5 p-4 lg:grid-cols-[1.1fr_1fr]">
                <!-- Cómo se cerró -->
                <div>
                  <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Cómo se cerró la caja</p>
                  <div class="space-y-1.5 text-sm">
                    <div class="flex justify-between"><span>Fondo inicial <span class="text-xs text-stone-400">· abrió {{ who(s.openedBy) }}</span></span><span class="tabular-nums">{{ s.openingAmount | currency: 'PEN' : 'S/ ' }}</span></div>
                    <div class="flex justify-between text-emerald-700"><span>+ Ingresos en efectivo</span><span class="tabular-nums">{{ s.cashIn | currency: 'PEN' : 'S/ ' }}</span></div>
                    <div class="flex justify-between text-red-700"><span>− Egresos en efectivo</span><span class="tabular-nums">{{ s.cashOut | currency: 'PEN' : 'S/ ' }}</span></div>
                    <div class="flex justify-between border-t border-stone-200 pt-1.5 font-semibold"><span>= Efectivo esperado</span><span class="tabular-nums">{{ (s.expectedCash ?? s.currentCash) | currency: 'PEN' : 'S/ ' }}</span></div>
                    @if (s.status === 'CERRADA') {
                      <div class="flex justify-between font-semibold"><span>Efectivo contado <span class="text-xs font-normal text-stone-400">· cerró {{ who(s.closedBy) }}</span></span><span class="tabular-nums">{{ s.countedCash | currency: 'PEN' : 'S/ ' }}</span></div>
                      <div class="mt-1 flex justify-between rounded-lg px-3 py-2 font-bold" [class]="diffBox(s.difference)">
                        <span>{{ diffLabel(s.difference) }}</span><span class="tabular-nums">{{ s.difference | currency: 'PEN' : 'S/ ' }}</span>
                      </div>
                    } @else {
                      <p class="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Este turno aún no tiene arqueo: se cierra desde «Caja del día».</p>
                    }
                  </div>
                  @if (s.notes) { <p class="mt-2 text-xs italic text-stone-500">“{{ s.notes }}”</p> }
                </div>
                <!-- Billetes y monedas contados -->
                <div>
                  <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">Arqueo: billetes y monedas</p>
                  @if (denominations(s.countDetail); as list) {
                    @if (list.length) {
                      <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        @for (d of list; track d.value) {
                          <div class="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs">
                            <span class="font-semibold">{{ d.value >= 10 ? '💵' : '🪙' }} S/ {{ d.value }}</span> × {{ d.count }}
                            <span class="block tabular-nums text-stone-500">{{ d.total | currency: 'PEN' : 'S/ ' }}</span>
                          </div>
                        }
                      </div>
                    } @else {
                      <p class="text-xs text-stone-400">{{ s.status === 'CERRADA' ? 'Se registró solo el total contado.' : '—' }}</p>
                    }
                  }
                  <div class="mt-3 flex flex-wrap gap-1.5 text-xs">
                    @for (m of entries(s.netByMethod); track m.key) {
                      <span class="rounded-full bg-stone-100 px-2.5 py-1">{{ label(m.key) }}: <b [class.text-red-700]="m.value < 0">{{ m.value | currency: 'PEN' : 'S/ ' }}</b></span>
                    }
                  </div>
                </div>
              </div>
              <!-- Movimientos -->
              <button class="flex w-full items-center justify-between border-t border-stone-200 px-4 py-2.5 text-left text-sm font-semibold text-stone-700 hover:bg-stone-50" (click)="toggle(s.id)">
                <span>{{ s.movements.length }} movimiento(s)</span>
                <app-admin-icon [name]="open().has(s.id) ? 'chevron-left' : 'chevron-right'" cls="h-4 w-4 transition" [class.-rotate-90]="open().has(s.id)" />
              </button>
              @if (open().has(s.id)) {
                <div class="overflow-x-auto border-t border-stone-100">
                  <table class="table">
                    <thead><tr><th>Hora</th><th>Tipo</th><th>Descripción</th><th>Medio</th><th class="text-right">Monto</th></tr></thead>
                    <tbody>
                      @for (m of s.movements; track m.id) {
                        <tr [class.row-off]="!m.active">
                          <td class="whitespace-nowrap text-xs">{{ m.date | date: 'HH:mm' }}</td>
                          <td><span class="tag" [class]="typeTag[m.type]">{{ typeLabel[m.type] }}</span></td>
                          <td class="max-w-[22rem] truncate text-sm">{{ m.description }} @if (!m.active) { <span class="text-xs text-stone-400">(anulado)</span> }</td>
                          <td class="whitespace-nowrap text-xs">{{ label(m.method) }}</td>
                          <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class]="m.direction === 'I' ? 'text-emerald-700' : 'text-red-700'">
                            {{ m.direction === 'I' ? '+' : '−' }} {{ m.amount | currency: 'PEN' : 'S/ ' }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }
            </article>
          }
        </div>
      }
    }
  `,
  styles: `
    .day { display: flex; min-height: 3.1rem; flex-direction: column; align-items: center; justify-content: center; border-radius: 0.6rem; border: 1px solid #e7e5e4; transition: all 0.15s; }
    .day:hover:not(:disabled) { border-color: #a8a29e; }
    .day.empty { color: #a8a29e; background: #fafaf9; }
    .day.on { border-color: #1c1917; background: #1c1917; color: #fff; }
    .day.on span { color: #e7e5e4; }
    .day:disabled { opacity: 0.35; }
  `,
})
export class CashReportPage implements OnInit {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  protected branch = inject(BranchService);

  readonly today = todayIso();
  readonly yesterday = shiftIso(this.today, -1);
  readonly weekdays = WEEKDAYS;
  readonly typeLabel = TYPE_LABEL;
  readonly typeTag = TYPE_TAG;
  readonly label = methodLabel;

  readonly date = signal(this.yesterday);
  readonly branchId = signal<number | null>(null);
  readonly report = signal<CashDayReport | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly open = signal<Set<number>>(new Set());

  readonly month = computed<CashDaySummary[]>(() => this.report()?.month ?? []);
  /** Casillas vacías antes del día 1 (la semana empieza el lunes). */
  readonly leading = computed(() => {
    const first = this.month()[0]?.date;
    if (!first) return [];
    const wd = new Date(first + 'T12:00').getDay();
    return Array.from({ length: (wd + 6) % 7 });
  });

  readonly kpis = computed<Kpi[]>(() => {
    const r = this.report();
    const m = (v: number | null | undefined) => this.money(v ?? 0);
    if (!r) return [];
    const diff = r.difference;
    return [
      { key: 'sessions', label: 'Turnos', icon: 'cash', value: r.sessions, sub: r.open ? `${r.closed} cerrado(s) · ${r.open} abierto(s)` : `${r.closed} cerrado(s)` },
      { key: 'in', label: 'Ingresos del día', icon: 'arrows', value: m(r.income), sub: 'Todos los medios de pago', color: 'text-emerald-700' },
      { key: 'out', label: 'Egresos del día', icon: 'arrows', value: m(r.outcome), sub: 'Gastos y pagos', color: 'text-red-700' },
      { key: 'cash', label: 'Efectivo esperado', icon: 'scale', value: m(r.expectedCash), sub: `Contado ${m(r.countedCash)} · fondo ${m(r.openingAmount)}` },
      {
        key: 'diff', label: 'Diferencia de arqueo', icon: diff ? 'warning' : 'check-circle', value: m(diff),
        sub: !r.closed ? 'Sin cierres' : diff < 0 ? 'Faltante en caja' : diff > 0 ? 'Sobrante en caja' : 'Todas las cajas cuadraron',
        color: diff < 0 ? 'text-red-700' : diff > 0 ? 'text-sky-700' : 'text-emerald-700',
      },
    ];
  });

  readonly methods = computed(() => this.bars(this.report()?.netByMethod ?? {}));
  readonly types = computed(() => this.entries(this.report()?.totalsByType ?? {}) as { key: CashMovementType; value: number }[]);

  ngOnInit() {
    const d = this.route.snapshot.queryParamMap.get('date');
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) this.date.set(d);
    this.load();
  }

  pick(d: string) {
    if (!d || d > this.today) return;
    this.date.set(d);
    this.router.navigate([], { queryParams: { date: d }, replaceUrl: true });
    this.load();
  }

  /** Mismo día en otro mes (o el último día, si no existe; nunca después de hoy). */
  shiftMonth(n: number) {
    const [y, m, d] = this.date().split('-').map(Number);
    const target = new Date(y, m - 1 + n, 1, 12);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(d, last));
    const iso = localIso(target);
    this.pick(iso > this.today ? this.today : iso);
  }

  shift(n: number) {
    this.pick(shiftIso(this.date(), n));
  }

  load() {
    this.loading.set(true);
    this.error.set(null);
    this.api.cashReport(this.date(), this.branchId()).subscribe({
      next: (r) => {
        this.report.set(r);
        // Un solo turno: se abre su detalle directamente
        this.open.set(new Set(r.sessionList.length === 1 ? [r.sessionList[0].id] : []));
        this.loading.set(false);
      },
      error: (e) => {
        this.error.set(errorMessage(e));
        this.loading.set(false);
      },
    });
  }

  toggle(id: number) {
    const s = new Set(this.open());
    if (s.has(id)) s.delete(id);
    else s.add(id);
    this.open.set(s);
  }

  money(v: number) {
    return new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' }).format(v);
  }

  dot(d: CashDaySummary) {
    return d.open ? 'bg-amber-500' : d.difference < 0 ? 'bg-red-500' : d.difference > 0 ? 'bg-sky-500' : 'bg-emerald-500';
  }

  diffLabel(v?: number | null) {
    return !v ? 'Cuadró exacto' : v < 0 ? 'Faltante' : 'Sobrante';
  }

  diffTag(v?: number | null) {
    return !v ? 'tag-green' : v < 0 ? 'tag-red' : 'tag-blue';
  }

  diffBox(v?: number | null) {
    return !v ? 'bg-emerald-50 text-emerald-800' : v < 0 ? 'bg-red-50 text-red-800' : 'bg-sky-50 text-sky-800';
  }

  who(email?: string | null) {
    return email ? email.split('@')[0] : '—';
  }

  duration(s: CashSession) {
    const min = Math.round((new Date(s.closedAt!).getTime() - new Date(s.openedAt).getTime()) / 60000);
    return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
  }

  /** «200x3;0.5x2» → billetes y monedas con su total. */
  denominations(detail?: string | null): Denomination[] {
    if (!detail) return [];
    return detail.split(';').map((p) => p.split('x')).filter((p) => p.length === 2)
      .map(([v, c]) => ({ value: +v, count: +c, total: Math.round(+v * +c * 100) / 100 }))
      .filter((d) => d.count > 0);
  }

  entries<K extends string>(map: Partial<Record<K, number>>) {
    return (Object.entries(map) as [K, number][]).filter(([, v]) => v).map(([key, value]) => ({ key, value }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
  }

  private bars(map: Partial<Record<PaymentMethod, number>>) {
    const list = this.entries(map);
    const max = Math.max(1, ...list.map((x) => Math.abs(x.value)));
    return list.map((x) => ({ ...x, pct: Math.round((Math.abs(x.value) / max) * 100) }));
  }

  export() {
    const r = this.report();
    if (!r) return;
    const rows = r.sessionList.flatMap((s) => s.movements.map((m) => [
      s.code, s.branchName, m.date.replace('T', ' ').slice(0, 16), TYPE_LABEL[m.type], m.description, methodLabel(m.method),
      m.direction === 'I' ? m.amount : -m.amount, m.active ? '' : 'anulado',
    ]));
    downloadCsv(`cajas-${r.date}.csv`, ['Turno', 'Sucursal', 'Fecha', 'Tipo', 'Descripción', 'Medio', 'Monto', 'Estado'], rows);
  }
}

function shiftIso(iso: string, days: number): string {
  const d = new Date(iso + 'T12:00');
  d.setDate(d.getDate() + days);
  return localIso(d);
}
