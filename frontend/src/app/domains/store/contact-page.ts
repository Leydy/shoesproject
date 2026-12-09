import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { Inquiry } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { StoreLinkPipe } from './store-link.pipe';

/** Contacto: datos de la tienda, preguntas frecuentes y formulario de consulta. */
@Component({
  selector: 'app-contact-page',
  imports: [StoreLinkPipe, ReactiveFormsModule, RouterLink],
  template: `
    <div class="mx-auto max-w-6xl px-4 py-10">
      <h1 class="text-3xl font-extrabold">💬 Contacto y ayuda</h1>
      <p class="mt-1 text-slate-500">Escríbenos, revisa las preguntas frecuentes o usa el asistente (botón 💬 abajo a la derecha).</p>

      <div class="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <a [href]="shop.whatsappLink('Hola, quiero información sobre sus fardos')" target="_blank" rel="noopener"
           class="mk-box p-4 transition hover:shadow-md">
          <p class="text-2xl">💬</p><p class="font-semibold">WhatsApp</p><p class="text-sm text-slate-500">{{ shop.info()?.phone }}</p>
        </a>
        <a [href]="'mailto:' + shop.info()?.email" class="mk-box p-4 transition hover:shadow-md">
          <p class="text-2xl">✉️</p><p class="font-semibold">Correo</p><p class="text-sm text-slate-500">{{ shop.info()?.email }}</p>
        </a>
        <div class="mk-box p-4"><p class="text-2xl">📍</p><p class="font-semibold">Tienda</p><p class="text-sm text-slate-500">{{ shop.info()?.address }}</p></div>
        <div class="mk-box p-4"><p class="text-2xl">🕘</p><p class="font-semibold">Horario</p><p class="text-sm text-slate-500">{{ shop.info()?.hours }}</p></div>
      </div>

      <div class="mt-10 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 class="mb-4 text-xl font-bold">Preguntas frecuentes</h2>
          <div class="space-y-2">
            @for (f of faqs(); track f.q; let i = $index) {
              <div class="mk-box overflow-hidden">
                <button class="flex w-full items-center justify-between p-4 text-left font-semibold" (click)="openFaq.set(openFaq() === i ? -1 : i)">
                  {{ f.q }} <span class="text-slate-400">{{ openFaq() === i ? '−' : '+' }}</span>
                </button>
                @if (openFaq() === i) { <p class="px-4 pb-4 text-sm text-slate-600">{{ f.a }}</p> }
              </div>
            }
          </div>
        </section>

        <section>
          <h2 class="mb-4 text-xl font-bold">Envíanos tu consulta</h2>
          @if (sent(); as q) {
            <div class="mk-box p-6 text-center">
              <p class="text-4xl">✅</p>
              <p class="mt-2 font-bold">¡Consulta enviada!</p>
              <p class="text-sm text-slate-600">Tu código es <b class="font-mono">{{ q.code }}</b>. Verás la respuesta en
                <a [routerLink]="'/seguimiento' | store" [queryParams]="{ code: q.code }" class="text-brand-700 underline">Seguimiento</a> con tu correo.</p>
              <button class="btn-ghost mt-4" (click)="sent.set(null)">Enviar otra consulta</button>
            </div>
          } @else {
            <form class="mk-box grid gap-3 p-5" [formGroup]="form" (ngSubmit)="send()">
              <div class="grid gap-3 sm:grid-cols-2">
                <input class="input" placeholder="Nombre *" formControlName="name" autocomplete="name" />
                <input class="input" placeholder="Celular" formControlName="phone" autocomplete="tel" />
              </div>
              <input class="input" type="email" placeholder="Correo *" formControlName="email" autocomplete="email" />
              <textarea class="input" rows="5" formControlName="message"
                        placeholder="Cuéntanos qué buscas: tipo de fardo, cantidad, ciudad de envío…"></textarea>
              @if (error()) { <p class="rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
              <button class="btn-primary" [disabled]="form.invalid || busy()">{{ busy() ? 'Enviando…' : 'Enviar consulta' }}</button>
            </form>
          }
        </section>
      </div>
    </div>
  `,
})
export class ContactPage {
  private api = inject(ApiService);
  protected shop = inject(ShopService);

  readonly openFaq = signal(0);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly sent = signal<Inquiry | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.shop.savedCustomer()?.fullName ?? '', Validators.required],
    email: [this.shop.savedCustomer()?.email ?? '', [Validators.required, Validators.email]],
    phone: [this.shop.savedCustomer()?.phone ?? ''],
    message: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(2000)]],
  });

  faqs() {
    const i = this.shop.info();
    return [
      { q: '¿Qué es un fardo?', a: 'Es un lote cerrado de zapatillas (25 a 30 kg, entre 40 y 60 pares aprox.) que se vende como una sola unidad. Ideal para reventa.' },
      { q: '¿Qué diferencia hay entre primera, segunda y mixto?', a: 'Primera: seleccionadas, sin uso o casi nuevas. Segunda: uso leve y buen estado, mejor precio. Mixto: surtido de ambas, la opción más económica.' },
      { q: '¿Cómo compro?', a: 'Agrega los fardos al carrito, completa tus datos y confirma. Recibirás un código PED- y te contactamos para el pago y el envío.' },
      { q: '¿Cómo funcionan las reservas?', a: `Desde la ficha del fardo puedes reservarlo sin costo. Lo apartamos ${i?.reservationHours ?? 48} horas; si no lo concretas, vuelve a estar disponible.` },
      { q: '¿Qué medios de pago aceptan?', a: (i?.paymentMethods ?? []).join(', ') + '. No cobramos en línea: confirmamos tu pago por WhatsApp.' },
      { q: '¿Hacen envíos a provincia?', a: i?.shipping ?? '' },
      { q: '¿Puedo elegir tallas o modelos?', a: 'Los fardos vienen cerrados y surtidos. Si buscas algo específico, envíanos una consulta y te decimos qué lote se ajusta mejor.' },
      { q: '¿Emiten boleta o factura?', a: 'Sí. Indica tu RUC al hacer el pedido si necesitas factura.' },
    ];
  }

  send() {
    this.busy.set(true);
    this.error.set(null);
    this.api.ask(this.form.getRawValue()).subscribe({
      next: (q) => {
        this.sent.set(q);
        this.form.controls.message.reset();
        this.busy.set(false);
      },
      error: (e) => {
        this.error.set(errorMessage(e));
        this.busy.set(false);
      },
    });
  }
}
