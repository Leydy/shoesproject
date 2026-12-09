import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Bale } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { MkPrice } from './mk-price';
import { categoryVisual, genderLabel, gradeLabel } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

/**
 * Tarjeta de producto estilo marketplace: foto grande sobre blanco y, debajo, las miniaturas de la galería
 * (al pasar el mouse cambia la foto, y las flechas recorren todas sin entrar a la ficha).
 */
@Component({
  selector: 'app-bale-card',
  imports: [StoreLinkPipe, RouterLink, CurrencyPipe, MkPrice],
  template: `
    @let b = bale();
    @let pics = photos();
    <article class="mk-box mk-lift group flex h-full flex-col overflow-hidden p-3"
             [class.compact]="compact()">
      <!-- Foto -->
      <div class="relative">
        <a [routerLink]="['/fardo', b.id] | store" class="photo block overflow-hidden rounded-xl bg-[#f4f5f7]" [attr.aria-label]="b.name">
          @if (pics.length) {
            <img [src]="pics[current()]" [alt]="b.name + ' · foto ' + (current() + 1)" loading="lazy"
                 class="h-full w-full object-cover mix-blend-multiply transition duration-300 group-hover:scale-[1.03]" />
          } @else {
            <span class="flex h-full items-center justify-center bg-gradient-to-br text-6xl {{ visual().bg }}">{{ visual().emoji }}</span>
          }
          @if (b.stock === 0) {
            <span class="absolute inset-0 flex items-center justify-center bg-white/70 text-sm font-bold text-slate-700">Agotado</span>
          }
        </a>
        @if (pics.length > 1) {
          <button type="button" class="nav left-1" (click)="step(-1)" aria-label="Foto anterior">‹</button>
          <button type="button" class="nav right-1" (click)="step(1)" aria-label="Foto siguiente">›</button>
          <span class="absolute bottom-2 right-2 rounded-full bg-black/50 px-2 text-[11px] text-white backdrop-blur">{{ current() + 1 }}/{{ pics.length }}</span>
        }
        @if (b.stock > 0 && b.stock <= 3) {
          <span class="absolute left-2 top-2 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">🔥 Últimos {{ b.stock }}</span>
        } @else if (b.grade === 'PRIMERA') {
          <span class="absolute left-2 top-2 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-slate-900 shadow backdrop-blur">✦ Primera</span>
        }
        <button type="button" (click)="shop.toggleFavorite(b.id)" [attr.aria-label]="fav() ? 'Quitar de favoritos' : 'Agregar a favoritos'"
                class="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/80 text-base shadow-sm backdrop-blur transition hover:scale-110">
          {{ fav() ? '❤️' : '🤍' }}
        </button>
      </div>

      <!-- Miniaturas: al pasar el mouse cambia la foto -->
      @if (pics.length > 1) {
        <div class="mt-2 flex gap-1.5" (mouseleave)="hover.set(null)">
          @for (src of pics.slice(0, thumbs()); track $index; let i = $index) {
            <button type="button" class="thumb" [class.on]="i === current()" (mouseenter)="hover.set(i)" (click)="pick.set(i)"
                    [attr.aria-label]="'Ver foto ' + (i + 1)">
              <img [src]="src" alt="" loading="lazy" class="h-full w-full object-cover" />
            </button>
          }
          @if (pics.length > thumbs()) {
            <a [routerLink]="['/fardo', b.id] | store" class="thumb flex items-center justify-center text-[11px] font-semibold text-slate-600">+{{ pics.length - thumbs() }}</a>
          }
        </div>
      }

      <!-- Datos -->
      <div class="mt-2 flex flex-1 flex-col">
        @if (b.brands) { <p class="truncate text-[11.5px] font-semibold uppercase tracking-wide text-[var(--mk-link)]">{{ b.brands }}</p> }
        <a [routerLink]="['/fardo', b.id] | store" class="line-clamp-2 text-[15px] font-medium leading-snug text-[#0f1111] hover:text-[var(--mk-link-hover)]">{{ b.name }}</a>
        <div class="mt-1 flex flex-wrap gap-1 text-[11px]">
          <span class="tagp">{{ gradeLabel(b.grade) }}</span>
          @if (b.gender) { <span class="tagp">{{ genderLabel(b.gender) }}</span> }
          @if (b.sizeRange) { <span class="tagp">T. {{ b.sizeRange }}</span> }
          @if (b.origin) { <span class="tagp">{{ b.origin }}</span> }
        </div>
        <div class="mt-1.5 flex items-baseline gap-2">
          <app-mk-price [value]="b.price" [size]="compact() ? 22 : 26" />
          @if (b.pairsApprox) {
            <span class="text-[12px] text-slate-500">({{ b.price / b.pairsApprox | currency: 'PEN' : 'S/ ' : '1.2-2' }}/par)</span>
          }
        </div>
        @if (!compact()) {
          <p class="mt-1 text-[12px] text-slate-600">
            @if (b.pairsApprox) { ~{{ b.pairsApprox }} pares }
            @if (b.pairsApprox && b.weightKg) { · }
            @if (b.weightKg) { {{ b.weightKg }} kg }
            @if (b.colors) { · {{ b.colors }} }
          </p>
          <p class="mt-1 text-[12px]">Envío a <b>todo el Perú</b> · <span class="text-slate-600">reserva gratis {{ shop.info()?.reservationHours ?? 48 }} h</span></p>
          @if (b.stock > 3) { <p class="text-[12px] text-[var(--mk-ok)]">Disponible</p> }
          @else if (b.stock > 0) { <p class="text-[12px] font-semibold text-[var(--mk-deal)]">Solo quedan {{ b.stock }}: pídelo pronto</p> }
        }
        <div class="mt-auto pt-3">
          <button class="mk-btn mk-btn-cart w-full" [disabled]="b.stock === 0" (click)="shop.add(b)">
            {{ b.stock === 0 ? 'Agotado' : 'Agregar al carrito' }}
          </button>
        </div>
      </div>
    </article>
  `,
  styles: `
    .photo { position: relative; aspect-ratio: 1 / 1; }
    .compact .photo { aspect-ratio: 4 / 3.4; }
    .nav {
      position: absolute; top: 50%; display: flex; height: 2rem; width: 2rem; transform: translateY(-50%);
      align-items: center; justify-content: center; border-radius: 999px; background: rgba(255, 255, 255, 0.92);
      font-size: 1.4rem; line-height: 1; color: #0f1111; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); opacity: 0; transition: opacity 0.15s;
    }
    article:hover .nav, .nav:focus-visible { opacity: 1; }
    .tagp { border-radius: 999px; background: #f1f5f9; padding: 0.05rem 0.5rem; font-weight: 600; color: #475569; }
    .thumb { height: 2.4rem; width: 2.4rem; flex-shrink: 0; overflow: hidden; border-radius: 8px; border: 1px solid #e2e8f0; background: #f7f7f7; transition: transform 0.15s; }
    .thumb:hover { transform: translateY(-2px); }
    .thumb.on { border: 2px solid #f97316; box-shadow: 0 0 0 3px rgba(249, 115, 22, 0.18); }
  `,
  host: { class: 'block h-full' },
})
export class BaleCard {
  protected shop = inject(ShopService);
  readonly bale = input.required<Bale>();
  /** Versión reducida (carruseles de la portada). */
  readonly compact = input(false);
  /** Miniaturas visibles: 5 en la grilla, 3 en los carruseles. */
  protected readonly thumbs = computed(() => (this.compact() ? 3 : 5));
  protected readonly gradeLabel = gradeLabel;
  protected readonly genderLabel = genderLabel;

  protected readonly photos = computed(() => this.shop.photos(this.bale()));
  /** Foto elegida con clic o flechas; la del mouse manda mientras está encima. */
  protected readonly pick = signal(0);
  protected readonly hover = signal<number | null>(null);
  protected readonly current = computed(() => {
    const n = this.photos().length;
    const i = this.hover() ?? this.pick();
    return n ? Math.min(i, n - 1) : 0;
  });
  protected readonly visual = computed(() => categoryVisual(this.bale().categoryName));
  protected readonly fav = computed(() => this.shop.isFavorite(this.bale().id));

  protected step(d: number) {
    const n = this.photos().length;
    if (n) this.pick.set((this.current() + d + n) % n);
    this.hover.set(null);
  }
}
