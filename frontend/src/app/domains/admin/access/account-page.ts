import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';

/** Mi cuenta: datos del usuario y cambio de contraseña (accesible para cualquier rol). */
@Component({
  selector: 'app-account-page',
  imports: [ReactiveFormsModule],
  template: `
    <h1 class="mb-6 text-2xl font-bold">Mi cuenta</h1>

    <div class="grid max-w-3xl gap-6 md:grid-cols-2">
      <div class="card p-4 text-sm">
        <p class="label">Nombre</p>
        <p class="mb-3 font-semibold">{{ auth.user()?.fullName }}</p>
        <p class="label">Correo</p>
        <p class="mb-3">{{ auth.user()?.email }}</p>
        <p class="label">Roles</p>
        <p>{{ auth.user()?.roles?.join(', ') }}</p>
      </div>

      <form class="card grid gap-3 p-4" [formGroup]="form" (ngSubmit)="save()">
        <p class="text-sm font-semibold">Cambiar contraseña</p>
        <input class="input" type="password" placeholder="Contraseña actual" formControlName="currentPassword"
               autocomplete="current-password" />
        <input class="input" type="password" placeholder="Nueva contraseña (mín. 6)" formControlName="newPassword"
               autocomplete="new-password" />
        <input class="input" type="password" placeholder="Repite la nueva contraseña" formControlName="repeat"
               autocomplete="new-password" />
        @if (message(); as m) {
          <p class="rounded-lg p-2 text-sm" [class]="m.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'">
            {{ m.text }}
          </p>
        }
        <button class="btn-primary" [disabled]="form.invalid">Actualizar contraseña</button>
      </form>
    </div>
  `,
})
export class AccountPage {
  private api = inject(ApiService);
  protected auth = inject(AuthService);

  readonly message = signal<{ ok: boolean; text: string } | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(6)]],
    repeat: ['', Validators.required],
  });

  save() {
    const { currentPassword, newPassword, repeat } = this.form.getRawValue();
    if (newPassword !== repeat) {
      this.message.set({ ok: false, text: 'Las contraseñas nuevas no coinciden' });
      return;
    }
    this.api.changePassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.message.set({ ok: true, text: 'Contraseña actualizada' });
        this.form.reset();
      },
      error: (e) => this.message.set({ ok: false, text: errorMessage(e) }),
    });
  }
}
