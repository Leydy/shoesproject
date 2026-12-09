import { AbstractControl, AsyncValidatorFn, FormArray, ValidationErrors, ValidatorFn } from '@angular/forms';
import { catchError, map, of, switchMap, timer } from 'rxjs';
import { ApiService } from '../api.service';

/** Prefijo de los códigos automáticos que da el backend: L-000001, L-000002… */
export const LOT_PREFIX = 'L-';
export const LOT_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function lotCode(n: number) {
  return LOT_PREFIX + String(n).padStart(6, '0');
}

/** Número de un código automático (L-000123 → 123); null si es un código escrito a mano. */
export function lotNumber(code: string): number | null {
  const m = /^L-(\d{1,12})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}

/** El código de lote no debe existir ya en otra compra. */
export function lotCodeAvailable(api: ApiService): AsyncValidatorFn {
  return (c: AbstractControl) => {
    const code = String(c.value ?? '').trim();
    if (!code || !LOT_CODE_PATTERN.test(code)) return of(null);
    return timer(400).pipe(
      switchMap(() => api.lotCodeTaken(code)),
      map((taken) => (taken ? { lotTaken: true } : null)),
      catchError(() => of(null)),
    );
  };
}

/** En una línea, los lotes no repiten código. */
export const distinctLots: ValidatorFn = (arr: AbstractControl): ValidationErrors | null => {
  const seen = new Set<string>();
  for (const g of (arr as FormArray).controls) {
    const code = String(g.get('code')?.value ?? '').trim().toUpperCase();
    if (!code) continue;
    if (seen.has(code)) return { duplicateLot: code };
    seen.add(code);
  }
  return null;
};

/** Los lotes de una línea suman exactamente su cantidad. */
export const lotsMatchQuantity: ValidatorFn = (g: AbstractControl): ValidationErrors | null => {
  const qty = Number(g.get('quantity')?.value) || 0;
  const lots = g.get('lots') as FormArray | null;
  if (!lots || !qty) return null;
  const sum = lots.controls.reduce((t, l) => t + (Number(l.get('quantity')?.value) || 0), 0);
  return sum === qty ? null : { lotsSum: { sum, qty } };
};

/** Mensaje del código de lote. */
export function lotCodeError(c: AbstractControl): string | null {
  if (!c.errors || !(c.touched || c.dirty)) return null;
  if (c.errors['required']) return 'Escribe el código del lote.';
  if (c.errors['pattern']) return 'Solo letras, números y . _ / -';
  if (c.errors['maxlength']) return 'Máximo 40 caracteres.';
  if (c.errors['lotTaken']) return 'Ese lote ya existe en otra compra.';
  return null;
}
