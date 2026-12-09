import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Customer } from '../../../core/models';

@Component({
  selector: 'app-customers-page',
  imports: [ReactiveFormsModule, FormsModule],
  template: `
    <div class="mb-6 flex items-center justify-between">
      <h1 class="text-2xl font-bold">Clientes</h1>
      @if (!showForm()) {
        <button class="btn-primary" (click)="openNew()">+ Nuevo cliente</button>
      }
    </div>

    @if (showForm()) {
      <form class="card mb-6 grid gap-3 p-4 sm:grid-cols-3" [formGroup]="form" (ngSubmit)="save()">
        <div class="sm:col-span-2"><label class="label">Nombre / Razón social</label><input class="input" formControlName="fullName" /></div>
        <div><label class="label">DNI / RUC</label><input class="input" formControlName="documentNumber" /></div>
        <div><label class="label">Teléfono</label><input class="input" formControlName="phone" /></div>
        <div><label class="label">Correo</label><input class="input" formControlName="email" /></div>
        <div><label class="label">Dirección</label><input class="input" formControlName="address" /></div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activo</label>
        <div class="flex justify-end gap-2 sm:col-span-2">
          <button type="button" class="btn-ghost" (click)="close()">Cancelar</button>
          <button class="btn-primary" [disabled]="form.invalid">Guardar</button>
        </div>
      </form>
    }
    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <input class="input mb-4 max-w-sm" placeholder="Buscar por nombre o documento…" [(ngModel)]="q" (keyup.enter)="load()" />

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Nombre</th><th>Documento</th><th>Teléfono</th><th>Correo</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          @for (c of items(); track c.id) {
            <tr>
              <td class="font-medium">{{ c.fullName }}</td>
              <td>{{ c.documentNumber }}</td>
              <td>{{ c.phone }}</td>
              <td>{{ c.email }}</td>
              <td>{{ c.active ? 'Activo' : 'Inactivo' }}</td>
              <td class="text-right"><button class="btn-ghost" (click)="edit(c)">Editar</button></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="text-center text-slate-500">Sin clientes</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class CustomersPage implements OnInit {
  private api = inject(ApiService);

  readonly items = signal<Customer[]>([]);
  readonly showForm = signal(false);
  readonly error = signal<string | null>(null);
  private editingId: number | null = null;
  q = '';

  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', Validators.required],
    documentNumber: ['', [Validators.required, Validators.pattern(/^(\d{8}|\d{11})$/)]],
    phone: [''],
    email: ['', Validators.email],
    address: [''],
    active: [true],
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.customers({ q: this.q, size: 100 }).subscribe((p) => this.items.set(p.content));
  }

  openNew() {
    this.editingId = null;
    this.form.reset();
    this.showForm.set(true);
  }

  edit(c: Customer) {
    this.editingId = c.id;
    this.form.reset({
      fullName: c.fullName,
      documentNumber: c.documentNumber,
      phone: c.phone ?? '',
      email: c.email ?? '',
      address: c.address ?? '',
      active: c.active,
    });
    this.showForm.set(true);
  }

  close() {
    this.showForm.set(false);
    this.error.set(null);
  }

  save() {
    this.error.set(null);
    const v = this.form.getRawValue();
    this.api.saveCustomer({ ...v, email: v.email || undefined }, this.editingId ?? undefined).subscribe({
      next: () => {
        this.close();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
