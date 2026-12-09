/** Calendario de cuotas (compras y ventas al crédito). */
export type Every = 'MES' | 'QUINCENA' | 'SEMANA' | 'DIAS';

export interface PlanRow {
  dueDate: string;
  amount: number;
}

export interface CalendarMonth {
  key: string;
  date: Date;
  cells: { day: number | null; due?: { n: number; amount: number }; issue?: boolean }[];
}

export const WEEK = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

/** Fecha ISO + n periodos. Por mes respeta el fin de mes (31 ene → 28/29 feb). */
export function addPeriods(iso: string, n: number, every: Every, days = 30): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (every === 'MES') {
    const target = new Date(Date.UTC(y, m - 1 + n, 1));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(d, last));
    return target.toISOString().slice(0, 10);
  }
  const step = every === 'QUINCENA' ? 15 : every === 'SEMANA' ? 7 : Math.max(1, days);
  return new Date(Date.UTC(y, m - 1, d + n * step)).toISOString().slice(0, 10);
}

/** Reparte el total en n cuotas iguales; los céntimos que sobran van a la última. */
export function buildPlan(total: number, n: number, first: string, every: Every, days = 30): PlanRow[] {
  if (!first || !(n >= 1) || n > 36 || total <= 0) return [];
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, k) => ({
    dueDate: addPeriods(first, k, every, days),
    amount: (k === n - 1 ? cents - base * (n - 1) : base) / 100,
  }));
}

/** Meses del calendario (máx. 12) con las cuotas y la fecha de emisión marcadas. */
export function calendarMonths(plan: PlanRow[], issue: string): CalendarMonth[] {
  if (!plan.length) return [];
  const due = new Map(plan.map((c, i) => [c.dueDate, { n: i + 1, amount: Number(c.amount) }]));
  const keys = [...new Set([issue, ...plan.map((c) => c.dueDate)].map((d) => d.slice(0, 7)))].sort();
  return keys.slice(0, 12).map((key) => {
    const [y, m] = key.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const lead = (first.getDay() + 6) % 7; // lunes primero
    const days = new Date(y, m, 0).getDate();
    const cells: CalendarMonth['cells'] = Array.from({ length: lead }, () => ({ day: null }));
    for (let d = 1; d <= days; d++) {
      const iso = `${key}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, due: due.get(iso), issue: iso === issue });
    }
    return { key, date: first, cells };
  });
}
