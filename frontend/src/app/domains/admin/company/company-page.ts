import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { Branch, BranchRequest, CompanyProfile, CompanySettings, TAX_REGIMES } from '../../../core/models';
import { Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

/** Mi empresa: datos que salen en la tienda y en los comprobantes, y las sucursales. */
@Component({
  selector: 'app-company-page',
  imports: [FormsModule, DatePipe, AdminIcon, Tooltip, Toast],
  template: `
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Mi empresa</h1>
        <p class="mt-1 text-sm text-stone-500">Estos datos aparecen en tu tienda online y en tus boletas y facturas.</p>
      </div>
      @if (form; as f) {
        <button class="btn-primary" [disabled]="!f.tradeName || !f.legalName || saving()" (click)="save(f)">
          @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
          @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
          Guardar cambios
        </button>
      }
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    @if (profile(); as p) {
      <div class="card mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 p-4 text-sm text-stone-700" animate.enter="anim-rise-in">
        <span class="inline-flex items-center gap-1.5"><app-admin-icon name="globe" cls="h-4 w-4 text-stone-400" /> Plan <b class="text-stone-900">{{ p.planName }}</b></span>
        <span class="text-stone-300">·</span>
        <span class="inline-flex items-center gap-1.5"><app-admin-icon name="calendar" cls="h-4 w-4 text-stone-400" /> Pagado hasta el <b class="text-stone-900">{{ p.expiresAt | date: 'dd/MM/yyyy' }}</b>
          @if (p.daysLeft <= 7) { <span class="tag tag-red ml-1">quedan {{ p.daysLeft }} días</span> }</span>
        <span class="text-stone-300">·</span>
        <span class="inline-flex items-center gap-1.5"><app-admin-icon name="bag" cls="h-4 w-4 text-stone-400" /> Tu tienda: <a class="font-semibold text-stone-900 underline underline-offset-2 hover:text-orange-700" [href]="'/t/' + p.slug" target="_blank">/t/{{ p.slug }}</a></span>
      </div>
    }

    @if (form; as f) {
      <div class="grid gap-5 lg:grid-cols-2">
        <section class="card space-y-3 p-5">
          <h2 class="flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="receipt" cls="h-4 w-4 text-stone-500" /> Datos para tus comprobantes</h2>
          <div><label class="label" for="co-trade">Nombre comercial (el que ven tus clientes) *</label><input id="co-trade" class="input" [(ngModel)]="f.tradeName" /></div>
          <div><label class="label" for="co-legal">Razón social *</label><input id="co-legal" class="input" [(ngModel)]="f.legalName" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label" for="co-ruc">RUC</label><input id="co-ruc" class="input font-mono" maxlength="11" [(ngModel)]="f.ruc" /></div>
            <div><label class="label" for="co-regime">Régimen tributario</label>
              <select id="co-regime" class="input" [(ngModel)]="f.taxRegime">
                @for (r of regimes; track r.value) { <option [value]="r.value">{{ r.label }}</option> }
              </select></div>
          </div>
          <div><label class="label" for="co-address">Dirección</label><input id="co-address" class="input" [(ngModel)]="f.address" /></div>
        </section>

        <section class="card space-y-3 p-5">
          <h2 class="flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="bag" cls="h-4 w-4 text-stone-500" /> Tu tienda online</h2>
          <div><label class="label" for="co-slogan">Frase corta</label><input id="co-slogan" class="input" [(ngModel)]="f.slogan" placeholder="Fardos de zapatillas al por mayor" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label" for="co-wa">WhatsApp (con 51)</label><input id="co-wa" class="input font-mono" [(ngModel)]="f.whatsapp" placeholder="51987654321" /></div>
            <div><label class="label" for="co-phone">Teléfono</label><input id="co-phone" class="input" [(ngModel)]="f.phone" /></div>
          </div>
          <div><label class="label" for="co-email">Correo</label><input id="co-email" class="input" type="email" [(ngModel)]="f.email" /></div>
          <div><label class="label" for="co-hours">Horario de atención</label><input id="co-hours" class="input" [(ngModel)]="f.hours" /></div>
          <div><label class="label" for="co-ship">Envíos</label><textarea id="co-ship" class="input" rows="2" [(ngModel)]="f.shipping"></textarea></div>
          <div><label class="label" for="co-pay">Medios de pago (uno por línea)</label>
            <textarea id="co-pay" class="input" rows="3" [(ngModel)]="paymentText"></textarea></div>
          <div><label class="label" for="co-res">Horas que dura una reserva</label><input id="co-res" class="input w-32" type="number" min="1" max="240" [(ngModel)]="f.reservationHours" /></div>
        </section>
      </div>
      <div class="mt-4">
        <button class="btn-primary px-8" [disabled]="!f.tradeName || !f.legalName || saving()" (click)="save(f)">
          @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
          @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
          Guardar cambios
        </button>
      </div>
    } @else {
      <div class="grid gap-5 lg:grid-cols-2">
        @for (i of [1, 2]; track i) {
          <div class="card space-y-3 p-5">@for (j of [1, 2, 3, 4]; track j) { <span class="skeleton block h-9"></span> }</div>
        }
      </div>
    }

    <!-- Sucursales -->
    <section class="card mt-8 p-5">
      <div class="mb-3 flex items-center justify-between">
        <h2 class="flex items-center gap-2 font-semibold text-stone-900"><app-admin-icon name="building" cls="h-4 w-4 text-stone-500" /> Sucursales</h2>
        @if (!branchForm()) { <button class="btn-ghost text-sm" (click)="editBranch(null)"><app-admin-icon name="plus" cls="h-4 w-4" /> Agregar sucursal</button> }
      </div>
      @if (branchForm(); as b) {
        <div class="mb-4 grid gap-3 rounded border border-stone-200 bg-stone-50 p-3 sm:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div><label class="label" for="br-name">Nombre *</label><input id="br-name" class="input" [(ngModel)]="b.name" /></div>
          <div class="sm:col-span-2"><label class="label" for="br-address">Dirección</label><input id="br-address" class="input" [(ngModel)]="b.address" /></div>
          <div><label class="label" for="br-phone">Teléfono</label><input id="br-phone" class="input" [(ngModel)]="b.phone" /></div>
          <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" [(ngModel)]="b.isMain" /> Principal</label>
          <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" [(ngModel)]="b.active" /> Activa</label>
          <div class="flex gap-2 sm:col-span-2 sm:justify-end">
            <button class="btn-ghost" (click)="branchForm.set(null)">Cancelar</button>
            <button class="btn-primary" [disabled]="!b.name || savingBranch()" (click)="saveBranch(b)">
              @if (savingBranch()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </div>
        </div>
      }
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        @for (b of branches(); track b.id; let i = $index) {
          <div class="rounded border border-stone-200 p-3" [class.row-off]="!b.active" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 30">
            <div class="flex items-center justify-between gap-2">
              <b class="text-stone-900">{{ b.name }}</b>
              <span class="flex items-center gap-1">
                @if (b.isMain) { <span class="tag tag-blue">Principal</span> }
                @if (!b.active) { <span class="tag tag-stone">Inactiva</span> }
                <button class="icon-btn" appTooltip="Editar sucursal" (click)="editBranch(b)"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
              </span>
            </div>
            <div class="mt-1 flex items-center gap-1 text-sm text-stone-500"><app-admin-icon name="pin" cls="h-3.5 w-3.5" /> {{ b.address || 'Sin dirección' }}</div>
            @if (b.phone) { <div class="mt-0.5 flex items-center gap-1 text-xs text-stone-500"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ b.phone }}</div> }
          </div>
        }
      </div>
      @if (profile(); as p) { <p class="mt-3 text-xs text-stone-500">Tu plan permite hasta {{ p.maxBranches }} sucursal(es).</p> }
    </section>

    <app-toast [toast]="toast.current()" />
  `,
})
export class CompanyPage implements OnInit {
  private api = inject(ApiService);
  private branch = inject(BranchService);
  protected readonly toast = new Toaster();
  readonly regimes = TAX_REGIMES;
  readonly profile = signal<CompanyProfile | null>(null);
  readonly branches = signal<Branch[]>([]);
  readonly branchForm = signal<(BranchRequest & { id?: number }) | null>(null);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);
  readonly savingBranch = signal(false);
  form: CompanySettings | null = null;
  paymentText = '';

  ngOnInit() {
    this.api.myCompany().subscribe({ next: (p) => this.setProfile(p), error: (e) => this.error.set(errorMessage(e)) });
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
    this.saving.set(true);
    const body = {
      ...f,
      ruc: f.ruc || null,
      paymentMethods: this.paymentText.split('\n').map((s) => s.trim()).filter(Boolean),
    };
    this.api.saveMyCompany(body).subscribe({
      next: (p) => {
        this.saving.set(false);
        this.setProfile(p);
        this.toast.ok('Datos guardados. Ya se ven en tu tienda y tus comprobantes.');
      },
      error: (e) => {
        this.saving.set(false);
        this.error.set(errorMessage(e));
      },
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
    this.savingBranch.set(true);
    const { id, ...body } = b;
    this.api.saveBranch(body, id).subscribe({
      next: () => {
        this.savingBranch.set(false);
        this.branchForm.set(null);
        this.toast.ok(id ? `Sucursal «${b.name}» actualizada` : `Sucursal «${b.name}» agregada`);
        this.loadBranches();
        this.branch.load(); // el selector de sucursal del panel aparece/actualiza al instante
      },
      error: (e) => {
        this.savingBranch.set(false);
        this.error.set(errorMessage(e));
      },
    });
  }
}
