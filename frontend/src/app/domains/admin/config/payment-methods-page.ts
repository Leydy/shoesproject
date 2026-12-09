import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { PaymentMethod, PaymentMethodConfig } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

/** Tipo base de cada forma de pago: decide la caja y la cuenta contable. */
export const PAYMENT_KINDS: { value: PaymentMethod; label: string; account: string }[] = [
  { value: 'EFECTIVO', label: 'Efectivo', account: '1011 Caja — mueve la caja del día' },
  { value: 'TRANSFERENCIA', label: 'Transferencia bancaria', account: '1041 Cuentas corrientes' },
  { value: 'DEPOSITO', label: 'Depósito en cuenta', account: '1041 Cuentas corrientes' },
  { value: 'YAPE_PLIN', label: 'Billetera digital (Yape, Plin…)', account: '1041 Cuentas corrientes' },
  { value: 'TARJETA', label: 'Tarjeta de débito/crédito', account: '1041 Cuentas corrientes' },
  { value: 'CHEQUE', label: 'Cheque', account: '1041 Cuentas corrientes' },
];

type PmSort = 'sortOrder' | 'name' | 'kind' | 'uses';
type FilterKey = 'q' | 'active' | 'kind' | 'ref';

/** Mantenimiento de formas de pago de la empresa (compras; luego ventas). */
@Component({
  selector: 'app-payment-methods-page',
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  host: { '(document:keydown.escape)': 'closeAll()' },
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Formas de pago</h1>
        <p class="mt-1 max-w-2xl text-sm text-stone-500">Las que usas para pagar a proveedores (y luego para cobrar). Si una pide n.° de operación, el sistema no deja registrar dos veces el mismo número.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las formas de pago filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva forma de pago</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre o tipo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="kindF()" (ngModelChange)="setFilter(kindF, $event)" aria-label="Tipo base">
          <option value="">Todos los tipos</option>
          @for (k of kinds; track k.value) { <option [value]="k.value">{{ k.label }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </select>
        <select class="input w-auto" [ngModel]="ref()" (ngModelChange)="setFilter(ref, $event)" aria-label="N.° de operación">
          <option value="">Con y sin n.° de operación</option>
          <option value="true">Piden n.° de operación</option>
          <option value="false">No lo piden</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="pm-sort">Ordenar</label>
          <select id="pm-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="sortOrder:asc">Orden</option>
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="kind:asc">Tipo base</option>
            <option value="uses:desc">Más usadas</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" role="alert" animate.enter="anim-scale-in" animate.leave="anim-fade-out">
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
              <th class="w-16"><button class="th-sort" (click)="list.toggleSort('sortOrder')"># <app-admin-icon [name]="list.sortIcon('sortOrder')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('name')">Forma de pago <app-admin-icon [name]="list.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('kind')">Tipo base <app-admin-icon [name]="list.sortIcon('kind')" cls="h-3.5 w-3.5" /></button></th>
              <th>N.° de operación</th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('uses', 'desc')">Pagos <app-admin-icon [name]="list.sortIcon('uses')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (m of list.rows(); track m.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!m.active">
                  <td class="text-stone-400 tabular-nums">{{ m.sortOrder }}</td>
                  <td><button class="text-left font-semibold text-stone-900 hover:underline" (click)="openEdit(m)" appTooltip="Ver y editar">{{ m.name }}</button></td>
                  <td class="text-sm">
                    <span class="inline-flex items-center gap-1.5" [appTooltip]="kind(m.kind).account">
                      <app-admin-icon [name]="m.kind === 'EFECTIVO' ? 'cash' : m.kind === 'TARJETA' ? 'card' : m.kind === 'CHEQUE' ? 'doc' : 'building'" cls="h-3.5 w-3.5 text-stone-400" />
                      {{ kind(m.kind).label }}
                    </span>
                  </td>
                  <td>
                    @if (m.requiresReference) { <span class="tag tag-blue"><app-admin-icon name="hash" cls="h-3 w-3" /> Obligatorio y único</span> }
                    @else { <span class="tag tag-stone">No pide</span> }
                  </td>
                  <td class="text-right tabular-nums" [class.text-stone-400]="!m.uses">{{ m.uses }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="m.active" [class.tag-stone]="!m.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="m.active" [class.bg-stone-400]="!m.active"></span>
                      {{ m.active ? 'Activa' : 'Inactiva' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" appTooltip="Editar" (click)="openEdit(m)"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!m.active" [disabled]="busyId() === m.id" [appTooltip]="m.active ? 'Desactivar (no aparecerá al pagar)' : 'Activar'" (click)="toggle(m)"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      <button class="icon-btn icon-btn-danger" [appTooltip]="m.uses ? 'Tiene pagos: desactívala en lugar de eliminarla' : 'Eliminar'" (click)="toDelete.set(m)"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="card" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna forma de pago coincide con los filtros' : 'Aún no hay formas de pago' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea las que usas para pagar y cobrar.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva forma de pago</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="forma(s) de pago" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" [formGroup]="form" (ngSubmit)="save()" novalidate animate.enter="anim-drawer-in"
              role="dialog" aria-modal="true" [attr.aria-label]="editing() ? 'Editar forma de pago' : 'Nueva forma de pago'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editing() ? 'Editar forma de pago' : 'Nueva forma de pago' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.name || 'Forma de pago' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="formOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="pm-name">Nombre <span class="text-red-600">*</span></label>
              <input id="pm-name" class="input" formControlName="name" maxlength="60" placeholder="Ej. Transferencia BCP, Yape, Plin" [class.is-invalid]="bad('name')" />
              @if (bad('name')) { <p class="msg" animate.enter="anim-rise-in">{{ form.controls.name.errors?.['required'] ? 'Escribe un nombre.' : 'Máximo 60 caracteres.' }}</p> }
            </div>
            <div>
              <label class="label" for="pm-kind">Tipo base <span class="text-red-600">*</span></label>
              <select id="pm-kind" class="input" formControlName="kind" (change)="onKind()">
                @for (k of kinds; track k.value) { <option [value]="k.value">{{ k.label }}</option> }
              </select>
              <p class="hint">Contabilidad: {{ kind(form.controls.kind.value).account }}.</p>
            </div>
            <label class="flex items-center justify-between rounded border border-stone-200 px-4 py-3" [class.opacity-50]="isCash()">
              <span>
                <span class="block text-sm font-medium">Pide n.° de operación</span>
                <span class="block text-xs text-stone-500">{{ isCash() ? 'El efectivo no tiene n.° de operación.' : 'Será obligatorio y no se podrá repetir.' }}</span>
              </span>
              <input type="checkbox" class="peer sr-only" formControlName="requiresReference" />
              <span class="switch" aria-hidden="true"></span>
            </label>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="label" for="pm-order">Orden</label>
                <input id="pm-order" class="input" type="number" min="0" max="999" formControlName="sortOrder" [class.is-invalid]="bad('sortOrder')" />
                @if (bad('sortOrder')) { <p class="msg">Entre 0 y 999.</p> }
              </div>
              <label class="flex items-center gap-2 pt-6 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activa</label>
            </div>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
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

    @if (toDelete(); as m) {
      <app-confirm-dialog [title]="'Eliminar «' + m.name + '»'" [confirmText]="m.uses ? 'Desactivar' : 'Eliminar'" [danger]="!m.uses" [icon]="m.uses ? 'power' : 'trash'"
                          [busy]="busyId() === m.id" [disabled]="!!m.uses && !m.active" (cancel)="toDelete.set(null)" (confirm)="m.uses ? deactivate(m) : remove(m)">
        @if (m.uses) { Tiene {{ m.uses }} pago(s) registrados, así que no se puede eliminar. Puedes desactivarla. }
        @else { Esta acción no se puede deshacer. }
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
  styles: `
    .msg { margin-top: 0.3rem; font-size: 12px; color: #dc2626; } .hint { margin-top: 0.3rem; font-size: 12px; color: #78716c; }
    .input.is-invalid { border-color: #dc2626 !important; }
    .switch { position: relative; height: 1.4rem; width: 2.5rem; flex-shrink: 0; border-radius: 999px; background: #d6d3d1; transition: background 0.2s; }
    .switch::after { content: ''; position: absolute; top: 3px; left: 3px; height: calc(1.4rem - 6px); width: calc(1.4rem - 6px); border-radius: 999px; background: #fff; transition: transform 0.2s; }
    .peer:checked + .switch { background: #059669; } .peer:checked + .switch::after { transform: translateX(1.1rem); }
    .peer:disabled + .switch { cursor: not-allowed; }
  `,
})
export class PaymentMethodsPage implements OnInit {
  private api = inject(ApiService);

  protected readonly kinds = PAYMENT_KINDS;
  protected readonly items = signal<PaymentMethodConfig[]>([]);
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<PaymentMethodConfig | null>(null);
  protected readonly toDelete = signal<PaymentMethodConfig | null>(null);
  protected readonly busy = signal(false);
  protected readonly busyId = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly toast = new Toaster();

  protected readonly active = signal('');
  protected readonly kindF = signal('');
  protected readonly ref = signal('');

  protected readonly list = new ClientList<PaymentMethodConfig, PmSort>({
    items: this.items,
    text: (m) => [m.name, this.kind(m.kind).label],
    filter: (m) => {
      const a = this.active(), k = this.kindF(), r = this.ref();
      return (!a || String(m.active) === a) && (!k || m.kind === k) && (!r || String(m.requiresReference) === r);
    },
    sorters: { sortOrder: (m) => m.sortOrder, name: (m) => m.name, kind: (m) => this.kind(m.kind).label, uses: (m) => m.uses },
    sort: 'sortOrder',
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.kindF()) out.push({ key: 'kind', label: this.kind(this.kindF() as PaymentMethod).label });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activas' : 'Inactivas' });
    if (this.ref()) out.push({ key: 'ref', label: this.ref() === 'true' ? 'Piden n.° de operación' : 'No piden n.° de operación' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const a = this.active(), r = this.ref();
    const actives = all.filter((m) => m.active).length;
    return [
      { key: 'total', label: 'Formas de pago', icon: 'card', value: all.length, sub: `${new Set(all.map((m) => m.kind)).size} tipo(s) base`, tip: 'Ver todas', apply: () => this.clearAll() },
      { key: 'active', label: 'Activas', icon: 'check-circle', value: actives, color: 'text-emerald-700', sub: `${all.length - actives} inactiva(s)`,
        tip: 'Filtrar solo activas', on: a === 'true', apply: () => this.setFilter(this.active, a === 'true' ? '' : 'true') },
      { key: 'ref', label: 'Piden n.° de operación', icon: 'hash', value: all.filter((m) => m.requiresReference).length, color: 'text-blue-700', sub: 'Obligatorio y único',
        tip: 'Filtrar las que piden n.° de operación', on: r === 'true', apply: () => this.setFilter(this.ref, r === 'true' ? '' : 'true') },
      { key: 'uses', label: 'Pagos registrados', icon: 'receipt', value: all.reduce((s, m) => s + m.uses, 0), sub: `${all.filter((m) => !m.uses).length} sin uso`,
        tip: 'Ordenar por las más usadas', apply: () => this.list.setSortKey('uses:desc') },
    ];
  });

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(60)]],
    kind: ['TRANSFERENCIA' as PaymentMethod, Validators.required],
    requiresReference: [true],
    sortOrder: [0, [Validators.min(0), Validators.max(999)]],
    active: [true],
  });
  private readonly kindValue = signal<PaymentMethod>('TRANSFERENCIA');
  protected readonly isCash = computed(() => this.kindValue() === 'EFECTIVO');

  ngOnInit() {
    this.load();
  }

  protected load() {
    this.loading.set(true);
    this.api.paymentMethods().subscribe({
      next: (m) => {
        this.items.set(m);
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

  protected kind(k: PaymentMethod) {
    return PAYMENT_KINDS.find((x) => x.value === k) ?? PAYMENT_KINDS[0];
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
    else this.setFilter(key === 'active' ? this.active : key === 'kind' ? this.kindF : this.ref, '');
  }

  protected clearAll() {
    this.list.setSearch('');
    this.active.set('');
    this.kindF.set('');
    this.ref.set('');
  }

  protected openNew() {
    this.editing.set(null);
    const next = Math.max(0, ...this.items().map((m) => m.sortOrder)) + 1;
    this.form.reset({ name: '', kind: 'TRANSFERENCIA', requiresReference: true, sortOrder: next, active: true });
    this.onKind();
    this.formError.set(null);
    this.formOpen.set(true);
    setTimeout(() => document.getElementById('pm-name')?.focus(), 250);
  }

  protected openEdit(m: PaymentMethodConfig) {
    this.editing.set(m);
    this.form.reset({ name: m.name, kind: m.kind, requiresReference: m.requiresReference, sortOrder: m.sortOrder, active: m.active });
    this.onKind();
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected onKind() {
    const k = this.form.controls.kind.value;
    this.kindValue.set(k);
    const rr = this.form.controls.requiresReference;
    if (k === 'EFECTIVO') {
      rr.setValue(false);
      rr.disable();
    } else rr.enable();
  }

  protected save() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    const v = this.form.getRawValue();
    this.api.savePaymentMethod({ ...v, name: v.name.trim(), sortOrder: Number(v.sortOrder) }, this.editing()?.id).subscribe({
      next: (m) => {
        this.busy.set(false);
        this.formOpen.set(false);
        this.toast.ok(`«${m.name}» guardada`);
        this.load();
      },
      error: (e) => {
        this.busy.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  protected toggle(m: PaymentMethodConfig) {
    const { id, uses, ...body } = m;
    this.busyId.set(id);
    this.api.savePaymentMethod({ ...body, active: !m.active }, id).subscribe({
      next: (x) => {
        this.busyId.set(null);
        this.toast.ok(`«${x.name}» ${x.active ? 'activada' : 'desactivada'}`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected deactivate(m: PaymentMethodConfig) {
    this.toDelete.set(null);
    if (m.active) this.toggle(m);
  }

  protected remove(m: PaymentMethodConfig) {
    this.busyId.set(m.id);
    this.api.deletePaymentMethod(m.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`«${m.name}» eliminada`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((m) => [
      m.sortOrder, m.name, this.kind(m.kind).label, this.kind(m.kind).account, m.requiresReference ? 'Sí' : 'No', m.uses, m.active ? 'Activa' : 'Inactiva',
    ]);
    downloadCsv(`formas_de_pago_${new Date().toISOString().slice(0, 10)}.csv`, ['Orden', 'Nombre', 'Tipo base', 'Cuenta', 'Pide n.° de operación', 'Pagos', 'Estado'], rows);
    this.toast.ok(`${rows.length} forma(s) de pago exportadas`);
  }

  protected closeAll() {
    this.formOpen.set(false);
    this.toDelete.set(null);
  }
}
