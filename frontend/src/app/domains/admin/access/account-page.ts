import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { Toast, Toaster } from '../../../shared/list';
import { AdminIcon } from '../admin-icon';

/** Mi cuenta: datos del usuario y cambio de contraseña (accesible para cualquier rol). */
@Component({
  selector: 'app-account-page',
  imports: [ReactiveFormsModule, AdminIcon, Toast],
  template: `
    <div class="mb-6">
      <h1>Mi cuenta</h1>
      <p class="mt-1 text-sm text-stone-500">Tus datos de acceso y el cambio de contraseña.</p>
    </div>

    <div class="grid max-w-4xl gap-6 md:grid-cols-2">
      <section class="card p-5 text-sm" animate.enter="anim-rise-in">
        <h2 class="mb-4 flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="user" cls="h-4 w-4 text-stone-500" /> Tus datos</h2>
        <p class="label">Nombre</p>
        <p class="mb-3 font-semibold text-stone-900">{{ auth.user()?.fullName }}</p>
        <p class="label">Correo</p>
        <p class="mb-3 flex items-center gap-1.5 text-stone-700"><app-admin-icon name="mail" cls="h-3.5 w-3.5 text-stone-400" /> {{ auth.user()?.email }}</p>
        <p class="label">Roles</p>
        <p class="flex flex-wrap gap-1">
          @for (r of auth.user()?.roles ?? []; track r) { <span class="tag tag-blue">{{ r }}</span> }
        </p>
      </section>

      <form class="card space-y-3 p-5" [formGroup]="form" (ngSubmit)="save()" animate.enter="anim-rise-in" style="animation-delay: 50ms">
        <h2 class="mb-1 flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="shield" cls="h-4 w-4 text-stone-500" /> Cambiar contraseña</h2>
        <div>
          <label class="label" for="ac-cur">Contraseña actual</label>
          <input id="ac-cur" class="input" type="password" formControlName="currentPassword" autocomplete="current-password" />
        </div>
        <div>
          <label class="label" for="ac-new">Nueva contraseña (mín. 6)</label>
          <input id="ac-new" class="input" type="password" formControlName="newPassword" autocomplete="new-password" />
        </div>
        <div>
          <label class="label" for="ac-rep">Repite la nueva contraseña</label>
          <input id="ac-rep" class="input" type="password" formControlName="repeat" autocomplete="new-password" />
          @if (mismatch()) { <p class="mt-1 text-xs text-red-600">Las contraseñas nuevas no coinciden.</p> }
        </div>
        @if (error()) {
          <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}</p>
        }
        <button class="btn-primary" [disabled]="form.invalid || saving()">
          @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
          @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
          Actualizar contraseña
        </button>
      </form>
    </div>

    <app-toast [toast]="toast.current()" />
  `,
})
export class AccountPage {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  protected readonly toast = new Toaster();

  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(6)]],
    repeat: ['', Validators.required],
  });

  mismatch() {
    const { newPassword, repeat } = this.form.getRawValue();
    return !!repeat && newPassword !== repeat && this.form.controls.repeat.touched;
  }

  save() {
    const { currentPassword, newPassword, repeat } = this.form.getRawValue();
    this.error.set(null);
    if (newPassword !== repeat) {
      this.error.set('Las contraseñas nuevas no coinciden');
      return;
    }
    this.saving.set(true);
    this.api.changePassword(currentPassword, newPassword).subscribe({
      next: () => {
        this.saving.set(false);
        this.toast.ok('Contraseña actualizada');
        this.form.reset();
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
