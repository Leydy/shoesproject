import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { downloadCsv } from '../../../core/csv';
import { AppRole, MenuGroup, MenuOption } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

interface GroupWithOptions {
  group: MenuGroup;
  options: MenuOption[];
}

type RoleSort = 'code' | 'name' | 'modules' | 'users';
type FilterKey = 'q' | 'active' | 'usage';

/** Roles + asignación de accesos (opciones del menú) por rol. */
@Component({
  selector: 'app-roles-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Roles y accesos</h1>
        <p class="mt-1 text-sm text-stone-500">Crea roles por puesto (cajero, almacenero…), elige qué opciones del menú ve cada uno y asígnalos en <b>Usuarios</b>.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los roles filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo rol</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por código, nombre o descripción" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="usage()" (ngModelChange)="setFilter(usage, $event)" aria-label="Uso">
          <option value="">Con y sin usuarios</option>
          <option value="users">Con usuarios</option>
          <option value="nousers">Sin usuarios</option>
          <option value="noaccess">Sin accesos</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="ro-sort">Ordenar</label>
          <select id="ro-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="code:asc">Código (A–Z)</option>
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="users:desc">Más usuarios</option>
            <option value="modules:desc">Más accesos</option>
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

    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <!-- Roles -->
      <div class="card relative overflow-hidden">
        @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
        <div class="overflow-x-auto">
          <table class="table" [class.opacity-60]="loading() && loaded()">
            <thead>
              <tr>
                <th><button class="th-sort" (click)="list.toggleSort('code')">Rol <app-admin-icon [name]="list.sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort" (click)="list.toggleSort('modules', 'desc')">Accesos <app-admin-icon [name]="list.sortIcon('modules')" cls="h-3.5 w-3.5" /></button></th>
                <th class="text-right"><button class="th-sort" (click)="list.toggleSort('users', 'desc')">Usuarios <app-admin-icon [name]="list.sortIcon('users')" cls="h-3.5 w-3.5" /></button></th>
                <th>Estado</th>
                <th class="text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              @if (!loaded()) {
                @for (i of [1, 2, 3, 4]; track i) {
                  <tr>@for (j of [1, 2, 3, 4, 5]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
                }
              } @else {
                @for (r of list.rows(); track r.id; let i = $index) {
                  <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!r.active"
                      class="cursor-pointer" [class.bg-stone-100]="selected()?.id === r.id" (click)="select(r)">
                    <td>
                      <span class="flex flex-wrap items-center gap-1.5">
                        <span class="font-semibold text-stone-900">{{ r.name }}</span>
                        @if (r.system) { <span class="tag tag-stone !text-[10.5px]" appTooltip="Rol del sistema: compartido, no se modifica">Sistema</span> }
                        <span class="tag !text-[10.5px]" [class]="r.accessLevel === 'VENDEDOR' ? 'tag-blue' : 'tag-violet'"
                              [appTooltip]="'Nivel de permisos: ' + levelLabel(r.accessLevel)">{{ levelLabel(r.accessLevel) }}</span>
                      </span>
                      <span class="block font-mono text-[11px] text-stone-500">{{ r.code }}{{ r.description ? ' — ' + r.description : '' }}</span>
                    </td>
                    <td class="text-right tabular-nums" [class.text-amber-700]="!r.moduleCount">{{ r.moduleCount }}</td>
                    <td class="text-right tabular-nums" [class.text-stone-400]="!r.userCount">{{ r.userCount }}</td>
                    <td>
                      <span class="tag" [class.tag-green]="r.active" [class.tag-stone]="!r.active">
                        <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="r.active" [class.bg-stone-400]="!r.active"></span>
                        {{ r.active ? 'Activo' : 'Inactivo' }}
                      </span>
                    </td>
                    <td>
                      <div class="flex justify-end gap-0.5" (click)="$event.stopPropagation()">
                        <button class="icon-btn" [class.text-stone-900]="selected()?.id === r.id" (click)="select(r)" appTooltip="Ver y editar accesos"><app-admin-icon name="shield" cls="h-4 w-4" /></button>
                        @if (canEdit(r)) {
                          <button class="icon-btn" (click)="edit(r)" appTooltip="Editar rol"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                        }
                        @if (canEdit(r) && r.code !== 'ADMIN' && r.code !== 'SUPERADMIN') {
                          <button class="icon-btn" [class.text-emerald-700]="!r.active" (click)="toggleActive(r)" [disabled]="busyId() === r.id"
                                  [appTooltip]="r.active ? 'Desactivar rol' : 'Activar rol'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                          <button class="icon-btn icon-btn-danger" (click)="toDelete.set(r)" [appTooltip]="r.userCount ? 'Tiene usuarios asignados' : 'Eliminar rol'"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                        }
                      </div>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5">
                      <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                        <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="shield" cls="h-6 w-6" /></span>
                        <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún rol coincide con los filtros' : 'Aún no hay roles' }}</p>
                        <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea uno para asignar accesos.' }}</p>
                        @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                        @else { <button class="btn-primary mt-2" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo rol</button> }
                      </div>
                    </td>
                  </tr>
                }
              }
            </tbody>
          </table>
        </div>
        @if (loaded()) {
          <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="rol(es)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
        }
      </div>

      <!-- Accesos del rol seleccionado -->
      <section class="card p-4">
        @if (selected(); as role) {
          <div class="mb-4 flex flex-wrap items-center gap-2">
            <div class="min-w-0 flex-1">
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Accesos</p>
              <p class="text-lg font-bold text-stone-900">{{ role.name }} <span class="font-mono text-sm font-normal text-stone-500">· {{ role.code }}</span></p>
              <p class="text-xs text-stone-500">Marca las opciones del menú que verá este rol. {{ checked().size }} de {{ totalOptions() }} seleccionadas.</p>
            </div>
            @if (canEdit(role)) {
              <button class="btn-ghost" (click)="setAll(true)" appTooltip="Marcar todas las opciones">Todo</button>
              <button class="btn-ghost" (click)="setAll(false)" appTooltip="Quitar todas las opciones">Nada</button>
              <button class="btn-primary" [disabled]="!dirty() || savingAccess()" (click)="saveAccess()">
                @if (savingAccess()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
                Guardar accesos
              </button>
            }
          </div>
          @if (!canEdit(role)) {
            <p class="mb-3 flex items-center gap-2 rounded border border-stone-200 bg-stone-50 p-2.5 text-xs text-stone-700">
              <app-admin-icon name="shield" cls="h-4 w-4" /> Rol del sistema: sus accesos los define la plataforma. Crea un rol propio para elegir otros accesos.
            </p>
          } @else if (!role.system) {
            <p class="mb-3 flex items-start gap-2 rounded border p-2.5 text-xs" [class]="previewLevel() === 'VENDEDOR' ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-violet-200 bg-violet-50 text-violet-900'">
              <app-admin-icon name="shield" cls="h-4 w-4 shrink-0" />
              <span>Nivel de permisos: <b>{{ levelLabel(previewLevel()) }}</b>.
                {{ previewLevel() === 'VENDEDOR' ? 'Todas sus opciones son de vendedor.' : 'Incluye opciones de administrador (marcadas con ★): el usuario podrá usar esas funciones.' }}
                Los usuarios con este rol deben volver a entrar para ver los cambios.</span>
            </p>
          }
          @if (dirty()) {
            <p class="mb-3 flex items-center gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900" animate.enter="anim-scale-in">
              <app-admin-icon name="warning" cls="h-4 w-4" /> Hay cambios sin guardar.
            </p>
          }
          <div class="grid gap-3 md:grid-cols-2">
            @for (g of tree(); track g.group.id) {
              <div class="rounded border border-stone-200 p-3" [class.opacity-60]="!g.group.active">
                <label class="mb-2 flex items-center gap-2 text-sm font-bold text-stone-900">
                  <input type="checkbox" [checked]="groupState(g) === 'all'" [indeterminate]="groupState(g) === 'some'" (change)="toggleGroup(g)" [disabled]="!canEdit(role)" />
                  <app-admin-icon [group]="g.group.title" cls="h-4 w-4 text-stone-500" />
                  {{ g.group.title }}{{ g.group.active ? '' : ' (inactivo)' }}
                </label>
                @for (o of g.options; track o.id) {
                  <label class="flex items-center gap-2 py-1 pl-6 text-sm" [class.text-stone-400]="!o.active">
                    <input type="checkbox" [checked]="checked().has(o.id)" (change)="toggle(o.id)" [disabled]="!canEdit(role)" />
                    <app-admin-icon [link]="o.link" cls="h-4 w-4 text-stone-400" />
                    {{ o.title }}
                    @if (!basic().has(o.id)) { <span class="text-[11px] text-violet-600" appTooltip="Opción de administrador">★</span> }
                    <code class="ml-auto text-[11px] text-stone-400">{{ o.link }}</code>
                  </label>
                } @empty {
                  <p class="pl-6 text-xs text-stone-400">Sin opciones</p>
                }
              </div>
            }
          </div>
        } @else {
          <div class="flex flex-col items-center gap-2 py-14 text-center">
            <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="shield" cls="h-6 w-6" /></span>
            <p class="font-semibold text-stone-800">Selecciona un rol</p>
            <p class="text-sm text-stone-500">Haz clic en un rol de la lista para ver y editar sus accesos.</p>
          </div>
        }
      </section>
    </div>

    @if (showForm()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="resetForm()"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar rol' : 'Nuevo rol'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar rol' : 'Nuevo rol' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.name || 'Rol' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="resetForm()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="ro-name">Nombre *</label>
              <input id="ro-name" class="input" placeholder="ej. Cajero de tienda" formControlName="name" />
            </div>
            <div>
              <label class="label" for="ro-code">Código {{ superAdmin() ? '*' : '(opcional)' }}</label>
              <input id="ro-code" class="input font-mono uppercase" placeholder="ej. CAJERO" formControlName="code" [readonly]="!superAdmin() && !!editingId()" />
              @if (form.controls.code.touched && form.controls.code.invalid) { <p class="mt-1 text-xs text-red-600">Solo letras, números y guion bajo.</p> }
              @else if (!superAdmin()) { <p class="mt-1 text-xs text-stone-500">{{ editingId() ? 'El código no cambia.' : 'Si lo dejas vacío se arma con el nombre.' }}</p> }
            </div>
            <div>
              <label class="label" for="ro-desc">Descripción</label>
              <input id="ro-desc" class="input" formControlName="description" />
            </div>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activo</label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="resetForm()">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              {{ editingId() ? 'Guardar' : 'Agregar' }}
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as r) {
      <app-confirm-dialog title="Eliminar rol" [busy]="busyId() === r.id" (cancel)="toDelete.set(null)" (confirm)="remove(r)">
        Se eliminará el rol <b>{{ r.code }}</b> ({{ r.name }}).
        @if (r.userCount) {
          <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
            <app-admin-icon name="warning" cls="h-4 w-4" /> Tiene {{ r.userCount }} usuario(s) asignados.
          </p>
        }
      </app-confirm-dialog>
    }

    @if (pendingSelect(); as r) {
      <app-confirm-dialog title="Descartar cambios" confirmText="Descartar" icon="warning" [danger]="false" (cancel)="pendingSelect.set(null)" (confirm)="discardAndSelect(r)">
        Hay cambios sin guardar en los accesos de <b>{{ selected()?.code }}</b>. ¿Descartarlos y abrir <b>{{ r.code }}</b>?
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class RolesPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  protected readonly toast = new Toaster();

  readonly roles = signal<AppRole[]>([]);
  readonly groups = signal<MenuGroup[]>([]);
  readonly options = signal<MenuOption[]>([]);
  readonly selected = signal<AppRole | null>(null);
  readonly checked = signal(new Set<number>());
  private original = new Set<number>();
  readonly dirty = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly showForm = signal(false);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly savingAccess = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly toDelete = signal<AppRole | null>(null);
  readonly pendingSelect = signal<AppRole | null>(null);

  readonly active = signal('');
  readonly usage = signal('');

  readonly list = new ClientList<AppRole, RoleSort>({
    items: this.roles,
    text: (r) => [r.code, r.name, r.description],
    filter: (r) => {
      const a = this.active(), u = this.usage();
      return (!a || String(r.active) === a)
        && (!u || (u === 'users' ? r.userCount > 0 : u === 'nousers' ? !r.userCount : !r.moduleCount));
    },
    sorters: { code: (r) => r.code, name: (r) => r.name, modules: (r) => r.moduleCount, users: (r) => r.userCount },
    sort: 'code',
  });

  readonly tree = computed<GroupWithOptions[]>(() =>
    this.groups().map((group) => ({
      group,
      options: this.options().filter((o) => o.groupId === group.id),
    })),
  );
  readonly totalOptions = computed(() => this.options().length);

  readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activos' : 'Inactivos' });
    const u = this.usage();
    if (u) out.push({ key: 'usage', label: u === 'users' ? 'Con usuarios' : u === 'nousers' ? 'Sin usuarios' : 'Sin accesos' });
    return out;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const all = this.roles();
    const a = this.active(), u = this.usage();
    const actives = all.filter((r) => r.active).length;
    return [
      { key: 'total', label: 'Roles', icon: 'shield', value: all.length, sub: `${this.totalOptions()} opciones de menú`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'active', label: 'Activos', icon: 'check-circle', value: actives, color: 'text-emerald-700', sub: `${all.length - actives} inactivo(s)`,
        tip: 'Filtrar solo activos', on: a === 'true', apply: () => this.setFilter(this.active, a === 'true' ? '' : 'true') },
      { key: 'users', label: 'Usuarios asignados', icon: 'users', value: all.reduce((s, r) => s + r.userCount, 0), sub: `${all.filter((r) => !r.userCount).length} rol(es) sin usuarios`,
        tip: 'Filtrar roles sin usuarios', on: u === 'nousers', apply: () => this.setFilter(this.usage, u === 'nousers' ? '' : 'nousers') },
      { key: 'noaccess', label: 'Sin accesos', icon: 'warning', value: all.filter((r) => !r.moduleCount).length, color: 'text-amber-700', sub: 'No ven ninguna opción',
        tip: 'Filtrar roles sin accesos', on: u === 'noaccess', apply: () => this.setFilter(this.usage, u === 'noaccess' ? '' : 'noaccess') },
    ];
  });

  readonly superAdmin = computed(() => this.auth.isSuperAdmin());
  /** Opciones que alcanzan con nivel VENDEDOR (las demás son de administrador). */
  readonly basic = signal(new Set<number>());
  /** Nivel que tendrá el rol con los accesos marcados ahora. */
  readonly previewLevel = computed(() => ([...this.checked()].every((id) => this.basic().has(id)) ? 'VENDEDOR' : 'ADMIN'));

  readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', [Validators.pattern(/^[A-Za-z0-9_]*$/)]],
    name: ['', Validators.required],
    description: [''],
    active: [true],
  });

  canEdit(r: AppRole) {
    return this.superAdmin() || !r.system;
  }

  levelLabel(l: string) {
    return l === 'VENDEDOR' ? 'Vendedor' : l === 'SUPERADMIN' ? 'Plataforma' : 'Administrador';
  }

  ngOnInit() {
    this.loadMenu();
    this.loadRoles();
  }

  reload() {
    this.loadMenu();
    this.loadRoles();
  }

  private loadMenu() {
    this.api.roleAssignableModules().subscribe({
      next: (m) => {
        this.groups.set(m.groups);
        this.options.set(m.options);
        this.basic.set(new Set(m.basicIds));
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  loadRoles() {
    this.loading.set(true);
    this.api.roles().subscribe({
      next: (r) => {
        this.roles.set(r);
        this.loading.set(false);
        this.loaded.set(true);
        const sel = this.selected();
        if (sel) this.selected.set(r.find((x) => x.id === sel.id) ?? null);
      },
      error: (e) => {
        this.loading.set(false);
        this.loaded.set(true);
        this.error.set(errorMessage(e));
      },
    });
  }

  // ---- filtros
  setFilter(sig: WritableSignal<string>, v: string) {
    sig.set(v ?? '');
    this.list.reset();
  }

  clear(key: FilterKey) {
    if (key === 'q') this.list.setSearch('');
    else this.setFilter(key === 'active' ? this.active : this.usage, '');
  }

  clearAll() {
    this.list.setSearch('');
    this.active.set('');
    this.usage.set('');
  }

  onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.pendingSelect()) this.pendingSelect.set(null);
    else if (this.showForm()) this.resetForm();
  }

  // ---- accesos
  select(r: AppRole) {
    if (this.selected()?.id === r.id) return;
    if (this.dirty()) {
      this.pendingSelect.set(r);
      return;
    }
    this.open(r);
  }

  discardAndSelect(r: AppRole) {
    this.pendingSelect.set(null);
    this.open(r);
  }

  private open(r: AppRole) {
    this.selected.set(r);
    this.api.roleModules(r.id).subscribe({
      next: (ids) => this.setChecked(new Set(ids), true),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  toggle(id: number) {
    const next = new Set(this.checked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.setChecked(next);
  }

  groupState(g: GroupWithOptions): 'all' | 'some' | 'none' {
    const n = g.options.filter((o) => this.checked().has(o.id)).length;
    return n === 0 ? 'none' : n === g.options.length ? 'all' : 'some';
  }

  toggleGroup(g: GroupWithOptions) {
    const next = new Set(this.checked());
    const on = this.groupState(g) !== 'all';
    g.options.forEach((o) => (on ? next.add(o.id) : next.delete(o.id)));
    this.setChecked(next);
  }

  setAll(on: boolean) {
    this.setChecked(on ? new Set(this.options().map((o) => o.id)) : new Set());
  }

  saveAccess() {
    const role = this.selected();
    if (!role) return;
    this.error.set(null);
    this.savingAccess.set(true);
    this.api.saveRoleModules(role.id, [...this.checked()]).subscribe({
      next: (ids) => {
        this.savingAccess.set(false);
        this.setChecked(new Set(ids), true);
        this.toast.ok(`Accesos de ${role.name} guardados`);
        this.loadRoles();
        this.auth.loadMenu(true).subscribe();
      },
      error: (e) => {
        this.savingAccess.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  private setChecked(next: Set<number>, asOriginal = false) {
    if (asOriginal) this.original = new Set(next);
    this.checked.set(next);
    this.dirty.set(next.size !== this.original.size || [...next].some((id) => !this.original.has(id)));
  }

  // ---- CRUD de roles
  create() {
    this.editingId.set(null);
    this.form.reset({ code: '', name: '', description: '', active: true });
    this.formError.set(null);
    this.showForm.set(true);
    setTimeout(() => document.getElementById('ro-name')?.focus(), 250);
  }

  edit(r: AppRole) {
    this.editingId.set(r.id);
    this.form.setValue({ code: r.code, name: r.name, description: r.description ?? '', active: r.active });
    this.formError.set(null);
    this.showForm.set(true);
  }

  resetForm() {
    this.editingId.set(null);
    this.showForm.set(false);
    this.form.reset({ code: '', name: '', description: '', active: true });
  }

  save() {
    if (this.form.invalid) return;
    this.formError.set(null);
    this.saving.set(true);
    const isNew = !this.editingId();
    const v = this.form.getRawValue();
    this.api.saveRole(v, this.editingId() ?? undefined).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.resetForm();
        if (isNew) this.select(saved);
        this.toast.ok(isNew ? `Rol «${v.name}» creado: ahora elige sus accesos` : `Rol «${v.name}» actualizado`);
        this.loadRoles();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  toggleActive(r: AppRole) {
    this.busyId.set(r.id);
    this.api.saveRole({ code: r.code, name: r.name, description: r.description, active: !r.active }, r.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.ok(`Rol «${r.name}» ${r.active ? 'desactivado' : 'activado'}`);
        this.loadRoles();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  remove(r: AppRole) {
    this.busyId.set(r.id);
    this.api.deleteRole(r.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        if (this.selected()?.id === r.id) {
          this.selected.set(null);
          this.setChecked(new Set(), true);
        }
        this.toast.ok(`Rol «${r.name}» eliminado`);
        this.loadRoles();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  exportCsv() {
    const rows = this.list.filtered().map((r) => [r.code, r.name, r.description, r.moduleCount, r.userCount, r.active ? 'Activo' : 'Inactivo']);
    downloadCsv(`roles_${new Date().toISOString().slice(0, 10)}.csv`, ['Código', 'Nombre', 'Descripción', 'Accesos', 'Usuarios', 'Estado'], rows);
    this.toast.ok(`${rows.length} rol(es) exportados`);
  }
}
