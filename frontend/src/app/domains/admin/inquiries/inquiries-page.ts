import { DatePipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { INQUIRY_STATUSES, Inquiry, InquiryStatus } from '../../../core/models';

const STATUS_STYLE: Record<InquiryStatus, string> = {
  NUEVA: 'bg-amber-100 text-amber-800',
  RESPONDIDA: 'bg-green-100 text-green-700',
  CERRADA: 'bg-slate-200 text-slate-600',
};

/** Consultas de clientes desde la tienda: responder y cerrar. */
@Component({
  selector: 'app-inquiries-page',
  imports: [DatePipe, FormsModule],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Consultas</h1>
        <p class="text-sm text-slate-500">El cliente ve tu respuesta en Seguimiento con su código CON- y su correo.</p>
      </div>
      <div class="flex flex-wrap gap-1">
        <button class="btn-ghost" [class.bg-slate-200]="status() === null" (click)="filter(null)">Todas</button>
        @for (s of statuses; track s) {
          <button class="btn-ghost" [class.bg-slate-200]="status() === s" (click)="filter(s)">{{ s }}</button>
        }
      </div>
    </div>

    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }

    <div class="space-y-3">
      @for (q of items(); track q.id) {
        <article class="card p-4">
          <div class="flex flex-wrap items-start gap-3">
            <div class="flex-1">
              <p class="font-semibold">{{ q.name }}
                <span class="ml-1 text-xs font-normal text-slate-500">
                  <a class="hover:underline" [href]="'mailto:' + q.email">{{ q.email }}</a>{{ q.phone ? ' · ' + q.phone : '' }}
                </span>
              </p>
              <p class="text-xs text-slate-400"><span class="font-mono">{{ q.code }}</span> · {{ q.createdAt | date: 'dd/MM/yyyy HH:mm' }}
                @if (q.baleCode) { · sobre <b>{{ q.baleCode }}</b> {{ q.baleName }} }</p>
            </div>
            <span class="rounded-full px-2 py-0.5 text-xs font-semibold" [class]="style[q.status]">{{ q.status }}</span>
          </div>
          <p class="mt-3 whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm">{{ q.message }}</p>

          @if (q.answer && editing() !== q.id) {
            <div class="mt-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm">
              <p class="text-xs font-semibold text-green-700">RESPUESTA · {{ q.answeredAt | date: 'dd/MM HH:mm' }}</p>
              <p class="whitespace-pre-line">{{ q.answer }}</p>
            </div>
          }

          @if (editing() === q.id) {
            <textarea class="input mt-3" rows="3" [(ngModel)]="answer" placeholder="Escribe la respuesta…"></textarea>
            <div class="mt-2 flex gap-2">
              <button class="btn-primary" [disabled]="!answer.trim()" (click)="send(q)">Enviar respuesta</button>
              <button class="btn-ghost" (click)="editing.set(null)">Cancelar</button>
            </div>
          } @else if (q.status !== 'CERRADA') {
            <div class="mt-3 flex gap-2">
              <button class="btn-ghost border border-slate-300" (click)="edit(q)">{{ q.answer ? 'Editar respuesta' : 'Responder' }}</button>
              <button class="btn-ghost text-slate-500" (click)="close(q)">Cerrar</button>
            </div>
          }
        </article>
      } @empty {
        <div class="card p-8 text-center text-slate-400">No hay consultas</div>
      }
    </div>
  `,
})
export class InquiriesPage implements OnInit {
  private api = inject(ApiService);
  readonly statuses = INQUIRY_STATUSES;
  readonly style = STATUS_STYLE;
  readonly items = signal<Inquiry[]>([]);
  readonly status = signal<InquiryStatus | null>('NUEVA');
  readonly editing = signal<number | null>(null);
  readonly error = signal<string | null>(null);
  answer = '';

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.inquiries(this.status()).subscribe((q) => this.items.set(q));
  }

  filter(s: InquiryStatus | null) {
    this.status.set(s);
    this.load();
  }

  edit(q: Inquiry) {
    this.answer = q.answer ?? '';
    this.editing.set(q.id);
  }

  send(q: Inquiry) {
    this.error.set(null);
    this.api.answerInquiry(q.id, this.answer.trim()).subscribe({
      next: () => {
        this.editing.set(null);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  close(q: Inquiry) {
    this.api.closeInquiry(q.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
