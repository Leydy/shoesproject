import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { downloadCsv } from '../../../core/csv';
import { MenuGroup, MenuOption } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type OptionSort = 'group' | 'title' | 'link';
type FilterKey = 'q' | 'active' | 'group';

/** Opciones del menú (modules): cada una apunta a una ruta del panel. */
@Component({
  selector: 'app-menu-options-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Opciones del menú</h1>
        <p class="mt-1 text-sm text-stone-500">Cada opción es una pantalla del panel. Asígnalas a los roles en <b>Roles y accesos</b>.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las opciones filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva opción</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por título, ruta o grupo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="group()" (ngModelChange)="setFilter(group, $event)" aria-label="Grupo">
          <option value="">Todos los grupos</option>
          @for (g of groups(); track g.id) { <option [value]="'' + g.id">{{ g.title }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activas</option>
          <option value="false">Inactivas</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="mo-sort">Ordenar</label>
          <select id="mo-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="group:asc">Orden del menú</option>
            <option value="title:asc">Título (A–Z)</option>
            <option value="link:asc">Ruta</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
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
              <th><button class="th-sort" (click)="list.toggleSort('group')">Grupo / orden <app-admin-icon [name]="list.sortIcon('group')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('title')">Opción <app-admin-icon [name]="list.sortIcon('title')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('link')">Ruta <app-admin-icon [name]="list.sortIcon('link')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (o of list.rows(); track o.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!o.active">
                  <td class="whitespace-nowrap text-sm text-stone-500">
                    <span class="inline-flex items-center gap-1.5"><app-admin-icon [group]="o.groupTitle" cls="h-3.5 w-3.5" /> {{ o.groupTitle }}</span>
                    <span class="ml-1 tabular-nums text-stone-400">· {{ o.sortOrder }}</span>
                  </td>
                  <td>
                    <button class="inline-flex items-center gap-2 text-left font-semibold text-stone-900 hover:underline" (click)="edit(o)" appTooltip="Ver y editar">
                      <app-admin-icon [link]="o.link" cls="h-4 w-4 text-stone-500" /> {{ o.title }}
                    </button>
                  </td>
                  <td><code class="text-xs text-stone-600">{{ o.link }}</code></td>
                  <td>
                    <span class="tag" [class.tag-green]="o.active" [class.tag-stone]="!o.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="o.active" [class.bg-stone-400]="!o.active"></span>
                      {{ o.active ? 'Activa' : 'Inactiva' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(o)" appTooltip="Editar opción"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      <button class="icon-btn" [class.text-emerald-700]="!o.active" (click)="toggleActive(o)" [disabled]="busyId() === o.id"
                              [appTooltip]="o.active ? 'Desactivar (se oculta del menú)' : 'Activar opción'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                      <button class="icon-btn icon-btn-danger" (click)="toDelete.set(o)" appTooltip="Eliminar opción"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="template" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna opción coincide con los filtros' : 'Aún no hay opciones' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea una para que aparezca en el menú.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nueva opción</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="opción(es)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    @if (showForm()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="reset()"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar opción' : 'Nueva opción'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar opción' : 'Nueva opción' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.title || 'Opción' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="reset()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="mo-group">Grupo *</label>
              <select id="mo-group" class="input" formControlName="groupId">
                <option [ngValue]="0" disabled>Grupo…</option>
                @for (g of groups(); track g.id) { <option [ngValue]="g.id">{{ g.title }}</option> }
              </select>
            </div>
            <div>
              <label class="label" for="mo-title">Título *</label>
              <input id="mo-title" class="input" formControlName="title" />
            </div>
            <div>
              <label class="label" for="mo-link">Ruta *</label>
              <input id="mo-link" class="input font-mono" placeholder="/admin/ruta" formControlName="link" />
              @if (form.controls.link.touched && form.controls.link.invalid) { <p class="mt-1 text-xs text-red-600">Debe empezar con /admin/ (minúsculas, números, - y /).</p> }
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="label" for="mo-icon">Ícono</label>
                <input id="mo-icon" class="input" formControlName="icon" />
                <p class="mt-1 text-xs text-stone-500">El menú elige el dibujo según la ruta.</p>
              </div>
              <div>
                <label class="label" for="mo-order">Orden *</label>
                <input id="mo-order" class="input" type="number" formControlName="sortOrder" />
              </div>
            </div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activa (visible en el menú)</label>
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

    @if (toDelete(); as o) {
      <app-confirm-dialog title="Eliminar opción" [busy]="busyId() === o.id" (cancel)="toDelete.set(null)" (confirm)="remove(o)">
        Se eliminará la opción <b>{{ o.title }}</b> (<code>{{ o.link }}</code>). Se quitará de todos los roles.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class MenuOptionsPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  protected readonly toast = new Toaster();

  readonly items = signal<MenuOption[]>([]);
  readonly groups = signal<MenuGroup[]>([]);
  readonly editingId = signal<number | null>(null);
  readonly showForm = signal(false);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly toDelete = signal<MenuOption | null>(null);

  readonly active = signal('');
  readonly group = signal('');

  private readonly groupOrder = computed(() => new Map(this.groups().map((g) => [g.id, g.sortOrder])));

  readonly list = new ClientList<MenuOption, OptionSort>({
    items: this.items,
    text: (o) => [o.title, o.link, o.groupTitle],
    filter: (o) => {
      const a = this.active(), g = this.group();
      return (!a || String(o.active) === a) && (!g || String(o.groupId) === g);
    },
    sorters: {
      group: (o) => (this.groupOrder().get(o.groupId) ?? 999) * 10000 + o.sortOrder,
      title: (o) => o.title,
      link: (o) => o.link,
    },
    sort: 'group',
    size: 25,
  });

  readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.group()) out.push({ key: 'group', label: this.groups().find((g) => String(g.id) === this.group())?.title ?? 'Grupo' });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activas' : 'Inactivas' });
    return out;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const a = this.active();
    const actives = all.filter((o) => o.active).length;
    return [
      { key: 'total', label: 'Opciones', icon: 'template', value: all.length, sub: 'Pantallas del panel', tip: 'Ver todas', apply: () => this.clearAll() },
      { key: 'active', label: 'Activas', icon: 'check-circle', value: actives, color: 'text-emerald-700', sub: 'Visibles en el menú',
        tip: 'Filtrar solo activas', on: a === 'true', apply: () => this.setFilter(this.active, a === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivas', icon: 'power', value: all.length - actives, color: 'text-stone-500', sub: 'Ocultas del menú',
        tip: 'Filtrar solo inactivas', on: a === 'false', apply: () => this.setFilter(this.active, a === 'false' ? '' : 'false') },
      { key: 'groups', label: 'Grupos', icon: 'list', value: this.groups().length, sub: `${this.groups().filter((g) => g.active).length} activo(s)` },
    ];
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    groupId: [0, Validators.min(1)],
    icon: [''],
    title: ['', Validators.required],
    link: ['/admin/', [Validators.required, Validators.pattern(/^\/admin\/[a-z0-9/-]+$/)]],
    sortOrder: [1, Validators.required],
    active: [true],
  });

  ngOnInit() {
    this.reload();
  }

  reload() {
    this.api.menuGroups().subscribe({ next: (g) => this.groups.set(g), error: (e) => this.error.set(errorMessage(e)) });
    this.load();
  }

  load() {
    this.loading.set(true);
    this.api.menuOptions().subscribe({
      next: (o) => {
        this.items.set(o);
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
    else this.setFilter(key === 'active' ? this.active : this.group, '');
  }

  clearAll() {
    this.list.setSearch('');
    this.active.set('');
    this.group.set('');
  }

  onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.showForm()) this.reset();
  }

  create() {
    this.editingId.set(null);
    const g = Number(this.group()) || 0;
    this.form.reset({ groupId: g, icon: '', title: '', link: '/admin/', sortOrder: 1, active: true });
    this.formError.set(null);
    this.showForm.set(true);
    setTimeout(() => document.getElementById('mo-title')?.focus(), 250);
  }

  edit(o: MenuOption) {
    this.editingId.set(o.id);
    this.form.setValue({ groupId: o.groupId, icon: o.icon ?? '', title: o.title, link: o.link, sortOrder: o.sortOrder, active: o.active });
    this.formError.set(null);
    this.showForm.set(true);
  }

  reset() {
    this.editingId.set(null);
    this.showForm.set(false);
    this.form.reset({ groupId: 0, icon: '', title: '', link: '/admin/', sortOrder: 1, active: true });
  }

  save() {
    if (this.form.invalid) return;
    this.formError.set(null);
    this.saving.set(true);
    const isNew = !this.editingId();
    const v = this.form.getRawValue();
    this.api.saveMenuOption(v, this.editingId() ?? undefined).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.ok(isNew ? `Opción «${v.title}» creada` : `Opción «${v.title}» actualizada`);
        this.afterChange();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  toggleActive(o: MenuOption) {
    this.busyId.set(o.id);
    this.api.saveMenuOption({ groupId: o.groupId, icon: o.icon, title: o.title, link: o.link, sortOrder: o.sortOrder, active: !o.active }, o.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.ok(`Opción «${o.title}» ${o.active ? 'desactivada' : 'activada'}`);
        this.afterChange();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  remove(o: MenuOption) {
    this.busyId.set(o.id);
    this.api.deleteMenuOption(o.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Opción «${o.title}» eliminada`);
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
    const rows = this.list.filtered().map((o) => [o.groupTitle, o.sortOrder, o.title, o.link, o.icon, o.active ? 'Activa' : 'Inactiva']);
    downloadCsv(`opciones_menu_${new Date().toISOString().slice(0, 10)}.csv`, ['Grupo', 'Orden', 'Título', 'Ruta', 'Ícono', 'Estado'], rows);
    this.toast.ok(`${rows.length} opción(es) exportadas`);
  }

  private afterChange() {
    this.reset();
    this.load();
    this.auth.loadMenu(true).subscribe();
  }
}
