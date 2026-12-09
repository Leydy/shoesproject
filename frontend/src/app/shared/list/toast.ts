import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { AdminIcon } from '../../domains/admin/admin-icon';

export type ToastKind = 'ok' | 'warn';

/** Aviso flotante abajo a la derecha. Uso: `toast = new Toaster()` y `<app-toast [toast]="toast.current()" />`. */
export class Toaster {
  readonly current = signal<{ kind: ToastKind; text: string } | null>(null);
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly ms = 3400) {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  show(kind: ToastKind, text: string) {
    clearTimeout(this.timer);
    this.current.set({ kind, text });
    this.timer = setTimeout(() => this.current.set(null), this.ms);
  }

  ok(text: string) {
    this.show('ok', text);
  }

  warn(text: string) {
    this.show('warn', text);
  }
}

@Component({
  selector: 'app-toast',
  imports: [AdminIcon],
  template: `
    @if (toast(); as t) {
      <div class="fixed bottom-6 right-6 z-[70] flex items-center gap-3 rounded-md bg-stone-900 px-4 py-3 text-sm text-white shadow-xl"
           animate.enter="anim-toast-in" animate.leave="anim-sink-out" role="status">
        <span [class.text-emerald-400]="t.kind === 'ok'" [class.text-amber-400]="t.kind !== 'ok'"><app-admin-icon [name]="t.kind === 'ok' ? 'check-circle' : 'warning'" cls="h-5 w-5" /></span>
        {{ t.text }}
      </div>
    }
  `,
})
export class Toast {
  readonly toast = input<{ kind: ToastKind; text: string } | null>(null);
}
