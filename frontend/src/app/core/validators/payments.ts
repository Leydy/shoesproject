import { AbstractControl, AsyncValidatorFn, FormArray, ValidationErrors, ValidatorFn } from '@angular/forms';
import { catchError, map, of, switchMap, timer } from 'rxjs';
import { ApiService } from '../api.service';
import { PaymentMethodConfig } from '../models';

/** Forma de pago elegida en el grupo del control (hermano «paymentMethodId»). */
function methodOf(c: AbstractControl, methods: () => PaymentMethodConfig[]): PaymentMethodConfig | undefined {
  const id = Number(c.parent?.get('paymentMethodId')?.value);
  return methods().find((m) => m.id === id);
}

/** El n.° de operación es obligatorio si la forma de pago lo pide (Yape, transferencia…). */
export function operationRequired(methods: () => PaymentMethodConfig[]): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const m = methodOf(c, methods);
    return m?.requiresReference && !String(c.value ?? '').trim() ? { operationRequired: true } : null;
  };
}

/** Consulta al backend si el n.° de operación ya se registró con esa forma de pago. */
export function operationAvailable(api: ApiService, methods: () => PaymentMethodConfig[]): AsyncValidatorFn {
  return (c: AbstractControl) => {
    const ref = String(c.value ?? '').trim();
    const m = methodOf(c, methods);
    if (!ref || !m?.requiresReference) return of(null);
    return timer(400).pipe(
      switchMap(() => api.checkOperationNumber(m.id, ref)),
      map((r) => (r.exists ? { operationTaken: { message: r.message } } : null)),
      catchError(() => of(null)),
    );
  };
}

/** En una lista de pagos, la misma forma de pago no puede repetir n.° de operación. */
export const distinctOperations: ValidatorFn = (arr: AbstractControl): ValidationErrors | null => {
  const rows = (arr as FormArray).controls;
  const seen = new Map<string, number>();
  let dup: string | null = null;
  rows.forEach((g, i) => {
    const ref = String(g.get('reference')?.value ?? '').trim().toUpperCase();
    if (!ref) return;
    const key = g.get('paymentMethodId')?.value + '|' + ref;
    if (seen.has(key)) dup = ref;
    else seen.set(key, i);
  });
  return dup ? { duplicateOperation: dup } : null;
};

/** Mensaje de error de un n.° de operación. */
export function operationError(c: AbstractControl): string | null {
  if (!c.errors || !(c.touched || c.dirty)) return null;
  if (c.errors['operationRequired']) return 'Ingresa el n.° de operación.';
  if (c.errors['operationTaken']) return c.errors['operationTaken'].message;
  return null;
}
