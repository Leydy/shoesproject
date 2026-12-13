import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, errorMessage, mediaUrl } from '../../core/api.service';
import { Bale, Inquiry, Reservation } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { BaleCard } from './bale-card';
import { CustomerFields, customerForm } from './customer-fields';
import { MkPrice } from './mk-price';
import { categoryVisual, genderLabel, GRADE_STYLE, gradeLabel } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

type Panel = 'none' | 'reserve' | 'ask';

/** Ficha del fardo: detalle, compra, reserva y preguntas. */
@Component({
  selector: 'app-bale-detail-page',
  imports: [StoreLinkPipe, RouterLink, CurrencyPipe, DatePipe, FormsModule, ReactiveFormsModule, BaleCard, CustomerFields, MkPrice],
  host: { '(document:keydown)': 'onKey($event)' },
  template: `
    <div class="mx-auto max-w-[1500px] px-4 py-4">
      <nav class="mb-3 text-[12px] text-slate-600">
        <a [routerLink]="'/' | store" class="mk-link">Inicio</a> ›
        @if (bale(); as b) {
          <a [routerLink]="'/' | store" [queryParams]="{ cat: b.categoryId }" class="mk-link">{{ b.categoryName }}</a> ›
          <span class="text-slate-700">{{ b.code }}</span>
        }
      </nav>

      @if (notFound()) {
        <div class="card p-10 text-center">
          <p class="text-4xl">😕</p>
          <p class="mt-2 font-semibold">Este fardo no existe o ya no está disponible</p>
          <a [routerLink]="'/' | store" class="btn-primary mt-4">Volver al catálogo</a>
        </div>
      } @else if (bale(); as b) {
        <div class="mk-box grid gap-6 p-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_18rem] lg:p-6">
          <!-- Galería: miniaturas verticales + foto principal con zoom -->
          <div class="relative z-20 lg:sticky lg:top-32 lg:self-start">
            <div class="flex gap-3">
              @if (gallery().length > 1) {
                <div class="hidden max-h-[30rem] w-14 shrink-0 flex-col gap-2 overflow-y-auto pr-0.5 sm:flex">
                  @for (src of gallery(); track $index; let i = $index) {
                    <button type="button" class="dthumb" [class.on]="i === selected()" (mouseenter)="selected.set(i)" (click)="selected.set(i)"
                            [attr.aria-label]="'Ver foto ' + (i + 1)">
                      <img [src]="src" alt="" class="h-full w-full object-cover" loading="lazy" />
                    </button>
                  }
                </div>
              }
              <div class="relative min-w-0 flex-1">
                @if (mainImage(); as src) {
                  <div class="main relative aspect-square cursor-zoom-in overflow-hidden rounded bg-[#f7f7f7]"
                       (mousemove)="zoomAt($event)" (mouseleave)="zoom.set(null)" (click)="openViewer()"
                       (touchstart)="touchX = $event.touches[0].clientX" (touchend)="swipe($event.changedTouches[0].clientX)">
                    <img [src]="src" [alt]="b.name + ' · foto ' + (selected() + 1)" class="h-full w-full object-cover" />
                    @if (zoom(); as z) {
                      <span class="lens pointer-events-none absolute hidden border border-slate-400 bg-white/30 lg:block"
                            [style.left.%]="z.x - 20" [style.top.%]="z.y - 20"></span>
                    }
                  </div>
                  @if (gallery().length > 1) {
                    <button type="button" class="dnav left-1.5" (click)="step(-1)" aria-label="Foto anterior">‹</button>
                    <button type="button" class="dnav right-1.5" (click)="step(1)" aria-label="Foto siguiente">›</button>
                  }
                  <!-- Panel de zoom (escritorio) -->
                  @if (zoom(); as z) {
                    <div class="zoom-pane pointer-events-none absolute left-[calc(100%+1rem)] top-0 z-20 hidden aspect-square w-[115%] overflow-hidden rounded border border-slate-300 bg-white shadow-2xl lg:block"
                         [style.background-image]="'url(' + src + ')'" [style.background-position]="z.x + '% ' + z.y + '%'"></div>
                  }
                } @else {
                  <div class="flex aspect-square items-center justify-center rounded bg-gradient-to-br text-[8rem] {{ visual().bg }}">{{ visual().emoji }}</div>
                }
                <button (click)="shop.toggleFavorite(b.id)" class="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-white text-lg shadow"
                        [attr.aria-label]="shop.isFavorite(b.id) ? 'Quitar de favoritos' : 'Agregar a favoritos'">
                  {{ shop.isFavorite(b.id) ? '❤️' : '🤍' }}
                </button>
              </div>
            </div>
            @if (gallery().length > 1) {
              <!-- Miniaturas en móvil -->
              <div class="mt-2 flex gap-2 overflow-x-auto sm:hidden">
                @for (src of gallery(); track $index; let i = $index) {
                  <button type="button" class="dthumb" [class.on]="i === selected()" (click)="selected.set(i)" [attr.aria-label]="'Ver foto ' + (i + 1)">
                    <img [src]="src" alt="" class="h-full w-full object-cover" loading="lazy" />
                  </button>
                }
              </div>
              <p class="mt-2 text-center text-[12px] text-slate-500">
                <span class="hidden lg:inline">Pasa el mouse sobre la foto para acercar · </span>
                <button class="mk-link" (click)="openViewer()">Ver las {{ gallery().length }} fotos en grande</button>
              </p>
            }
          </div>

          <!-- Información (todo sale del fardo) -->
          <div class="min-w-0">
            @if (b.brands) { <p class="text-[13px] font-semibold uppercase tracking-wide text-[var(--mk-link)]">{{ b.brands }}</p> }
            <h1 class="mt-0.5 text-[26px] font-semibold leading-tight tracking-tight text-[#0f1111]">{{ b.name }}</h1>
            <div class="mt-2 flex flex-wrap items-center gap-1.5 text-[12px]">
              <span class="chip {{ gradeStyle[b.grade] }}">{{ gradeLabel(b.grade) }}</span>
              <a [routerLink]="'/' | store" [queryParams]="{ cat: b.categoryId }" class="chip chip-link">{{ b.categoryName }}</a>
              @if (b.gender) { <span class="chip">{{ genderLabel(b.gender) }}</span> }
              @if (b.sizeRange) { <span class="chip">Tallas {{ b.sizeRange }}</span> }
              <span class="chip font-mono">{{ b.code }}</span>
            </div>

            <div class="price-card mt-4">
              <div class="flex flex-wrap items-end gap-x-3 gap-y-1">
                <app-mk-price [value]="b.price" [size]="34" />
                @if (b.pairsApprox) {
                  <span class="mb-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[12px] font-semibold text-emerald-700">
                    {{ b.price / b.pairsApprox | currency: 'PEN' : 'S/ ' : '1.2-2' }} por par
                  </span>
                }
              </div>
              @if (b.minPrice != null && b.minPrice < b.price) {
                <p class="mt-1 text-[12.5px] text-slate-600">Precio de lista vigente. Por volumen o cliente frecuente, desde
                  <b>{{ b.minPrice | currency: 'PEN' : 'S/ ' : '1.2-2' }}</b>: <a [routerLink]="'/contacto' | store" class="mk-link">consúltanos</a>.</p>
              } @else {
                <p class="mt-1 text-[12.5px] text-slate-600">Precio de lista vigente por fardo completo.</p>
              }
            </div>

            <h2 class="mt-6 text-[17px] font-bold">Detalles del producto</h2>
            <dl class="specs mt-2">
              @for (s of specs(); track s.label) {
                <div><dt>{{ s.label }}</dt><dd>{{ s.value }}</dd></div>
              }
            </dl>

            @if (highlights().length) {
              <h2 class="mt-6 text-[17px] font-bold">Acerca de este fardo</h2>
              <ul class="about mt-2">
                @for (h of highlights(); track $index) { <li>{{ h }}</li> }
              </ul>
            }
            @if (b.description) {
              <h2 class="mt-6 text-[17px] font-bold">Descripción</h2>
              <p class="mt-1.5 whitespace-pre-line text-[14px] leading-relaxed text-slate-700">{{ b.description }}</p>
            }
          </div>

          <!-- Caja de compra -->
          <div class="lg:sticky lg:top-32 lg:self-start">
            <div class="rounded-lg border border-[#d5d9d9] p-4">
              <app-mk-price [value]="b.price" [size]="26" />
              <p class="mt-2 text-[14px]">Envío a <b>todo el Perú</b></p>
              <p class="text-[13px] text-slate-600">o recógelo en tienda: {{ shop.info()?.address }}</p>
              @if (b.stock > 3) { <p class="mt-3 text-[18px] text-[var(--mk-ok)]">Disponible</p> }
              @else if (b.stock > 0) { <p class="mt-3 text-[16px] text-[var(--mk-deal)]">Solo quedan {{ b.stock }} en stock</p> }
              @else { <p class="mt-3 text-[18px] text-[var(--mk-deal)]">Agotado por ahora</p> }

              @if (b.stock > 0) {
                <label class="mt-3 flex items-center gap-2 text-[13px]">Cantidad:
                  <select class="qty-sel" [ngModel]="qty()" (ngModelChange)="qty.set(+$event)" aria-label="Cantidad">
                    @for (n of qtyOptions(); track n) { <option [ngValue]="n">{{ n }}</option> }
                  </select>
                </label>
                <button class="mk-btn mk-btn-cart mt-3 w-full" (click)="shop.add(b, qty())">Agregar al carrito</button>
                <button class="mk-btn mk-btn-buy mt-2 w-full" (click)="buyNow(b)">Comprar ahora</button>
                @if (inCart()) {
                  <p class="mt-2 text-[12px] text-slate-600">Ya tienes {{ inCart() }} en el carrito · <a [routerLink]="'/carrito' | store" class="mk-link">ver carrito</a></p>
                }
              }
              <dl class="mt-3 grid grid-cols-[5.5rem_1fr] gap-y-1 text-[12px]">
                <dt class="text-slate-500">Vendido por</dt><dd>{{ shop.info()?.name }}</dd>
                <dt class="text-slate-500">Pagos</dt><dd>{{ shop.info()?.paymentMethods?.join(' · ') }}</dd>
              </dl>
              <hr class="my-3 border-slate-200" />
              <button class="mk-btn mk-btn-plain w-full" [disabled]="b.stock === 0" (click)="openPanel('reserve')">⏳ Reservar {{ shop.info()?.reservationHours ?? 48 }} h gratis</button>
              <button class="mk-btn mk-btn-plain mt-2 w-full" (click)="openPanel('ask')">❓ Hacer una pregunta</button>
              <a [href]="shop.whatsappLink('Hola, me interesa el fardo ' + b.code + ' - ' + b.name)" target="_blank" rel="noopener"
                 class="mk-link mt-2 block text-center text-[13px]">💬 Consultar por WhatsApp</a>
            </div>
          </div>
        </div>

        <!-- Reserva / pregunta -->
        @if (panel() !== 'none') {
          <div class="mk-box mt-4 p-5" id="panel">
            <!-- Reserva -->
            @if (panel() === 'reserve') {
              @if (reservation(); as r) {
                <p class="text-lg font-bold text-[var(--mk-ok)]">✔ ¡Reserva registrada!</p>
                <p class="mt-1 text-sm">Tu código es <b class="font-mono text-base">{{ r.code }}</b>. Te apartamos
                  {{ r.quantity }} × {{ r.baleName }} hasta el <b>{{ r.expiresAt | date: "EEEE d 'de' MMMM, HH:mm" }}</b>.</p>
                <p class="mt-2 text-sm text-slate-600">Para concretarla, escríbenos o acércate a la tienda con tu código.</p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <a class="mk-btn mk-btn-cart" target="_blank" rel="noopener"
                     [href]="shop.whatsappLink('Hola, tengo la reserva ' + r.code + ' y quiero concretarla')">💬 Concretar por WhatsApp</a>
                  <a class="mk-btn mk-btn-plain" [routerLink]="'/seguimiento' | store" [queryParams]="{ code: r.code }">Ver seguimiento</a>
                </div>
              } @else {
                <p class="text-[18px] font-bold">Reservar este fardo</p>
                <p class="mb-3 text-[13px] text-slate-600">Lo apartamos {{ shop.info()?.reservationHours ?? 48 }} horas sin costo ni compromiso.
                  Si no lo concretas en ese plazo, vuelve a estar disponible.</p>
                <form (ngSubmit)="reserve(b)">
                  <app-customer-fields [group]="reserveForm" [showAddress]="false" />
                  <div class="mt-3 flex flex-wrap items-end gap-3">
                    <div>
                      <label class="label" for="rq">Cantidad</label>
                      <select id="rq" class="input w-24" [(ngModel)]="reserveQty" name="rq">
                        @for (n of reserveOptions(); track n) { <option [ngValue]="n">{{ n }}</option> }
                      </select>
                    </div>
                    <input class="input flex-1" placeholder="Comentario (opcional)" [(ngModel)]="reserveNotes" name="rn" maxlength="500" />
                  </div>
                  @if (error()) { <p class="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
                  <div class="mt-3 flex gap-2">
                    <button class="mk-btn mk-btn-cart" [disabled]="reserveForm.invalid || busy()">{{ busy() ? 'Reservando…' : 'Confirmar reserva' }}</button>
                    <button type="button" class="mk-btn mk-btn-plain" (click)="panel.set('none')">Cancelar</button>
                  </div>
                </form>
              }
            }

            <!-- Pregunta -->
            @if (panel() === 'ask') {
              @if (inquiry(); as q) {
                <p class="text-lg font-bold text-[var(--mk-ok)]">✔ ¡Pregunta enviada!</p>
                <p class="mt-1 text-sm">Código <b class="font-mono">{{ q.code }}</b>. Te responderemos pronto; puedes ver la
                  respuesta en <a [routerLink]="'/seguimiento' | store" [queryParams]="{ code: q.code }" class="mk-link">Seguimiento</a> con tu correo.</p>
              } @else {
                <p class="mb-3 text-[18px] font-bold">Pregunta sobre {{ b.code }}</p>
                <form class="grid gap-3 sm:grid-cols-2" [formGroup]="askForm" (ngSubmit)="ask(b)">
                  <input class="input" placeholder="Tu nombre *" formControlName="name" />
                  <input class="input" type="email" placeholder="Tu correo *" formControlName="email" />
                  <textarea class="input sm:col-span-2" rows="3" formControlName="message"
                            placeholder="Ej.: ¿Qué tallas trae? ¿Tienen más fotos del contenido?"></textarea>
                  @if (error()) { <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-2">{{ error() }}</p> }
                  <div class="flex gap-2 sm:col-span-2">
                    <button class="mk-btn mk-btn-cart" [disabled]="askForm.invalid || busy()">Enviar pregunta</button>
                    <button type="button" class="mk-btn mk-btn-plain" (click)="panel.set('none')">Cancelar</button>
                  </div>
                </form>
              }
            }
          </div>
        }

        @if (related().length) {
          <section class="mk-box mt-4 p-5">
            <h2 class="mk-h2 mb-3">Productos relacionados</h2>
            <div class="mk-scroll">
              @for (r of related(); track r.id) { <div class="w-[13.5rem]"><app-bale-card [bale]="r" [compact]="true" /></div> }
            </div>
          </section>
        }
      } @else {
        <div class="mk-box h-[32rem] animate-pulse"></div>
      }
    </div>

    <!-- Visor a pantalla completa -->
    @if (viewer() && bale(); as b) {
      <div class="fixed inset-0 z-[60] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Fotos del fardo" animate.enter="anim-fade-in">
        <header class="flex items-center gap-4 border-b border-slate-200 px-5 py-3">
          <p class="min-w-0 flex-1 truncate text-[15px] font-semibold">{{ b.name }}</p>
          <span class="text-[13px] text-slate-500">{{ selected() + 1 }} de {{ gallery().length }}</span>
          <button class="text-2xl leading-none text-slate-600 hover:text-black" (click)="viewer.set(false)" aria-label="Cerrar">✕</button>
        </header>
        <div class="flex min-h-0 flex-1">
          <div class="relative flex min-w-0 flex-1 items-center justify-center bg-white p-4"
               (touchstart)="touchX = $event.touches[0].clientX" (touchend)="swipe($event.changedTouches[0].clientX)">
            <img [src]="mainImage()" [alt]="b.name" class="max-h-full max-w-full object-contain" />
            @if (gallery().length > 1) {
              <button class="vnav left-3" (click)="step(-1)" aria-label="Foto anterior">‹</button>
              <button class="vnav right-3" (click)="step(1)" aria-label="Foto siguiente">›</button>
            }
          </div>
          <aside class="hidden w-72 shrink-0 overflow-y-auto border-l border-slate-200 p-4 md:block">
            <p class="mb-3 text-[13px] font-semibold text-slate-600">Fotos del fardo</p>
            <div class="grid grid-cols-3 gap-2">
              @for (src of gallery(); track $index; let i = $index) {
                <button type="button" class="vthumb" [class.on]="i === selected()" (click)="selected.set(i)" [attr.aria-label]="'Ver foto ' + (i + 1)">
                  <img [src]="src" alt="" class="h-full w-full object-cover" loading="lazy" />
                </button>
              }
            </div>
          </aside>
        </div>
      </div>
    }
  `,
  styles: `
    .dthumb { height: 3.4rem; width: 3.4rem; flex-shrink: 0; overflow: hidden; border-radius: 6px; border: 1px solid #d5d9d9; background: #f7f7f7; }
    .dthumb.on { border: 2px solid #e77600; box-shadow: 0 0 3px 2px rgba(228, 121, 17, 0.45); }
    .lens { width: 40%; height: 40%; }
    .zoom-pane { background-size: 250%; background-repeat: no-repeat; }
    .dnav, .vnav {
      position: absolute; top: 50%; display: flex; transform: translateY(-50%); align-items: center; justify-content: center;
      border-radius: 4px; background: rgba(255, 255, 255, 0.92); color: #0f1111; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    }
    .dnav { height: 3rem; width: 2rem; font-size: 1.6rem; }
    .vnav { height: 4.5rem; width: 3rem; font-size: 2.4rem; }
    .dnav:hover, .vnav:hover { background: #fff; }
    .vthumb { aspect-ratio: 1; overflow: hidden; border-radius: 6px; border: 1px solid #d5d9d9; }
    .vthumb.on { border: 2px solid #e77600; }
    .chip { display: inline-flex; align-items: center; border-radius: 999px; background: #f1f5f9; padding: 0.2rem 0.65rem; font-weight: 600; color: #334155; }
    .chip-link:hover { background: #e2e8f0; color: var(--mk-link-hover); }
    .price-card { border-radius: 14px; background: linear-gradient(135deg, #fff7ed, #fff 60%); border: 1px solid #fed7aa; padding: 0.9rem 1rem; }
    .specs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.5rem; }
    .specs > div { border-radius: 10px; background: #f8fafc; border: 1px solid #eef2f6; padding: 0.5rem 0.7rem; }
    .specs dt { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; }
    .specs dd { margin-top: 0.1rem; font-size: 14px; font-weight: 600; color: #0f1111; }
    .about { display: grid; gap: 0.45rem; }
    .about li { position: relative; padding-left: 1.6rem; font-size: 14px; line-height: 1.5; }
    .about li::before {
      content: '✓'; position: absolute; left: 0; top: 0.1rem; display: flex; height: 1.15rem; width: 1.15rem; align-items: center; justify-content: center;
      border-radius: 999px; background: #dcfce7; font-size: 11px; font-weight: 800; color: #15803d;
    }
    .qty-sel { border-radius: 8px; border: 1px solid #d5d9d9; background: #f0f2f2; padding: 0.3rem 0.5rem; box-shadow: 0 2px 5px rgba(15, 17, 17, 0.15); }
  `,
})
export class BaleDetailPage {
  private api = inject(ApiService);
  private router = inject(Router);
  private fb = inject(FormBuilder);
  protected shop = inject(ShopService);
  protected readonly Math = Math;

  /** Parámetro de ruta :id (withComponentInputBinding). */
  readonly id = input.required<string>();

  readonly bale = signal<Bale | null>(null);
  readonly related = signal<Bale[]>([]);
  readonly notFound = signal(false);
  readonly qty = signal(1);
  readonly panel = signal<Panel>('none');
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly reservation = signal<Reservation | null>(null);
  readonly inquiry = signal<Inquiry | null>(null);
  /** Imágenes de la galería (la primera es la principal). */
  readonly images = signal<string[]>([]);
  readonly selected = signal(0);
  readonly gallery = computed(() => {
    const list = this.images();
    const main = this.bale()?.imageUrl;
    return list.length ? list : main ? [mediaUrl(main)] : [];
  });
  readonly mainImage = computed(() => this.gallery()[this.selected()] ?? this.gallery()[0] ?? null);

  /** Punto del mouse sobre la foto (en %), para el zoom. */
  readonly zoom = signal<{ x: number; y: number } | null>(null);
  readonly viewer = signal(false);
  touchX = 0;
  readonly qtyOptions = computed(() => Array.from({ length: Math.max(1, this.maxQty()) }, (_, i) => i + 1));

  readonly gradeStyle = GRADE_STYLE;
  readonly gradeLabel = gradeLabel;
  readonly genderLabel = genderLabel;

  /** «Acerca de este fardo»: los puntos que se escribieron en el fardo (uno por línea). */
  readonly highlights = computed(() => (this.bale()?.highlights ?? '').split('\n').map((l) => l.replace(/^[-•*\s]+/, '').trim()).filter(Boolean));

  /** Detalles del producto: solo los campos que tiene el fardo. */
  readonly specs = computed(() => {
    const b = this.bale();
    if (!b) return [];
    const rows: { label: string; value: string | number | null | undefined }[] = [
      { label: 'Marcas', value: b.brands },
      { label: 'Tallas', value: b.sizeRange },
      { label: 'Para', value: b.gender ? genderLabel(b.gender) : null },
      { label: 'Colores', value: b.colors },
      { label: 'Calidad', value: gradeLabel(b.grade) },
      { label: 'Categoría', value: b.categoryName },
      { label: 'Pares aprox.', value: b.pairsApprox },
      { label: 'Peso', value: b.weightKg ? b.weightKg + ' kg' : null },
      { label: 'Origen', value: b.origin },
      { label: 'Código', value: b.code },
    ];
    return rows.filter((r) => r.value !== null && r.value !== undefined && r.value !== '') as { label: string; value: string | number }[];
  });
  readonly visual = computed(() => categoryVisual(this.bale()?.categoryName));
  readonly inCart = computed(() => (this.bale() ? this.shop.quantityOf(this.bale()!.id) : 0));
  readonly maxQty = computed(() => Math.min(this.bale()?.stock ?? 1, this.shop.maxQuantity));
  readonly reserveOptions = computed(() => {
    const max = Math.min(this.bale()?.stock ?? 1, this.shop.info()?.maxReservationQuantity ?? 5);
    return Array.from({ length: Math.max(max, 1) }, (_, i) => i + 1);
  });

  reserveForm = customerForm(this.fb, this.shop.savedCustomer(), false);
  reserveQty = 1;
  reserveNotes = '';
  readonly askForm = this.fb.nonNullable.group({
    name: [this.shop.savedCustomer()?.fullName ?? '', Validators.required],
    email: [this.shop.savedCustomer()?.email ?? '', [Validators.required, Validators.email]],
    message: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(2000)]],
  });

  constructor() {
    effect(() => this.load(Number(this.id())));
  }

  private load(id: number) {
    this.bale.set(null);
    this.notFound.set(false);
    this.panel.set('none');
    this.qty.set(1);
    this.images.set([]);
    this.selected.set(0);
    this.viewer.set(false);
    this.api.baleImages(id).subscribe({ next: (list) => this.images.set(list.map((i) => mediaUrl(i.url))), error: () => undefined });
    this.api.bales({ active: true, size: 500 }).subscribe((page) => {
      const p = { content: this.shop.forStore(page.content) };
      const b = p.content.find((x) => x.id === id);
      if (!b) {
        this.notFound.set(true);
        return;
      }
      this.bale.set(b);
      this.related.set(
        p.content
          .filter((x) => x.id !== id && x.stock > 0)
          .sort((x, y) => Number(y.categoryId === b.categoryId) - Number(x.categoryId === b.categoryId))
          .slice(0, 14),
      );
      window.scrollTo({ top: 0 });
    });
  }

  zoomAt(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const clamp = (v: number) => Math.min(80, Math.max(20, v));
    this.zoom.set({ x: clamp(((e.clientX - r.left) / r.width) * 100), y: clamp(((e.clientY - r.top) / r.height) * 100) });
  }

  openViewer() {
    if (!this.gallery().length) return;
    this.zoom.set(null);
    this.viewer.set(true);
  }

  swipe(x: number) {
    const d = x - this.touchX;
    if (Math.abs(d) > 40) this.step(d < 0 ? 1 : -1);
  }

  onKey(e: KeyboardEvent) {
    if (!this.viewer()) return;
    if (e.key === 'Escape') this.viewer.set(false);
    else if (e.key === 'ArrowRight') this.step(1);
    else if (e.key === 'ArrowLeft') this.step(-1);
  }

  step(delta: number) {
    const n = this.gallery().length;
    if (n) this.selected.set((this.selected() + delta + n) % n);
  }

  openPanel(p: Panel) {
    this.error.set(null);
    this.reservation.set(null);
    this.inquiry.set(null);
    this.panel.set(this.panel() === p ? 'none' : p);
    setTimeout(() => document.getElementById('panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  buyNow(b: Bale) {
    this.shop.add(b, this.qty());
    this.router.navigate([this.shop.url('/carrito')]);
  }

  reserve(b: Bale) {
    this.busy.set(true);
    this.error.set(null);
    const customer = this.reserveForm.getRawValue();
    this.api
      .reserve({ baleId: b.id, quantity: this.reserveQty, customer, notes: this.reserveNotes || undefined })
      .subscribe({
        next: (r) => {
          this.shop.rememberCustomer({ ...this.shop.savedCustomer(), ...customer });
          this.reservation.set(r);
          this.bale.set({ ...b, stock: b.stock - r.quantity });
          this.busy.set(false);
        },
        error: (e) => {
          this.error.set(errorMessage(e));
          this.busy.set(false);
        },
      });
  }

  ask(b: Bale) {
    this.busy.set(true);
    this.error.set(null);
    this.api.ask({ ...this.askForm.getRawValue(), baleId: b.id }).subscribe({
      next: (q) => {
        this.inquiry.set(q);
        this.askForm.controls.message.reset();
        this.busy.set(false);
      },
      error: (e) => {
        this.error.set(errorMessage(e));
        this.busy.set(false);
      },
    });
  }
}
