import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { map, startWith } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Supplier } from '../../../core/models';
import { documentType, peruDocumentValidator, supplierDocumentAvailable } from '../../../core/validators/peru-documents';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const PHONE = /^\+?[\d\s-]{6,20}$/;

/** Panel lateral para crear o editar un proveedor, con validación en vivo del RUC/DNI. */
@Component({
  selector: 'app-supplier-form',
  imports: [ReactiveFormsModule, AdminIcon, Tooltip],
  host: { '(document:keydown.escape)': 'close()' },
  template: `
    <div class="fixed inset-0 z-[60] bg-stone-900/40 backdrop-blur-[1px]" animate.enter="anim-fade-in" (click)="close()"></div>

    <div class="pointer-events-none fixed inset-0 z-[61] flex"
         [class]="modal() ? 'items-center justify-center p-4' : 'justify-end'">
    <aside class="pointer-events-auto flex w-full flex-col bg-white shadow-2xl"
           [class]="modal() ? 'max-h-[92vh] max-w-2xl rounded-md' : 'h-full max-w-xl'"
           [animate.enter]="modal() ? 'anim-scale-in' : 'anim-drawer-in'"
           role="dialog" aria-modal="true" [attr.aria-label]="title()">
      <!-- Cabecera -->
      <header class="flex items-start justify-between border-b border-stone-200 px-6 py-5">
        <div>
          <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">
            {{ supplier() ? 'Edición' : 'Registro' }} · Proveedores
          </p>
          <h2 class="mt-0.5 text-xl font-bold tracking-tight text-stone-900">{{ title() }}</h2>
        </div>
        <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="close()">
          <app-admin-icon name="x" cls="h-5 w-5" />
        </button>
      </header>

      <form class="flex min-h-0 flex-1 flex-col" [formGroup]="form" (ngSubmit)="save()" novalidate>
        <div class="flex-1 space-y-7 overflow-y-auto px-6 py-6">
          <!-- Identificación -->
          <section class="space-y-4">
            <h3 class="section-title"><app-admin-icon name="id" cls="h-4 w-4" /> Identificación</h3>

            <div>
              <label class="label" for="sf-doc">RUC / DNI <span class="text-red-600">*</span></label>
              <div class="relative">
                <input id="sf-doc" class="input pr-24 font-mono tracking-wider" formControlName="documentNumber"
                       inputmode="numeric" maxlength="11" autocomplete="off" placeholder="20XXXXXXXXX"
                       [class.is-invalid]="invalid(f.documentNumber)" [class.is-valid]="docOk()"
                       (input)="onlyDigits($event)" />
                <div class="absolute inset-y-0 right-2 flex items-center gap-1.5">
                  @if (docType(); as t) {
                    <span class="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-stone-600"
                          animate.enter="anim-pop-in">{{ t }}</span>
                  }
                  @switch (docState()) {
                    @case ('pending') {
                      <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-blue-600 anim-spin"
                            appTooltip="Verificando en el registro…"></span>
                    }
                    @case ('ok') {
                      <span class="text-emerald-600" animate.enter="anim-pop-in" appTooltip="Documento válido y disponible">
                        <app-admin-icon name="check-circle" cls="h-5 w-5" />
                      </span>
                    }
                    @case ('error') {
                      <span class="text-red-600" animate.enter="anim-pop-in" appTooltip="Revisa el documento">
                        <app-admin-icon name="x-circle" cls="h-5 w-5" />
                      </span>
                    }
                  }
                </div>
              </div>
              @if (docMessage(); as m) {
                <p class="field-msg" [class.text-red-600]="m.kind === 'error'" [class.text-emerald-700]="m.kind === 'ok'"
                   [class.text-stone-500]="m.kind === 'info'" animate.enter="anim-rise-in" animate.leave="anim-fade-out">
                  {{ m.text }}
                  @if (f.documentNumber.errors?.['documentTaken']; as t) {
                    <button type="button" class="ml-1 font-semibold underline underline-offset-2"
                            (click)="openExisting.emit(t.id)">Ver proveedor</button>
                  }
                </p>
              } @else {
                <p class="field-hint">RUC de 11 dígitos (se valida el dígito verificador SUNAT) o DNI de 8.</p>
              }
              @if (sunat(); as x) {
                <p class="field-msg flex items-center gap-1.5" [class.text-blue-700]="x.kind === 'busy'" [class.text-emerald-700]="x.kind === 'ok'"
                   [class.text-amber-700]="x.kind === 'warn'" animate.enter="anim-rise-in" animate.leave="anim-fade-out">
                  @if (x.kind === 'busy') { <span class="h-3.5 w-3.5 rounded-full border-2 border-blue-200 border-t-blue-600 anim-spin"></span> }
                  @else { <app-admin-icon [name]="x.kind === 'ok' ? 'check-circle' : 'warning'" cls="h-3.5 w-3.5" /> }
                  {{ x.text }}
                </p>
              }
            </div>

            <div>
              <label class="label" for="sf-name">{{ docType() === 'DNI' ? 'Nombres y apellidos' : 'Razón social' }} <span class="text-red-600">*</span></label>
              <input id="sf-name" class="input" formControlName="name" maxlength="150" placeholder="Ej. Importadora Pacífico SAC"
                     [class.is-invalid]="invalid(f.name)" />
              @if (error(f.name); as e) { <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
            </div>
          </section>

          <!-- Contacto -->
          <section class="space-y-4">
            <h3 class="section-title"><app-admin-icon name="phone" cls="h-4 w-4" /> Contacto</h3>
            <div>
              <label class="label" for="sf-contact">Persona de contacto</label>
              <input id="sf-contact" class="input" formControlName="contactName" maxlength="150" placeholder="Nombre de quien atiende"
                     [class.is-invalid]="invalid(f.contactName)" />
              @if (error(f.contactName); as e) { <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="label" for="sf-phone">Teléfono</label>
                <input id="sf-phone" class="input" formControlName="phone" maxlength="20" inputmode="tel" placeholder="987 654 321"
                       [class.is-invalid]="invalid(f.phone)" />
                @if (error(f.phone); as e) { <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
              </div>
              <div>
                <label class="label" for="sf-email">Correo</label>
                <input id="sf-email" class="input" type="email" formControlName="email" maxlength="150" placeholder="ventas@empresa.pe"
                       [class.is-invalid]="invalid(f.email)" />
                @if (error(f.email); as e) { <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
              </div>
            </div>
            <div>
              <label class="label" for="sf-address">Dirección</label>
              <input id="sf-address" class="input" formControlName="address" maxlength="255" placeholder="Av. / Jr., número, distrito"
                     [class.is-invalid]="invalid(f.address)" />
              @if (error(f.address); as e) { <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p> }
            </div>
          </section>

          <!-- Condiciones -->
          <section class="space-y-4">
            <h3 class="section-title"><app-admin-icon name="clock" cls="h-4 w-4" /> Condiciones comerciales</h3>
            <div>
              <label class="label" for="sf-days">Días de crédito <span class="text-red-600">*</span></label>
              <div class="flex flex-wrap items-center gap-2">
                <input id="sf-days" class="input w-28" type="number" min="0" max="365" step="1" formControlName="creditDays"
                       [class.is-invalid]="invalid(f.creditDays)" />
                @for (d of quickDays; track d) {
                  <button type="button" class="chip" [class.chip-on]="f.creditDays.value === d" (click)="setDays(d)">
                    {{ d === 0 ? 'Contado' : d + ' días' }}
                  </button>
                }
              </div>
              @if (error(f.creditDays); as e) {
                <p class="field-msg text-red-600" animate.enter="anim-rise-in" animate.leave="anim-fade-out">{{ e }}</p>
              } @else {
                <p class="field-hint">Se usa para calcular el vencimiento de las compras al crédito.</p>
              }
            </div>

            <label class="flex cursor-pointer items-center justify-between rounded border border-stone-200 px-4 py-3">
              <span>
                <span class="block text-sm font-medium text-stone-800">Proveedor activo</span>
                <span class="block text-xs text-stone-500">Los inactivos no aparecen al registrar compras.</span>
              </span>
              <input type="checkbox" class="peer sr-only" formControlName="active" />
              <span class="switch" aria-hidden="true"></span>
            </label>
          </section>

          @if (serverError()) {
            <div class="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"
                 animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
              <app-admin-icon name="warning" cls="mt-0.5 h-4 w-4" /> {{ serverError() }}
            </div>
          }
        </div>

        <!-- Pie -->
        <footer class="flex items-center justify-between gap-3 border-t border-stone-200 bg-stone-50 px-6 py-4">
          <p class="text-xs text-stone-500"><span class="text-red-600">*</span> Campos obligatorios</p>
          <div class="flex gap-2">
            <button type="button" class="btn-ghost" (click)="close()">Cancelar</button>
            <button type="submit" class="btn-primary min-w-36" [disabled]="saving() || f.documentNumber.pending">
              @if (saving()) {
                <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> Guardando…
              } @else {
                <app-admin-icon name="check" cls="h-4 w-4" /> {{ supplier() ? 'Guardar cambios' : 'Registrar proveedor' }}
              }
            </button>
          </div>
        </footer>
      </form>
    </aside>
    </div>
  `,
  styles: `
    .section-title {
      display: flex; align-items: center; gap: 0.5rem;
      border-bottom: 1px solid #f5f5f4; padding-bottom: 0.5rem;
      font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #44403c;
    }
    .field-msg { margin-top: 0.35rem; font-size: 12px; }
    .field-hint { margin-top: 0.35rem; font-size: 12px; color: #78716c; }
    .input.is-invalid { border-color: #dc2626 !important; box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.1) !important; }
    .input.is-valid { border-color: #059669 !important; }
    .icon-btn {
      display: inline-flex; height: 2.25rem; width: 2.25rem; align-items: center; justify-content: center;
      border-radius: 4px; color: #57534e; transition: background 0.15s, color 0.15s;
    }
    .icon-btn:hover { background: #f5f5f4; color: #0c0a09; }
    .chip {
      border: 1px solid #d6d3d1; border-radius: 999px; padding: 0.3rem 0.75rem;
      font-size: 12px; font-weight: 500; color: #44403c; transition: all 0.15s;
    }
    .chip:hover { border-color: #a8a29e; }
    .chip-on { border-color: #1c1917; background: #1c1917; color: #fff; }
    .switch {
      position: relative; height: 1.4rem; width: 2.5rem; flex-shrink: 0; border-radius: 999px;
      background: #d6d3d1; transition: background 0.2s;
    }
    .switch::after {
      content: ''; position: absolute; top: 3px; left: 3px; height: calc(1.4rem - 6px); width: calc(1.4rem - 6px);
      border-radius: 999px; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.2); transition: transform 0.2s;
    }
    .peer:checked + .switch { background: #059669; }
    .peer:checked + .switch::after { transform: translateX(1.1rem); }
    .peer:focus-visible + .switch { outline: 2px solid #2563eb; outline-offset: 2px; }
  `,
})
export class SupplierForm {
  private api = inject(ApiService);

  /** Proveedor a editar; null para uno nuevo. */
  readonly supplier = input<Supplier | null>(null);
  /** Centrado como modal (desde otra pantalla) en lugar de panel lateral. */
  readonly modal = input(false);
  /** Texto con el que se abre un proveedor nuevo: si son dígitos va al RUC/DNI, si no a la razón social. */
  readonly prefill = input('');
  readonly saved = output<Supplier>();
  readonly closed = output<void>();
  /** El documento ya existe: el padre puede abrir ese proveedor. */
  readonly openExisting = output<number>();

  protected readonly quickDays = [0, 15, 30, 45, 60];
  protected readonly saving = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly title = computed(() => (this.supplier() ? this.supplier()!.name : 'Nuevo proveedor'));

  protected readonly form = inject(FormBuilder).nonNullable.group({
    documentNumber: ['', {
      validators: [Validators.required, peruDocumentValidator],
      asyncValidators: [supplierDocumentAvailable(this.api, () => this.supplier()?.id ?? null)],
    }],
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(150), noBlank]],
    contactName: ['', [Validators.maxLength(150)]],
    phone: ['', [Validators.pattern(PHONE)]],
    email: ['', [Validators.email, Validators.maxLength(150)]],
    address: ['', [Validators.maxLength(255)]],
    creditDays: [30, [Validators.required, Validators.min(0), Validators.max(365), Validators.pattern(/^\d+$/)]],
    active: [true],
  });
  protected readonly f = this.form.controls;

  /** Estado del documento como señal, para el ícono y el mensaje. */
  private readonly docStatus = toSignal(
    this.f.documentNumber.statusChanges.pipe(startWith(this.f.documentNumber.status), map(() => ({
      status: this.f.documentNumber.status,
      value: this.f.documentNumber.value,
      errors: this.f.documentNumber.errors,
      dirty: this.f.documentNumber.dirty || this.f.documentNumber.touched,
    }))),
    { requireSync: true },
  );

  protected readonly docType = computed(() => documentType(this.docStatus().value.trim()));
  protected readonly docState = computed<'pending' | 'ok' | 'error' | null>(() => {
    const s = this.docStatus();
    if (!s.value) return null;
    if (s.status === 'PENDING') return 'pending';
    if (s.status === 'VALID') return 'ok';
    return s.dirty || s.errors?.['documentTaken'] ? 'error' : null;
  });
  protected readonly docOk = computed(() => this.docState() === 'ok');
  protected readonly docMessage = computed<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(() => {
    const s = this.docStatus();
    const e = s.errors;
    if (s.status === 'PENDING') return { kind: 'info', text: 'Verificando si ya está registrado…' };
    if (e?.['documentTaken']) return { kind: 'error', text: `Ya está registrado como «${e['documentTaken'].name}».` };
    if (e?.['documentUnverified']) return { kind: 'error', text: 'No se pudo verificar el documento. Revisa tu conexión.' };
    if (!s.dirty) return null; // al abrir para editar no se muestra nada hasta que lo cambien
    if (e?.['required']) return { kind: 'error', text: 'Ingresa el RUC o DNI.' };
    if (e?.['documentDigits']) return { kind: 'error', text: 'Solo se permiten dígitos.' };
    if (e?.['documentLength']) return { kind: 'error', text: 'El RUC tiene 11 dígitos y el DNI 8.' };
    if (e?.['rucInvalid']) return { kind: 'error', text: 'RUC no válido: el prefijo o el dígito verificador no corresponden.' };
    if (s.status === 'VALID') return { kind: 'ok', text: `${this.docType()} válido y disponible.` };
    return null;
  });

  /** Consulta a SUNAT para completar razón social y dirección de un proveedor nuevo. */
  protected readonly sunat = signal<{ kind: 'busy' | 'ok' | 'warn'; text: string } | null>(null);
  private sunatDoc = '';

  private fillFromSunat(doc: string) {
    if (this.sunatDoc === doc) return;
    this.sunatDoc = doc;
    this.sunat.set({ kind: 'busy', text: `Buscando ${doc.length === 11 ? 'RUC' : 'DNI'} en SUNAT…` });
    this.api.consultDocument(doc).subscribe({
      next: (r) => {
        if (this.sunatDoc !== doc || this.f.documentNumber.value.trim() !== doc) return;
        const d = r.data;
        if (!r.found || !d) {
          this.sunat.set({ kind: 'warn', text: r.message ?? 'No se encontró en SUNAT: completa los datos a mano.' });
          return;
        }
        this.f.name.setValue(d.name.slice(0, 150));
        this.f.name.markAsDirty();
        if (d.address && !this.f.address.value.trim()) this.f.address.setValue(d.address.slice(0, 255));
        const extra = [d.status, d.condition].filter(Boolean).join(' · ');
        this.sunat.set({ kind: r.warning ? 'warn' : 'ok', text: 'Datos traídos de SUNAT' + (extra ? ` (${extra})` : '') + (r.warning ? ` · ${r.warning}` : '') });
      },
      error: () => this.sunat.set({ kind: 'warn', text: 'No se pudo consultar SUNAT: completa los datos a mano.' }),
    });
  }

  constructor() {
    // Proveedor nuevo con RUC/DNI válido y disponible: se completa con los datos de SUNAT
    effect(() => {
      const ok = this.docOk();
      const doc = this.docStatus().value.trim();
      untracked(() => {
        if (!ok) {
          if (doc !== this.sunatDoc) this.sunat.set(null);
          return;
        }
        if (!this.supplier()) this.fillFromSunat(doc);
      });
    });

    // Carga los datos al abrir (o al cambiar de proveedor)
    effect(() => {
      const s = this.supplier();
      this.serverError.set(null);
      const pre = s ? '' : this.prefill().trim();
      const preDoc = /^\d+$/.test(pre) ? pre.slice(0, 11) : '';
      this.form.reset({
        documentNumber: s?.documentNumber ?? preDoc, name: s?.name ?? (preDoc ? '' : pre), contactName: s?.contactName ?? '',
        phone: s?.phone ?? '', email: s?.email ?? '', address: s?.address ?? '',
        creditDays: s?.creditDays ?? 30, active: s?.active ?? true,
      });
      this.sunatDoc = '';
      this.sunat.set(null);
      if (preDoc) {
        this.f.documentNumber.markAsDirty(); // muestra al toque si es válido o ya existe
        // La validación lanzada por reset() dentro del effect no llega a docStatus: se repite ya montado
        setTimeout(() => this.f.documentNumber.updateValueAndValidity());
      }
    });
  }

  protected invalid(c: AbstractControl) {
    return c.invalid && (c.touched || c.dirty);
  }

  protected error(c: AbstractControl): string | null {
    if (!this.invalid(c) || !c.errors) return null;
    const e = c.errors;
    if (e['required'] || e['blank']) return 'Este campo es obligatorio.';
    if (e['minlength']) return `Escribe al menos ${e['minlength'].requiredLength} caracteres.`;
    if (e['maxlength']) return `Máximo ${e['maxlength'].requiredLength} caracteres.`;
    if (e['email']) return 'Ingresa un correo válido (ej. ventas@empresa.pe).';
    if (e['min']) return `El valor mínimo es ${e['min'].min}.`;
    if (e['max']) return `El valor máximo es ${e['max'].max}.`;
    if (e['pattern']) return c === this.f.phone ? 'Solo números, espacios, guiones y + (6 a 20).' : 'Ingresa un número entero.';
    return 'Valor no válido.';
  }

  protected onlyDigits(ev: Event) {
    const el = ev.target as HTMLInputElement;
    const clean = el.value.replace(/\D/g, '').slice(0, 11);
    if (clean !== el.value) this.f.documentNumber.setValue(clean);
  }

  protected setDays(d: number) {
    this.f.creditDays.setValue(d);
    this.f.creditDays.markAsDirty();
  }

  protected save() {
    this.serverError.set(null);
    if (this.form.invalid || this.form.pending) {
      this.form.markAllAsTouched();
      this.f.documentNumber.markAsDirty();
      this.f.documentNumber.updateValueAndValidity();
      return;
    }
    const v = this.form.getRawValue();
    const body = {
      ...v,
      documentNumber: v.documentNumber.trim(),
      name: v.name.trim(),
      contactName: v.contactName.trim() || undefined,
      phone: v.phone.trim() || undefined,
      email: v.email.trim() || undefined,
      address: v.address.trim() || undefined,
      creditDays: Number(v.creditDays),
    };
    this.saving.set(true);
    this.api.saveSupplier(body, this.supplier()?.id).subscribe({
      next: (s) => {
        this.saving.set(false);
        this.saved.emit(s);
      },
      error: (e) => {
        this.saving.set(false);
        this.serverError.set(errorMessage(e));
      },
    });
  }

  protected close() {
    if (!this.saving()) this.closed.emit();
  }
}

/** Rechaza textos con solo espacios. */
function noBlank(c: AbstractControl) {
  return typeof c.value === 'string' && c.value.length > 0 && !c.value.trim() ? { blank: true } : null;
}
