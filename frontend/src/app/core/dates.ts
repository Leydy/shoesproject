/**
 * Fechas yyyy-MM-dd en hora local.
 * No usar toISOString().slice(0, 10): da la fecha en UTC, y en Perú (UTC-5) desde las 7 pm ya sería el día siguiente.
 */
export function localIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Hoy en hora local. */
export const todayIso = (): string => localIso(new Date());

/** Hoy más n días (n negativo = días atrás). */
export function inDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localIso(d);
}

/** Primer día del mes actual. */
export const firstOfMonthIso = (): string => todayIso().slice(0, 8) + '01';
