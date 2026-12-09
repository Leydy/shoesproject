import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { downloadCsv } from '../../../core/csv';
import { IgvType, TaxAffectation } from '../../../core/models';
import { ClientList, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const TYPES: { value: IgvType; label: string; tone: string }[] = [
  { value: 'GRAVADO', label: 'Gravado', tone: 'tag-blue' },
  { value: 'EXONERADO', label: 'Exonerado', tone: 'tag-amber' },
  { value: 'INAFECTO', label: 'Inafecto', tone: 'tag-violet' },
  { value: 'EXPORTACION', label: 'Exportación', tone: 'tag-green' },
];


type TaSort = 'code' | 'description' | 'igvType' | 'rate' | 'products';
type FilterKey = 'q' | 'type' | 'active' | 'op' | 'use';

/** Tipos de afectación del IGV (SUNAT Catálogo N.° 07). Todos lo consultan; solo el superadministrador lo edita. */
@Component({
  selector: 'app-tax-affectations-page',
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, Toast],
  host: { '(document:keydown.escape)': 'formOpen.set(false)' },
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Afectación del IGV</h1>
        <p class="mt-1 max-w-3xl text-sm text-stone-500">
          Catálogo N.° 07 de SUNAT. Cada fardo tiene su afectación y, al comprar con factura, solo las líneas
          <b>gravadas onerosas</b> suman IGV ({{ igvRate() }} %). Exoneradas, inafectas y exportación van sin IGV; las gratuitas
          (retiros, bonificaciones) no se cobran y no se pueden comprar.
        </p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los códigos filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        @if (canEdit()) { <button class="btn-primary" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo código</button> }
      </div>
    </div>

    @if (!canEdit()) {
      <p class="mb-4 flex items-center gap-2 rounded border border-stone-200 bg-white p-3 text-sm text-stone-600" animate.enter="anim-fade-in">
        <app-admin-icon name="shield" cls="h-4 w-4 text-stone-500" /> Es un catálogo oficial común a todas las empresas: solo el administrador de la plataforma lo modifica.
      </p>
    }

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por código, descripción o tributo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="type()" (ngModelChange)="setFilter(type, $event)" aria-label="Grupo">
          <option value="">Todos los grupos</option>
          @for (t of types; track t.value) { <option [value]="t.value">{{ t.label }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Tipo de operación y uso en fardos'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="ta-sort">Ordenar</label>
          <select id="ta-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="code:asc">Código</option>
            <option value="description:asc">Descripción (A–Z)</option>
            <option value="igvType:asc">Grupo</option>
            <option value="products:desc">Más usados</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>

      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Operación</span>
            <div class="seg">
              @for (o of opOptions; track o.v) { <button type="button" [class.seg-on]="op() === o.v" (click)="setFilter(op, o.v)">{{ o.l }}</button> }
            </div>
          </div>
          <div>
            <span class="label">Uso en fardos</span>
            <div class="seg">
              @for (o of useOptions; track o.v) { <button type="button" [class.seg-on]="use() === o.v" (click)="setFilter(use, o.v)">{{ o.l }}</button> }
            </div>
          </div>
        </div>
      }
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <div class="card relative overflow-hidden">
      @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && loaded()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="list.toggleSort('code')">Código <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('description')">Descripción <app-admin-icon [name]="list.sortIcon('description')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('igvType')">Grupo <app-admin-icon [name]="list.sortIcon('igvType')" cls="h-3.5 w-3.5" /></button></th>
              <th>Tributo</th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('rate', 'desc')">Tasa <app-admin-icon [name]="list.sortIcon('rate')" cls="h-3.5 w-3.5" /></button></th>
              <th>Operación</th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('products', 'desc')">Fardos <app-admin-icon [name]="list.sortIcon('products')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              @if (canEdit()) { <th class="text-right">Acciones</th> }
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (a of list.rows(); track a.code; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 20" [class.row-off]="!a.active">
                  <td><span class="rounded bg-stone-900 px-2 py-0.5 font-mono text-xs font-bold text-white">{{ a.code }}</span></td>
                  <td class="font-medium text-stone-900">
                    @if (canEdit()) { <button class="text-left hover:underline" (click)="openEdit(a)" appTooltip="Ver y editar">{{ a.description }}</button> }
                    @else { {{ a.description }} }
                  </td>
                  <td><span class="tag" [class]="tone(a.igvType)">{{ label(a.igvType) }}</span></td>
                  <td class="text-xs"><span [appTooltip]="'Catálogo 05: código de tributo ' + a.tributeCode">{{ a.tributeCode }} · {{ a.tributeName }}</span></td>
                  <td class="text-right tabular-nums">{{ a.rate ? a.rate + ' %' : '—' }}</td>
                  <td class="text-xs">
                    @if (a.onerous) { <span class="text-stone-700">Onerosa</span> }
                    @else { <span class="text-amber-700" appTooltip="No se cobra: retiro o transferencia gratuita">Gratuita</span> }
                  </td>
                  <td class="text-right tabular-nums" [class.text-stone-400]="!a.products">{{ a.products || '—' }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="a.active" [class.tag-stone]="!a.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="a.active" [class.bg-stone-400]="!a.active"></span>
                      {{ a.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  @if (canEdit()) {
                    <td>
                      <div class="flex justify-end gap-0.5">
                        <button class="icon-btn" appTooltip="Editar" (click)="openEdit(a)"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                        <button class="icon-btn" [class.text-emerald-700]="!a.active" [disabled]="busyCode() === a.code" (click)="toggleActive(a)"
                                [appTooltip]="a.active ? 'Desactivar (no se podrá elegir en fardos)' : 'Activar'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      </div>
                    </td>
                  }
                </tr>
              } @empty {
                <tr>
                  <td colspan="9">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="receipt" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún código coincide con los filtros' : 'Sin códigos de afectación' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'El catálogo aún no tiene registros.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else if (canEdit()) { <button class="btn-primary mt-2" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo código</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="código(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl" [formGroup]="form" (ngSubmit)="save()" novalidate animate.enter="anim-drawer-in"
              role="dialog" aria-modal="true" [attr.aria-label]="editing() ? 'Editar código' : 'Nuevo tipo de afectación'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editing() ? 'Editar código ' + editing()!.code : 'Nuevo tipo de afectación' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.description || 'Afectación del IGV' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="formOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="grid flex-1 content-start gap-4 overflow-y-auto px-5 py-5 sm:grid-cols-4">
            <div>
              <label class="label" for="ta-code">Código *</label>
              <input id="ta-code" class="input font-mono" formControlName="code" maxlength="2" placeholder="10" [class.is-invalid]="bad('code')" />
              @if (bad('code')) { <p class="msg">2 dígitos.</p> }
            </div>
            <div class="sm:col-span-3">
              <label class="label" for="ta-desc">Descripción *</label>
              <input id="ta-desc" class="input" formControlName="description" maxlength="120" [class.is-invalid]="bad('description')" />
              @if (bad('description')) { <p class="msg">Obligatoria (máx. 120).</p> }
            </div>
            <div class="sm:col-span-2">
              <label class="label" for="ta-type">Grupo *</label>
              <select id="ta-type" class="input" formControlName="igvType">
                @for (t of types; track t.value) { <option [value]="t.value">{{ t.label }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="ta-tc">Cód. tributo *</label>
              <input id="ta-tc" class="input font-mono" formControlName="tributeCode" maxlength="4" placeholder="1000" [class.is-invalid]="bad('tributeCode')" />
              @if (bad('tributeCode')) { <p class="msg">4 dígitos.</p> }
            </div>
            <div>
              <label class="label" for="ta-tn">Tributo *</label>
              <input id="ta-tn" class="input uppercase" formControlName="tributeName" maxlength="10" placeholder="IGV" [class.is-invalid]="bad('tributeName')" />
            </div>
            <div>
              <label class="label" for="ta-rate">Tasa % *</label>
              <input id="ta-rate" class="input" type="number" min="0" max="100" step="0.01" formControlName="rate" [class.is-invalid]="bad('rate')" />
              @if (bad('rate')) { <p class="msg">Entre 0 y 100.</p> }
            </div>
            <div>
              <label class="label" for="ta-order">Orden</label>
              <input id="ta-order" class="input" type="number" min="0" formControlName="sortOrder" />
            </div>
            <label class="flex items-center gap-2 pt-6 text-sm text-stone-700"><input type="checkbox" formControlName="onerous" /> Onerosa</label>
            <label class="flex items-center gap-2 pt-6 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activo</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800 sm:col-span-4" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="formOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="busy()">
              @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </footer>
        </form>
      </div>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .msg { margin-top: 0.3rem; font-size: 12px; color: #dc2626; }
    .input.is-invalid { border-color: #dc2626 !important; }
  `,
})
export class TaxAffectationsPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  protected readonly toast = new Toaster();

  protected readonly types = TYPES;
  protected readonly opOptions = [{ v: '', l: 'Todas' }, { v: 'onerous', l: 'Onerosas' }, { v: 'free', l: 'Gratuitas' }];
  protected readonly useOptions = [{ v: '', l: 'Todos' }, { v: 'used', l: 'En uso' }, { v: 'unused', l: 'Sin uso' }];
  protected readonly items = signal<TaxAffectation[]>([]);
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<TaxAffectation | null>(null);
  protected readonly busy = signal(false);
  protected readonly busyCode = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly showAdvanced = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly canEdit = computed(() => this.auth.isSuperAdmin());
  protected readonly igvRate = computed(() => this.items().find((a) => a.code === '10')?.rate ?? 18);

  protected readonly type = signal('');
  protected readonly active = signal('');
  protected readonly op = signal('');
  protected readonly use = signal('');

  protected readonly list = new ClientList<TaxAffectation, TaSort>({
    items: this.items,
    text: (a) => [a.code, a.description, a.tributeName, a.tributeCode],
    filter: (a) => {
      const t = this.type(), ac = this.active(), o = this.op(), u = this.use();
      return (!t || a.igvType === t) && (!ac || String(a.active) === ac)
        && (!o || (o === 'onerous' ? a.onerous : !a.onerous))
        && (!u || (u === 'used' ? a.products > 0 : !a.products));
    },
    sorters: { code: (a) => a.code, description: (a) => a.description, igvType: (a) => this.label(a.igvType), rate: (a) => a.rate, products: (a) => a.products },
    sort: 'code',
    size: 25,
  });

  protected readonly advancedCount = computed(() => [this.op(), this.use()].filter((v) => v).length);

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.type()) out.push({ key: 'type', label: this.label(this.type() as IgvType) });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activos' : 'Inactivos' });
    if (this.op()) out.push({ key: 'op', label: this.op() === 'onerous' ? 'Onerosas' : 'Gratuitas' });
    if (this.use()) out.push({ key: 'use', label: this.use() === 'used' ? 'En uso' : 'Sin uso' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const t = this.type(), o = this.op(), u = this.use();
    return [
      { key: 'total', label: 'Códigos', icon: 'receipt', value: all.length, sub: `${all.filter((a) => a.active).length} activo(s)`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'gravado', label: 'Gravados', icon: 'cash', value: all.filter((a) => a.igvType === 'GRAVADO').length, color: 'text-blue-700', sub: `Con IGV de ${this.igvRate()} %`,
        tip: 'Filtrar gravados', on: t === 'GRAVADO', apply: () => this.setFilter(this.type, t === 'GRAVADO' ? '' : 'GRAVADO') },
      { key: 'free', label: 'Gratuitas', icon: 'warning', value: all.filter((a) => !a.onerous).length, color: 'text-amber-700', sub: 'No se cobran ni se compran',
        tip: 'Filtrar gratuitas', on: o === 'free', apply: () => this.setFilter(this.op, o === 'free' ? '' : 'free') },
      { key: 'used', label: 'En uso', icon: 'cube', value: all.filter((a) => a.products > 0).length, sub: `${all.reduce((s, a) => s + a.products, 0)} fardo(s) asignados`,
        tip: 'Filtrar las usadas en fardos', on: u === 'used', apply: () => this.setFilter(this.use, u === 'used' ? '' : 'used') },
    ];
  });

  protected readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{2}$/)]],
    description: ['', [Validators.required, Validators.maxLength(120)]],
    igvType: ['GRAVADO' as IgvType, Validators.required],
    tributeCode: ['1000', [Validators.required, Validators.pattern(/^\d{4}$/)]],
    tributeName: ['IGV', [Validators.required, Validators.maxLength(10)]],
    rate: [18, [Validators.required, Validators.min(0), Validators.max(100)]],
    onerous: [true],
    sortOrder: [0],
    active: [true],
  });

  ngOnInit() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.api.taxAffectations().subscribe({
      next: (a) => {
        this.items.set(a);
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

  protected label(t: IgvType) {
    return TYPES.find((x) => x.value === t)?.label ?? t;
  }
  protected tone(t: IgvType) {
    return 'tag ' + (TYPES.find((x) => x.value === t)?.tone ?? 'tag-stone');
  }
  protected bad(name: keyof typeof this.form.controls) {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || c.dirty);
  }

  protected setFilter(sig: WritableSignal<string>, v: string) {
    sig.set(v ?? '');
    this.list.reset();
  }

  protected clear(key: FilterKey) {
    if (key === 'q') this.list.setSearch('');
    else this.setFilter({ type: this.type, active: this.active, op: this.op, use: this.use }[key], '');
  }

  protected clearAll() {
    this.list.setSearch('');
    this.type.set('');
    this.active.set('');
    this.op.set('');
    this.use.set('');
  }

  protected openNew() {
    this.editing.set(null);
    this.form.reset();
    this.form.controls.code.enable();
    this.formError.set(null);
    this.formOpen.set(true);
    setTimeout(() => document.getElementById('ta-code')?.focus(), 250);
  }

  protected openEdit(a: TaxAffectation) {
    this.editing.set(a);
    const { products, ...v } = a;
    this.form.reset(v);
    this.form.controls.code.disable(); // el código SUNAT no cambia
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    const v = this.form.getRawValue();
    const isNew = !this.editing();
    this.api.saveTaxAffectation({ ...v, rate: Number(v.rate), sortOrder: Number(v.sortOrder) }, this.editing()?.code).subscribe({
      next: () => {
        this.busy.set(false);
        this.formOpen.set(false);
        this.toast.ok(isNew ? `Código ${v.code} creado` : `Código ${v.code} actualizado`);
        this.load();
      },
      error: (e) => {
        this.busy.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  protected toggleActive(a: TaxAffectation) {
    const { products, ...body } = a;
    this.busyCode.set(a.code);
    this.api.saveTaxAffectation({ ...body, active: !a.active }, a.code).subscribe({
      next: () => {
        this.busyCode.set(null);
        this.toast.ok(`Código ${a.code} ${a.active ? 'desactivado' : 'activado'}`);
        this.load();
      },
      error: (e) => {
        this.busyCode.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((a) => [
      a.code, a.description, this.label(a.igvType), a.tributeCode, a.tributeName, a.rate, a.onerous ? 'Onerosa' : 'Gratuita', a.products, a.active ? 'Activo' : 'Inactivo',
    ]);
    downloadCsv(`afectacion_igv_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Código', 'Descripción', 'Grupo', 'Cód. tributo', 'Tributo', 'Tasa %', 'Operación', 'Fardos', 'Estado'], rows);
    this.toast.ok(`${rows.length} código(s) exportados`);
  }
}
