import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { Bale, Inquiry, Reservation } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { BaleCard } from './bale-card';
import { CustomerFields, customerForm } from './customer-fields';
import { categoryVisual, GRADE_INFO, GRADE_STYLE } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

type Panel = 'none' | 'reserve' | 'ask';

/** Ficha del fardo: detalle, compra, reserva y preguntas. */
@Component({
  selector: 'app-bale-detail-page',
  imports: [StoreLinkPipe, RouterLink, CurrencyPipe, DatePipe, FormsModule, ReactiveFormsModule, BaleCard, CustomerFields],
  template: `
    <div class="mx-auto max-w-7xl px-4 py-6">
      <nav class="mb-4 text-sm text-slate-500">
        <a [routerLink]="'/' | store" class="hover:text-brand-700">Inicio</a> ›
        @if (bale(); as b) {
          <a [routerLink]="'/' | store" [queryParams]="{ cat: b.categoryId }" class="hover:text-brand-700">{{ b.categoryName }}</a> ›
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
        <div class="grid gap-8 lg:grid-cols-2">
          <!-- Imagen -->
          <div class="card relative overflow-hidden bg-gradient-to-br {{ visual().bg }}">
            @if (b.imageUrl) {
              <img [src]="b.imageUrl" [alt]="b.name" class="h-full max-h-[28rem] w-full object-cover" />
            } @else {
              <div class="flex h-80 items-center justify-center text-[8rem] lg:h-[28rem]">{{ visual().emoji }}</div>
            }
            <button (click)="shop.toggleFavorite(b.id)" class="absolute right-3 top-3 rounded-full bg-white p-2 text-xl shadow">
              {{ shop.isFavorite(b.id) ? '❤️' : '🤍' }}
            </button>
          </div>

          <!-- Compra -->
          <div>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span class="rounded-full px-2 py-0.5 font-bold {{ gradeStyle[b.grade] }}">{{ b.grade }}</span>
              <span class="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">{{ b.categoryName }}</span>
              <span class="font-mono text-slate-400">{{ b.code }}</span>
            </div>
            <h1 class="mt-2 text-3xl font-extrabold">{{ b.name }}</h1>
            <p class="mt-3 text-4xl font-extrabold text-brand-700">{{ b.price | currency: 'PEN' : 'S/' : '1.0-2' }}</p>
            @if (b.pairsApprox) {
              <p class="text-sm text-slate-500">≈ {{ b.price / b.pairsApprox | currency: 'PEN' : 'S/' : '1.2-2' }} por par</p>
            }

            <dl class="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div class="spec"><dt>Pares aprox.</dt><dd>{{ b.pairsApprox ?? '—' }}</dd></div>
              <div class="spec"><dt>Peso</dt><dd>{{ b.weightKg ? b.weightKg + ' kg' : '—' }}</dd></div>
              <div class="spec"><dt>Origen</dt><dd>{{ b.origin ?? '—' }}</dd></div>
              <div class="spec"><dt>Stock</dt>
                <dd [class.text-red-600]="b.stock <= 3">{{ b.stock > 0 ? b.stock + ' fardos' : 'Agotado' }}</dd></div>
            </dl>

            <p class="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              <b>Calidad {{ b.grade.toLowerCase() }}:</b> {{ gradeInfo[b.grade] }}
            </p>

            @if (b.stock > 0) {
              <div class="mt-6 flex flex-wrap items-center gap-3">
                <div class="flex items-center rounded-lg border border-slate-300">
                  <button class="px-3 py-2 text-lg" (click)="qty.set(Math.max(1, qty() - 1))" aria-label="Menos">−</button>
                  <span class="w-10 text-center font-semibold">{{ qty() }}</span>
                  <button class="px-3 py-2 text-lg" (click)="qty.set(Math.min(maxQty(), qty() + 1))" aria-label="Más">+</button>
                </div>
                <button class="btn-primary flex-1 py-3" (click)="shop.add(b, qty())">🛒 Agregar al carrito</button>
                <button class="btn flex-1 bg-slate-900 py-3 text-white hover:bg-slate-700" (click)="buyNow(b)">Comprar ahora</button>
              </div>
              @if (inCart()) {
                <p class="mt-2 text-xs text-slate-500">Ya tienes {{ inCart() }} en el carrito · <a [routerLink]="'/carrito' | store" class="text-brand-700 underline">ver carrito</a></p>
              }
            } @else {
              <p class="mt-6 rounded-lg bg-red-50 p-3 text-sm text-red-700">Agotado por ahora. Déjanos una pregunta y te avisamos cuando llegue.</p>
            }

            <div class="mt-3 grid gap-2 sm:grid-cols-2">
              <button class="btn border border-brand-500 py-2.5 text-brand-700 hover:bg-brand-50" [disabled]="b.stock === 0"
                      (click)="openPanel('reserve')">⏳ Reservar {{ shop.info()?.reservationHours ?? 48 }} h gratis</button>
              <button class="btn border border-slate-300 py-2.5 hover:bg-slate-50" (click)="openPanel('ask')">❓ Hacer una pregunta</button>
            </div>
            <a [href]="shop.whatsappLink('Hola, me interesa el fardo ' + b.code + ' - ' + b.name)" target="_blank" rel="noopener"
               class="mt-2 block text-center text-sm font-semibold text-emerald-700 hover:underline">💬 Consultar por WhatsApp</a>

            <!-- Reserva -->
            @if (panel() === 'reserve') {
              <div class="card mt-4 border-brand-200 p-4">
                @if (reservation(); as r) {
                  <p class="text-lg font-bold text-emerald-700">✅ ¡Reserva registrada!</p>
                  <p class="mt-1 text-sm">Tu código es <b class="font-mono text-base">{{ r.code }}</b>. Te apartamos
                    {{ r.quantity }} × {{ r.baleName }} hasta el <b>{{ r.expiresAt | date: "EEEE d 'de' MMMM, HH:mm" }}</b>.</p>
                  <p class="mt-2 text-sm text-slate-600">Para concretarla, escríbenos o acércate a la tienda con tu código.</p>
                  <div class="mt-3 flex flex-wrap gap-2">
                    <a class="btn-primary" target="_blank" rel="noopener"
                       [href]="shop.whatsappLink('Hola, tengo la reserva ' + r.code + ' y quiero concretarla')">💬 Concretar por WhatsApp</a>
                    <a class="btn-ghost border border-slate-300" [routerLink]="'/seguimiento' | store" [queryParams]="{ code: r.code }">Ver seguimiento</a>
                  </div>
                } @else {
                  <p class="font-bold">Reservar este fardo</p>
                  <p class="mb-3 text-xs text-slate-500">Lo apartamos {{ shop.info()?.reservationHours ?? 48 }} horas sin costo ni compromiso.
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
                      <button class="btn-primary" [disabled]="reserveForm.invalid || busy()">{{ busy() ? 'Reservando…' : 'Confirmar reserva' }}</button>
                      <button type="button" class="btn-ghost" (click)="panel.set('none')">Cancelar</button>
                    </div>
                  </form>
                }
              </div>
            }

            <!-- Pregunta -->
            @if (panel() === 'ask') {
              <div class="card mt-4 p-4">
                @if (inquiry(); as q) {
                  <p class="text-lg font-bold text-emerald-700">✅ ¡Pregunta enviada!</p>
                  <p class="mt-1 text-sm">Código <b class="font-mono">{{ q.code }}</b>. Te responderemos pronto; puedes ver la
                    respuesta en <a [routerLink]="'/seguimiento' | store" [queryParams]="{ code: q.code }" class="text-brand-700 underline">Seguimiento</a>
                    con tu correo.</p>
                } @else {
                  <p class="mb-3 font-bold">Pregunta sobre {{ b.code }}</p>
                  <form class="grid gap-3 sm:grid-cols-2" [formGroup]="askForm" (ngSubmit)="ask(b)">
                    <input class="input" placeholder="Tu nombre *" formControlName="name" />
                    <input class="input" type="email" placeholder="Tu correo *" formControlName="email" />
                    <textarea class="input sm:col-span-2" rows="3" formControlName="message"
                              placeholder="Ej.: ¿Qué tallas trae? ¿Tienen fotos del contenido?"></textarea>
                    @if (error()) { <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700 sm:col-span-2">{{ error() }}</p> }
                    <div class="flex gap-2 sm:col-span-2">
                      <button class="btn-primary" [disabled]="askForm.invalid || busy()">Enviar pregunta</button>
                      <button type="button" class="btn-ghost" (click)="panel.set('none')">Cancelar</button>
                    </div>
                  </form>
                }
              </div>
            }

            <div class="mt-6 grid gap-3 text-sm sm:grid-cols-2">
              <div class="rounded-lg border border-slate-200 p-3"><p class="font-semibold">🚚 Envíos</p>
                <p class="text-slate-600">{{ shop.info()?.shipping }}</p></div>
              <div class="rounded-lg border border-slate-200 p-3"><p class="font-semibold">💳 Pagos</p>
                <p class="text-slate-600">{{ shop.info()?.paymentMethods?.join(' · ') }}</p></div>
            </div>
          </div>
        </div>

        @if (b.description) {
          <section class="card mt-8 p-5">
            <h2 class="mb-2 text-lg font-bold">Descripción</h2>
            <p class="whitespace-pre-line text-slate-700">{{ b.description }}</p>
          </section>
        }

        @if (related().length) {
          <section class="mt-10">
            <h2 class="mb-4 text-xl font-bold">También te puede interesar</h2>
            <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              @for (r of related(); track r.id) { <app-bale-card [bale]="r" /> }
            </div>
          </section>
        }
      } @else {
        <div class="card h-96 animate-pulse bg-slate-100"></div>
      }
    </div>
  `,
  styles: `
    .spec { border-radius: 0.5rem; border: 1px solid var(--color-slate-200); padding: 0.5rem 0.75rem; }
    .spec dt { font-size: 0.7rem; text-transform: uppercase; color: var(--color-slate-500); }
    .spec dd { font-weight: 700; }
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

  readonly gradeStyle = GRADE_STYLE;
  readonly gradeInfo = GRADE_INFO;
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
    this.api.bales({ active: true, size: 100 }).subscribe((p) => {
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
          .slice(0, 4),
      );
      window.scrollTo({ top: 0 });
    });
  }

  openPanel(p: Panel) {
    this.error.set(null);
    this.reservation.set(null);
    this.inquiry.set(null);
    this.panel.set(this.panel() === p ? 'none' : p);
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
