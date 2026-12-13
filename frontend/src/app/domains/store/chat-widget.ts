import { CurrencyPipe } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService, mediaUrl } from '../../core/api.service';
import { Bale, ChatCart, ChatOption, ChatTurn, ChatTurnType, Reservation } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { genderLabel, gradeLabel, miniMarkdown } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

interface ChatMessage {
  from: 'bot' | 'user';
  html: string;
  /** Mensajes del chatbot de ventas. */
  type?: ChatTurnType;
  products?: Bale[];
  cart?: ChatCart;
  customer?: ChatTurn['customer'];
  reservation?: Reservation | null;
  /** Mensajes del asistente anterior (historial guardado). */
  bales?: Bale[];
  link?: string;
}

const EMPTY_CART: ChatCart = { items: [], units: 0, total: 0 };

/**
 * Asistente flotante de la tienda: chatbot de ventas guiado por reglas (backend /store/chat/session) que lleva
 * al cliente del catálogo a una reserva. El paso y el pedido en curso viven en el servidor; aquí solo se guarda
 * el id de sesión y el historial que se ve.
 */
@Component({
  selector: 'app-chat-widget',
  imports: [StoreLinkPipe, FormsModule, RouterLink, CurrencyPipe],
  template: `
    @if (open()) {
      <section class="fixed bottom-24 right-4 z-50 flex h-[36rem] max-h-[80vh] w-[24rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl
                      max-sm:inset-0 max-sm:h-[100dvh] max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
               aria-label="Asistente de ventas">
        <header class="flex items-center gap-3 bg-gradient-to-r from-brand-600 to-brand-500 px-4 py-3 text-white">
          <span class="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-xl">🤖</span>
          <div class="min-w-0 flex-1">
            <p class="truncate font-semibold leading-tight">Asistente {{ shop.info()?.name ?? 'ShoesProject' }}</p>
            <p class="text-xs text-brand-50">{{ typing() ? 'Escribiendo…' : 'Te ayuda a reservar al instante' }}</p>
          </div>
          <button class="rounded px-2 py-1 text-xs font-semibold hover:bg-white/20" title="Volver al menú" (click)="send('menu', 'Menú')" [disabled]="typing()">🏠 Menú</button>
          <button class="rounded p-1 hover:bg-white/20" title="Nueva conversación" (click)="reset()">↺</button>
          <button class="rounded p-1 hover:bg-white/20" title="Cerrar" (click)="open.set(false)">✕</button>
        </header>

        <div #scroller class="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3 text-sm">
          @for (m of messages(); track $index; let last = $last) {
            <div class="flex" [class.justify-end]="m.from === 'user'">
              <div class="rounded-2xl px-3 py-2"
                   [class]="m.from === 'user' ? 'max-w-[85%] rounded-br-sm bg-brand-600 text-white' : 'w-full max-w-[92%] rounded-bl-sm border border-slate-200 bg-white'">
                <div [innerHTML]="m.html"></div>

                <!-- Tarjetas de producto -->
                @if (m.products?.length) {
                  <div class="mt-2 space-y-2">
                    @for (b of m.products; track b.id) {
                      <article class="overflow-hidden rounded-xl border border-slate-200">
                        <div class="flex gap-2.5 p-2">
                          <a [routerLink]="['/fardo', b.id] | store" (click)="open.set(false)" class="shrink-0">
                            @if (photo(b); as src) {
                              <img [src]="src" [alt]="b.name" class="h-20 w-20 rounded-lg bg-slate-100 object-cover" loading="lazy" />
                            } @else {
                              <span class="flex h-20 w-20 items-center justify-center rounded-lg bg-slate-100 text-3xl">👟</span>
                            }
                          </a>
                          <div class="min-w-0 flex-1">
                            @if (b.brands) {
                              <p class="truncate text-[10.5px] font-bold uppercase tracking-wide text-teal-700">{{ b.brands }}</p>
                            }
                            <p class="line-clamp-2 font-semibold leading-snug">{{ b.name }}</p>
                            <p class="mt-0.5 text-[11.5px] text-slate-500">
                              {{ b.categoryName }} · {{ grade(b) }}@if (b.gender) { · {{ gender(b) }} }@if (b.sizeRange) { · T. {{ b.sizeRange }} }
                            </p>
                            <p class="mt-1 flex items-baseline gap-2">
                              <b class="text-base">{{ (b.storePrice ?? b.price) | currency: 'PEN' : 'S/' : '1.2-2' }}</b>
                              <span class="text-[11.5px]" [class]="b.stock <= 3 ? 'font-semibold text-rose-600' : 'text-emerald-700'">
                                {{ b.stock <= 3 ? '¡Quedan ' + b.stock + '!' : b.stock + ' disponibles' }}
                              </span>
                            </p>
                          </div>
                        </div>
                        @if (b.description) {
                          <p class="line-clamp-2 px-2.5 text-[11.5px] text-slate-600">{{ b.description }}</p>
                        }
                        <p class="px-2.5 pt-1 text-[11px] text-slate-400">
                          {{ b.code }}@if (b.origin) { · {{ b.origin }} }@if (b.pairsApprox) { · ~{{ b.pairsApprox }} pares }@if (b.weightKg) { · {{ b.weightKg }} kg }@if (b.colors) { · {{ b.colors }} }
                        </p>
                        <div class="flex gap-2 p-2">
                          <button class="btn-primary flex-1 py-1.5 text-xs" (click)="send('elegir:' + b.id, 'Elegir ' + b.name)" [disabled]="typing()">Elegir</button>
                          <a [routerLink]="['/fardo', b.id] | store" (click)="open.set(false)"
                             class="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Ver fotos</a>
                        </div>
                      </article>
                    }
                  </div>
                }

                <!-- Pedido en curso / resumen -->
                @if ((m.type === 'CART' || m.type === 'SUMMARY') && m.cart?.items?.length) {
                  <div class="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                    @for (l of m.cart!.items; track l.baleId) {
                      <div class="flex items-center gap-2 p-2">
                        <div class="min-w-0 flex-1">
                          <p class="truncate text-[13px] font-semibold">{{ l.name }}</p>
                          <p class="text-[11.5px] text-slate-500">{{ l.quantity }} × {{ l.unitPrice | currency: 'PEN' : 'S/' : '1.2-2' }}</p>
                        </div>
                        @if (last && m.type === 'CART' && state() === 'PEDIDO') {
                          <div class="flex items-center overflow-hidden rounded-lg border border-slate-200 text-xs">
                            <button class="px-2 py-1 hover:bg-slate-100" (click)="send('menos:' + l.baleId, '−1 ' + l.name)" [disabled]="typing()" aria-label="Quitar una unidad">−</button>
                            <span class="px-1.5 font-semibold">{{ l.quantity }}</span>
                            <button class="px-2 py-1 hover:bg-slate-100" (click)="send('mas:' + l.baleId, '+1 ' + l.name)" [disabled]="typing() || l.quantity >= maxQty(l.stock)" aria-label="Agregar una unidad">+</button>
                          </div>
                          <button class="rounded p-1 text-slate-400 hover:text-rose-600" (click)="send('quitar:' + l.baleId, 'Quitar ' + l.name)" [disabled]="typing()" title="Quitar">🗑️</button>
                        } @else {
                          <b class="text-[13px]">{{ l.total | currency: 'PEN' : 'S/' : '1.2-2' }}</b>
                        }
                      </div>
                    }
                    <div class="flex justify-between bg-slate-50 p-2 font-bold">
                      <span>Total ({{ m.cart!.units }} u.)</span><span>{{ m.cart!.total | currency: 'PEN' : 'S/' : '1.2-2' }}</span>
                    </div>
                    @if (m.type === 'SUMMARY' && m.customer) {
                      <div class="space-y-0.5 p-2 text-[12px] text-slate-600">
                        <p>👤 {{ m.customer.fullName }}</p>
                        <p>🪪 {{ m.customer.documentNumber }} · 📱 {{ m.customer.phone }}</p>
                      </div>
                    }
                  </div>
                }

                <!-- Reserva confirmada -->
                @if (m.type === 'CONFIRMATION' && m.reservation; as r) {
                  <div class="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-center">
                    <p class="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Reserva registrada</p>
                    <p class="text-xl font-black tracking-tight text-emerald-800">{{ r.code }}</p>
                    <p class="text-[12px] text-emerald-800">{{ r.quantity }} u. · {{ r.total | currency: 'PEN' : 'S/' : '1.2-2' }}</p>
                    <a [routerLink]="'/seguimiento' | store" [queryParams]="{ code: r.code }" (click)="open.set(false)"
                       class="mt-1 inline-block text-[12px] font-semibold text-emerald-700 underline">Ver seguimiento</a>
                  </div>
                }

                <!-- Historial del asistente anterior -->
                @if (m.bales?.length) {
                  <div class="mt-2 space-y-2">
                    @for (b of m.bales; track b.id) {
                      <a [routerLink]="['/fardo', b.id] | store" (click)="open.set(false)" class="block rounded-lg border border-slate-100 p-2">
                        <p class="truncate font-semibold">{{ b.name }}</p>
                        <p class="text-xs text-slate-500">{{ (b.storePrice ?? b.price) | currency: 'PEN' : 'S/' : '1.0-0' }} · {{ b.stock }} disp.</p>
                      </a>
                    }
                  </div>
                }
                @if (m.link) {
                  <button class="mt-2 text-xs font-semibold text-brand-700 underline" (click)="go(m.link)">
                    {{ m.link.startsWith('http') ? 'Abrir WhatsApp →' : 'Ir ahora →' }}
                  </button>
                }
              </div>
            </div>
          }
          @if (typing()) {
            <div class="flex w-16 items-center justify-center gap-1 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3 py-3" aria-label="Escribiendo">
              <span class="dot"></span><span class="dot [animation-delay:150ms]"></span><span class="dot [animation-delay:300ms]"></span>
            </div>
          }
        </div>

        <!-- Pedido en curso, siempre a la vista -->
        @if (cart().units > 0) {
          <button class="flex items-center justify-between gap-2 border-t border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs hover:bg-amber-100"
                  (click)="send('pedido', 'Ver mi pedido')" [disabled]="typing()">
            <span>🧾 <b>Tu pedido:</b> {{ cart().units }} u. · {{ cart().items.length }} producto{{ cart().items.length === 1 ? '' : 's' }}</span>
            <span class="font-bold">{{ cart().total | currency: 'PEN' : 'S/' : '1.2-2' }} ›</span>
          </button>
        }

        @if (options().length) {
          <div class="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto border-t border-slate-100 px-3 py-2">
            @for (o of options(); track o.value) {
              <button class="rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs text-brand-700 hover:bg-brand-100 disabled:opacity-50"
                      (click)="send(o.value, o.label)" [disabled]="typing()">{{ o.label }}</button>
            }
          </div>
        }

        <form class="flex gap-2 border-t border-slate-200 p-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))]" (ngSubmit)="send(text)">
          <input class="input" name="text" [(ngModel)]="text" [placeholder]="placeholder()" autocomplete="off"
                 [attr.inputmode]="input() === 'NUMBER' ? 'numeric' : input() === 'TEL' ? 'tel' : 'text'" maxlength="300" />
          <button class="btn-primary" [disabled]="!text.trim() || typing()" aria-label="Enviar">➤</button>
        </form>
      </section>
    }

    <button (click)="toggle()" aria-label="Abrir asistente de ventas" [class.max-sm:hidden]="open()"
            class="fixed bottom-4 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-2xl text-white shadow-xl transition hover:scale-105 hover:bg-brand-700">
      {{ open() ? '✕' : '💬' }}
      @if (!open() && cart().units > 0) {
        <span class="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-slate-900">{{ cart().units }}</span>
      }
    </button>
  `,
  styles: `
    .dot { height: 0.45rem; width: 0.45rem; border-radius: 999px; background: #94a3b8; animation: chat-dot 1s infinite ease-in-out; }
    @keyframes chat-dot { 0%, 80%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
  `,
})
export class ChatWidget {
  private api = inject(ApiService);
  private router = inject(Router);
  protected shop = inject(ShopService);
  private scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly open = signal(false);
  readonly typing = signal(false);
  readonly messages = signal<ChatMessage[]>([]);
  readonly options = signal<ChatOption[]>([]);
  readonly cart = signal<ChatCart>(EMPTY_CART);
  readonly state = signal('MENU');
  readonly input = signal<ChatTurn['input']>('TEXT');
  readonly placeholder = computed(() =>
    this.input() === 'NUMBER' ? 'Escribe un número…' : this.input() === 'TEL' ? 'Tu celular (9 dígitos)…' : 'Escribe o elige una opción…');
  text = '';
  private sessionId: string | null = null;
  private loadedFor: string | null = null;

  constructor() {
    // Al entrar a una tienda se recupera su conversación (id de sesión e historial por tienda)
    effect(() => {
      const slug = this.shop.slug();
      if (!slug) return;
      untracked(() => {
        this.sessionId = localStorage.getItem(this.key('session'));
        this.messages.set(readHistory(this.key('history')));
        this.options.set([]);
        this.cart.set(EMPTY_CART);
        this.loadedFor = null;
      });
    });
  }

  toggle() {
    this.open.update((o) => !o);
    if (this.open() && this.loadedFor !== this.sessionId + '|' + this.shop.slug()) {
      // Primera vez: saludo; si ya había conversación, se retoma el paso y el pedido del servidor sin repetir
      this.talk('', this.messages().length === 0);
    }
    this.scrollDown();
  }

  reset() {
    this.sessionId = null;
    localStorage.removeItem(this.key('session'));
    this.messages.set([]);
    this.save();
    this.talk('', true);
  }

  /** Envía lo escrito o el valor de un botón (mostrando su etiqueta). */
  send(value: string, label?: string) {
    const message = value.trim();
    if (!message || this.typing()) return;
    this.text = '';
    this.push({ from: 'user', html: miniMarkdown(label ?? message) });
    this.talk(message, true);
  }

  private talk(message: string, show: boolean) {
    this.typing.set(true);
    this.options.set([]);
    const started = Date.now();
    this.api.salesChat(this.sessionId, message).subscribe({
      next: (t) => {
        // Una pequeña pausa para que el «escribiendo…» se perciba natural
        setTimeout(() => this.receive(t, show), Math.max(0, 450 - (Date.now() - started)));
      },
      error: () => {
        this.push({ from: 'bot', html: 'Uy, no pude responder ahora. 🙏 Inténtalo de nuevo en un momento o escríbenos por WhatsApp.' });
        this.options.set([{ label: '🏠 Menú', value: 'menu' }]);
        this.typing.set(false);
      },
    });
  }

  private receive(t: ChatTurn, show: boolean) {
    if (t.sessionId !== this.sessionId) {
      this.sessionId = t.sessionId;
      localStorage.setItem(this.key('session'), t.sessionId);
    }
    this.loadedFor = this.sessionId + '|' + this.shop.slug();
    if (show) {
      this.push({
        from: 'bot', html: miniMarkdown(t.text), type: t.type, products: t.products, cart: t.cart,
        customer: t.customer, reservation: t.reservation,
      });
    }
    this.options.set(t.options);
    this.cart.set(t.cart ?? EMPTY_CART);
    this.state.set(t.state);
    this.input.set(t.input);
    this.typing.set(false);
    this.scrollDown();
  }

  photo(b: Bale): string | null {
    return this.shop.photos(b)[0] ?? mediaUrl(b.imageUrl);
  }

  grade(b: Bale) {
    return gradeLabel(b.grade);
  }

  gender(b: Bale) {
    return genderLabel(b.gender!);
  }

  maxQty(stock: number) {
    return Math.min(5, stock);
  }

  go(link: string) {
    if (link.startsWith('http')) {
      window.open(link, '_blank', 'noopener');
    } else {
      this.router.navigateByUrl(this.shop.url(link));
      this.open.set(false);
    }
  }

  private push(m: ChatMessage) {
    this.messages.update((list) => [...list, m].slice(-40));
    this.save();
    this.scrollDown();
  }

  private save() {
    localStorage.setItem(this.key('history'), JSON.stringify(this.messages()));
  }

  private key(name: string) {
    return `shoes.${this.shop.slug() ?? '_'}.chat.${name}`;
  }

  private scrollDown() {
    setTimeout(() => {
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}

function readHistory(key: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as ChatMessage[]) : [];
  } catch {
    return [];
  }
}
