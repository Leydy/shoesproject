import { Component, input, output } from '@angular/core';
import { AdminIcon } from '../../domains/admin/admin-icon';

/** Confirmación modal (eliminar, anular…), en lugar de confirm() del navegador. */
@Component({
  selector: 'app-confirm-dialog',
  imports: [AdminIcon],
  host: { '(document:keydown.escape)': 'cancel.emit()' },
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div class="absolute inset-0 bg-stone-900/40" animate.enter="anim-fade-in" (click)="cancel.emit()"></div>
      <div class="relative w-full max-w-md rounded-md bg-white p-6 shadow-2xl" animate.enter="anim-scale-in" role="alertdialog" aria-modal="true">
        <div class="flex gap-4">
          <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full" [class]="danger() ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'">
            <app-admin-icon [name]="icon()" cls="h-5 w-5" />
          </span>
          <div class="min-w-0">
            <h2 class="text-lg font-bold text-stone-900">{{ title() }}</h2>
            <div class="mt-1 text-sm text-stone-600"><ng-content /></div>
          </div>
        </div>
        <div class="mt-6 flex justify-end gap-2">
          <button type="button" class="btn-ghost" (click)="cancel.emit()">Cancelar</button>
          <button type="button" class="btn text-white" [class]="danger() ? '!bg-red-600 hover:!bg-red-700' : '!bg-stone-900 hover:!bg-stone-800'"
                  [disabled]="busy() || disabled()" (click)="confirm.emit()">
            @if (busy()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
            {{ confirmText() }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class ConfirmDialog {
  readonly title = input.required<string>();
  readonly confirmText = input('Eliminar');
  readonly icon = input('trash');
  readonly danger = input(true);
  readonly busy = input(false);
  readonly disabled = input(false);
  readonly confirm = output<void>();
  readonly cancel = output<void>();
}
