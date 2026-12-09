import { Component, computed, input } from '@angular/core';

/** Precio con los céntimos en superíndice: S/ 1,250⁹⁰. */
@Component({
  selector: 'app-mk-price',
  template: `<span class="mk-price" [style.font-size.px]="size()" [attr.aria-label]="'S/ ' + label()">
    <span class="cur">S/</span><span class="int">{{ parts().int }}</span><span class="dec">{{ parts().dec }}</span>
  </span>`,
  host: { class: 'inline-flex' },
})
export class MkPrice {
  readonly value = input.required<number>();
  readonly size = input(28);
  protected readonly parts = computed(() => {
    const [int, dec] = (Math.round((this.value() ?? 0) * 100) / 100).toFixed(2).split('.');
    return { int: Number(int).toLocaleString('es-PE'), dec };
  });
  protected readonly label = computed(() => (this.value() ?? 0).toFixed(2));
}
