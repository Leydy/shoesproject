import { CurrencyPipe } from '@angular/common';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Bale } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { miniMarkdown } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

interface ChatMessage {
  from: 'bot' | 'user';
  html: string;
  bales?: Bale[];
  link?: string;
}

const STORAGE_KEY = 'shoes.chat';
const WELCOME: ChatMessage = {
  from: 'bot',
  html: miniMarkdown('¡Hola! 👋 Soy el asistente de la tienda. Pregúntame por fardos, precios, stock, envíos, pagos o reservas.'),
};
const START_SUGGESTIONS = ['¿Qué categorías tienen?', 'Fardos más baratos', '¿Cómo reservo?', 'Métodos de pago'];

/** Asistente flotante de la tienda (respuestas del backend basadas en reglas y el catálogo real). */
@Component({
  selector: 'app-chat-widget',
  imports: [StoreLinkPipe, FormsModule, RouterLink, CurrencyPipe],
  template: `
    @if (open()) {
      <section class="fixed bottom-24 right-4 z-50 flex h-[32rem] max-h-[75vh] w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
               aria-label="Asistente de la tienda">
        <header class="flex items-center gap-3 bg-gradient-to-r from-brand-600 to-brand-500 px-4 py-3 text-white">
          <span class="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-xl">🤖</span>
          <div class="flex-1">
            <p class="font-semibold leading-tight">Asistente ShoesProject</p>
            <p class="text-xs text-brand-50">Responde al instante</p>
          </div>
          <button class="rounded p-1 hover:bg-white/20" title="Reiniciar conversación" (click)="reset()">↺</button>
          <button class="rounded p-1 hover:bg-white/20" title="Cerrar" (click)="open.set(false)">✕</button>
        </header>

        <div #scroller class="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-3 text-sm">
          @for (m of messages(); track $index) {
            <div class="flex" [class.justify-end]="m.from === 'user'">
              <div class="max-w-[85%] rounded-2xl px-3 py-2"
                   [class]="m.from === 'user' ? 'rounded-br-sm bg-brand-600 text-white' : 'rounded-bl-sm border border-slate-200 bg-white'">
                <div [innerHTML]="m.html"></div>
                @if (m.bales?.length) {
                  <div class="mt-2 space-y-2">
                    @for (b of m.bales; track b.id) {
                      <div class="flex items-center gap-2 rounded-lg border border-slate-100 p-2">
                        <a [routerLink]="['/fardo', b.id] | store" (click)="open.set(false)" class="min-w-0 flex-1">
                          <p class="truncate font-semibold hover:text-brand-700">{{ b.name }}</p>
                          <p class="text-xs text-slate-500">{{ b.grade }} · {{ (b.storePrice ?? b.price) | currency: 'PEN' : 'S/' : '1.0-0' }} · {{ b.stock }} disp.</p>
                        </a>
                        <button class="btn-primary px-2 py-1 text-xs" (click)="shop.add(b)" title="Agregar al carrito">🛒</button>
                      </div>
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
            <div class="w-14 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3 py-2 text-slate-400">•••</div>
          }
        </div>

        @if (suggestions().length) {
          <div class="flex gap-1.5 overflow-x-auto border-t border-slate-100 px-3 py-2">
            @for (s of suggestions(); track s) {
              <button class="shrink-0 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs text-brand-700 hover:bg-brand-100"
                      (click)="send(s)">{{ s }}</button>
            }
          </div>
        }

        <form class="flex gap-2 border-t border-slate-200 p-2" (ngSubmit)="send(text)">
          <input class="input" name="text" [(ngModel)]="text" placeholder="Escribe tu pregunta…" autocomplete="off"
                 maxlength="500" />
          <button class="btn-primary" [disabled]="!text.trim() || typing()">➤</button>
        </form>
      </section>
    }

    <button (click)="toggle()" aria-label="Abrir asistente"
            class="fixed bottom-4 right-4 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-brand-600 text-2xl text-white shadow-xl transition hover:scale-105 hover:bg-brand-700">
      {{ open() ? '✕' : '💬' }}
    </button>
  `,
})
export class ChatWidget {
  private api = inject(ApiService);
  private router = inject(Router);
  protected shop = inject(ShopService);
  private scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  readonly open = signal(false);
  readonly typing = signal(false);
  readonly messages = signal<ChatMessage[]>(readHistory());
  readonly suggestions = signal<string[]>(START_SUGGESTIONS);
  text = '';

  toggle() {
    this.open.update((o) => !o);
    this.scrollDown();
  }

  reset() {
    this.messages.set([WELCOME]);
    this.suggestions.set(START_SUGGESTIONS);
    sessionStorage.removeItem(STORAGE_KEY);
  }

  send(raw: string) {
    const message = raw.trim();
    if (!message || this.typing()) return;
    this.text = '';
    this.push({ from: 'user', html: miniMarkdown(message) });
    this.typing.set(true);
    this.suggestions.set([]);
    this.api.chat(message).subscribe({
      next: (r) => {
        this.push({ from: 'bot', html: miniMarkdown(r.reply), bales: r.bales, link: r.link });
        this.suggestions.set(r.suggestions);
        this.typing.set(false);
      },
      error: () => {
        this.push({ from: 'bot', html: 'Uy, no pude responder ahora. Inténtalo de nuevo o escríbenos por WhatsApp.' });
        this.suggestions.set(START_SUGGESTIONS);
        this.typing.set(false);
      },
    });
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
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(this.messages()));
    this.scrollDown();
  }

  private scrollDown() {
    setTimeout(() => {
      const el = this.scroller()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}

function readHistory(): ChatMessage[] {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as ChatMessage[]) : [WELCOME];
  } catch {
    return [WELCOME];
  }
}
