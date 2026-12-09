import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, errorMessage } from '../../core/api.service';
import { Tracking } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { StoreLinkPipe } from './store-link.pipe';

const STATUS_TEXT: Record<string, string> = {
  PENDIENTE: 'Recibimos tu pedido. Esperamos la confirmación de tu pago.',
  PAGADO: 'Pago confirmado. Estamos preparando tu envío.',
  ENVIADO: 'Tu pedido va en camino.',
  ENTREGADO: '¡Entregado! Gracias por tu compra.',
  CANCELADO: 'El pedido fue cancelado.',
  ACTIVA: 'Tu fardo está apartado. Concrétalo antes de que venza.',
  CONVERTIDA: 'Tu reserva se convirtió en pedido.',
  CANCELADA: 'La reserva fue cancelada.',
  VENCIDA: 'La reserva venció y el fardo volvió a estar disponible.',
  NUEVA: 'Recibimos tu consulta. Te responderemos pronto.',
  RESPONDIDA: 'Ya respondimos tu consulta.',
  CERRADA: 'La consulta está cerrada.',
};

/** Seguimiento público de pedidos, reservas y consultas. */
@Component({
  selector: 'app-tracking-page',
  imports: [StoreLinkPipe, FormsModule, RouterLink, CurrencyPipe, DatePipe],
  template: `
    <div class="mx-auto max-w-3xl px-4 py-10">
      <h1 class="text-3xl font-extrabold">📦 Seguimiento</h1>
      <p class="mt-1 text-slate-500">Consulta el estado de tu pedido (PED-), reserva (RES-) o consulta (CON-).</p>

      <form class="mk-box mt-6 grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto]" (ngSubmit)="search()">
        <div>
          <label class="label" for="code">Código</label>
          <input id="code" class="input font-mono uppercase" name="code" [(ngModel)]="codeValue" placeholder="PED-000001" />
        </div>
        <div>
          <label class="label" for="key">{{ isInquiry() ? 'Correo usado' : 'DNI o RUC' }}</label>
          <input id="key" class="input" name="key" [(ngModel)]="key" [placeholder]="isInquiry() ? 'tu@correo.com' : '12345678'" />
        </div>
        <button class="btn-primary self-end" [disabled]="!codeValue.trim() || !key.trim() || busy()">Buscar</button>
      </form>

      @if (error()) {
        <p class="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{{ error() }}</p>
      }

      @if (result(); as r) {
        <div class="mk-box mt-6 p-6">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="text-xs font-semibold uppercase text-slate-500">{{ r.type }}</p>
              <p class="font-mono text-2xl font-bold">{{ r.code }}</p>
              <p class="text-sm text-slate-500">Registrado el {{ r.createdAt | date: 'dd/MM/yyyy HH:mm' }}</p>
            </div>
            <span class="rounded-full px-3 py-1 text-sm font-bold" [class]="bad() ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'">
              {{ r.status }}
            </span>
          </div>
          <p class="mt-4 text-slate-700">{{ statusText()[r.status] }}</p>

          @if (!bad()) {
            <ol class="mt-6 flex items-center">
              @for (s of r.steps; track s; let i = $index; let last = $last) {
                <li class="flex items-center" [class.flex-1]="!last">
                  <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                        [class]="i <= stepIndex() ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-500'">{{ i <= stepIndex() ? '✓' : i + 1 }}</span>
                  <span class="ml-2 hidden text-xs font-semibold sm:inline" [class.text-slate-400]="i > stepIndex()">{{ s }}</span>
                  @if (!last) { <span class="mx-2 h-0.5 flex-1" [class]="i < stepIndex() ? 'bg-brand-600' : 'bg-slate-200'"></span> }
                </li>
              }
            </ol>
          }

          @if (r.lines.length) {
            <ul class="mt-6 space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              @for (l of r.lines; track l) { <li>• {{ l }}</li> }
            </ul>
          }
          @if (r.total) { <p class="mt-3 text-right text-lg font-bold">Total: {{ r.total | currency: 'PEN' : 'S/' }}</p> }
          @if (r.expiresAt && r.status === 'ACTIVA') {
            <p class="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">⏳ Vence el {{ r.expiresAt | date: "EEEE d 'de' MMMM, HH:mm" }}</p>
          }
          @if (r.type === 'CONSULTA') {
            <div class="mt-4 space-y-3 text-sm">
              <div class="rounded-lg bg-slate-50 p-3"><p class="text-xs font-semibold text-slate-500">TU PREGUNTA</p>{{ r.message }}</div>
              @if (r.answer) {
                <div class="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><p class="text-xs font-semibold text-emerald-700">RESPUESTA</p>{{ r.answer }}</div>
              }
            </div>
          } @else if (r.message) {
            <p class="mt-3 text-sm text-slate-500">📝 {{ r.message }}</p>
          }

          <div class="mt-6 flex flex-wrap gap-2">
            <a class="btn-primary" target="_blank" rel="noopener"
               [href]="shop.whatsappLink('Hola, consulto por mi ' + r.type.toLowerCase() + ' ' + r.code)">💬 Consultar por WhatsApp</a>
            <a class="btn-ghost" [routerLink]="'/' | store">Volver a la tienda</a>
          </div>
        </div>
      }
    </div>
  `,
})
export class TrackingPage implements OnInit {
  private api = inject(ApiService);
  protected shop = inject(ShopService);

  /** ?code= en la URL (withComponentInputBinding). */
  readonly code = input<string>();
  codeValue = '';
  key = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<Tracking | null>(null);
  readonly statusText = signal(STATUS_TEXT);

  readonly bad = computed(() => ['CANCELADO', 'CANCELADA', 'VENCIDA'].includes(this.result()?.status ?? ''));
  readonly stepIndex = computed(() => {
    const r = this.result();
    if (!r) return -1;
    const i = r.steps.indexOf(r.status);
    return i >= 0 ? i : r.steps.length - 1;
  });

  isInquiry() {
    return this.codeValue.trim().toUpperCase().startsWith('CON');
  }

  ngOnInit() {
    this.codeValue = this.code() ?? '';
    const saved = this.shop.savedCustomer();
    this.key = (this.isInquiry() ? saved?.email : saved?.documentNumber) ?? '';
    if (this.codeValue && this.key) this.search();
  }

  search() {
    this.busy.set(true);
    this.error.set(null);
    this.result.set(null);
    this.api.track(this.codeValue.trim(), this.key.trim()).subscribe({
      next: (r) => {
        this.result.set(r);
        this.busy.set(false);
      },
      error: (e) => {
        this.error.set(errorMessage(e));
        this.busy.set(false);
      },
    });
  }
}
