import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { MenuGroup, MenuOption } from '../../../core/models';

/** Opciones del menú (modules): cada una apunta a una ruta del panel. */
@Component({
  selector: 'app-menu-options-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1 class="mb-1 text-2xl font-bold">Opciones del menú</h1>
    <p class="mb-6 text-sm text-slate-500">
      Cada opción es una pantalla del panel. Asígnalas a los roles en <b>Roles y accesos</b>.
    </p>

    <form class="card mb-6 grid gap-3 p-4 md:grid-cols-[1fr_5rem_1fr_1fr_5rem]" [formGroup]="form" (ngSubmit)="save()">
      <select class="input" formControlName="groupId">
        <option [ngValue]="0" disabled>Grupo…</option>
        @for (g of groups(); track g.id) {
          <option [ngValue]="g.id">{{ g.icon }} {{ g.title }}</option>
        }
      </select>
      <input class="input text-center" placeholder="Ícono" formControlName="icon" />
      <input class="input" placeholder="Título" formControlName="title" />
      <input class="input font-mono" placeholder="/admin/ruta" formControlName="link" />
      <input class="input" type="number" placeholder="Orden" formControlName="sortOrder" />
      <div class="flex items-center gap-3 md:col-span-5">
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activa</label>
        <span class="flex-1"></span>
        @if (editingId()) {
          <button type="button" class="btn-ghost" (click)="reset()">Cancelar</button>
        }
        <button class="btn-primary" [disabled]="form.invalid">{{ editingId() ? 'Guardar' : 'Agregar' }}</button>
      </div>
    </form>
    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Grupo</th><th>Orden</th><th>Opción</th><th>Ruta</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          @for (o of items(); track o.id) {
            <tr>
              <td class="text-slate-500">{{ o.groupTitle }}</td>
              <td>{{ o.sortOrder }}</td>
              <td class="font-medium">{{ o.icon }} {{ o.title }}</td>
              <td><code class="text-xs">{{ o.link }}</code></td>
              <td>{{ o.active ? 'Activa' : 'Inactiva' }}</td>
              <td class="whitespace-nowrap text-right">
                <button class="btn-ghost" (click)="edit(o)">Editar</button>
                <button class="btn-ghost text-red-600" (click)="remove(o)">Eliminar</button>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class MenuOptionsPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly items = signal<MenuOption[]>([]);
  readonly groups = signal<MenuGroup[]>([]);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    groupId: [0, Validators.min(1)],
    icon: [''],
    title: ['', Validators.required],
    link: ['/admin/', [Validators.required, Validators.pattern(/^\/admin\/[a-z0-9/-]+$/)]],
    sortOrder: [1, Validators.required],
    active: [true],
  });

  ngOnInit() {
    this.api.menuGroups().subscribe((g) => this.groups.set(g));
    this.load();
  }

  load() {
    this.api.menuOptions().subscribe((o) => this.items.set(o));
  }

  edit(o: MenuOption) {
    this.editingId.set(o.id);
    this.form.setValue({
      groupId: o.groupId,
      icon: o.icon ?? '',
      title: o.title,
      link: o.link,
      sortOrder: o.sortOrder,
      active: o.active,
    });
  }

  reset() {
    this.editingId.set(null);
    this.form.reset({ groupId: 0, icon: '', title: '', link: '/admin/', sortOrder: 1, active: true });
  }

  save() {
    this.error.set(null);
    this.api.saveMenuOption(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: () => this.afterChange(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(o: MenuOption) {
    if (!confirm(`¿Eliminar la opción ${o.title}? Se quitará de todos los roles.`)) return;
    this.api.deleteMenuOption(o.id).subscribe({
      next: () => this.afterChange(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  private afterChange() {
    this.reset();
    this.load();
    this.auth.loadMenu(true).subscribe();
  }
}
