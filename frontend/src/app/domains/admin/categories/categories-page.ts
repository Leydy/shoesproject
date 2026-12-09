import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Category } from '../../../core/models';

@Component({
  selector: 'app-categories-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Categorías</h1>

    <form class="card mb-6 grid gap-3 p-4 sm:grid-cols-[1fr_2fr_auto_auto]" [formGroup]="form" (ngSubmit)="save()">
      <input class="input" placeholder="Nombre" formControlName="name" />
      <input class="input" placeholder="Descripción" formControlName="description" />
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
        <thead><tr><th>Nombre</th><th>Descripción</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          @for (c of items(); track c.id) {
            <tr>
              <td class="font-medium">{{ c.name }}</td>
              <td>{{ c.description }}</td>
              <td>{{ c.active ? 'Activa' : 'Inactiva' }}</td>
              <td class="text-right whitespace-nowrap">
                <button class="btn-ghost" (click)="edit(c)">Editar</button>
                <button class="btn-ghost text-red-600" (click)="remove(c)">Eliminar</button>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class CategoriesPage implements OnInit {
  private api = inject(ApiService);

  readonly items = signal<Category[]>([]);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', Validators.required],
    description: [''],
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.categories().subscribe((c) => this.items.set(c));
  }

  edit(c: Category) {
    this.editingId.set(c.id);
    this.form.setValue({ name: c.name, description: c.description ?? '' });
  }

  reset() {
    this.editingId.set(null);
    this.form.reset();
  }

  save() {
    this.error.set(null);
    this.api.saveCategory(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: () => {
        this.reset();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(c: Category) {
    if (!confirm(`¿Eliminar la categoría ${c.name}?`)) return;
    this.api.deleteCategory(c.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
