import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { Branch, BranchRequest, CompanyProfile, CompanySettings, TAX_REGIMES } from '../../../core/models';

/** Mi empresa: datos que salen en la tienda y en los comprobantes, y las sucursales. */
@Component({
  selector: 'app-company-page',
  imports: [FormsModule, DatePipe],
  template: `
    <div class="mb-6">
      <h1 class="text-2xl font-bold">Mi empresa</h1>
      <p class="text-sm text-slate-500">Estos datos aparecen en tu tienda online y en tus boletas y facturas.</p>
    </div>

    @if (message()) { <p class="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{{ message() }}</p> }
    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }

    @if (profile(); as p) {
      <div class="mb-6 flex flex-wrap items-center gap-3 rounded-xl bg-brand-50 p-4 text-sm">
        <span>💎 Plan <b>{{ p.planName }}</b></span>
        <span class="text-slate-400">·</span>
        <span>Pagado hasta el <b>{{ p.expiresAt | date: 'dd/MM/yyyy' }}</b>
          @if (p.daysLeft <= 7) { <span class="ml-1 font-semibold text-rose-600">(quedan {{ p.daysLeft }} días)</span> }</span>
        <span class="text-slate-400">·</span>
        <span>Tu tienda: <a class="font-semibold text-brand-700 underline" [href]="'/t/' + p.slug" target="_blank">/t/{{ p.slug }}</a></span>
      </div>
    }

    @if (form; as f) {
      <div class="grid gap-5 lg:grid-cols-2">
        <section class="card space-y-3 p-5">
          <h2 class="font-semibold">🧾 Datos para tus comprobantes</h2>
          <div><label class="label">Nombre comercial (el que ven tus clientes)</label><input class="input" [(ngModel)]="f.tradeName" /></div>
          <div><label class="label">Razón social</label><input class="input" [(ngModel)]="f.legalName" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">RUC</label><input class="input font-mono" maxlength="11" [(ngModel)]="f.ruc" /></div>
            <div><label class="label">Régimen tributario</label>
              <select class="input" [(ngModel)]="f.taxRegime">
                @for (r of regimes; track r.value) { <option [value]="r.value">{{ r.label }}</option> }
              </select></div>
          </div>
          <div><label class="label">Dirección</label><input class="input" [(ngModel)]="f.address" /></div>
        </section>

        <section class="card space-y-3 p-5">
          <h2 class="font-semibold">🛍️ Tu tienda online</h2>
          <div><label class="label">Frase corta</label><input class="input" [(ngModel)]="f.slogan" placeholder="Fardos de zapatillas al por mayor" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">WhatsApp (con 51)</label><input class="input font-mono" [(ngModel)]="f.whatsapp" placeholder="51987654321" /></div>
            <div><label class="label">Teléfono</label><input class="input" [(ngModel)]="f.phone" /></div>
          </div>
          <div><label class="label">Correo</label><input class="input" type="email" [(ngModel)]="f.email" /></div>
          <div><label class="label">Horario de atención</label><input class="input" [(ngModel)]="f.hours" /></div>
          <div><label class="label">Envíos</label><textarea class="input" rows="2" [(ngModel)]="f.shipping"></textarea></div>
          <div><label class="label">Medios de pago (uno por línea)</label>
            <textarea class="input" rows="3" [(ngModel)]="paymentText"></textarea></div>
          <div><label class="label">Horas que dura una reserva</label><input class="input w-32" type="number" min="1" max="240" [(ngModel)]="f.reservationHours" /></div>
        </section>
      </div>
      <div class="mt-4">
        <button class="btn-primary px-8" [disabled]="!f.tradeName || !f.legalName" (click)="save(f)">Guardar cambios</button>
      </div>
    }

    <!-- Sucursales -->
    <section class="card mt-8 p-5">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="font-semibold">🏬 Sucursales</h2>
        @if (!branchForm()) { <button class="btn-ghost text-sm" (click)="editBranch(null)">+ Agregar sucursal</button> }
      </div>
      @if (branchForm(); as b) {
        <div class="mb-4 grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
          <div><label class="label">Nombre</label><input class="input" [(ngModel)]="b.name" /></div>
          <div class="sm:col-span-2"><label class="label">Dirección</label><input class="input" [(ngModel)]="b.address" /></div>
          <div><label class="label">Teléfono</label><input class="input" [(ngModel)]="b.phone" /></div>
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" [(ngModel)]="b.isMain" /> Principal</label>
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" [(ngModel)]="b.active" /> Activa</label>
          <div class="flex gap-2 sm:col-span-2 sm:justify-end">
            <button class="btn-primary" [disabled]="!b.name" (click)="saveBranch(b)">Guardar</button>
            <button class="btn-ghost" (click)="branchForm.set(null)">Cancelar</button>
          </div>
        </div>
      }
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        @for (b of branches(); track b.id) {
          <div class="rounded-lg border border-slate-200 p-3" [class.opacity-50]="!b.active">
            <div class="flex items-center justify-between">
              <b>{{ b.name }}</b>
              @if (b.isMain) { <span class="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">Principal</span> }
            </div>
            <div class="text-sm text-slate-500">{{ b.address || 'Sin dirección' }}</div>
            <button class="btn-ghost mt-1 px-0 text-xs" (click)="editBranch(b)">Editar</button>
          </div>
        }
      </div>
      @if (profile(); as p) { <p class="mt-3 text-xs text-slate-500">Tu plan permite hasta {{ p.maxBranches }} sucursal(es).</p> }
    </section>
  `,
})
export class CompanyPage implements OnInit {
  private api = inject(ApiService);
  private branch = inject(BranchService);
  readonly regimes = TAX_REGIMES;
  readonly profile = signal<CompanyProfile | null>(null);
  readonly branches = signal<Branch[]>([]);
  readonly branchForm = signal<(BranchRequest & { id?: number }) | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);
  form: CompanySettings | null = null;
  paymentText = '';

  ngOnInit() {
    this.api.myCompany().subscribe((p) => this.setProfile(p));
    this.loadBranches();
  }

  private setProfile(p: CompanyProfile) {
    this.profile.set(p);
    this.form = {
      tradeName: p.tradeName, legalName: p.legalName, ruc: p.ruc, taxRegime: p.taxRegime, email: p.email, phone: p.phone,
      whatsapp: p.whatsapp, address: p.address, slogan: p.slogan, hours: p.hours, shipping: p.shipping,
      paymentMethods: p.paymentMethods, reservationHours: p.reservationHours,
    };
    this.paymentText = p.paymentMethods.join('\n');
  }

  save(f: CompanySettings) {
    this.error.set(null);
    this.message.set(null);
    const body = {
      ...f,
      ruc: f.ruc || null,
      paymentMethods: this.paymentText.split('\n').map((s) => s.trim()).filter(Boolean),
    };
    this.api.saveMyCompany(body).subscribe({
      next: (p) => {
        this.setProfile(p);
        this.message.set('✔ Datos guardados. Ya se ven en tu tienda y tus comprobantes.');
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  loadBranches() {
    this.api.branches().subscribe((b) => this.branches.set(b));
  }

  editBranch(b: Branch | null) {
    this.branchForm.set(b ? { ...b } : { name: '', address: '', phone: '', isMain: false, active: true });
  }

  saveBranch(b: BranchRequest & { id?: number }) {
    this.error.set(null);
    const { id, ...body } = b;
    this.api.saveBranch(body, id).subscribe({
      next: () => {
        this.branchForm.set(null);
        this.loadBranches();
        this.branch.load(); // el selector de sucursal del panel aparece/actualiza al instante
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
