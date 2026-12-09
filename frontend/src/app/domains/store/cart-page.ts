import { CurrencyPipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { Order } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { CustomerFields, customerForm } from './customer-fields';
import { categoryVisual } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

/** Carrito → datos del cliente → pedido web PENDIENTE. */
@Component({
  selector: 'app-cart-page',
  imports: [StoreLinkPipe, RouterLink, CurrencyPipe, FormsModule, ReactiveFormsModule, CustomerFields],
  template: `
    <div class="mx-auto max-w-6xl px-4 py-8">
      @if (order(); as o) {
        <!-- Confirmación -->
        <div class="mk-box mx-auto max-w-2xl p-8 text-center">
          <p class="text-5xl">🎉</p>
          <h1 class="mt-3 text-2xl font-extrabold">¡Pedido registrado!</h1>
          <p class="mt-2 text-slate-600">Tu código de pedido es</p>
          <p class="my-2 font-mono text-3xl font-bold text-brand-700">{{ o.code }}</p>
          <p class="text-lg">Total: <b>{{ o.total | currency: 'PEN' : 'S/' }}</b></p>

          <div class="mt-6 rounded-xl bg-slate-50 p-4 text-left text-sm">
            <p class="mb-2 font-semibold">¿Qué sigue?</p>
            <ol class="list-decimal space-y-1 pl-5 text-slate-700">
              <li>Tu pedido queda <b>PENDIENTE</b> y el stock ya está separado para ti.</li>
              <li>Paga con: {{ shop.info()?.paymentMethods?.join(', ') }}.</li>
              <li>Envíanos la constancia por WhatsApp indicando tu código {{ o.code }}.</li>
              <li>Confirmamos el pago y coordinamos el envío. Sigue el estado con tu código y DNI/RUC.</li>
            </ol>
          </div>
          <div class="mt-6 flex flex-wrap justify-center gap-3">
            <a class="btn-primary" target="_blank" rel="noopener"
               [href]="shop.whatsappLink('Hola, hice el pedido ' + o.code + ' por S/ ' + o.total + '. Les envío la constancia de pago.')">
              💬 Enviar constancia por WhatsApp</a>
            <a class="btn-ghost border border-slate-300" [routerLink]="'/seguimiento' | store" [queryParams]="{ code: o.code }">📦 Seguir mi pedido</a>
            <a class="btn-ghost" [routerLink]="'/' | store">Seguir comprando</a>
          </div>
        </div>
      } @else {
        <h1 class="mb-6 text-2xl font-extrabold">🛒 Tu carrito</h1>

        @if (shop.cart().length === 0) {
          <div class="mk-box p-10 text-center">
            <p class="text-5xl">🛒</p>
            <p class="mt-3 font-semibold">Tu carrito está vacío</p>
            <p class="text-sm text-slate-500">Explora el catálogo y agrega los fardos que te interesen.</p>
            <a [routerLink]="'/' | store" class="mk-btn mk-btn-cart mt-4">Ir al catálogo</a>
          </div>
        } @else {
          <div class="grid gap-6 lg:grid-cols-[1fr_24rem]">
            <section class="space-y-6">
              <div class="mk-box divide-y divide-slate-100">
                @for (l of shop.cart(); track l.bale.id) {
                  <div class="flex gap-4 p-4">
                    <a [routerLink]="['/fardo', l.bale.id] | store"
                       class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br text-3xl {{ visual(l.bale.categoryName).bg }}">
                      @if (shop.photos(l.bale)[0]; as src) { <img [src]="src" [alt]="l.bale.name" class="h-full w-full object-cover" /> }
                      @else { {{ visual(l.bale.categoryName).emoji }} }
                    </a>
                    <div class="min-w-0 flex-1">
                      <a [routerLink]="['/fardo', l.bale.id] | store" class="font-semibold hover:text-brand-700">{{ l.bale.name }}</a>
                      <p class="text-xs text-slate-500">{{ l.bale.code }} · {{ l.bale.grade }} · {{ l.bale.price | currency: 'PEN' : 'S/' }} c/u</p>
                      <div class="mt-2 flex items-center gap-3">
                        <div class="flex items-center rounded-lg border border-slate-300 text-sm">
                          <button class="px-2 py-1" (click)="shop.setQuantity(l.bale.id, l.quantity - 1)" [disabled]="l.quantity <= 1">−</button>
                          <span class="w-8 text-center font-semibold">{{ l.quantity }}</span>
                          <button class="px-2 py-1" (click)="shop.setQuantity(l.bale.id, l.quantity + 1)"
                                  [disabled]="l.quantity >= l.bale.stock || l.quantity >= shop.maxQuantity">+</button>
                        </div>
                        <button class="text-xs text-red-600 hover:underline" (click)="shop.remove(l.bale.id)">Quitar</button>
                        @if (l.quantity >= l.bale.stock) { <span class="text-xs text-amber-600">Máximo disponible</span> }
                      </div>
                    </div>
                    <p class="font-bold">{{ l.bale.price * l.quantity | currency: 'PEN' : 'S/' }}</p>
                  </div>
                }
              </div>

              <form id="checkout" class="mk-box p-5" (ngSubmit)="checkout()">
                <h2 class="mb-1 text-lg font-bold">Tus datos</h2>
                <p class="mb-4 text-sm text-slate-500">Con tu DNI o RUC podrás seguir el pedido. No pedimos pago en línea:
                  te contactamos para coordinarlo.</p>
                <app-customer-fields [group]="form" />
                <label class="label mt-3" for="notes">Notas para la tienda</label>
                <textarea id="notes" class="input" rows="2" [(ngModel)]="notes" name="notes" maxlength="500"
                          placeholder="Ej.: envío por Shalom a Arequipa, prefiero tallas grandes…"></textarea>
              </form>
            </section>

            <!-- Resumen -->
            <aside>
              <div class="mk-box sticky top-32 p-5">
                <h2 class="mb-4 text-lg font-bold">Resumen</h2>
                <div class="space-y-2 text-sm">
                  <div class="flex justify-between"><span>Fardos ({{ shop.cartCount() }})</span><span>{{ shop.cartTotal() | currency: 'PEN' : 'S/' }}</span></div>
                  <div class="flex justify-between text-slate-500"><span>Pares aprox.</span><span>~{{ pairs() }}</span></div>
                  <div class="flex justify-between text-slate-500"><span>Envío</span><span>Se coordina</span></div>
                </div>
                <div class="my-4 flex justify-between border-t border-slate-200 pt-4 text-lg font-extrabold">
                  <span>Total</span><span>{{ shop.cartTotal() | currency: 'PEN' : 'S/' }}</span>
                </div>
                @if (error()) { <p class="mb-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
                <button form="checkout" class="mk-btn mk-btn-cart w-full !py-2.5 !text-[15px]" [disabled]="form.invalid || busy()">
                  {{ busy() ? 'Registrando…' : 'Confirmar pedido' }}
                </button>
                @if (form.invalid) { <p class="mt-2 text-center text-xs text-slate-500">Completa tus datos para continuar</p> }
                <a [href]="whatsappCart()" target="_blank" rel="noopener"
                   class="mt-3 block text-center text-sm font-semibold text-emerald-700 hover:underline">💬 Prefiero pedir por WhatsApp</a>
                <ul class="mt-4 space-y-1 text-xs text-slate-500">
                  <li>🔒 Tus datos solo se usan para tu pedido</li>
                  <li>📦 El stock queda separado al confirmar</li>
                  <li>💳 {{ shop.info()?.paymentMethods?.join(' · ') }}</li>
                </ul>
              </div>
            </aside>
          </div>
        }
      }
    </div>
  `,
})
export class CartPage implements OnInit {
  private api = inject(ApiService);
  protected shop = inject(ShopService);
  readonly visual = categoryVisual;

  readonly form = customerForm(inject(FormBuilder), this.shop.savedCustomer());
  notes = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly order = signal<Order | null>(null);

  readonly pairs = computed(() => this.shop.cart().reduce((n, l) => n + (l.bale.pairsApprox ?? 0) * l.quantity, 0));

  ngOnInit() {
    // Actualiza precio y stock de lo que quedó guardado en el carrito
    if (this.shop.cart().length) {
      this.api.bales({ active: true, size: 500 }).subscribe((p) => this.shop.refreshCart(this.shop.forStore(p.content)));
    }
  }

  whatsappCart(): string {
    const lines = this.shop.cart().map((l) => `• ${l.quantity} × ${l.bale.code} ${l.bale.name}`);
    return this.shop.whatsappLink(`Hola, quiero pedir:\n${lines.join('\n')}\nTotal aprox.: S/ ${this.shop.cartTotal()}`);
  }

  checkout() {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const customer = this.form.getRawValue();
    this.api
      .checkout({
        customer,
        notes: this.notes || undefined,
        items: this.shop.cart().map((l) => ({ baleId: l.bale.id, quantity: l.quantity })),
      })
      .subscribe({
        next: (o) => {
          this.shop.rememberCustomer(customer);
          this.shop.clearCart();
          this.order.set(o);
          this.busy.set(false);
          window.scrollTo({ top: 0 });
        },
        error: (e) => {
          this.error.set(errorMessage(e));
          this.busy.set(false);
          // Si cambió el stock, refresca el carrito para mostrar lo disponible
          this.api.bales({ active: true, size: 500 }).subscribe((p) => this.shop.refreshCart(this.shop.forStore(p.content)));
        },
      });
  }
}
