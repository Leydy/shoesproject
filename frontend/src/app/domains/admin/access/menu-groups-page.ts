import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { downloadCsv } from '../../../core/csv';
import { MenuGroup } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type GroupSort = 'sortOrder' | 'title' | 'optionCount';
type FilterKey = 'q' | 'active' | 'options';

/** Grupos del menú lateral (parent_modules). */
@Component({
  selector: 'app-menu-groups-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Grupos del menú</h1>
        <p class="mt-1 text-sm text-stone-500">Secciones del menú lateral que agrupan las opciones del panel.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los grupos filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo grupo</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por título o subtítulo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="options()" (ngModelChange)="setFilter(options, $event)" aria-label="Opciones">
          <option value="">Con y sin opciones</option>
          <option value="WITH">Con opciones</option>
          <option value="WITHOUT">Sin opciones</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="mg-sort">Ordenar</label>
          <select id="mg-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="sortOrder:asc">Orden del menú</option>
            <option value="title:asc">Título (A–Z)</option>
            <option value="optionCount:desc">Más opciones</option>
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

    <div class="card relative overflow-hidden">
      @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && loaded()">
          <thead>
            <tr>
              <th class="w-20"><button class="th-sort" (click)="list.toggleSort('sortOrder')">Orden <app-admin-icon [name]="list.sortIcon('sortOrder')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('title')">Grupo <app-admin-icon [name]="list.sortIcon('title')" cls="h-3.5 w-3.5" /></button></th>
              <th>Subtítulo</th>
              <th class="text-right"><button class="th-sort" (click)="list.toggleSort('optionCount', 'desc')">Opciones <app-admin-icon [name]="list.sortIcon('optionCount')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (g of list.rows(); track g.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!g.active">
                  <td class="tabular-nums text-stone-500">{{ g.sortOrder }}</td>
                  <td>
                    <button class="inline-flex items-center gap-2 text-left font-semibold text-stone-900 hover:underline" (click)="edit(g)" appTooltip="Ver y editar">
                      <app-admin-icon [group]="g.title" cls="h-4 w-4 text-stone-500" /> {{ g.title }}
                    </button>
                  </td>
                  <td class="text-sm text-stone-500">{{ g.subtitle || '—' }}</td>
                  <td class="text-right tabular-nums" [class.text-stone-400]="!g.optionCount">{{ g.optionCount }}</td>
                  <td>
                    <span class="tag" [class.tag-green]="g.active" [class.tag-stone]="!g.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="g.active" [class.bg-stone-400]="!g.active"></span>
                      {{ g.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(g)" appTooltip="Editar grupo"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!g.active" (click)="toggleActive(g)" [disabled]="busyId() === g.id"
                              [appTooltip]="g.active ? 'Desactivar (se oculta del menú)' : 'Activar grupo'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      <button class="icon-btn icon-btn-danger" (click)="toDelete.set(g)" appTooltip="Eliminar grupo"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="list" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún grupo coincide con los filtros' : 'Aún no hay grupos' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea uno para organizar el menú lateral.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo grupo</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="grupo(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    @if (showForm()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="reset()"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar grupo' : 'Nuevo grupo'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar grupo' : 'Nuevo grupo' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.title || 'Grupo' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="reset()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="mg-title">Título *</label>
              <input id="mg-title" class="input" formControlName="title" />
            </div>
            <div>
              <label class="label" for="mg-subtitle">Subtítulo</label>
              <input id="mg-subtitle" class="input" formControlName="subtitle" />
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="label" for="mg-icon">Ícono</label>
                <input id="mg-icon" class="input" formControlName="icon" />
                <p class="mt-1 text-xs text-stone-500">El menú elige el dibujo según el título.</p>
              </div>
              <div>
                <label class="label" for="mg-order">Orden *</label>
                <input id="mg-order" class="input" type="number" formControlName="sortOrder" />
              </div>
            </div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activo (visible en el menú)</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="reset()">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              {{ editingId() ? 'Guardar' : 'Agregar' }}
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as g) {
      <app-confirm-dialog title="Eliminar grupo" [busy]="busyId() === g.id" (cancel)="toDelete.set(null)" (confirm)="remove(g)">
        Se eliminará el grupo <b>{{ g.title }}</b> del menú.
        @if (g.optionCount) {
          <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <app-admin-icon name="warning" cls="h-4 w-4" /> Tiene {{ g.optionCount }} opción(es) asignadas.
          </p>
        }
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class MenuGroupsPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  protected readonly toast = new Toaster();

  readonly items = signal<MenuGroup[]>([]);
  readonly editingId = signal<number | null>(null);
  readonly showForm = signal(false);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly toDelete = signal<MenuGroup | null>(null);

  readonly active = signal('');
  readonly options = signal('');

  readonly list = new ClientList<MenuGroup, GroupSort>({
    items: this.items,
    text: (g) => [g.title, g.subtitle],
    filter: (g) => {
      const a = this.active(), o = this.options();
      return (!a || String(g.active) === a) && (!o || (o === 'WITH' ? g.optionCount > 0 : !g.optionCount));
    },
    sorters: { sortOrder: (g) => g.sortOrder, title: (g) => g.title, optionCount: (g) => g.optionCount },
    sort: 'sortOrder',
  });

  readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activos' : 'Inactivos' });
    if (this.options()) out.push({ key: 'options', label: this.options() === 'WITH' ? 'Con opciones' : 'Sin opciones' });
    return out;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const a = this.active(), o = this.options();
    const actives = all.filter((g) => g.active).length;
    return [
      { key: 'total', label: 'Grupos', icon: 'list', value: all.length, sub: 'En el menú lateral', tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'active', label: 'Activos', icon: 'check-circle', value: actives, color: 'text-emerald-700', sub: 'Visibles en el menú',
        tip: 'Filtrar solo activos', on: a === 'true', apply: () => this.setFilter(this.active, a === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivos', icon: 'power', value: all.length - actives, color: 'text-stone-500', sub: 'Ocultos del menú',
        tip: 'Filtrar solo inactivos', on: a === 'false', apply: () => this.setFilter(this.active, a === 'false' ? '' : 'false') },
      { key: 'options', label: 'Opciones', icon: 'template', value: all.reduce((s, g) => s + g.optionCount, 0), sub: `${all.filter((g) => !g.optionCount).length} grupo(s) vacío(s)`,
        tip: 'Filtrar grupos sin opciones', on: o === 'WITHOUT', apply: () => this.setFilter(this.options, o === 'WITHOUT' ? '' : 'WITHOUT') },
    ];
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    icon: [''],
    title: ['', Validators.required],
    subtitle: [''],
    sortOrder: [1, Validators.required],
    active: [true],
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.menuGroups().subscribe({
      next: (g) => {
        this.items.set(g);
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

  setFilter(sig: WritableSignal<string>, v: string) {
    sig.set(v ?? '');
    this.list.reset();
  }

  clear(key: FilterKey) {
    if (key === 'q') this.list.setSearch('');
    else this.setFilter(key === 'active' ? this.active : this.options, '');
  }

  clearAll() {
    this.list.setSearch('');
    this.active.set('');
    this.options.set('');
  }

  onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.showForm()) this.reset();
  }

  create() {
    this.editingId.set(null);
    this.form.reset({ icon: '', title: '', subtitle: '', sortOrder: this.items().length + 1, active: true });
    this.formError.set(null);
    this.showForm.set(true);
    setTimeout(() => document.getElementById('mg-title')?.focus(), 250);
  }

  edit(g: MenuGroup) {
    this.editingId.set(g.id);
    this.form.setValue({ icon: g.icon ?? '', title: g.title, subtitle: g.subtitle ?? '', sortOrder: g.sortOrder, active: g.active });
    this.formError.set(null);
    this.showForm.set(true);
  }

  reset() {
    this.editingId.set(null);
    this.showForm.set(false);
    this.form.reset({ icon: '', title: '', subtitle: '', sortOrder: this.items().length + 1, active: true });
  }

  save() {
    if (this.form.invalid) return;
    this.formError.set(null);
    this.saving.set(true);
    const isNew = !this.editingId();
    const v = this.form.getRawValue();
    this.api.saveMenuGroup(v, this.editingId() ?? undefined).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.ok(isNew ? `Grupo «${v.title}» creado` : `Grupo «${v.title}» actualizado`);
        this.afterChange();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  toggleActive(g: MenuGroup) {
    this.busyId.set(g.id);
    this.api.saveMenuGroup({ icon: g.icon, title: g.title, subtitle: g.subtitle, sortOrder: g.sortOrder, active: !g.active }, g.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.ok(`Grupo «${g.title}» ${g.active ? 'desactivado' : 'activado'}`);
        this.afterChange();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  remove(g: MenuGroup) {
    this.busyId.set(g.id);
    this.api.deleteMenuGroup(g.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Grupo «${g.title}» eliminado`);
        this.afterChange();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  exportCsv() {
    const rows = this.list.filtered().map((g) => [g.sortOrder, g.title, g.subtitle, g.icon, g.optionCount, g.active ? 'Activo' : 'Inactivo']);
    downloadCsv(`grupos_menu_${new Date().toISOString().slice(0, 10)}.csv`, ['Orden', 'Título', 'Subtítulo', 'Ícono', 'Opciones', 'Estado'], rows);
    this.toast.ok(`${rows.length} grupo(s) exportados`);
  }

  private afterChange() {
    this.reset();
    this.load();
    this.auth.loadMenu(true).subscribe();
  }
}
