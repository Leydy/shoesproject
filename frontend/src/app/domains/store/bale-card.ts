import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Bale } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { categoryVisual, GRADE_STYLE } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

/** Tarjeta de producto de la vitrina. */
@Component({
  selector: 'app-bale-card',
  imports: [StoreLinkPipe, RouterLink, CurrencyPipe],
  template: `
    @let b = bale();
    <article class="group card flex h-full flex-col overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lg">
      <a [routerLink]="['/fardo', b.id] | store" class="relative block h-44 overflow-hidden bg-gradient-to-br {{ visual().bg }}">
        @if (b.imageUrl) {
          <img [src]="b.imageUrl" [alt]="b.name" loading="lazy"
               class="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
        } @else {
          <span class="flex h-full items-center justify-center text-6xl transition duration-300 group-hover:scale-110">
            {{ visual().emoji }}
          </span>
        }
        <span class="absolute left-2 top-2 rounded-full px-2 py-0.5 text-xs font-bold {{ gradeStyle[b.grade] }}">
          {{ b.grade }}
        </span>
        @if (b.stock === 0) {
          <span class="absolute inset-0 flex items-center justify-center bg-white/70 text-sm font-bold text-slate-700">AGOTADO</span>
        } @else if (b.stock <= 3) {
          <span class="absolute bottom-2 left-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
            ¡Últimos {{ b.stock }}!
          </span>
        }
      </a>
      <button type="button" (click)="shop.toggleFavorite(b.id)"
              [attr.aria-label]="fav() ? 'Quitar de favoritos' : 'Agregar a favoritos'"
              class="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-lg leading-none shadow-sm hover:scale-110">
        {{ fav() ? '❤️' : '🤍' }}
      </button>

      <div class="flex flex-1 flex-col p-4">
        <p class="text-xs text-slate-400">
          <span class="font-mono">{{ b.code }}</span> · {{ b.categoryName }}{{ b.origin ? ' · ' + b.origin : '' }}
        </p>
        <a [routerLink]="['/fardo', b.id] | store" class="mt-1 line-clamp-2 font-semibold hover:text-brand-700">{{ b.name }}</a>
        <p class="mt-1 text-xs text-slate-500">
          @if (b.pairsApprox) { ~{{ b.pairsApprox }} pares }
          @if (b.pairsApprox && b.weightKg) { · }
          @if (b.weightKg) { {{ b.weightKg }} kg }
        </p>
        <div class="mt-auto flex items-end justify-between pt-3">
          <div>
            <p class="text-xl font-extrabold">{{ b.price | currency: 'PEN' : 'S/' : '1.0-2' }}</p>
            @if (b.pairsApprox) {
              <p class="text-[11px] text-slate-400">≈ {{ b.price / b.pairsApprox | currency: 'PEN' : 'S/' : '1.2-2' }} por par</p>
            }
          </div>
          <button class="btn-primary px-3" [disabled]="b.stock === 0" (click)="shop.add(b)" aria-label="Agregar al carrito">
            🛒 <span class="hidden sm:inline">Agregar</span>
          </button>
        </div>
      </div>
    </article>
  `,
  host: { class: 'relative block' },
})
export class BaleCard {
  protected shop = inject(ShopService);
  readonly bale = input.required<Bale>();
  protected readonly gradeStyle = GRADE_STYLE;
  protected readonly visual = computed(() => categoryVisual(this.bale().categoryName));
  protected readonly fav = computed(() => this.shop.isFavorite(this.bale().id));
}
