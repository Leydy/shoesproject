import { Component, input, output } from '@angular/core';
import { AdminIcon } from '../../domains/admin/admin-icon';
import { Tooltip } from '../ui/tooltip';

export interface FilterChip {
  key: string;
  label: string;
}

/** «Filtros: [Activos ×] [«juan» ×]  Limpiar todo», debajo de la barra de filtros. */
@Component({
  selector: 'app-filter-chips',
  imports: [AdminIcon, Tooltip],
  template: `
    @if (chips().length) {
      <div class="flex flex-wrap items-center gap-2 border-t border-stone-100 px-3 py-2.5" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
        <span class="text-xs text-stone-500">Filtros:</span>
        @for (c of chips(); track c.key) {
          <span class="filter-chip" animate.enter="anim-pop-in" animate.leave="anim-scale-out">
            {{ c.label }}
            <button type="button" [appTooltip]="'Quitar filtro «' + c.label + '»'" (click)="remove.emit(c.key)"><app-admin-icon name="x" cls="h-3 w-3" /></button>
          </span>
        }
        <button type="button" class="text-xs font-semibold text-stone-700 underline underline-offset-2 hover:text-stone-950" (click)="clearAll.emit()">Limpiar todo</button>
      </div>
    }
  `,
})
export class FilterChips {
  readonly chips = input.required<FilterChip[]>();
  readonly remove = output<string>();
  readonly clearAll = output<void>();
}
