import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { MenuGroup } from '../../../core/models';

/** Grupos del menú lateral (parent_modules). */
@Component({
  selector: 'app-menu-groups-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Grupos del menú</h1>

    <form class="card mb-6 grid gap-3 p-4 md:grid-cols-[5rem_1fr_2fr_6rem_auto_auto_auto]" [formGroup]="form" (ngSubmit)="save()">
      <input class="input text-center" placeholder="Ícono" formControlName="icon" />
      <input class="input" placeholder="Título" formControlName="title" />
      <input class="input" placeholder="Subtítulo" formControlName="subtitle" />
      <input class="input" type="number" placeholder="Orden" formControlName="sortOrder" />
      <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activo</label>
      <button class="btn-primary" [disabled]="form.invalid">{{ editingId() ? 'Guardar' : 'Agregar' }}</button>
      @if (editingId()) {
        <button type="button" class="btn-ghost" (click)="reset()">Cancelar</button>
      }
    </form>
    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Orden</th><th>Grupo</th><th>Subtítulo</th><th>Opciones</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          @for (g of items(); track g.id) {
            <tr>
              <td>{{ g.sortOrder }}</td>
              <td class="font-medium">{{ g.icon }} {{ g.title }}</td>
              <td class="text-slate-500">{{ g.subtitle }}</td>
              <td>{{ g.optionCount }}</td>
              <td>{{ g.active ? 'Activo' : 'Inactivo' }}</td>
              <td class="whitespace-nowrap text-right">
                <button class="btn-ghost" (click)="edit(g)">Editar</button>
                <button class="btn-ghost text-red-600" (click)="remove(g)">Eliminar</button>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class MenuGroupsPage implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly items = signal<MenuGroup[]>([]);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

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
    this.api.menuGroups().subscribe((g) => this.items.set(g));
  }

  edit(g: MenuGroup) {
    this.editingId.set(g.id);
    this.form.setValue({
      icon: g.icon ?? '',
      title: g.title,
      subtitle: g.subtitle ?? '',
      sortOrder: g.sortOrder,
      active: g.active,
    });
  }

  reset() {
    this.editingId.set(null);
    this.form.reset({ icon: '', title: '', subtitle: '', sortOrder: this.items().length + 1, active: true });
  }

  save() {
    this.error.set(null);
    this.api.saveMenuGroup(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: () => this.afterChange(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(g: MenuGroup) {
    if (!confirm(`¿Eliminar el grupo ${g.title}?`)) return;
    this.api.deleteMenuGroup(g.id).subscribe({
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
