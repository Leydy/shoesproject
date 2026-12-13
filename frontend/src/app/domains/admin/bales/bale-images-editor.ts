import { HttpEventType, HttpResponse } from '@angular/common/http';
import { Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { concatMap, filter, from, last, map, Observable, of } from 'rxjs';
import { ApiService, errorMessage, mediaUrl } from '../../../core/api.service';
import { ApiResponse, BaleImage } from '../../../core/models';
import { ConfirmDialog } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';

const MAX_IMAGES = 12;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Imagen de la galería: guardada en el servidor (id) o en cola hasta que se registre el fardo. */
interface Item {
  key: string;
  id?: number;
  /** Ruta para mostrarla (la del servidor o un blob: local). */
  url: string;
  source: 'URL' | 'FILE';
  fileName?: string | null;
  /** Archivo en cola (fardo nuevo). */
  file?: File;
}

let seq = 0;

/**
 * Galería de imágenes del fardo: subir archivos (botón o arrastrar), pegar URLs, ordenar (arrastrando o con flechas),
 * elegir la principal, eliminar y ver en grande. Con un fardo nuevo (sin id) todo queda en cola y se sube con
 * {@link flush} justo después de registrarlo.
 */
@Component({
  selector: 'app-bale-images-editor',
  imports: [FormsModule, AdminIcon, Tooltip, ConfirmDialog],
  host: { '(document:keydown.escape)': 'preview.set(null)' },
  template: `
    <div class="rounded border border-stone-200 p-3" (dragover)="onDragOver($event)" (dragleave)="dropping.set(false)" (drop)="onDrop($event, null)">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span class="label !mb-0">Imágenes <span class="font-normal text-stone-400">({{ items().length }}/{{ max }})</span></span>
        <span class="text-xs text-stone-500">La primera es la principal (la que se ve en la lista y en la tienda).</span>
      </div>

      @if (loading()) {
        <div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
          @for (i of [1, 2, 3]; track i) { <span class="skeleton block aspect-square rounded"></span> }
        </div>
      } @else if (items().length) {
        <ul class="grid grid-cols-3 gap-2 sm:grid-cols-4">
          @for (it of items(); track it.key; let i = $index, first = $first, lastItem = $last) {
            <li class="group relative aspect-square overflow-hidden rounded border bg-stone-50"
                [class.border-orange-400]="first" [class.border-stone-200]="!first" [class.opacity-40]="dragIndex() === i"
                [class.ring-2]="overIndex() === i && dragIndex() !== null" [class.ring-orange-300]="overIndex() === i"
                draggable="true" (dragstart)="onDragStart($event, i)" (dragend)="dragIndex.set(null); overIndex.set(null)"
                (dragover)="overIndex.set(i)" (drop)="onDrop($event, i)">
              <button type="button" class="block h-full w-full" (click)="preview.set(it.url)" [appTooltip]="it.fileName || it.url">
                <img [src]="it.url" [alt]="it.fileName || 'Imagen ' + (i + 1)" class="h-full w-full object-cover" loading="lazy" draggable="false" />
              </button>
              @if (first) {
                <span class="pointer-events-none absolute left-1 top-1 rounded bg-orange-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Principal</span>
              }
              <span class="pointer-events-none absolute right-1 top-1 rounded bg-white/90 px-1 text-[10px] text-stone-600" [title]="it.source === 'URL' ? 'URL' : 'Archivo'">
                {{ it.source === 'URL' ? 'URL' : 'Archivo' }}{{ it.id ? '' : ' · en cola' }}
              </span>
              <div class="absolute inset-x-0 bottom-0 flex justify-center gap-0.5 bg-white/90 p-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                <button type="button" class="icon-btn !h-7 !w-7" [disabled]="first || busy()" (click)="move(i, -1)" appTooltip="Mover a la izquierda"><app-admin-icon name="chevron-left" cls="h-3.5 w-3.5" /></button>
                <button type="button" class="icon-btn !h-7 !w-7" [disabled]="first || busy()" (click)="move(i, -i)" appTooltip="Hacer principal"><app-admin-icon name="star" cls="h-3.5 w-3.5" /></button>
                <button type="button" class="icon-btn !h-7 !w-7" [disabled]="lastItem || busy()" (click)="move(i, 1)" appTooltip="Mover a la derecha"><app-admin-icon name="chevron-right" cls="h-3.5 w-3.5" /></button>
                <button type="button" class="icon-btn icon-btn-danger !h-7 !w-7" [disabled]="busy()" (click)="askRemove(it)" appTooltip="Quitar imagen"><app-admin-icon name="trash" cls="h-3.5 w-3.5" /></button>
              </div>
            </li>
          }
        </ul>
      }

      <!-- Zona para soltar / subir -->
      <div class="mt-2 flex flex-col items-center justify-center gap-1 rounded border-2 border-dashed px-3 py-4 text-center text-sm transition-colors"
           [class.border-orange-400]="dropping()" [class.bg-orange-50]="dropping()" [class.border-stone-200]="!dropping()">
        @if (uploading() !== null) {
          <span class="flex items-center gap-2 text-stone-700"><span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> Subiendo… {{ uploading() }}%</span>
          <span class="mt-1 block h-1.5 w-48 overflow-hidden rounded bg-stone-100"><span class="block h-full bg-orange-500 transition-all" [style.width.%]="uploading()"></span></span>
        } @else {
          <app-admin-icon name="photo" cls="h-6 w-6 text-stone-400" />
          <span class="text-stone-600">Arrastra imágenes aquí o
            <button type="button" class="font-semibold text-orange-700 hover:underline" [disabled]="full()" (click)="picker.click()">súbelas desde tu equipo</button></span>
          <span class="text-xs text-stone-400">JPG, PNG, WEBP o GIF · hasta 5 MB cada una · máximo {{ max }}</span>
        }
        <input #picker type="file" class="hidden" accept="image/jpeg,image/png,image/webp,image/gif" multiple (change)="onPick(picker)" />
      </div>

      <div class="mt-2 flex gap-2">
        <div class="relative flex-1">
          <app-admin-icon name="link" cls="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input class="input !pl-8" placeholder="Pegar URL de imagen (https://…)" [(ngModel)]="urlDraft" [ngModelOptions]="{ standalone: true }"
                 (keydown.enter)="$event.preventDefault(); addUrl()" aria-label="Pegar URL de imagen" maxlength="1000" />
        </div>
        <button type="button" class="btn-ghost whitespace-nowrap" [disabled]="!urlDraft.trim() || busy() || full()" (click)="addUrl()">
          <app-admin-icon name="plus" cls="h-4 w-4" /> Agregar
        </button>
        <button type="button" class="btn-ghost whitespace-nowrap" [disabled]="busy() || full()" (click)="picker.click()">
          <app-admin-icon name="upload" cls="h-4 w-4" /> Subir imágenes
        </button>
      </div>

      @if (message()) {
        <p class="mt-2 flex items-start gap-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900" animate.enter="anim-scale-in">
          <app-admin-icon name="warning" cls="h-4 w-4 shrink-0" /> <span class="whitespace-pre-line">{{ message() }}</span>
          <button type="button" class="ml-auto" (click)="message.set(null)" aria-label="Cerrar"><app-admin-icon name="x" cls="h-3.5 w-3.5" /></button>
        </p>
      }
      @if (!baleId() && items().length) {
        <p class="mt-2 text-xs text-stone-500">Las imágenes se subirán al guardar el fardo.</p>
      }
    </div>

    @if (preview(); as src) {
      <div class="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/80 p-6" animate.enter="anim-fade-in" (click)="preview.set(null)" role="dialog" aria-label="Vista previa">
        <img [src]="src" alt="Vista previa" class="max-h-full max-w-full rounded shadow-2xl" />
        <button type="button" class="absolute right-4 top-4 rounded-full bg-white/90 p-2 text-stone-700" (click)="preview.set(null)" aria-label="Cerrar"><app-admin-icon name="x" cls="h-5 w-5" /></button>
      </div>
    }

    @if (toDelete(); as it) {
      <app-confirm-dialog title="Quitar imagen" confirmText="Quitar" [busy]="busy()" (cancel)="toDelete.set(null)" (confirm)="remove(it)">
        Se quitará esta imagen del fardo{{ items()[0]?.key === it.key ? ' (es la principal: la siguiente pasará a serlo)' : '' }}.
        <img [src]="it.url" alt="" class="mt-3 h-24 w-24 rounded border border-stone-200 object-cover" />
      </app-confirm-dialog>
    }
  `,
})
export class BaleImagesEditor {
  private api = inject(ApiService);

  /** Fardo cuyas imágenes se editan; null = fardo nuevo (las imágenes quedan en cola). */
  readonly baleId = input<number | null>(null);
  /** Galería guardada tras cada cambio en el servidor (la primera es la principal). */
  readonly changed = output<BaleImage[]>();

  protected readonly max = MAX_IMAGES;
  protected readonly items = signal<Item[]>([]);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly uploading = signal<number | null>(null);
  protected readonly message = signal<string | null>(null);
  protected readonly preview = signal<string | null>(null);
  protected readonly toDelete = signal<Item | null>(null);
  protected readonly dropping = signal(false);
  protected readonly dragIndex = signal<number | null>(null);
  protected readonly overIndex = signal<number | null>(null);
  protected urlDraft = '';

  constructor() {
    effect(() => {
      const id = this.baleId();
      untracked(() => this.load(id));
    });
    inject(DestroyRef).onDestroy(() => this.revokeAll());
  }

  /** Hay un diálogo propio abierto (para que Esc no cierre el formulario). */
  overlayOpen() {
    return !!this.preview() || !!this.toDelete();
  }

  /** Imágenes en cola (fardo nuevo). */
  hasQueue() {
    return this.items().some((i) => !i.id);
  }

  protected full() {
    return this.items().length >= MAX_IMAGES;
  }

  private load(id: number | null) {
    this.message.set(null);
    if (!id) {
      this.revokeAll();
      this.items.set([]);
      return;
    }
    // Si quedó algo en cola (p. ej. falló al registrar el fardo) se conserva para subirlo con flush
    this.loading.set(true);
    this.api.baleImages(id).subscribe({
      next: (list) => {
        this.loading.set(false);
        this.setFromServer(list, false);
      },
      error: (e) => {
        this.loading.set(false);
        this.message.set(errorMessage(e));
      },
    });
  }

  // ---------------------------------------------------------------- agregar

  protected onPick(input: HTMLInputElement) {
    if (input.files?.length) this.addFiles(Array.from(input.files));
    input.value = '';
  }

  protected onDragOver(e: DragEvent) {
    e.preventDefault();
    if (this.dragIndex() === null) this.dropping.set(true);
  }

  /** Suelta archivos (desde el equipo) o reordena una miniatura arrastrada. */
  protected onDrop(e: DragEvent, target: number | null) {
    e.preventDefault();
    e.stopPropagation();
    this.dropping.set(false);
    const from = this.dragIndex();
    this.dragIndex.set(null);
    this.overIndex.set(null);
    if (from !== null) {
      if (target !== null && target !== from) this.reorder(this.moved(from, target));
      return;
    }
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) this.addFiles(files);
  }

  protected onDragStart(e: DragEvent, i: number) {
    this.dragIndex.set(i);
    e.dataTransfer?.setData('text/plain', String(i));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  private addFiles(files: File[]) {
    const errors: string[] = [];
    const ok: File[] = [];
    for (const f of files) {
      if (!TYPES.includes(f.type)) errors.push(`«${f.name}» no es una imagen JPG, PNG, WEBP o GIF.`);
      else if (f.size > MAX_BYTES) errors.push(`«${f.name}» pesa ${(f.size / 1024 / 1024).toFixed(1)} MB (máximo 5 MB).`);
      else ok.push(f);
    }
    const room = MAX_IMAGES - this.items().length;
    if (ok.length > room) {
      errors.push(`Solo caben ${MAX_IMAGES} imágenes por fardo: se omitieron ${ok.length - Math.max(room, 0)}.`);
      ok.splice(Math.max(room, 0));
    }
    this.message.set(errors.length ? errors.join('\n') : null);
    if (!ok.length) return;
    const id = this.baleId();
    if (!id) {
      this.items.update((list) => [...list, ...ok.map((f) => ({ key: 'q' + ++seq, url: URL.createObjectURL(f), source: 'FILE' as const, fileName: f.name, file: f }))]);
      return;
    }
    this.busy.set(true);
    this.uploading.set(0);
    this.api.uploadBaleImages(id, ok).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress) {
          this.uploading.set(ev.total ? Math.round((100 * ev.loaded) / ev.total) : 50);
        } else if (ev instanceof HttpResponse && ev.body) {
          this.setFromServer(ev.body.data, true);
        }
      },
      error: (e) => this.fail(e),
      complete: () => {
        this.busy.set(false);
        this.uploading.set(null);
      },
    });
  }

  protected addUrl() {
    const url = this.urlDraft.trim();
    if (!url || this.full()) return;
    if (!/^https?:\/\/[^\s/]+\.[^\s]*/i.test(url)) {
      this.message.set('La URL debe empezar con http:// o https://');
      return;
    }
    this.message.set(null);
    const id = this.baleId();
    if (!id) {
      this.items.update((list) => [...list, { key: 'q' + ++seq, url, source: 'URL' }]);
      this.urlDraft = '';
      return;
    }
    this.busy.set(true);
    this.api.addBaleImageUrl(id, url).subscribe({
      next: (list) => {
        this.urlDraft = '';
        this.busy.set(false);
        this.setFromServer(list, true);
      },
      error: (e) => this.fail(e),
    });
  }

  // ---------------------------------------------------------------- ordenar y quitar

  protected move(i: number, delta: number) {
    const j = Math.min(Math.max(i + delta, 0), this.items().length - 1);
    if (j !== i) this.reorder(this.moved(i, j));
  }

  private moved(from: number, to: number): Item[] {
    const list = [...this.items()];
    const [it] = list.splice(from, 1);
    list.splice(to, 0, it);
    return list;
  }

  private reorder(next: Item[]) {
    const prev = this.items();
    this.items.set(next);
    const id = this.baleId();
    if (!id || next.some((i) => !i.id)) return;
    this.busy.set(true);
    this.api.reorderBaleImages(id, next.map((i) => i.id!)).subscribe({
      next: (list) => {
        this.busy.set(false);
        this.setFromServer(list, true);
      },
      error: (e) => {
        this.items.set(prev);
        this.fail(e);
      },
    });
  }

  protected askRemove(it: Item) {
    if (!it.id) {
      this.drop(it);
      return;
    }
    this.toDelete.set(it);
  }

  protected remove(it: Item) {
    if (!it.id) return;
    this.busy.set(true);
    this.api.deleteBaleImage(it.id).subscribe({
      next: (list) => {
        this.busy.set(false);
        this.toDelete.set(null);
        this.setFromServer(list, true);
      },
      error: (e) => {
        this.toDelete.set(null);
        this.fail(e);
      },
    });
  }

  private drop(it: Item) {
    if (it.url.startsWith('blob:')) URL.revokeObjectURL(it.url);
    this.items.update((list) => list.filter((x) => x.key !== it.key));
  }

  // ---------------------------------------------------------------- fardo nuevo

  /**
   * Sube, en orden, lo que quedó en cola al fardo recién registrado. Emite la galería final (o null si no había
   * nada). Si algo falla, lo que no se subió queda en cola.
   */
  flush(baleId: number): Observable<BaleImage[] | null> {
    const queue = this.items().filter((i) => !i.id);
    if (!queue.length) return of(null);
    this.busy.set(true);
    return from(queue).pipe(
      concatMap((it) => {
        const req: Observable<BaleImage[]> = it.file
          ? this.api.uploadBaleImages(baleId, [it.file]).pipe(
              filter((ev) => ev instanceof HttpResponse),
              map((ev) => (ev as HttpResponse<ApiResponse<BaleImage[]>>).body!.data),
            )
          : this.api.addBaleImageUrl(baleId, it.url);
        return req.pipe(map((list) => {
          this.drop(it);
          return list;
        }));
      }),
      last(),
      map((list) => {
        this.busy.set(false);
        return list;
      }),
    );
  }

  // ---------------------------------------------------------------- utilidades

  private setFromServer(list: BaleImage[], emit: boolean) {
    const queued = this.items().filter((i) => !i.id);
    this.items.set([
      ...list.map((b) => ({ key: 's' + b.id, id: b.id, url: mediaUrl(b.url), source: b.source, fileName: b.fileName })),
      ...queued,
    ]);
    if (emit) this.changed.emit(list);
  }

  private fail(e: unknown) {
    this.busy.set(false);
    this.uploading.set(null);
    this.message.set(errorMessage(e));
  }

  private revokeAll() {
    this.items().forEach((i) => i.url.startsWith('blob:') && URL.revokeObjectURL(i.url));
  }
}
