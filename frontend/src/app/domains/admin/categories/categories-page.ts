import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { Category } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type Sort = 'name' | 'description' | 'active';

/** Categorías de fardos: lista con búsqueda, filtros, orden y paginación en memoria, y formulario lateral. */
@Component({
  selector: 'app-categories-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Categorías</h1>
        <p class="mt-1 text-sm text-stone-500">Agrupa tus fardos (zapatillas, botas, sandalias…) para encontrarlos y filtrarlos rápido.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las categorías filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva categoría</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" cols="lg:grid-cols-3" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre o descripción" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setActive($event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="ct-sort">Ordenar</label>
          <select id="ct-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="name:desc">Nombre (Z–A)</option>
            <option value="active:desc">Activas primero</option>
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
              <th><button class="th-sort" (click)="list.toggleSort('name')">Nombre <app-admin-icon [name]="list.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('description')">Descripción <app-admin-icon [name]="list.sortIcon('description')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('active', 'desc')">Estado <app-admin-icon [name]="list.sortIcon('active')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (c of list.rows(); track c.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!c.active">
                  <td>
                    <button class="flex items-center gap-2 text-left font-semibold text-stone-900 hover:underline" (click)="edit(c)" appTooltip="Ver y editar">
                      <span class="flex h-7 w-7 items-center justify-center rounded bg-stone-100 text-stone-500"><app-admin-icon name="tag" cls="h-3.5 w-3.5" /></span>
                      {{ c.name }}
                    </button>
                  </td>
                  <td class="text-stone-600">{{ c.description || '—' }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="c.active" [class.tag-stone]="!c.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="c.active" [class.bg-stone-400]="!c.active"></span>
                      {{ c.active ? 'Activa' : 'Inactiva' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(c)" appTooltip="Editar categoría"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!c.active" (click)="toggleActive(c)" [disabled]="busyId() === c.id"
                              [appTooltip]="c.active ? 'Desactivar (no aparecerá al crear fardos)' : 'Activar categoría'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      <button class="icon-btn icon-btn-danger" (click)="toDelete.set(c)" appTooltip="Eliminar categoría"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="4">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="tag" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna categoría coincide con los filtros' : 'Aún no tienes categorías' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea la primera para clasificar tus fardos.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva categoría</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="categoría(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (formOpen()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="formOpen.set(false)"></div>
        <form class="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar categoría' : 'Nueva categoría'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar categoría' : 'Nueva categoría' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.name || 'Categoría' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="formOpen.set(false)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div><label class="label" for="ct-name">Nombre *</label><input id="ct-name" class="input" formControlName="name" maxlength="100" /></div>
            <div><label class="label" for="ct-desc">Descripción</label><textarea id="ct-desc" class="input" rows="3" formControlName="description" maxlength="255"></textarea></div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activa (aparece al crear fardos)</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="formOpen.set(false)">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              {{ editingId() ? 'Guardar' : 'Agregar' }}
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as c) {
      <app-confirm-dialog title="Eliminar categoría" [busy]="busyId() === c.id" (cancel)="toDelete.set(null)" (confirm)="confirmDelete(c)">
        Se eliminará la categoría <b>{{ c.name }}</b>. Esta acción no se puede deshacer.
        <p class="mt-3 text-xs text-stone-500">Si tiene fardos asociados no se podrá eliminar: desactívala en su lugar.</p>
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class CategoriesPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();

  readonly items = signal<Category[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loading = signal(false);
  protected readonly active = signal<'' | 'true' | 'false'>('');
  readonly error = signal<string | null>(null);

  protected readonly formOpen = signal(false);
  readonly editingId = signal<number | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly toDelete = signal<Category | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly list = new ClientList<Category, Sort>({
    items: this.items,
    text: (c) => [c.name, c.description],
    filter: (c) => !this.active() || String(c.active) === this.active(),
    sorters: { name: (c) => c.name, description: (c) => c.description ?? null, active: (c) => (c.active ? 1 : 0) },
    sort: 'name',
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(100)]],
    description: ['', Validators.maxLength(255)],
    active: [true],
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activas' : 'Inactivas' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const on = all.filter((c) => c.active).length;
    const a = this.active();
    return [
      { key: 'total', label: 'Categorías', icon: 'tag', value: all.length, sub: 'Registradas', tip: 'Ver todas', apply: () => this.clearAll() },
      { key: 'active', label: 'Activas', icon: 'check-circle', value: on, color: 'text-emerald-700', sub: 'Disponibles al crear fardos',
        tip: 'Filtrar solo activas', on: a === 'true', apply: () => this.setActive(a === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivas', icon: 'power', value: all.length - on, color: 'text-stone-500', sub: 'Ocultas al crear fardos',
        tip: 'Filtrar solo inactivas', on: a === 'false', apply: () => this.setActive(a === 'false' ? '' : 'false') },
    ];
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.categories().subscribe({
      next: (c) => {
        this.items.set(c);
        this.loaded.set(true);
        this.loading.set(false);
      },
      error: (e) => {
        this.loaded.set(true);
        this.loading.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }

  protected setActive(v: '' | 'true' | 'false') {
    this.active.set(v);
    this.list.reset();
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'active') this.setActive('');
  }

  protected clearAll() {
    this.list.setSearch('');
    this.setActive('');
  }

  openNew() {
    this.editingId.set(null);
    this.form.reset({ name: '', description: '', active: true });
    this.formError.set(null);
    this.formOpen.set(true);
    setTimeout(() => document.getElementById('ct-name')?.focus(), 250);
  }

  edit(c: Category) {
    this.editingId.set(c.id);
    this.form.reset({ name: c.name, description: c.description ?? '', active: c.active });
    this.formError.set(null);
    this.formOpen.set(true);
  }

  /** Mantiene el nombre del método anterior: cierra el formulario. */
  reset() {
    this.editingId.set(null);
    this.form.reset();
    this.formOpen.set(false);
  }

  protected onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.formOpen()) this.formOpen.set(false);
  }

  save() {
    if (this.form.invalid) return;
    this.formError.set(null);
    this.saving.set(true);
    const isNew = !this.editingId();
    this.api.saveCategory(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: (c) => {
        this.saving.set(false);
        this.reset();
        this.toast.ok(isNew ? `Categoría «${c.name}» creada` : `Cambios de «${c.name}» guardados`);
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  protected toggleActive(c: Category) {
    this.busyId.set(c.id);
    this.api.saveCategory({ name: c.name, description: c.description, active: !c.active }, c.id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(`«${u.name}» ${u.active ? 'activada' : 'desactivada'}`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected confirmDelete(c: Category) {
    this.busyId.set(c.id);
    this.api.deleteCategory(c.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Categoría «${c.name}» eliminada`);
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
    const rows = this.list.filtered().map((c) => [c.name, c.description, c.active ? 'Activa' : 'Inactiva']);
    downloadCsv(`categorias_${new Date().toISOString().slice(0, 10)}.csv`, ['Nombre', 'Descripción', 'Estado'], rows);
    this.toast.ok(`${rows.length} categoría(s) exportadas`);
  }
}
