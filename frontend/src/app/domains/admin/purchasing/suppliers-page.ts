import { CurrencyPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Supplier } from '../../../core/models';

@Component({
  selector: 'app-suppliers-page',
  imports: [ReactiveFormsModule, FormsModule, CurrencyPipe, RouterLink],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-bold">Proveedores</h1>
      <div class="flex gap-2">
        <input class="input w-64" placeholder="Buscar por nombre o RUC" [(ngModel)]="q" (keyup.enter)="load()" />
        @if (!showForm()) { <button class="btn-primary" (click)="create()">+ Nuevo proveedor</button> }
      </div>
    </div>

    @if (showForm()) {
      <form class="card mb-6 grid gap-3 p-4 md:grid-cols-3" [formGroup]="form" (ngSubmit)="save()">
        <div><label class="label">RUC / DNI *</label><input class="input" formControlName="documentNumber" maxlength="11" /></div>
        <div class="md:col-span-2"><label class="label">Razón social *</label><input class="input" formControlName="name" /></div>
        <div><label class="label">Contacto</label><input class="input" formControlName="contactName" /></div>
        <div><label class="label">Teléfono</label><input class="input" formControlName="phone" /></div>
        <div><label class="label">Correo</label><input class="input" type="email" formControlName="email" /></div>
        <div class="md:col-span-2"><label class="label">Dirección</label><input class="input" formControlName="address" /></div>
        <div><label class="label">Días de crédito</label><input class="input" type="number" min="0" formControlName="creditDays" /></div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activo</label>
        @if (error()) { <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700 md:col-span-3">{{ error() }}</p> }
        <div class="flex gap-2 md:col-span-3">
          <button class="btn-primary" [disabled]="form.invalid">{{ editingId() ? 'Guardar' : 'Crear proveedor' }}</button>
          <button type="button" class="btn-ghost" (click)="showForm.set(false)">Cancelar</button>
        </div>
      </form>
    } @else if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>RUC / DNI</th><th>Proveedor</th><th>Contacto</th><th>Crédito</th><th class="text-right">Compras</th><th class="text-right">Saldo por pagar</th><th></th></tr></thead>
        <tbody>
          @for (s of items(); track s.id) {
            <tr [class.opacity-50]="!s.active">
              <td class="font-mono text-xs">{{ s.documentNumber }}</td>
              <td class="font-medium">{{ s.name }}@if (!s.active) { <span class="ml-1 text-xs text-slate-500">(inactivo)</span> }</td>
              <td class="text-xs">{{ s.contactName }}<br />{{ s.phone }} {{ s.email }}</td>
              <td>{{ s.creditDays ? s.creditDays + ' días' : 'Contado' }}</td>
              <td class="text-right">{{ s.purchases }}</td>
              <td class="text-right font-semibold" [class.text-red-600]="s.balanceDue > 0">{{ s.balanceDue | currency: 'PEN' : 'S/' }}</td>
              <td class="whitespace-nowrap text-right">
                <a class="btn-ghost" routerLink="/admin/purchases" [queryParams]="{ supplierId: s.id }">Compras</a>
                <button class="btn-ghost" (click)="edit(s)">Editar</button>
                <button class="btn-ghost text-red-600" (click)="remove(s)">Eliminar</button>
              </td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="py-8 text-center text-slate-400">Sin proveedores</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class SuppliersPage implements OnInit {
  private api = inject(ApiService);
  q = '';
  readonly items = signal<Supplier[]>([]);
  readonly showForm = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    documentNumber: ['', [Validators.required, Validators.pattern(/^(\d{8}|\d{11})$/)]],
    name: ['', Validators.required],
    contactName: [''],
    phone: [''],
    email: ['', Validators.email],
    address: [''],
    creditDays: [0, [Validators.required, Validators.min(0)]],
    active: [true],
  });

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.suppliers(this.q).subscribe((s) => this.items.set(s));
  }

  create() {
    this.editingId.set(null);
    this.form.reset({ documentNumber: '', name: '', contactName: '', phone: '', email: '', address: '', creditDays: 30, active: true });
    this.error.set(null);
    this.showForm.set(true);
  }

  edit(s: Supplier) {
    this.editingId.set(s.id);
    this.form.reset({
      documentNumber: s.documentNumber, name: s.name, contactName: s.contactName ?? '', phone: s.phone ?? '',
      email: s.email ?? '', address: s.address ?? '', creditDays: s.creditDays, active: s.active,
    });
    this.error.set(null);
    this.showForm.set(true);
  }

  save() {
    this.error.set(null);
    this.api.saveSupplier(this.form.getRawValue(), this.editingId() ?? undefined).subscribe({
      next: () => {
        this.showForm.set(false);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(s: Supplier) {
    if (!confirm(`¿Eliminar al proveedor ${s.name}?`)) return;
    this.api.deleteSupplier(s.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
