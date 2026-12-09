import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal, WritableSignal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { AppRole, AppUser } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type UserSort = 'fullName' | 'email' | 'branch' | 'createdAt';
type FilterKey = 'q' | 'active' | 'role' | 'branch';

/** Usuarios: lista con indicadores, filtros, orden, exportación y formulario lateral. */
@Component({
  selector: 'app-users-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, DatePipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Usuarios</h1>
        <p class="mt-1 text-sm text-stone-500">Personas que entran al sistema, con sus roles y la sucursal donde trabajan.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los usuarios filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
        <button class="btn-primary" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo usuario</button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre o correo" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="active()" (ngModelChange)="setFilter(active, $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="role()" (ngModelChange)="setFilter(role, $event)" aria-label="Rol">
          <option value="">Todos los roles</option>
          @for (r of roles(); track r.id) { <option [value]="'' + r.id">{{ r.name }}</option> }
        </select>
        @if (branch.multi()) {
          <select class="input w-auto" [ngModel]="branchF()" (ngModelChange)="setFilter(branchF, $event)" aria-label="Sucursal">
            <option value="">Todas las sucursales</option>
            <option value="main">Principal</option>
            @for (b of branch.active(); track b.id) { <option [value]="'' + b.id">{{ b.name }}</option> }
          </select>
        }
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="us-sort">Ordenar</label>
          <select id="us-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="fullName:asc">Nombre (A–Z)</option>
            <option value="fullName:desc">Nombre (Z–A)</option>
            <option value="email:asc">Correo</option>
            <option value="createdAt:desc">Creados recientemente</option>
            <option value="createdAt:asc">Más antiguos</option>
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
              <th><button class="th-sort" (click)="list.toggleSort('fullName')">Nombre <app-admin-icon [name]="list.sortIcon('fullName')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('email')">Correo <app-admin-icon [name]="list.sortIcon('email')" cls="h-3.5 w-3.5" /></button></th>
              @if (branch.multi()) { <th><button class="th-sort" (click)="list.toggleSort('branch')">Sucursal <app-admin-icon [name]="list.sortIcon('branch')" cls="h-3.5 w-3.5" /></button></th> }
              <th>Roles</th>
              <th>Estado</th>
              <th><button class="th-sort" (click)="list.toggleSort('createdAt', 'desc')">Creado <app-admin-icon [name]="list.sortIcon('createdAt')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (u of list.rows(); track u.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!u.active">
                  <td>
                    <button class="text-left font-semibold text-stone-900 hover:underline" (click)="edit(u)" appTooltip="Ver y editar">{{ u.fullName }}</button>
                    @if (isMe(u)) { <span class="ml-1 text-xs text-stone-500">(tú)</span> }
                  </td>
                  <td class="text-sm text-stone-600">
                    <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + u.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /> {{ u.email }}</a>
                  </td>
                  @if (branch.multi()) {
                    <td class="text-sm"><span class="inline-flex items-center gap-1"><app-admin-icon name="pin" cls="h-3.5 w-3.5 text-stone-400" /> {{ u.branchName ?? 'Principal' }}</span></td>
                  }
                  <td>
                    <span class="flex flex-wrap gap-1">
                      @for (r of u.roles; track r.id) { <span class="tag tag-blue" [appTooltip]="r.code">{{ r.name }}</span> }
                      @empty { <span class="text-stone-400">—</span> }
                    </span>
                  </td>
                  <td>
                    <span class="tag" [class.tag-green]="u.active" [class.tag-stone]="!u.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="u.active" [class.bg-stone-400]="!u.active"></span>
                      {{ u.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td class="whitespace-nowrap text-xs text-stone-500">{{ u.createdAt | date: 'dd/MM/yyyy' }}</td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <button class="icon-btn" (click)="edit(u)" appTooltip="Editar usuario"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                      @if (!isMe(u)) {
                        <button class="icon-btn" [class.text-emerald-700]="!u.active" (click)="toggleActive(u)" [disabled]="busyId() === u.id"
                                [appTooltip]="u.active ? 'Desactivar (no podrá entrar)' : 'Activar usuario'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                        <button class="icon-btn icon-btn-danger" (click)="toDelete.set(u)" appTooltip="Eliminar usuario"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="7">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="user" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún usuario coincide con los filtros' : 'Aún no hay usuarios' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Crea uno para que alguien más pueda entrar al sistema.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="create()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo usuario</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="usuario(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    @if (showForm()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="cancel()"></div>
        <form class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar usuario' : 'Nuevo usuario'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar usuario' : 'Nuevo usuario' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.fullName || 'Usuario' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="cancel()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div>
              <label class="label" for="fullName">Nombre completo *</label>
              <input id="fullName" class="input" formControlName="fullName" />
            </div>
            <div>
              <label class="label" for="email">Correo (usuario de acceso) *</label>
              <input id="email" class="input" type="email" formControlName="email" />
              @if (form.controls.email.touched && form.controls.email.invalid) { <p class="mt-1 text-xs text-red-600">Correo no válido.</p> }
            </div>
            <div>
              <label class="label" for="password">Contraseña {{ editingId() ? '(vacío = no cambiar)' : '*' }}</label>
              <input id="password" class="input" type="password" formControlName="password" autocomplete="new-password" />
              @if (form.controls.password.touched && form.controls.password.invalid) { <p class="mt-1 text-xs text-red-600">Mínimo 6 caracteres.</p> }
            </div>
            @if (branch.multi()) {
              <div>
                <label class="label" for="branchId">Trabaja en</label>
                <select id="branchId" class="input" formControlName="branchId">
                  <option [ngValue]="null">La sucursal principal</option>
                  @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
                </select>
                <p class="mt-1 text-xs text-stone-500">Un vendedor solo ve y vende en su sucursal. La administración puede cambiar de sucursal.</p>
              </div>
            }
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Usuario activo</label>
            <div>
              <span class="label">Roles *</span>
              <div class="flex flex-col gap-2">
                @for (r of roles(); track r.id) {
                  <label class="flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-sm transition"
                         [class.border-stone-900]="selectedRoles().has(r.id)" [class.bg-stone-50]="selectedRoles().has(r.id)"
                         [class.border-stone-200]="!selectedRoles().has(r.id)" [class.opacity-60]="!r.active">
                    <input type="checkbox" [checked]="selectedRoles().has(r.id)" (change)="toggleRole(r.id)" />
                    <span><b>{{ r.name }}</b> <span class="font-mono text-[11px] text-stone-400">{{ r.code }}</span>{{ r.active ? '' : ' (inactivo)' }}
                      <span class="block text-[11px] text-stone-500">{{ r.system ? 'Rol del sistema' : 'Rol de tu empresa' }} · nivel {{ r.accessLevel === 'VENDEDOR' ? 'vendedor' : 'administrador' }} · {{ r.moduleCount }} acceso(s)</span></span>
                  </label>
                }
              </div>
              @if (selectedRoles().size === 0) { <p class="mt-1 text-xs text-stone-500">Elige al menos un rol.</p> }
            </div>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="cancel()">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || selectedRoles().size === 0 || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              {{ editingId() ? 'Guardar cambios' : 'Crear usuario' }}
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as u) {
      <app-confirm-dialog title="Eliminar usuario" [busy]="busyId() === u.id" (cancel)="toDelete.set(null)" (confirm)="remove(u)">
        Se eliminará al usuario <b>{{ u.fullName }}</b> ({{ u.email }}). Ya no podrá entrar al sistema.
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class UsersPage implements OnInit {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();

  readonly items = signal<AppUser[]>([]);
  readonly roles = signal<AppRole[]>([]);
  readonly selectedRoles = signal(new Set<number>());
  readonly showForm = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly saving = signal(false);
  readonly busyId = signal<number | null>(null);
  readonly toDelete = signal<AppUser | null>(null);

  // Filtros
  readonly active = signal('');
  readonly role = signal('');
  readonly branchF = signal('');

  readonly list = new ClientList<AppUser, UserSort>({
    items: this.items,
    text: (u) => [u.fullName, u.email, u.branchName, ...u.roles.map((r) => r.code)],
    filter: (u) => {
      const a = this.active(), r = this.role(), b = this.branchF();
      return (!a || String(u.active) === a)
        && (!r || u.roles.some((x) => String(x.id) === r))
        && (!b || (b === 'main' ? u.branchId == null : String(u.branchId) === b));
    },
    sorters: { fullName: (u) => u.fullName, email: (u) => u.email, branch: (u) => u.branchName ?? '', createdAt: (u) => u.createdAt },
    sort: 'fullName',
  });

  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: [''],
    active: [true],
    branchId: [null as number | null],
  });

  readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const q = this.list.search().trim();
    if (q) out.push({ key: 'q', label: `«${q}»` });
    if (this.active()) out.push({ key: 'active', label: this.active() === 'true' ? 'Activos' : 'Inactivos' });
    if (this.role()) out.push({ key: 'role', label: `Rol ${this.roles().find((r) => String(r.id) === this.role())?.code ?? ''}` });
    if (this.branchF()) {
      out.push({ key: 'branch', label: this.branchF() === 'main' ? 'Sucursal principal' : this.branch.active().find((b) => String(b.id) === this.branchF())?.name ?? 'Sucursal' });
    }
    return out;
  });

  readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const a = this.active();
    const admin = this.roles().find((r) => r.code === 'ADMIN');
    const actives = all.filter((u) => u.active).length;
    const noRole = all.filter((u) => !u.roles.length).length;
    return [
      { key: 'total', label: 'Usuarios', icon: 'users', value: all.length, sub: `${this.roles().length} rol(es) definidos`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'active', label: 'Activos', icon: 'check-circle', value: actives, color: 'text-emerald-700', sub: 'Pueden entrar al sistema',
        tip: 'Filtrar solo activos', on: a === 'true', apply: () => this.setFilter(this.active, a === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivos', icon: 'power', value: all.length - actives, color: 'text-stone-500', sub: 'Sin acceso',
        tip: 'Filtrar solo inactivos', on: a === 'false', apply: () => this.setFilter(this.active, a === 'false' ? '' : 'false') },
      admin
        ? { key: 'admin', label: 'Administradores', icon: 'shield', value: all.filter((u) => u.roles.some((r) => r.id === admin.id)).length, color: 'text-violet-700',
            sub: `${noRole} sin rol`, tip: 'Filtrar administradores', on: this.role() === String(admin.id),
            apply: () => this.setFilter(this.role, this.role() === String(admin.id) ? '' : String(admin.id)) }
        : { key: 'norole', label: 'Sin rol', icon: 'shield', value: noRole, color: 'text-amber-700', sub: 'No ven ningún menú' },
    ];
  });

  ngOnInit() {
    this.load();
    this.api.roles().subscribe((r) => this.roles.set(r));
  }

  load() {
    this.loading.set(true);
    this.api.users('').subscribe({
      next: (u) => {
        this.items.set(u);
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

  isMe(u: AppUser) {
    return u.email === this.auth.user()?.email;
  }

  setFilter(sig: WritableSignal<string>, v: string) {
    sig.set(v ?? '');
    this.list.reset();
  }

  clear(key: FilterKey) {
    if (key === 'q') this.list.setSearch('');
    else this.setFilter(key === 'active' ? this.active : key === 'role' ? this.role : this.branchF, '');
  }

  clearAll() {
    this.list.setSearch('');
    this.active.set('');
    this.role.set('');
    this.branchF.set('');
  }

  onEscape() {
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.showForm()) this.cancel();
  }

  create() {
    this.editingId.set(null);
    this.form.reset({ fullName: '', email: '', password: '', active: true, branchId: null });
    this.form.controls.password.setValidators([Validators.required, Validators.minLength(6)]);
    this.form.controls.password.updateValueAndValidity();
    this.selectedRoles.set(new Set());
    this.formError.set(null);
    this.showForm.set(true);
    setTimeout(() => document.getElementById('fullName')?.focus(), 250);
  }

  edit(u: AppUser) {
    this.editingId.set(u.id);
    this.form.reset({ fullName: u.fullName, email: u.email, password: '', active: u.active, branchId: u.branchId ?? null });
    this.form.controls.password.setValidators([Validators.minLength(6)]);
    this.form.controls.password.updateValueAndValidity();
    this.selectedRoles.set(new Set(u.roles.map((r) => r.id)));
    this.formError.set(null);
    this.showForm.set(true);
  }

  cancel() {
    this.showForm.set(false);
    this.formError.set(null);
  }

  toggleRole(id: number) {
    const next = new Set(this.selectedRoles());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedRoles.set(next);
  }

  save() {
    if (this.form.invalid || !this.selectedRoles().size) return;
    const v = this.form.getRawValue();
    const isNew = !this.editingId();
    this.formError.set(null);
    this.saving.set(true);
    this.api.saveUser({ ...v, password: v.password || undefined, roleIds: [...this.selectedRoles()] }, this.editingId() ?? undefined).subscribe({
      next: (u) => {
        this.saving.set(false);
        this.showForm.set(false);
        this.toast.ok(isNew ? `Usuario «${u?.fullName ?? v.fullName}» creado` : `Cambios de «${u?.fullName ?? v.fullName}» guardados`);
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  toggleActive(u: AppUser) {
    this.busyId.set(u.id);
    this.api.saveUser({ email: u.email, fullName: u.fullName, active: !u.active, roleIds: u.roles.map((r) => r.id), branchId: u.branchId ?? null }, u.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toast.ok(`«${u.fullName}» ${u.active ? 'desactivado' : 'activado'}`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  remove(u: AppUser) {
    this.busyId.set(u.id);
    this.api.deleteUser(u.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Usuario «${u.fullName}» eliminado`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  exportCsv() {
    const rows = this.list.filtered().map((u) => [
      u.fullName, u.email, u.branchName ?? 'Principal', u.roles.map((r) => r.code).join(', '), u.active ? 'Activo' : 'Inactivo', u.createdAt?.slice(0, 10),
    ]);
    downloadCsv(`usuarios_${new Date().toISOString().slice(0, 10)}.csv`, ['Nombre', 'Correo', 'Sucursal', 'Roles', 'Estado', 'Creado'], rows);
    this.toast.ok(`${rows.length} usuario(s) exportados`);
  }
}
