import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../../core/api.service';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="grid min-h-screen bg-white lg:grid-cols-[60%_40%]">
      <!-- Lado izquierdo oscuro, como el ingreso de Financial -->
      <section class="relative hidden items-center overflow-hidden bg-[#050816] px-16 text-white lg:flex"
               style="background-image: radial-gradient(circle at 15% 0%, rgba(79,70,229,.35), transparent 40%), radial-gradient(rgba(255,255,255,.06) 1px, transparent 1px); background-size: auto, 26px 26px;">
        <div class="max-w-md">
          <div class="flex items-center gap-3">
            <span class="flex h-10 w-10 items-center justify-center rounded-lg bg-indigo-500 text-lg font-bold">S</span>
            <span class="text-sm font-semibold uppercase tracking-widest text-slate-300">ShoesProject</span>
          </div>
          <h1 class="mt-10 text-4xl font-bold leading-tight">
            Gestiona tu tienda<br />con <span class="bg-gradient-to-r from-indigo-400 to-sky-400 bg-clip-text text-transparent">orden total</span>
          </h1>
          <p class="mt-6 text-[15px] leading-relaxed text-slate-400">
            Ventas, boletas y facturas, inventario, compras a proveedores, caja y SUNAT en una sola plataforma.
          </p>
          <div class="mt-8 border-t border-white/10 pt-8">
            <ul class="space-y-3 text-sm text-slate-300">
              <li class="flex gap-3"><span class="text-sky-400">1</span><span>Entra con tu correo y contraseña.</span></li>
              <li class="flex gap-3"><span class="text-sky-400">2</span><span>Usa el menú de la izquierda: cada grupo se abre al tocarlo.</span></li>
              <li class="flex gap-3"><span class="text-sky-400">3</span><span>Para vender, toca el botón azul <b class="text-white">Nueva venta</b>.</span></li>
            </ul>
          </div>
        </div>
      </section>

      <!-- Formulario -->
      <section class="flex items-center justify-center p-8">
        <form class="w-full max-w-sm" [formGroup]="form" (ngSubmit)="submit()">
          <a routerLink="/" class="text-2xl font-extrabold text-slate-900">Shoes<span class="text-indigo-600">Project</span></a>
          <h2 class="mt-10 text-xl font-bold text-slate-900">Bienvenido de nuevo</h2>
          <p class="mb-8 mt-1 text-sm text-slate-500">Ingresa tus datos para acceder a tu cuenta.</p>

          <label class="mb-4 flex items-center gap-3 rounded-md border border-slate-300 px-4 py-3.5 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100">
            <svg class="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
            <input id="email" class="w-full bg-transparent text-sm outline-none placeholder:text-slate-500" type="email" formControlName="email"
                   autocomplete="username" placeholder="Correo*" />
          </label>

          <label class="mb-6 flex items-center gap-3 rounded-md border border-slate-300 px-4 py-3.5 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100">
            <svg class="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" /></svg>
            <input id="password" class="w-full bg-transparent text-sm outline-none placeholder:text-slate-500" [type]="showPass() ? 'text' : 'password'"
                   formControlName="password" autocomplete="current-password" placeholder="Contraseña*" />
            <button type="button" class="text-slate-400 hover:text-slate-700" (click)="showPass.set(!showPass())" [attr.aria-label]="showPass() ? 'Ocultar contraseña' : 'Ver contraseña'">
              <svg class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" /><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
            </button>
          </label>

          @if (error()) {
            <p class="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p>
          }

          <button class="flex w-full items-center justify-center gap-2 rounded-md bg-[#050816] py-3.5 text-sm font-semibold text-white shadow-lg shadow-slate-300 transition hover:bg-slate-800 disabled:opacity-60"
                  [disabled]="form.invalid || loading()">
            {{ loading() ? 'Ingresando…' : 'Iniciar sesión' }}
            <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
          </button>
          <p class="mt-10 text-center text-xs text-slate-400">© {{ year }} ShoesProject</p>
        </form>
      </section>
    </div>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly showPass = signal(false);
  readonly year = new Date().getFullYear();

  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  submit() {
    const { email, password } = this.form.getRawValue();
    this.loading.set(true);
    this.error.set(null);
    this.auth.login(email, password).subscribe({
      next: () => this.router.navigate(['/admin']),
      error: (e) => {
        this.error.set(errorMessage(e));
        this.loading.set(false);
      },
    });
  }
}
