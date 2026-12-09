import { Component, input } from '@angular/core';
import { AdminIcon } from '../../domains/admin/admin-icon';
import { Tooltip } from '../ui/tooltip';

export interface Kpi {
  key: string;
  label: string;
  icon: string;
  value: string | number;
  /** Clase de color del valor (text-red-700…). */
  color?: string;
  sub?: string;
  tip?: string;
  /** Resaltado: su filtro está aplicado. */
  on?: boolean;
  /** Al hacer clic (normalmente aplica o quita un filtro). */
  apply?: () => void;
}

/** Fila de indicadores que filtran al hacer clic, como en Proveedores. */
@Component({
  selector: 'app-kpi-cards',
  imports: [AdminIcon, Tooltip],
  template: `
    <div class="mb-6 grid grid-cols-2 gap-3" [class]="cols()">
      @for (k of items(); track k.key; let i = $index) {
        <button type="button" class="card kpi text-left" [class.kpi-on]="k.on" [class.cursor-default]="!k.apply" (click)="k.apply?.()"
                [appTooltip]="k.tip ?? ''" animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 50">
          <span class="flex items-center justify-between">
            <span class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{{ k.label }}</span>
            <app-admin-icon [name]="k.icon" cls="h-4 w-4 text-stone-400" />
          </span>
          @if (loading()) { <span class="skeleton mt-3 block h-6 w-16"></span> }
          @else { <span class="mt-2 block truncate text-2xl font-bold tracking-tight" [class]="k.color ?? 'text-stone-900'">{{ k.value }}</span> }
          @if (k.sub) { <span class="mt-1 block truncate text-xs text-stone-500">{{ k.sub }}</span> }
        </button>
      }
    </div>
  `,
})
export class KpiCards {
  readonly items = input.required<Kpi[]>();
  readonly loading = input(false);
  readonly cols = input('lg:grid-cols-4');
}
