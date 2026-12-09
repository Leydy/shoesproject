import { Component, input } from '@angular/core';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { CustomerInfo } from '../../core/models';

/** Crea el formulario de datos del cliente, prellenado con lo último que usó. */
export function customerForm(fb: FormBuilder, saved: CustomerInfo | null, withAddress = true) {
  return fb.nonNullable.group({
    fullName: [saved?.fullName ?? '', [Validators.required, Validators.maxLength(150)]],
    documentNumber: [saved?.documentNumber ?? '', [Validators.required, Validators.pattern(/^(\d{8}|\d{11})$/)]],
    phone: [saved?.phone ?? '', [Validators.required, Validators.pattern(/^[0-9+ ]{6,20}$/)]],
    email: [saved?.email ?? '', [Validators.email]],
    address: [withAddress ? (saved?.address ?? '') : ''],
  });
}

export type CustomerFormGroup = ReturnType<typeof customerForm>;

/** Campos de datos del cliente (nombre, DNI/RUC, teléfono, correo y dirección). */
@Component({
  selector: 'app-customer-fields',
  imports: [ReactiveFormsModule],
  template: `
    <div class="grid gap-3 sm:grid-cols-2" [formGroup]="group()">
      <div class="sm:col-span-2">
        <label class="label" for="cf-name">Nombre o razón social *</label>
        <input id="cf-name" class="input" formControlName="fullName" autocomplete="name" />
      </div>
      <div>
        <label class="label" for="cf-doc">DNI o RUC *</label>
        <input id="cf-doc" class="input" formControlName="documentNumber" inputmode="numeric" maxlength="11" />
        @if (invalid('documentNumber')) {
          <p class="mt-1 text-xs text-red-600">DNI de 8 dígitos o RUC de 11</p>
        }
      </div>
      <div>
        <label class="label" for="cf-phone">Celular / WhatsApp *</label>
        <input id="cf-phone" class="input" formControlName="phone" inputmode="tel" autocomplete="tel" />
        @if (invalid('phone')) {
          <p class="mt-1 text-xs text-red-600">Número no válido</p>
        }
      </div>
      <div [class.sm:col-span-2]="!showAddress()">
        <label class="label" for="cf-email">Correo</label>
        <input id="cf-email" class="input" type="email" formControlName="email" autocomplete="email" />
      </div>
      @if (showAddress()) {
        <div>
          <label class="label" for="cf-address">Dirección / agencia de envío</label>
          <input id="cf-address" class="input" formControlName="address" autocomplete="street-address"
                 placeholder="Distrito, ciudad o agencia" />
        </div>
      }
    </div>
  `,
})
export class CustomerFields {
  readonly group = input.required<FormGroup>();
  readonly showAddress = input(true);

  protected invalid(name: string): boolean {
    const c = this.group().get(name);
    return !!c && c.invalid && (c.dirty || c.touched);
  }
}
