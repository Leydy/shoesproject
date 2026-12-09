import { CurrencyPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Plan, PlanRequest } from '../../../core/models';

/** Superadmin: planes que vende la plataforma (precio y límites). */
@Component({
  selector: 'app-plans-page',
  imports: [FormsModule, CurrencyPipe],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Planes</h1>
        <p class="text-sm text-slate-500">Lo que cobras al mes y cuántos usuarios y sucursales permite cada plan.</p>
      </div>
      @if (!form()) { <button class="btn-primary" (click)="edit(null)">+ Nuevo plan</button> }
    </div>
    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }

    @if (form(); as f) {
      <div class="card mb-6 grid gap-3 p-5 sm:grid-cols-6">
        <div><label class="label">Código</label><input class="input font-mono uppercase" [(ngModel)]="f.code" /></div>
        <div class="sm:col-span-2"><label class="label">Nombre</label><input class="input" [(ngModel)]="f.name" /></div>
        <div><label class="label">Precio mensual</label><input class="input" type="number" min="0" step="0.01" [(ngModel)]="f.monthlyPrice" /></div>
        <div><label class="label">Usuarios</label><input class="input" type="number" min="1" [(ngModel)]="f.maxUsers" /></div>
        <div><label class="label">Sucursales</label><input class="input" type="number" min="1" [(ngModel)]="f.maxBranches" /></div>
        <label class="flex items-center gap-2 text-sm sm:col-span-6"><input type="checkbox" [(ngModel)]="f.active" /> Disponible para nuevas empresas</label>
        <div class="flex gap-2 sm:col-span-6">
          <button class="btn-primary" [disabled]="!f.code || !f.name" (click)="save(f)">Guardar</button>
          <button class="btn-ghost" (click)="form.set(null)">Cancelar</button>
        </div>
      </div>
    }

    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      @for (p of items(); track p.id) {
        <div class="card p-5" [class.opacity-60]="!p.active">
          <div class="text-sm font-semibold uppercase tracking-wide text-brand-700">{{ p.name }}</div>
          <div class="my-2 text-3xl font-bold">{{ p.monthlyPrice | currency: 'PEN' : 'S/' }}<span class="text-base font-normal text-slate-400"> /mes</span></div>
          <ul class="mb-4 space-y-1 text-sm text-slate-600">
            <li>👤 Hasta {{ p.maxUsers }} usuarios</li>
            <li>🏬 Hasta {{ p.maxBranches }} sucursal(es)</li>
            <li>🏢 {{ p.companies }} empresa(s) con este plan</li>
          </ul>
          <button class="btn-ghost w-full" (click)="edit(p)">Editar</button>
        </div>
      }
    </div>
  `,
})
export class PlansPage implements OnInit {
  private api = inject(ApiService);
  readonly items = signal<Plan[]>([]);
  readonly form = signal<(PlanRequest & { id?: number }) | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.plans().subscribe((p) => this.items.set(p));
  }

  edit(p: Plan | null) {
    this.form.set(
      p
        ? { id: p.id, code: p.code, name: p.name, maxUsers: p.maxUsers, maxBranches: p.maxBranches, monthlyPrice: p.monthlyPrice, active: p.active }
        : { code: '', name: '', maxUsers: 3, maxBranches: 1, monthlyPrice: 0, active: true },
    );
  }

  save(f: PlanRequest & { id?: number }) {
    this.error.set(null);
    const { id, ...body } = f;
    this.api.savePlan({ ...body, code: body.code.toUpperCase() }, id).subscribe({
      next: () => {
        this.form.set(null);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
