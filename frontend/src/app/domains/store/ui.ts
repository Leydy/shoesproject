import { BALE_GENDERS, BaleGender, BaleGrade } from '../../core/models';

/** Estilo de la etiqueta de calidad. */
export const GRADE_STYLE: Record<BaleGrade, string> = {
  PRIMERA: 'bg-emerald-100 text-emerald-700',
  SEGUNDA: 'bg-sky-100 text-sky-700',
  MIXTO: 'bg-amber-100 text-amber-700',
};

export const GRADE_INFO: Record<BaleGrade, string> = {
  PRIMERA: 'Zapatillas seleccionadas, sin uso o casi nuevas. Ideal para reventa premium.',
  SEGUNDA: 'Uso leve y buen estado general. El mejor equilibrio precio / calidad.',
  MIXTO: 'Surtido de primera y segunda. La opción más económica para empezar.',
};

const VISUALS: { match: RegExp; emoji: string; bg: string }[] = [
  { match: /deport|running|train|basquet/i, emoji: '🏃', bg: 'from-orange-100 to-rose-100' },
  { match: /urban|casual|lifestyle/i, emoji: '🛹', bg: 'from-sky-100 to-indigo-100' },
  { match: /mixt|surt/i, emoji: '🎁', bg: 'from-amber-100 to-lime-100' },
  { match: /niñ|nin|kid|infant/i, emoji: '🧒', bg: 'from-pink-100 to-purple-100' },
  { match: /bota|outdoor|trek/i, emoji: '🥾', bg: 'from-stone-200 to-emerald-100' },
];

/** Ícono y fondo para fardos sin foto, según la categoría. */
export function categoryVisual(categoryName: string | undefined): { emoji: string; bg: string } {
  return VISUALS.find((v) => v.match.test(categoryName ?? '')) ?? { emoji: '👟', bg: 'from-slate-100 to-slate-200' };
}

/** Escapa HTML y aplica un markdown mínimo (**negrita**, *cursiva*, saltos de línea). */
export function miniMarkdown(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\*(.+?)\*/g, '<i>$1</i>')
    .replace(/\n/g, '<br>');
}

export function gradeLabel(g: BaleGrade): string {
  return g.charAt(0) + g.slice(1).toLowerCase();
}

export function genderLabel(g: BaleGender | string | null | undefined): string {
  return BALE_GENDERS.find((x) => x.value === g)?.label ?? '';
}
