import { DOCUMENT } from '@angular/common';
import { Directive, ElementRef, inject, input, OnDestroy } from '@angular/core';

/**
 * Tooltip accesible: aparece al pasar el mouse o enfocar con teclado. Se dibuja en el <body> con posición fija,
 * así no lo recortan las tablas con scroll. Uso: <button appTooltip="Editar proveedor">…</button>
 */
@Directive({
  selector: '[appTooltip]',
  host: {
    '[attr.aria-label]': 'appTooltip()',
    '(mouseenter)': 'show()',
    '(focusin)': 'show()',
    '(mouseleave)': 'hide()',
    '(focusout)': 'hide()',
    '(click)': 'hide()',
  },
})
export class Tooltip implements OnDestroy {
  readonly appTooltip = input.required<string>();
  readonly tooltipPosition = input<'top' | 'bottom'>('top');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly doc = inject(DOCUMENT);
  private tip: HTMLElement | null = null;

  show() {
    const text = this.appTooltip();
    if (!text || this.tip) return;
    const tip = this.doc.createElement('div');
    tip.className = 'app-tooltip';
    tip.setAttribute('role', 'tooltip');
    tip.textContent = text;
    this.doc.body.appendChild(tip);

    const r = this.host.nativeElement.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const below = this.tooltipPosition() === 'bottom' || r.top - t.height - 8 < 0;
    const left = Math.min(Math.max(r.left + r.width / 2 - t.width / 2, 6), window.innerWidth - t.width - 6);
    tip.style.left = `${left}px`;
    tip.style.top = `${below ? r.bottom + 8 : r.top - t.height - 8}px`;
    tip.classList.add(below ? 'is-below' : 'is-above');
    this.tip = tip;
  }

  hide() {
    this.tip?.remove();
    this.tip = null;
  }

  ngOnDestroy() {
    this.hide();
  }
}
