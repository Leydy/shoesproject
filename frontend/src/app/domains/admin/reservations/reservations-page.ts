import { CurrencyPipe, DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { ApiService, errorMessage } from '../../../core/api.service';
import { Reservation, RESERVATION_STATUSES, ReservationStatus } from '../../../core/models';

const STATUS_STYLE: Record<ReservationStatus, string> = {
  ACTIVA: 'bg-amber-100 text-amber-800',
  CONVERTIDA: 'bg-green-100 text-green-700',
  CANCELADA: 'bg-slate-200 text-slate-600',
  VENCIDA: 'bg-red-100 text-red-700',
};

/** Reservas hechas desde la tienda: convertir en pedido o cancelar. */
@Component({
  selector: 'app-reservations-page',
  imports: [CurrencyPipe, DatePipe],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Reservas</h1>
        <p class="text-sm text-slate-500">Fardos apartados desde la tienda. Al convertir se crea el pedido; al cancelar o vencer vuelve el stock.</p>
      </div>
      <div class="flex flex-wrap gap-1">
        <button class="btn-ghost" [class.bg-slate-200]="status() === null" (click)="filter(null)">Todas</button>
        @for (s of statuses; track s) {
          <button class="btn-ghost" [class.bg-slate-200]="status() === s" (click)="filter(s)">{{ s }}</button>
        }
      </div>
    </div>

    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }
    @if (message()) { <p class="mb-4 rounded-lg bg-green-50 p-2 text-sm text-green-700">{{ message() }}</p> }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr><th>Código</th><th>Cliente</th><th>Fardo</th><th>Total</th><th>Estado</th><th>Vence</th><th></th></tr></thead>
        <tbody>
          @for (r of items(); track r.id) {
            <tr>
              <td class="font-mono text-xs">{{ r.code }}<br /><span class="text-slate-400">{{ r.createdAt | date: 'dd/MM HH:mm' }}</span></td>
              <td>
                <p class="font-medium">{{ r.customerName }}</p>
                <p class="text-xs text-slate-500">{{ r.documentNumber }} ·
                  <a class="text-emerald-700 hover:underline" target="_blank" rel="noopener" [href]="'https://wa.me/' + digits(r.phone)">{{ r.phone }}</a></p>
                @if (r.notes) { <p class="text-xs italic text-slate-500">“{{ r.notes }}”</p> }
              </td>
              <td>{{ r.quantity }} × {{ r.baleName }}<br /><span class="font-mono text-xs text-slate-400">{{ r.baleCode }}</span></td>
              <td class="font-semibold">{{ r.total | currency: 'PEN' : 'S/' }}</td>
              <td>
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="style[r.status]">{{ r.status }}</span>
                @if (r.orderCode) { <p class="mt-1 font-mono text-xs">→ {{ r.orderCode }}</p> }
              </td>
              <td class="text-xs">
                {{ r.expiresAt | date: 'dd/MM HH:mm' }}
                @if (r.status === 'ACTIVA') { <p class="font-semibold text-amber-700">{{ remaining(r) }}</p> }
              </td>
              <td class="whitespace-nowrap text-right">
                @if (r.status === 'ACTIVA') {
                  <button class="btn-ghost text-green-700" (click)="convert(r)">→ Pedido</button>
                  <button class="btn-ghost text-red-600" (click)="cancel(r)">Cancelar</button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="py-8 text-center text-slate-400">No hay reservas</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class ReservationsPage implements OnInit {
  private api = inject(ApiService);
  readonly statuses = RESERVATION_STATUSES;
  readonly style = STATUS_STYLE;
  readonly items = signal<Reservation[]>([]);
  readonly status = signal<ReservationStatus | null>('ACTIVA');
  readonly error = signal<string | null>(null);
  readonly message = signal<string | null>(null);

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.reservations(this.status()).subscribe((r) => this.items.set(r));
  }

  filter(s: ReservationStatus | null) {
    this.status.set(s);
    this.load();
  }

  remaining(r: Reservation): string {
    const ms = new Date(r.expiresAt).getTime() - Date.now();
    if (ms <= 0) return 'vencida';
    const h = Math.floor(ms / 3_600_000);
    return h >= 1 ? `quedan ${h} h` : `quedan ${Math.ceil(ms / 60_000)} min`;
  }

  digits(phone: string) {
    const d = phone.replace(/\D/g, '');
    return d.length === 9 ? '51' + d : d;
  }

  convert(r: Reservation) {
    if (!confirm(`¿Convertir ${r.code} en pedido para ${r.customerName}?`)) return;
    this.run(this.api.convertReservation(r.id), (x) => `Reserva ${x.code} convertida en el pedido ${x.orderCode}`);
  }

  cancel(r: Reservation) {
    if (!confirm(`¿Cancelar la reserva ${r.code}? El stock vuelve al catálogo.`)) return;
    this.run(this.api.cancelReservation(r.id), (x) => `Reserva ${x.code} cancelada`);
  }

  private run(obs: ReturnType<ApiService['cancelReservation']>, msg: (r: Reservation) => string) {
    this.error.set(null);
    this.message.set(null);
    obs.subscribe({
      next: (x) => {
        this.message.set(msg(x));
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
