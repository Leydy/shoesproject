import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { BranchService } from '../../../core/branch.service';
import { AppRole, AppUser } from '../../../core/models';

@Component({
  selector: 'app-users-page',
  imports: [ReactiveFormsModule, FormsModule, DatePipe],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-bold">Usuarios</h1>
      <div class="flex gap-2">
        <input class="input w-64" placeholder="Buscar por nombre o correo" [(ngModel)]="q" (keyup.enter)="load()" />
        @if (!showForm()) {
          <button class="btn-primary" (click)="create()">+ Nuevo usuario</button>
        }
      </div>
    </div>

    @if (showForm()) {
      <form class="card mb-6 grid gap-4 p-4 md:grid-cols-2" [formGroup]="form" (ngSubmit)="save()">
        <div>
          <label class="label" for="fullName">Nombre completo</label>
          <input id="fullName" class="input" formControlName="fullName" />
        </div>
        <div>
          <label class="label" for="email">Correo (usuario de acceso)</label>
          <input id="email" class="input" type="email" formControlName="email" />
        </div>
        <div>
          <label class="label" for="password">
            Contraseña {{ editingId() ? '(vacío = no cambiar)' : '' }}
          </label>
          <input id="password" class="input" type="password" formControlName="password" autocomplete="new-password" />
        </div>
        <label class="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" formControlName="active" /> Usuario activo
        </label>

        @if (branch.multi()) {
          <div>
            <label class="label" for="branchId">Trabaja en</label>
            <select id="branchId" class="input" formControlName="branchId">
              <option [ngValue]="null">La sucursal principal</option>
              @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">📍 {{ b.name }}</option> }
            </select>
            <p class="mt-1 text-xs text-slate-500">Un vendedor solo ve y vende en su sucursal. La administración puede cambiar de sucursal.</p>
          </div>
        }

        <div class="md:col-span-2">
          <span class="label">Roles</span>
          <div class="flex flex-wrap gap-2">
            @for (r of roles(); track r.id) {
              <label class="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                     [class.border-brand-500]="selectedRoles().has(r.id)"
                     [class.bg-brand-50]="selectedRoles().has(r.id)"
                     [class.opacity-60]="!r.active">
                <input type="checkbox" [checked]="selectedRoles().has(r.id)" (change)="toggleRole(r.id)" />
                <span><b>{{ r.code }}</b> · {{ r.name }}{{ r.active ? '' : ' (inactivo)' }}</span>
              </label>
            }
          </div>
        </div>

        @if (error()) {
          <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700 md:col-span-2">{{ error() }}</p>
        }
        <div class="flex gap-2 md:col-span-2">
          <button class="btn-primary" [disabled]="form.invalid || selectedRoles().size === 0">
            {{ editingId() ? 'Guardar cambios' : 'Crear usuario' }}
          </button>
          <button type="button" class="btn-ghost" (click)="cancel()">Cancelar</button>
        </div>
      </form>
    } @else if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead>
          <tr><th>Nombre</th><th>Correo</th>@if (branch.multi()) { <th>Sucursal</th> }<th>Roles</th><th>Estado</th><th>Creado</th><th></th></tr>
        </thead>
        <tbody>
          @for (u of items(); track u.id) {
            <tr>
              <td class="font-medium">{{ u.fullName }}</td>
              <td>{{ u.email }}</td>
              @if (branch.multi()) { <td class="text-sm">{{ u.branchName ?? 'Principal' }}</td> }
              <td>
                @for (r of u.roles; track r.id) {
                  <span class="mr-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold">{{ r.code }}</span>
                }
              </td>
              <td>
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold"
                      [class]="u.active ? 'bg-green-100 text-green-700' : 'bg-slate-200 text-slate-600'">
                  {{ u.active ? 'Activo' : 'Inactivo' }}
                </span>
              </td>
              <td class="text-xs text-slate-500">{{ u.createdAt | date: 'dd/MM/yyyy' }}</td>
              <td class="whitespace-nowrap text-right">
                <button class="btn-ghost" (click)="edit(u)">Editar</button>
                @if (u.email !== auth.user()?.email) {
                  <button class="btn-ghost text-red-600" (click)="remove(u)">Eliminar</button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="py-6 text-center text-slate-400">Sin usuarios</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class UsersPage implements OnInit {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  protected branch = inject(BranchService);

  q = '';
  readonly items = signal<AppUser[]>([]);
  readonly roles = signal<AppRole[]>([]);
  readonly selectedRoles = signal(new Set<number>());
  readonly showForm = signal(false);
  readonly editingId = signal<number | null>(null);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: [''],
    active: [true],
    branchId: [null as number | null],
  });

  ngOnInit() {
    this.load();
    this.api.roles().subscribe((r) => this.roles.set(r));
  }

  load() {
    this.api.users(this.q).subscribe((u) => this.items.set(u));
  }

  create() {
    this.editingId.set(null);
    this.form.reset({ fullName: '', email: '', password: '', active: true, branchId: null });
    this.form.controls.password.setValidators([Validators.required, Validators.minLength(6)]);
    this.form.controls.password.updateValueAndValidity();
    this.selectedRoles.set(new Set());
    this.error.set(null);
    this.showForm.set(true);
  }

  edit(u: AppUser) {
    this.editingId.set(u.id);
    this.form.reset({ fullName: u.fullName, email: u.email, password: '', active: u.active, branchId: u.branchId ?? null });
    this.form.controls.password.setValidators([Validators.minLength(6)]);
    this.form.controls.password.updateValueAndValidity();
    this.selectedRoles.set(new Set(u.roles.map((r) => r.id)));
    this.error.set(null);
    this.showForm.set(true);
  }

  cancel() {
    this.showForm.set(false);
    this.error.set(null);
  }

  toggleRole(id: number) {
    const next = new Set(this.selectedRoles());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedRoles.set(next);
  }

  save() {
    const v = this.form.getRawValue();
    this.error.set(null);
    this.api
      .saveUser(
        { ...v, password: v.password || undefined, roleIds: [...this.selectedRoles()] },
        this.editingId() ?? undefined,
      )
      .subscribe({
        next: () => {
          this.showForm.set(false);
          this.load();
        },
        error: (e) => this.error.set(errorMessage(e)),
      });
  }

  remove(u: AppUser) {
    if (!confirm(`¿Eliminar al usuario ${u.fullName}?`)) return;
    this.api.deleteUser(u.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
