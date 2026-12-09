import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminIcon } from '../../domains/admin/admin-icon';
import { Tooltip } from '../ui/tooltip';
import { pageWindow } from './client-list';

/** Pie de tabla: «Mostrando 1–10 de 52», filas por página y páginas con «…». */
@Component({
  selector: 'app-pager',
  imports: [FormsModule, AdminIcon, Tooltip],
  template: `
    <div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-4 py-3 text-sm">
      <div class="flex items-center gap-3 text-stone-600">
        <span>
          @if (total()) { Mostrando <b class="text-stone-900">{{ from() }}–{{ to() }}</b> de <b class="text-stone-900">{{ total() }}</b>{{ noun() ? ' ' + noun() : '' }} }
          @else { Sin resultados }
          <ng-content />
        </span>
        <span class="hidden h-4 w-px bg-stone-300 sm:block"></span>
        <label class="hidden items-center gap-2 sm:flex">
          Filas
          <select class="input w-auto !py-1" [ngModel]="size()" (ngModelChange)="sizeChange.emit(+$event)">
            @for (n of sizes(); track n) { <option [ngValue]="n">{{ n }}</option> }
          </select>
        </label>
      </div>
      @if (totalPages() > 1) {
        <nav class="flex items-center gap-1" aria-label="Paginación">
          <button type="button" class="pg" [disabled]="page() === 0" (click)="pageChange.emit(0)" appTooltip="Primera página"><app-admin-icon name="chevron-first" cls="h-4 w-4" /></button>
          <button type="button" class="pg" [disabled]="page() === 0" (click)="pageChange.emit(page() - 1)" appTooltip="Página anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
          @for (p of pages(); track $index) {
            @if (p === -1) { <span class="px-1 text-stone-400">…</span> }
            @else { <button type="button" class="pg" [class.pg-on]="p === page()" (click)="pageChange.emit(p)" [attr.aria-current]="p === page() ? 'page' : null">{{ p + 1 }}</button> }
          }
          <button type="button" class="pg" [disabled]="page() >= totalPages() - 1" (click)="pageChange.emit(page() + 1)" appTooltip="Página siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
          <button type="button" class="pg" [disabled]="page() >= totalPages() - 1" (click)="pageChange.emit(totalPages() - 1)" appTooltip="Última página"><app-admin-icon name="chevron-last" cls="h-4 w-4" /></button>
        </nav>
      }
    </div>
  `,
})
export class Pager {
  /** Página actual (desde 0). */
  readonly page = input.required<number>();
  readonly size = input.required<number>();
  readonly total = input.required<number>();
  readonly sizes = input<number[]>([10, 20, 50, 100]);
  /** «cliente(s)», «venta(s)»… */
  readonly noun = input<string>('');
  readonly pageChange = output<number>();
  readonly sizeChange = output<number>();

  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
  protected readonly from = computed(() => (this.total() ? this.page() * this.size() + 1 : 0));
  protected readonly to = computed(() => Math.min((this.page() + 1) * this.size(), this.total()));
  protected readonly pages = computed(() => pageWindow(this.totalPages(), this.page()));
}
