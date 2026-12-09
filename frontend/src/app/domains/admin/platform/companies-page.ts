import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Company, CompanyCreateRequest, CompanyUpdateRequest, Plan, PlatformSummary, TAX_REGIMES } from '../../../core/models';

type Health = { label: string; style: string };

const slugify = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

const randomPassword = () => Math.random().toString(36).slice(2, 6) + Math.floor(1000 + Math.random() * 9000);

/** Superadmin: empresas clientes, su plan y su suscripción. */
@Component({
  selector: 'app-companies-page',
  imports: [FormsModule, CurrencyPipe, DatePipe],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Empresas</h1>
        <p class="text-sm text-slate-500">Las tiendas que usan tu sistema, su plan y hasta cuándo pagaron.</p>
      </div>
      @if (!creating()) { <button class="btn-primary" (click)="startCreate()">+ Nueva empresa</button> }
    </div>

    @if (summary(); as s) {
      <div class="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div class="card p-4"><div class="text-sm text-slate-500">Empresas al día</div><div class="text-2xl font-bold text-emerald-700">{{ s.operational }} <span class="text-base font-normal text-slate-400">de {{ s.companies }}</span></div></div>
        <div class="card p-4"><div class="text-sm text-slate-500">Vencen en 7 días</div><div class="text-2xl font-bold text-amber-600">{{ s.expiringSoon }}</div></div>
        <div class="card p-4"><div class="text-sm text-slate-500">Vencidas o suspendidas</div><div class="text-2xl font-bold text-rose-600">{{ s.expiredOrSuspended }}</div></div>
        <div class="card p-4"><div class="text-sm text-slate-500">Ingreso mensual</div><div class="text-2xl font-bold">{{ s.monthlyRevenue | currency: 'PEN' : 'S/' }}</div></div>
      </div>
    }

    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p> }
    @if (created(); as c) {
      <div class="mb-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
        <p class="mb-2 font-semibold text-emerald-800">✔ {{ c.company }} ya puede trabajar. Envíale estos datos:</p>
        <pre class="whitespace-pre-wrap rounded-lg bg-white p-3 font-mono text-xs">{{ c.message }}</pre>
        <div class="mt-2 flex gap-2">
          <button class="btn-ghost text-sm" (click)="copy(c.message)">📋 Copiar</button>
          <button class="btn-ghost text-sm" (click)="created.set(null)">Cerrar</button>
        </div>
      </div>
    }

    <!-- Alta de empresa -->
    @if (creating()) {
      <div class="card mb-6 p-5">
        <h2 class="mb-4 text-lg font-semibold">Nueva empresa</h2>
        <div class="grid gap-5 lg:grid-cols-3">
          <fieldset class="space-y-3">
            <legend class="mb-2 text-sm font-semibold text-slate-600">1 · El negocio</legend>
            <div><label class="label">Nombre comercial</label>
              <input class="input" [(ngModel)]="form.tradeName" (ngModelChange)="autoSlug()" placeholder="Zapatería Ana" /></div>
            <div><label class="label">Dirección de su tienda online</label>
              <div class="flex items-center rounded-lg border border-slate-300 bg-slate-50 pl-3 text-sm">
                <span class="text-slate-400">/t/</span>
                <input class="input border-0 bg-transparent" [(ngModel)]="form.slug" (ngModelChange)="slugTouched = true" />
              </div></div>
            <div class="grid grid-cols-2 gap-2">
              <div><label class="label">RUC (opcional)</label><input class="input font-mono" maxlength="11" [(ngModel)]="form.ruc" /></div>
              <div><label class="label">Régimen</label>
                <select class="input" [(ngModel)]="form.taxRegime">
                  @for (r of regimes; track r.value) { <option [value]="r.value">{{ r.value }}</option> }
                </select></div>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <div><label class="label">Teléfono</label><input class="input" [(ngModel)]="form.phone" /></div>
              <div><label class="label">Correo</label><input class="input" [(ngModel)]="form.email" /></div>
            </div>
          </fieldset>
          <fieldset class="space-y-3">
            <legend class="mb-2 text-sm font-semibold text-slate-600">2 · Plan</legend>
            @for (p of activePlans(); track p.id) {
              <label class="flex cursor-pointer items-center justify-between rounded-lg border p-3"
                     [class.border-brand-500]="form.planId === p.id" [class.bg-brand-50]="form.planId === p.id" [class.border-slate-200]="form.planId !== p.id">
                <span><input type="radio" name="plan" class="mr-2" [value]="p.id" [(ngModel)]="form.planId" />
                  <b>{{ p.name }}</b> <span class="text-xs text-slate-500">· {{ p.maxUsers }} usuarios · {{ p.maxBranches }} sucursal(es)</span></span>
                <span class="font-semibold">{{ p.monthlyPrice | currency: 'PEN' : 'S/' }}</span>
              </label>
            }
            <div><label class="label">Meses pagados</label>
              <select class="input" [(ngModel)]="form.months">
                @for (m of [1, 3, 6, 12]; track m) { <option [ngValue]="m">{{ m }} {{ m === 1 ? 'mes' : 'meses' }}</option> }
              </select></div>
          </fieldset>
          <fieldset class="space-y-3">
            <legend class="mb-2 text-sm font-semibold text-slate-600">3 · Su administrador</legend>
            <div><label class="label">Nombre</label><input class="input" [(ngModel)]="form.adminName" /></div>
            <div><label class="label">Correo (usuario para entrar)</label><input class="input" type="email" [(ngModel)]="form.adminEmail" /></div>
            <div><label class="label">Contraseña inicial</label>
              <div class="flex gap-2"><input class="input font-mono" [(ngModel)]="form.adminPassword" />
                <button type="button" class="btn-ghost" title="Generar otra" (click)="form.adminPassword = newPassword()">🎲</button></div></div>
          </fieldset>
        </div>
        <div class="mt-5 flex gap-2 border-t border-slate-100 pt-4">
          <button class="btn-primary" [disabled]="!canCreate()" (click)="create()">Crear empresa</button>
          <button class="btn-ghost" (click)="creating.set(false)">Cancelar</button>
        </div>
      </div>
    }

    <!-- Edición -->
    @if (editing(); as e) {
      <div class="card mb-6 p-5">
        <h2 class="mb-4 text-lg font-semibold">Editar {{ e.company.tradeName }}</h2>
        <div class="grid gap-3 sm:grid-cols-3">
          <div><label class="label">Nombre comercial</label><input class="input" [(ngModel)]="e.form.tradeName" /></div>
          <div><label class="label">Razón social</label><input class="input" [(ngModel)]="e.form.legalName" /></div>
          <div><label class="label">RUC</label><input class="input font-mono" maxlength="11" [(ngModel)]="e.form.ruc" /></div>
          <div><label class="label">Plan</label>
            <select class="input" [(ngModel)]="e.form.planId">
              @for (p of plans(); track p.id) { <option [ngValue]="p.id">{{ p.name }}</option> }
            </select></div>
          <div><label class="label">Pagado hasta</label><input class="input" type="date" [(ngModel)]="e.form.expiresAt" /></div>
          <div><label class="label">Estado</label>
            <select class="input" [(ngModel)]="e.form.status"><option value="ACTIVA">Activa</option><option value="SUSPENDIDA">Suspendida</option></select></div>
        </div>
        <div class="mt-4 flex gap-2">
          <button class="btn-primary" (click)="saveEdit(e.company.id, e.form)">Guardar</button>
          <button class="btn-ghost" (click)="editing.set(null)">Cancelar</button>
        </div>
      </div>
    }

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <input class="input max-w-xs" placeholder="Buscar empresa…" [ngModel]="query()" (ngModelChange)="query.set($event)" />
    </div>

    <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      @for (c of filtered(); track c.id) {
        <div class="card flex flex-col p-4" [class.opacity-70]="!c.operational">
          <div class="mb-2 flex items-start justify-between gap-2">
            <div>
              <div class="text-lg font-semibold">{{ c.tradeName }}</div>
              <a class="text-xs text-brand-700 hover:underline" [href]="'/t/' + c.slug" target="_blank">/t/{{ c.slug }} ↗</a>
            </div>
            <span class="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold" [class]="health(c).style">{{ health(c).label }}</span>
          </div>
          <dl class="mb-3 grid grid-cols-2 gap-1 text-sm">
            <dt class="text-slate-500">Plan</dt><dd>{{ c.planName }} · {{ c.monthlyPrice | currency: 'PEN' : 'S/' }}</dd>
            <dt class="text-slate-500">Pagado hasta</dt><dd>{{ c.expiresAt | date: 'dd/MM/yyyy' }}</dd>
            <dt class="text-slate-500">Usuarios</dt><dd>{{ c.users }} / {{ c.maxUsers }}</dd>
            <dt class="text-slate-500">Sucursales</dt><dd>{{ c.branches }} / {{ c.maxBranches }}</dd>
            @if (c.adminEmail) { <dt class="text-slate-500">Administrador</dt><dd class="truncate">{{ c.adminEmail }}</dd> }
          </dl>
          <div class="mt-auto flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <select class="input w-auto py-1 text-sm" #m>
              @for (n of [1, 3, 6, 12]; track n) { <option [value]="n">+{{ n }} {{ n === 1 ? 'mes' : 'meses' }}</option> }
            </select>
            <button class="btn-primary py-1 text-sm" (click)="renew(c, +m.value)">Renovar</button>
            <button class="btn-ghost py-1 text-sm" (click)="startEdit(c)">Editar</button>
            @if (c.status === 'ACTIVA') {
              <button class="btn-ghost py-1 text-sm text-rose-600" (click)="toggle(c, false)">Suspender</button>
            } @else {
              <button class="btn-ghost py-1 text-sm text-emerald-700" (click)="toggle(c, true)">Activar</button>
            }
          </div>
        </div>
      } @empty {
        <p class="text-slate-500">Aún no hay empresas.</p>
      }
    </div>
  `,
})
export class CompaniesPage implements OnInit {
  private api = inject(ApiService);
  readonly regimes = TAX_REGIMES;
  readonly items = signal<Company[]>([]);
  readonly plans = signal<Plan[]>([]);
  readonly summary = signal<PlatformSummary | null>(null);
  readonly creating = signal(false);
  readonly editing = signal<{ company: Company; form: CompanyUpdateRequest } | null>(null);
  readonly created = signal<{ company: string; message: string } | null>(null);
  readonly error = signal<string | null>(null);
  readonly query = signal('');
  readonly activePlans = computed(() => this.plans().filter((p) => p.active));
  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return q ? this.items().filter((c) => (c.tradeName + ' ' + c.slug + ' ' + (c.ruc ?? '')).toLowerCase().includes(q)) : this.items();
  });

  form: CompanyCreateRequest = this.emptyForm();
  slugTouched = false;
  readonly newPassword = randomPassword;

  ngOnInit() {
    this.load();
    this.api.plans().subscribe((p) => this.plans.set(p));
  }

  load() {
    this.api.companies().subscribe((c) => this.items.set(c));
    this.api.platformSummary().subscribe((s) => this.summary.set(s));
  }

  health(c: Company): Health {
    if (c.status === 'SUSPENDIDA') return { label: 'Suspendida', style: 'bg-slate-200 text-slate-700' };
    if (c.daysLeft < 0) return { label: `Vencida hace ${-c.daysLeft} d`, style: 'bg-rose-100 text-rose-700' };
    if (c.daysLeft <= 7) return { label: `Vence en ${c.daysLeft} d`, style: 'bg-amber-100 text-amber-800' };
    return { label: 'Al día', style: 'bg-emerald-100 text-emerald-700' };
  }

  private emptyForm(): CompanyCreateRequest {
    return {
      tradeName: '', slug: '', ruc: '', taxRegime: 'MYPE', email: '', phone: '',
      planId: 0, months: 1, adminName: '', adminEmail: '', adminPassword: randomPassword(),
    };
  }

  startCreate() {
    this.form = this.emptyForm();
    this.form.planId = this.activePlans()[0]?.id ?? 0;
    this.slugTouched = false;
    this.error.set(null);
    this.editing.set(null);
    this.creating.set(true);
  }

  autoSlug() {
    if (!this.slugTouched) this.form.slug = slugify(this.form.tradeName);
  }

  canCreate() {
    const f = this.form;
    return !!(f.tradeName.trim() && f.slug.length >= 3 && f.planId && f.adminName.trim() && f.adminEmail.includes('@') && f.adminPassword.length >= 6);
  }

  create() {
    this.error.set(null);
    const f = { ...this.form, ruc: this.form.ruc || undefined, email: this.form.email || undefined, phone: this.form.phone || undefined };
    this.api.createCompany(f).subscribe({
      next: (c) => {
        const origin = window.location.origin;
        this.created.set({
          company: c.tradeName,
          message:
            `¡Bienvenidos a tu sistema de ventas, ${c.tradeName}!\n\n` +
            `Panel: ${origin}/login\nUsuario: ${f.adminEmail}\nContraseña: ${f.adminPassword}\n` +
            `Tu tienda online: ${origin}/t/${c.slug}\n\nPlan ${c.planName}, pagado hasta el ${c.expiresAt}.`,
        });
        this.creating.set(false);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  startEdit(c: Company) {
    this.creating.set(false);
    this.editing.set({
      company: c,
      form: {
        tradeName: c.tradeName, legalName: c.legalName, ruc: c.ruc ?? '', taxRegime: c.taxRegime, email: c.email,
        phone: c.phone, planId: c.planId, status: c.status, expiresAt: c.expiresAt,
      },
    });
  }

  saveEdit(id: number, f: CompanyUpdateRequest) {
    this.run(this.api.updateCompany(id, { ...f, ruc: f.ruc || undefined }), () => this.editing.set(null));
  }

  renew(c: Company, months: number) {
    if (!confirm(`¿Registrar ${months} mes(es) pagados para ${c.tradeName}?`)) return;
    this.run(this.api.renewCompany(c.id, months));
  }

  toggle(c: Company, active: boolean) {
    if (!active && !confirm(`¿Suspender a ${c.tradeName}? Sus usuarios no podrán entrar y su tienda se ocultará.`)) return;
    this.run(this.api.setCompanyActive(c.id, active));
  }

  copy(text: string) {
    navigator.clipboard?.writeText(text);
  }

  private run(obs: ReturnType<ApiService['renewCompany']>, after?: () => void) {
    this.error.set(null);
    obs.subscribe({
      next: () => {
        after?.();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
