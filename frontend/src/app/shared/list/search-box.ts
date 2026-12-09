import { Component, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminIcon } from '../../domains/admin/admin-icon';
import { Tooltip } from '../ui/tooltip';

/** Buscador con lupa y botón para limpiar. */
@Component({
  selector: 'app-search-box',
  imports: [FormsModule, AdminIcon, Tooltip],
  host: { class: 'relative block min-w-64 flex-1' },
  template: `
    <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
    <input class="input pl-9 pr-9" [placeholder]="placeholder()" [ngModel]="value()" (ngModelChange)="value.set($event)" [attr.aria-label]="placeholder()" />
    @if (value()) {
      <button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700"
              appTooltip="Limpiar búsqueda" (click)="value.set('')" animate.enter="anim-fade-in" animate.leave="anim-fade-out">
        <app-admin-icon name="x" cls="h-4 w-4" />
      </button>
    }
  `,
})
export class SearchBox {
  readonly value = model('');
  readonly placeholder = input('Buscar');
}
