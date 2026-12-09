import { AbstractControl, AsyncValidatorFn, ValidationErrors, ValidatorFn } from '@angular/forms';
import { catchError, map, of, switchMap, timer } from 'rxjs';
import { ApiService } from '../api.service';

const RUC_WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
const RUC_PREFIXES = ['10', '15', '16', '17', '20'];

/** RUC válido: 11 dígitos, prefijo de contribuyente y dígito verificador SUNAT (módulo 11). */
export function isValidRuc(ruc: string): boolean {
  if (!/^\d{11}$/.test(ruc) || !RUC_PREFIXES.includes(ruc.slice(0, 2))) return false;
  const sum = RUC_WEIGHTS.reduce((acc, w, i) => acc + Number(ruc[i]) * w, 0);
  let check = 11 - (sum % 11);
  if (check === 10) check = 0;
  if (check === 11) check = 1;
  return check === Number(ruc[10]);
}

/** Tipo según la longitud del número. */
export function documentType(doc: string): 'RUC' | 'DNI' | null {
  return /^\d{11}$/.test(doc) ? 'RUC' : /^\d{8}$/.test(doc) ? 'DNI' : null;
}

/** Validador síncrono: RUC (con dígito verificador) o DNI. */
export const peruDocumentValidator: ValidatorFn = (c: AbstractControl): ValidationErrors | null => {
  const v = String(c.value ?? '').trim();
  if (!v) return null; // lo cubre Validators.required
  if (!/^\d+$/.test(v)) return { documentDigits: true };
  const type = documentType(v);
  if (!type) return { documentLength: true };
  if (type === 'RUC' && !isValidRuc(v)) return { rucInvalid: true };
  return null;
};

/**
 * Validador asíncrono: consulta al backend si el documento ya está registrado en la empresa.
 * Espera 400 ms desde la última tecla (Angular cancela la consulta anterior al cambiar el valor).
 */
export function supplierDocumentAvailable(api: ApiService, excludeId: () => number | null): AsyncValidatorFn {
  return (c: AbstractControl) =>
    timer(400).pipe(
      switchMap(() => api.checkSupplierDocument(String(c.value).trim(), excludeId())),
      map((r) => (r.exists ? { documentTaken: { name: r.supplierName, id: r.supplierId } } : null)),
      catchError(() => of({ documentUnverified: true })),
    );
}

/** Lo escrito es un DNI (8) o un RUC válido (11) que vale la pena buscar en SUNAT; si no, null. */
export function lookupableDocument(text: string): string | null {
  const doc = (text ?? '').replace(/[\s.-]/g, '');
  if (/^\d{8}$/.test(doc)) return doc;
  return /^\d{11}$/.test(doc) && isValidRuc(doc) ? doc : null;
}
