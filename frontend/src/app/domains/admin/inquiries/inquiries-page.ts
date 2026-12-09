import { DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { firstOfMonthIso, inDays, todayIso } from '../../../core/dates';
import { INQUIRY_STATUSES, Inquiry, InquiryStatus } from '../../../core/models';
import { ClientList, ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

type InqSort = 'createdAt' | 'name' | 'answeredAt';
type Period = '' | 'today' | '7d' | 'month';

const STATUS_TAG: Record<InquiryStatus, string> = {
  NUEVA: 'tag-amber',
  RESPONDIDA: 'tag-green',
  CERRADA: 'tag-stone',
};

const STATUS_LABEL: Record<InquiryStatus, string> = {
  NUEVA: 'Nueva',
  RESPONDIDA: 'Respondida',
  CERRADA: 'Cerrada',
};

const PERIOD_LABEL: Record<Exclude<Period, ''>, string> = { today: 'Hoy', '7d': 'Últimos 7 días', month: 'Este mes' };

/** Consultas de clientes desde la tienda: responder y cerrar. */
@Component({
  selector: 'app-inquiries-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [DatePipe, FormsModule, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Consultas</h1>
        <p class="mt-1 text-sm text-stone-500">El cliente ve tu respuesta en Seguimiento con su código CON- y su correo.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar las consultas filtradas en CSV (Excel)" (click)="exportCsv()" [disabled]="!list.total()">
          <app-admin-icon name="download" cls="h-4 w-4" /> Exportar
        </button>
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!loaded()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por código, nombre, correo, teléfono, fardo o texto" [value]="list.search()" (valueChange)="list.setSearch($event)" />
        <select class="input w-auto" [ngModel]="status()" (ngModelChange)="setStatus($event)" aria-label="Estado">
          <option [ngValue]="null">Todos los estados</option>
          @for (s of statuses; track s) { <option [ngValue]="s">{{ statusLabel[s] }}s</option> }
        </select>
        <select class="input w-auto" [ngModel]="about()" (ngModelChange)="about.set($event); list.reset()" aria-label="Tema">
          <option value="">Todos los temas</option>
          <option value="BALE">Sobre un fardo</option>
          <option value="GENERAL">Generales</option>
        </select>
        <select class="input w-auto" [ngModel]="period()" (ngModelChange)="period.set($event); list.reset()" aria-label="Fecha">
          <option value="">Todas las fechas</option>
          <option value="today">Hoy</option>
          <option value="7d">Últimos 7 días</option>
          <option value="month">Este mes</option>
        </select>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="iq-sort">Ordenar</label>
          <select id="iq-sort" class="input w-auto" [ngModel]="list.sortKey()" (ngModelChange)="list.setSortKey($event)">
            <option value="createdAt:desc">Más recientes</option>
            <option value="createdAt:asc">Más antiguas</option>
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="answeredAt:desc">Respondidas recientemente</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="load()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>
      <app-filter-chips [chips]="chips()" (remove)="clear($any($event))" (clearAll)="clearAll()" />
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800" animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
        <app-admin-icon name="warning" cls="h-4 w-4" /> {{ error() }}
        <button class="ml-auto text-red-700 hover:text-red-900" appTooltip="Cerrar" (click)="error.set(null)"><app-admin-icon name="x" cls="h-4 w-4" /></button>
      </div>
    }

    <!-- Tabla -->
    <div class="card relative overflow-hidden">
      @if (loading() && loaded()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && loaded()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="list.toggleSort('createdAt', 'desc')">Fecha <app-admin-icon [name]="list.sortIcon('createdAt')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="list.toggleSort('name')">Cliente <app-admin-icon [name]="list.sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th>Consulta</th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!loaded()) {
              @for (i of [1, 2, 3, 4, 5]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (q of list.rows(); track q.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="q.status === 'CERRADA'">
                  <td class="whitespace-nowrap">
                    <span class="font-mono text-[13px] font-semibold text-stone-900">{{ q.code }}</span>
                    <span class="block text-[11px] text-stone-500">{{ q.createdAt | date: 'dd/MM/yyyy HH:mm' }}</span>
                  </td>
                  <td>
                    <span class="font-medium text-stone-900">{{ q.name }}</span>
                    <span class="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                      <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + q.email" [appTooltip]="'Escribir a ' + q.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /> {{ q.email }}</a>
                      @if (q.phone) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'tel:' + q.phone" [appTooltip]="'Llamar al ' + q.phone"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ q.phone }}</a> }
                    </span>
                  </td>
                  <td class="max-w-md">
                    @if (q.baleCode) { <span class="mb-0.5 flex items-center gap-1 text-xs text-stone-500"><app-admin-icon name="cube" cls="h-3 w-3" /> sobre <b class="font-mono">{{ q.baleCode }}</b> {{ q.baleName }}</span> }
                    <button class="line-clamp-2 text-left text-sm text-stone-800 hover:underline" (click)="open(q)" appTooltip="Ver completa">{{ q.message }}</button>
                    @if (q.answer) {
                      <span class="mt-1 flex items-start gap-1 text-xs text-emerald-800"><app-admin-icon name="check" cls="mt-0.5 h-3 w-3 shrink-0" />
                        <span class="line-clamp-1">{{ q.answer }}</span></span>
                    }
                  </td>
                  <td>
                    <span class="tag" [class]="statusTag[q.status]">{{ statusLabel[q.status] }}</span>
                    @if (q.answeredAt) { <span class="block text-[11px] text-stone-500">{{ q.answeredAt | date: 'dd/MM HH:mm' }}</span> }
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      @if (q.status !== 'CERRADA') {
                        <button class="icon-btn" (click)="open(q, true)" [appTooltip]="q.answer ? 'Editar respuesta' : 'Responder'"><app-admin-icon [name]="q.answer ? 'pencil' : 'chat'" cls="h-4 w-4" /></button>
                        <button class="icon-btn" (click)="toClose.set(q)" [disabled]="busyId() === q.id" appTooltip="Cerrar consulta"><app-admin-icon name="x-circle" cls="h-4 w-4" /></button>
                      } @else {
                        <button class="icon-btn" (click)="open(q)" appTooltip="Ver consulta"><app-admin-icon name="search" cls="h-4 w-4" /></button>
                      }
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="chat" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ninguna consulta coincide con los filtros' : 'No hay consultas' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Aparecerán cuando un cliente pregunte desde la tienda.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (loaded()) {
        <app-pager [page]="list.page()" [size]="list.size()" [total]="list.total()" noun="consulta(s)" (pageChange)="list.go($event)" (sizeChange)="list.setSize($event)" />
      }
    </div>

    <!-- Detalle y respuesta (panel lateral) -->
    @if (viewing(); as q) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="viewing.set(null)"></div>
        <div class="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" role="dialog" aria-modal="true" aria-label="Consulta">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">Consulta {{ q.code }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ q.name }}</h2>
              <p class="flex flex-wrap items-center gap-3 text-xs text-stone-500">
                <a class="inline-flex items-center gap-1 hover:underline" [href]="'mailto:' + q.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /> {{ q.email }}</a>
                @if (q.phone) { <span class="inline-flex items-center gap-1"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ q.phone }}</span> }
              </p>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="viewing.set(null)"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div class="flex flex-wrap items-center gap-2 text-xs text-stone-500">
              <span class="tag" [class]="statusTag[q.status]">{{ statusLabel[q.status] }}</span>
              <span>{{ q.createdAt | date: 'dd/MM/yyyy HH:mm' }}</span>
              @if (q.baleCode) { <span class="inline-flex items-center gap-1"><app-admin-icon name="cube" cls="h-3 w-3" /> sobre <b class="font-mono">{{ q.baleCode }}</b> {{ q.baleName }}</span> }
            </div>
            <p class="whitespace-pre-line rounded border border-stone-200 bg-stone-50 p-3 text-sm text-stone-800">{{ q.message }}</p>

            @if (q.answer && !editing()) {
              <div class="rounded border border-emerald-200 bg-emerald-50 p-3 text-sm">
                <p class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-emerald-700">Respuesta · {{ q.answeredAt | date: 'dd/MM HH:mm' }}</p>
                <p class="mt-1 whitespace-pre-line text-stone-800">{{ q.answer }}</p>
              </div>
            }
            @if (editing()) {
              <div>
                <label class="label" for="iq-answer">Respuesta</label>
                <textarea id="iq-answer" class="input" rows="6" [(ngModel)]="answer" placeholder="Escribe la respuesta…"></textarea>
              </div>
            }
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            @if (editing()) {
              <button type="button" class="btn-ghost" (click)="q.answer ? editing.set(false) : viewing.set(null)">Cancelar</button>
              <button class="btn-primary" [disabled]="!answer.trim() || saving()" (click)="send(q)">
                @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
                Enviar respuesta
              </button>
            } @else {
              @if (q.status !== 'CERRADA') {
                <button type="button" class="btn-ghost" (click)="toClose.set(q)"><app-admin-icon name="x-circle" cls="h-4 w-4" /> Cerrar consulta</button>
                <button type="button" class="btn-primary" (click)="startEdit(q)"><app-admin-icon name="pencil" cls="h-4 w-4" /> {{ q.answer ? 'Editar respuesta' : 'Responder' }}</button>
              } @else {
                <button type="button" class="btn-ghost" (click)="viewing.set(null)">Cerrar</button>
              }
            }
          </footer>
        </div>
      </div>
    }

    @if (toClose(); as q) {
      <app-confirm-dialog title="Cerrar consulta" confirmText="Cerrar consulta" icon="x-circle" [danger]="false" [busy]="busyId() === q.id"
                          (cancel)="toClose.set(null)" (confirm)="close(q)">
        La consulta <b>{{ q.code }}</b> de {{ q.name }} quedará cerrada y ya no se podrá responder.
        @if (!q.answer) {
          <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900"><app-admin-icon name="warning" cls="h-4 w-4" /> Aún no tiene respuesta.</p>
        }
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class InquiriesPage implements OnInit {
  private api = inject(ApiService);
  protected readonly toast = new Toaster();
  readonly statuses = INQUIRY_STATUSES;
  readonly statusTag = STATUS_TAG;
  readonly statusLabel = STATUS_LABEL;
  readonly items = signal<Inquiry[]>([]);
  readonly status = signal<InquiryStatus | null>('NUEVA');
  readonly error = signal<string | null>(null);
  protected readonly about = signal<'' | 'BALE' | 'GENERAL'>('');
  protected readonly period = signal<Period>('');
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly busyId = signal<number | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly viewing = signal<Inquiry | null>(null);
  readonly editing = signal(false);
  protected readonly toClose = signal<Inquiry | null>(null);
  answer = '';

  protected readonly list = new ClientList<Inquiry, InqSort>({
    items: this.items,
    text: (q) => [q.code, q.name, q.email, q.phone, q.baleCode, q.baleName, q.message, q.answer],
    filter: (q) => (!this.status() || q.status === this.status())
      && (!this.about() || (this.about() === 'BALE' ? !!q.baleId || !!q.baleCode : !q.baleId && !q.baleCode))
      && this.inPeriod(q.createdAt),
    sorters: { createdAt: (q) => q.createdAt, name: (q) => q.name, answeredAt: (q) => q.answeredAt },
    sort: 'createdAt',
    dir: 'desc',
  });

  protected readonly chips = computed(() => {
    const out: FilterChip[] = [];
    const t = this.list.search().trim();
    if (t) out.push({ key: 'q', label: `«${t}»` });
    const s = this.status();
    if (s) out.push({ key: 'status', label: STATUS_LABEL[s] + 's' });
    if (this.about()) out.push({ key: 'about', label: this.about() === 'BALE' ? 'Sobre un fardo' : 'Generales' });
    const p = this.period();
    if (p) out.push({ key: 'period', label: PERIOD_LABEL[p] });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const all = this.items();
    const s = this.status();
    const n = (st: InquiryStatus) => all.filter((q) => q.status === st).length;
    const today = all.filter((q) => q.createdAt.slice(0, 10) === todayIso()).length;
    const kpi = (key: string, st: InquiryStatus, icon: string, sub: string, color?: string): Kpi => ({
      key, label: STATUS_LABEL[st] + 's', icon, value: n(st), sub, color, on: s === st,
      tip: s === st ? 'Ver todas' : `Filtrar consultas ${STATUS_LABEL[st].toLowerCase()}s`, apply: () => this.setStatus(s === st ? null : st),
    });
    return [
      { key: 'total', label: 'Consultas', icon: 'chat', value: all.length, sub: `${today} hoy`, tip: 'Ver todas', apply: () => this.clearAll() },
      kpi('new', 'NUEVA', 'warning', 'Esperan respuesta', 'text-amber-700'),
      kpi('answered', 'RESPONDIDA', 'check-circle', 'El cliente ya la ve', 'text-emerald-700'),
      kpi('closed', 'CERRADA', 'x-circle', 'Archivadas', 'text-stone-500'),
    ];
  });

  ngOnInit() {
    this.load();
  }

  /** Trae todas las consultas (el filtro de estado se aplica en pantalla para que los indicadores cuenten todo). */
  load() {
    this.loading.set(true);
    this.api.inquiries(null).subscribe({
      next: (q) => {
        this.items.set(q);
        this.loading.set(false);
        this.loaded.set(true);
        const v = this.viewing();
        if (v) this.viewing.set(q.find((x) => x.id === v.id) ?? null);
      },
      error: (e) => {
        this.loading.set(false);
        this.loaded.set(true);
        this.error.set(errorMessage(e));
      },
    });
  }

  setStatus(s: InquiryStatus | null) {
    this.status.set(s);
    this.list.reset();
  }

  private inPeriod(iso: string): boolean {
    const p = this.period();
    if (!p) return true;
    const from = p === 'today' ? todayIso() : p === '7d' ? inDays(-6) : firstOfMonthIso();
    const d = new Date(iso);
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return local >= from;
  }

  protected clear(key: string) {
    if (key === 'q') this.list.setSearch('');
    if (key === 'status') this.status.set(null);
    if (key === 'about') this.about.set('');
    if (key === 'period') this.period.set('');
    this.list.reset();
  }

  protected clearAll() {
    this.list.setSearch('');
    this.status.set(null);
    this.about.set('');
    this.period.set('');
  }

  protected onEscape() {
    if (this.toClose()) this.toClose.set(null);
    else if (this.viewing()) this.viewing.set(null);
  }

  protected open(q: Inquiry, edit = false) {
    this.formError.set(null);
    this.viewing.set(q);
    if (edit || (!q.answer && q.status !== 'CERRADA')) this.startEdit(q);
    else this.editing.set(false);
  }

  protected startEdit(q: Inquiry) {
    this.answer = q.answer ?? '';
    this.editing.set(true);
    setTimeout(() => document.getElementById('iq-answer')?.focus(), 250);
  }

  send(q: Inquiry) {
    this.formError.set(null);
    this.saving.set(true);
    this.api.answerInquiry(q.id, this.answer.trim()).subscribe({
      next: () => {
        this.saving.set(false);
        this.editing.set(false);
        this.viewing.set(null);
        this.toast.ok(`Respuesta enviada a ${q.name}`);
        this.load();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(errorMessage(e));
      },
    });
  }

  close(q: Inquiry) {
    this.busyId.set(q.id);
    this.api.closeInquiry(q.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toClose.set(null);
        this.viewing.set(null);
        this.toast.ok(`Consulta ${q.code} cerrada`);
        this.load();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toClose.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected exportCsv() {
    const rows = this.list.filtered().map((q) => [
      q.code, q.createdAt, q.name, q.email, q.phone, q.baleCode, q.baleName, q.message, STATUS_LABEL[q.status], q.answer, q.answeredAt,
    ]);
    downloadCsv(`consultas_${todayIso()}.csv`, ['Código', 'Fecha', 'Nombre', 'Correo', 'Teléfono', 'Fardo', 'Nombre fardo', 'Consulta', 'Estado', 'Respuesta', 'Respondida'], rows);
    this.toast.ok(`${rows.length} consulta(s) exportadas`);
  }
}
