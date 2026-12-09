import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { AppRole, MenuGroup, MenuOption } from '../../../core/models';

interface GroupWithOptions {
  group: MenuGroup;
  options: MenuOption[];
}

/** Roles + asignación de accesos (opciones del menú) por rol. */
@Component({
  selector: 'app-roles-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Roles y accesos</h1>

    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <!-- Roles -->
      <section>
        <form class="card mb-4 grid gap-3 p-4" [formGroup]="form" (ngSubmit)="save()">
          <p class="text-sm font-semibold">{{ editingId() ? 'Editar rol' : 'Nuevo rol' }}</p>
          <div class="grid gap-3 sm:grid-cols-[1fr_2fr]">
            <input class="input uppercase" placeholder="Código (ej. ALMACEN)" formControlName="code" />
            <input class="input" placeholder="Nombre" formControlName="name" />
          </div>
          <input class="input" placeholder="Descripción" formControlName="description" />
          <div class="flex items-center gap-3">
            <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activo</label>
            <span class="flex-1"></span>
            @if (editingId()) {
              <button type="button" class="btn-ghost" (click)="resetForm()">Cancelar</button>
            }
            <button class="btn-primary" [disabled]="form.invalid">{{ editingId() ? 'Guardar' : 'Agregar' }}</button>
          </div>
        </form>

        <div class="card divide-y divide-slate-100">
          @for (r of roles(); track r.id) {
            <div class="flex cursor-pointer items-center gap-3 p-3 hover:bg-slate-50"
                 [class.bg-brand-50]="selected()?.id === r.id" (click)="select(r)">
              <div class="flex-1">
                <p class="text-sm font-semibold">
                  {{ r.code }}
                  @if (!r.active) { <span class="ml-1 rounded-full bg-slate-200 px-2 text-xs text-slate-600">inactivo</span> }
                </p>
                <p class="text-xs text-slate-500">{{ r.name }}{{ r.description ? ' — ' + r.description : '' }}</p>
                <p class="text-xs text-slate-400">{{ r.moduleCount }} accesos · {{ r.userCount }} usuarios</p>
              </div>
              <button class="btn-ghost" (click)="edit(r); $event.stopPropagation()">Editar</button>
              @if (r.code !== 'ADMIN') {
                <button class="btn-ghost text-red-600" (click)="remove(r); $event.stopPropagation()">Eliminar</button>
              }
            </div>
          }
        </div>
      </section>

      <!-- Accesos del rol seleccionado -->
      <section class="card p-4">
        @if (selected(); as role) {
          <div class="mb-4 flex flex-wrap items-center gap-3">
            <div class="flex-1">
              <p class="text-lg font-bold">Accesos de {{ role.code }}</p>
              <p class="text-xs text-slate-500">Marca las opciones del menú que verá este rol. {{ checked().size }} de {{ totalOptions() }} seleccionadas.</p>
            </div>
            <button class="btn-ghost" (click)="setAll(true)">Todo</button>
            <button class="btn-ghost" (click)="setAll(false)">Nada</button>
            <button class="btn-primary" [disabled]="!dirty()" (click)="saveAccess()">Guardar accesos</button>
          </div>
          @if (saved()) {
            <p class="mb-3 rounded-lg bg-green-50 p-2 text-sm text-green-700">Accesos guardados</p>
          }
          <div class="grid gap-4 md:grid-cols-2">
            @for (g of tree(); track g.group.id) {
              <div class="rounded-lg border border-slate-200 p-3" [class.opacity-60]="!g.group.active">
                <label class="mb-2 flex items-center gap-2 text-sm font-bold">
                  <input type="checkbox" [checked]="groupState(g) === 'all'"
                         [indeterminate]="groupState(g) === 'some'" (change)="toggleGroup(g)" />
                  {{ g.group.icon }} {{ g.group.title }}{{ g.group.active ? '' : ' (inactivo)' }}
                </label>
                @for (o of g.options; track o.id) {
                  <label class="flex items-center gap-2 py-1 pl-6 text-sm" [class.text-slate-400]="!o.active">
                    <input type="checkbox" [checked]="checked().has(o.id)" (change)="toggle(o.id)" />
                    {{ o.icon }} {{ o.title }}
                    <code class="ml-auto text-[11px] text-slate-400">{{ o.link }}</code>
                  </label>
                } @empty {
                  <p class="pl-6 text-xs text-slate-400">Sin opciones</p>
                }
              </div>
            }
          </div>
        } @else {
          <p class="py-10 text-center text-sm text-slate-400">Selecciona un rol para ver y editar sus accesos</p>
        }
      </section>
    </div>
  `,
})
export class RolesPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly roles = signal<AppRole[]>([]);
  readonly groups = signal<MenuGroup[]>([]);
  readonly options = signal<MenuOption[]>([]);
  readonly selected = signal<AppRole | null>(null);
  readonly checked = signal(new Set<number>());
  private original = new Set<number>();
  readonly dirty = signal(false);
  readonly saved = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  readonly tree = computed<GroupWithOptions[]>(() =>
    this.groups().map((group) => ({
      group,
      options: this.options().filter((o) => o.groupId === group.id),
    })),
  );
  readonly totalOptions = computed(() => this.options().length);

  readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^[A-Za-z0-9_]+$/)]],
    name: ['', Validators.required],
    description: [''],
    active: [true],
  });

  ngOnInit() {
    forkJoin({ g: this.api.menuGroups(), o: this.api.menuOptions() }).subscribe(({ g, o }) => {
      this.groups.set(g);
      this.options.set(o);
    });
    this.loadRoles();
  }

  loadRoles() {
    this.api.roles().subscribe((r) => {
      this.roles.set(r);
      const sel = this.selected();
      if (sel) this.selected.set(r.find((x) => x.id === sel.id) ?? null);
    });
  }

  // ---- accesos
  select(r: AppRole) {
    if (this.dirty() && !confirm('Hay cambios sin guardar en los accesos. ¿Descartarlos?')) return;
    this.selected.set(r);
    this.saved.set(false);
    this.api.roleModules(r.id).subscribe((ids) => this.setChecked(new Set(ids), true));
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
    this.api.saveRoleModules(role.id, [...this.checked()]).subscribe({
      next: (ids) => {
        this.setChecked(new Set(ids), true);
        this.saved.set(true);
        this.loadRoles();
        if (this.auth.hasRole(role.code)) this.auth.loadMenu(true).subscribe();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  private setChecked(next: Set<number>, asOriginal = false) {
    if (asOriginal) this.original = new Set(next);
    this.checked.set(next);
    this.saved.set(false);
    this.dirty.set(next.size !== this.original.size || [...next].some((id) => !this.original.has(id)));
  }

  // ---- CRUD de roles
  edit(r: AppRole) {
    this.editingId.set(r.id);
    this.form.setValue({ code: r.code, name: r.name, description: r.description ?? '', active: r.active });
  }

  resetForm() {
    this.editingId.set(null);
    this.form.reset({ code: '', name: '', description: '', active: true });
  }

  save() {
    this.error.set(null);
    this.api.saveRole(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: () => {
        this.resetForm();
        this.loadRoles();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(r: AppRole) {
    if (!confirm(`¿Eliminar el rol ${r.code}?`)) return;
    this.api.deleteRole(r.id).subscribe({
      next: () => {
        if (this.selected()?.id === r.id) this.selected.set(null);
        this.loadRoles();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
