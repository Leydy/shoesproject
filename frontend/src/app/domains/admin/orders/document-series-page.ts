import { DecimalPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { todayIso } from '../../../core/dates';
import { DocumentSeries, DocumentSeriesRequest, SALE_DOCUMENT_LABELS, SaleDocumentType } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type SeriesSort = 'documentLabel' | 'series' | 'lastNumber' | 'branchName';

/** Series de comprobantes (B001, F001, NV01…) y su correlativo. */
@Component({
  selector: 'app-document-series-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [FormsModule, DecimalPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Series de comprobantes</h1>
        <p class="mt-1 text-sm text-stone-500">Factura: serie F### · Boleta: B### · Nota de venta: 4 caracteres. El correlativo avanza solo al emitir.
          @if (branch.multi()) { Cada sucursal emite con sus propias series (al crear una sucursal se crean solas). }</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las series filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva serie</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por serie, comprobante o sucursal" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="type()" (ngModelChange)="type.set($event); list.reset()" aria-label="Comprobante">
          <option value="">Todo comprobante</option>
          @for (t of types; track t) { <option [value]="t">{{ labels[t] }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="active.set($event); list.reset()" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </select>
        @if (branch.multi()) {
          <select class="input w-auto" [ngModel]="branchId()" (ngModelChange)="branchId.set($event); list.reset()" aria-label="Sucursal">
            <option [ngValue]="null">Todas las sucursales</option>
            @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
          </select>
        }
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="ds-sort">Ordenar</label>
          <select id="ds-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="documentLabel:asc">Comprobante</option>
            <option value="series:asc">Serie (A–Z)</option>
            <option value="lastNumber:desc">Más emitidos</option>
            @if (branch.multi()) { <option value="branchName:asc">Sucursal</option> }
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <!-- Tabla -->
    <div class="card relative overflow-hidden">
      @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && loaded()">
          <thead>
            <tr>
              @if (branch.multi()) { <th><button class="th-sort" (click)="list.toggleSort('branchName')">Sucursal <app-admin-icon [name]="list.sortIcon('branchName')" cls="h-3.5 w-3.5" /></button></th> }
              <th><button class="th-sort" (click)="list.toggleSort('documentLabel')">Comprobante <app-admin-icon [name]="list.sortIcon('documentLabel')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('series')">Serie <app-admin-icon [name]="list.sortIcon('series')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="list.toggleSort('lastNumber', 'desc')">Emitidos <app-admin-icon [name]="list.sortIcon('lastNumber')" cls="h-3.5 w-3.5" /></button></th>
              <th>Próximo</th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (s of list.rows(); track s.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!s.active">
                  @if (branch.multi()) { <td class="font-medium"><span class="inline-flex items-center gap-1"><app-admin-icon name="pin" cls="h-3.5 w-3.5 text-stone-400" /> {{ s.branchName }}</span></td> }
                  <td>
                    {{ s.documentLabel }}
                    @if (s.isDefault) { <span class="tag tag-blue ml-1">Por defecto</span> }
                  </td>
                  <td class="font-mono font-semibold text-stone-900">{{ s.series }}</td>
                  <td class="text-right tabular-nums">{{ s.lastNumber | number }}</td>
                  <td class="font-mono text-[13px] text-stone-600">{{ s.nextDocument }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="s.active" [class.tag-stone]="!s.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="s.active" [class.bg-stone-400]="!s.active"></span>
                      {{ s.active ? 'Activa' : 'Inactiva' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(s)" appTooltip="Editar serie"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      @if (!s.isDefault && s.active) {
                        <button class="icon-btn" (click)="quick(s, { isDefault: true })" [disabled]="busyId() === s.id" appTooltip="Usar por defecto al emitir"><app-admin-icon name="bookmark" cls="h-4 w-4" /></button>
                      }
                      <button class="icon-btn" [class.text-emerald-700]="!s.active" (click)="quick(s, { active: !s.active })" [disabled]="busyId() === s.id"
                              [appTooltip]="s.active ? 'Desactivar serie' : 'Activar serie'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td [attr.colspan]="branch.multi() ? 7 : 6">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="hash" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna serie coincide con los filtros' : 'Aún no tienes series' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea una serie para emitir boletas, facturas o notas de venta.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva serie</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="serie(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (form(); as f) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="form.set(null)"></div>
        <form class="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" (ngSubmit)="save(f)"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar serie' : 'Nueva serie'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar serie' : 'Nueva serie' }}</p>
              <h2 class="font-mono text-lg font-bold text-stone-900">{{ f.series.toUpperCase() || 'Serie' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="form.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            @if (locked()) {
              <p class="flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                <app-admin-icon name="warning" cls="h-4 w-4" /> Esta serie ya emitió comprobantes: solo puedes activarla, desactivarla o marcarla por defecto.
              </p>
            }
            <div>
              <label class="label" for="ds-type">Comprobante</label>
              <select id="ds-type" class="input" name="documentType" [(ngModel)]="f.documentType" [disabled]="locked()">
                @for (t of types; track t) { <option [value]="t">{{ labels[t] }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="ds-series">Serie *</label>
              <input id="ds-series" class="input font-mono uppercase" name="series" maxlength="4" [(ngModel)]="f.series" [disabled]="locked()"
                     [placeholder]="f.documentType === 'FACTURA' ? 'F002' : f.documentType === 'BOLETA' ? 'B002' : 'NV02'" />
              <p class="mt-1 text-xs text-stone-500">4 caracteres.
                {{ f.documentType === 'FACTURA' ? 'Empieza con F.' : f.documentType === 'BOLETA' ? 'Empieza con B.' : '' }}</p>
            </div>
            @if (branch.multi()) {
              <div>
                <label class="label" for="ds-branch">Sucursal</label>
                <select id="ds-branch" class="input" name="branchId" [(ngModel)]="f.branchId">
                  @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
                </select>
              </div>
            }
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" name="isDefault" [(ngModel)]="f.isDefault" /> Por defecto (se elige sola al emitir)</label>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" name="active" [(ngModel)]="f.active" /> Activa</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="form.set(null)">Cancelar</button>
            <button class="btn-primary" [disabled]="f.series.length !== 4 || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              {{ editingId() ? 'Guardar' : 'Crear serie' }}
            </button>
          </footer>
        </form>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class DocumentSeriesPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();
  readonly types: SaleDocumentType[] = ['BOLETA', 'FACTURA', 'NOTA_VENTA'];
  readonly labels = SALE_DOCUMENT_LABELS;
  readonly items = signal<DocumentSeries[]>([]);
  readonly form = signal<DocumentSeriesRequest | null>(null);
  readonly editingId = signal<number | null>(null);
  readonly locked = signal(false);
  readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly busyId = signal<number | null>(null);

  protected readonly type = signal<'' | SaleDocumentType>('');
  protected readonly active = signal<'' | 'true' | 'false'>('');
  protected readonly branchId = signal<number | null>(null);

  protected readonly list = new ClientList<DocumentSeries, SeriesSort>({
    items: this.items,
    text: (s) => [s.series, s.documentLabel, s.nextDocument, s.branchName],
    filter: (s) => (!this.type() || s.documentType === this.type())
      && (!this.active() || String(s.active) === this.active())
      && (this.branchId() == null || s.branchId === this.branchId()),
    sorters: { documentLabel: (s) => s.documentLabel, series: (s) => s.series, lastNumber: (s) => s.lastNumber, branchName: (s) => s.branchName },
    sort: 'documentLabel',
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.type()) out.push({ key: 'type', label: SALE_DOCUMENT_LABELS[this.type() as SaleDocumentType] });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activas' : 'Inactivas' });
    const b = this.branchId();
    if (b != null) out.push({ key: 'branch', label: this.branch.active().find((x) => x.id === b)?.name ?? 'Sucursal' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const t = this.type();
    const count = (d: SaleDocumentType) => all.filter((s) => s.documentType === d && s.active).length;
    const issued = all.reduce((a, s) => a + s.lastNumber, 0);
    return [
      { key: 'total', label: 'Series', icon: 'hash', value: all.length, sub: `${all.filter((s) => s.active).length} activa(s)`, tip: 'Ver todas', apply: () => this.clearAll() },
      { key: 'boleta', label: 'Boletas', icon: 'receipt', value: count('BOLETA'), sub: 'Series activas', tip: 'Filtrar boletas', on: t === 'BOLETA', apply: () => this.toggleType('BOLETA') },
      { key: 'factura', label: 'Facturas', icon: 'doc', value: count('FACTURA'), sub: 'Series activas', tip: 'Filtrar facturas', on: t === 'FACTURA', apply: () => this.toggleType('FACTURA') },
      { key: 'issued', label: 'Emitidos', icon: 'chart', value: issued.toLocaleString('es-PE'), sub: 'Comprobantes en todas las series' },
    ];
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.documentSeries().subscribe({
      next: (s) => {
        this.items.set(s);
        this.loading.set(false);
        this.loaded.set(true);
      },
      error: (e) => {
        this.loading.set(false);
        this.loaded.set(true);
        this.error.set(errorMessage(e));
      },
    });
  }

  private toggleType(t: SaleDocumentType) {
    this.type.set(this.type() === t ? '' : t);
    this.list.reset();
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'type') this.type.set('');
    if (key === 'active') this.active.set('');
    if (key === 'branch') this.branchId.set(null);
    this.list.reset();
  }

  protected clearAll() {
    this.list.setSearch('');
    this.type.set('');
    this.active.set('');
    this.branchId.set(null);
  }

  protected onEscape() {
    if (this.form()) this.form.set(null);
  }

  create() {
    this.editingId.set(null);
    this.locked.set(false);
    this.formError.set(null);
    this.form.set({ documentType: 'BOLETA', series: '', isDefault: false, active: true, branchId: this.branch.currentId() });
    setTimeout(() => document.getElementById('ds-series')?.focus(), 250);
  }

  edit(s: DocumentSeries) {
    this.editingId.set(s.id);
    this.locked.set(s.lastNumber > 0);
    this.formError.set(null);
    this.form.set({ documentType: s.documentType, series: s.series, isDefault: s.isDefault, active: s.active, branchId: s.branchId });
  }

  save(f: DocumentSeriesRequest) {
    if (f.series.length !== 4) return;
    this.formError.set(null);
    this.saving.set(true);
    const isNew = !this.editingId();
    this.api.saveDocumentSeries({ ...f, series: f.series.toUpperCase() }, this.editingId() ?? undefined).subscribe({
      next: (s) => {
        this.saving.set(false);
        this.form.set(null);
        this.toast.ok(isNew ? `Serie ${s.series} creada` : `Serie ${s.series} guardada`);
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  /** Activar / desactivar o marcar por defecto sin abrir el formulario. */
  protected quick(s: DocumentSeries, change: Partial<DocumentSeriesRequest>) {
    this.busyId.set(s.id);
    const body: DocumentSeriesRequest = { documentType: s.documentType, series: s.series, isDefault: s.isDefault, active: s.active, branchId: s.branchId, ...change };
    this.api.saveDocumentSeries(body, s.id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(change.isDefault ? `${u.series} es ahora la serie por defecto` : `Serie ${u.series} ${u.active ? 'activada' : 'desactivada'}`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((s) => [s.branchName, s.documentLabel, s.series, s.lastNumber, s.nextDocument, s.isDefault ? 'Sí' : 'No', s.active ? 'Activa' : 'Inactiva']);
    downloadCsv(`series_${todayIso()}.csv`, ['Sucursal', 'Comprobante', 'Serie', 'Emitidos', 'Próximo', 'Por defecto', 'Estado'], rows);
    this.toast.ok(`${rows.length} serie(s) exportadas`);
  }
}
