import { Component, computed, ElementRef, forwardRef, inject, input, output, signal, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { AdminIcon } from '../../domains/admin/admin-icon';
import { Tooltip } from './tooltip';

/** Quita tildes y pasa a minúsculas para buscar «peru» y encontrar «Perú». */
export function norm(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Autocompletado para formularios reactivos: el valor del control es el id del elemento elegido.
 * Busca sin tildes por todas las palabras, se maneja con teclado (↑ ↓ Enter Esc) y, si se indica
 * `createText`, ofrece crear uno nuevo cuando no hay coincidencias (botón a la derecha y en la lista).
 */
@Component({
  selector: 'app-autocomplete',
  imports: [AdminIcon, Tooltip],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => Autocomplete), multi: true }],
  host: { class: 'block', '(document:mousedown)': 'onOutside($event)' },
  template: `
    <div class="flex gap-1.5">
      <div class="relative min-w-0 flex-1">
        <app-admin-icon name="search" cls="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input #box class="input pl-8 pr-14" [class.is-invalid]="invalid()" [class.ac-picked]="!!selected()"
               [id]="inputId()" [placeholder]="placeholder()" [disabled]="disabled()" autocomplete="off"
               role="combobox" [attr.aria-expanded]="open()" aria-autocomplete="list"
               [value]="text()" (input)="onType($any($event.target).value)" (focus)="openList()"
               (keydown)="onKey($event)" (blur)="touched()" />
        <div class="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
          @if (selected() && !disabled()) {
            <button type="button" class="ac-mini" appTooltip="Quitar" (click)="clear()" animate.enter="anim-fade-in">
              <app-admin-icon name="x" cls="h-3.5 w-3.5" />
            </button>
          }
          <button type="button" class="ac-mini" tabindex="-1" (click)="toggle()" [disabled]="disabled()" aria-label="Ver opciones">
            <app-admin-icon [name]="open() ? 'sort-asc' : 'sort-desc'" cls="h-3.5 w-3.5" />
          </button>
        </div>

        @if (open()) {
          <ul class="ac-list" role="listbox" animate.enter="anim-scale-in" animate.leave="anim-fade-out">
            @for (it of filtered(); track it.id; let i = $index) {
              <li role="option" [attr.aria-selected]="it.id === value()" [attr.aria-disabled]="!!reason(it)"
                  class="ac-opt" [class.ac-active]="i === active()" [class.ac-off]="!!reason(it)" [class.ac-sel]="it.id === value()"
                  (mousedown)="$event.preventDefault(); pick(it)" (mouseenter)="active.set(i)">
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-medium text-stone-900">{{ label()(it) }}</span>
                  @if (sublabel(); as sub) { <span class="block truncate text-xs text-stone-500">{{ sub(it) }}</span> }
                </span>
                @if (reason(it); as r) { <span class="shrink-0 text-[11px] text-amber-700">{{ r }}</span> }
                @else if (it.id === value()) { <app-admin-icon name="check" cls="h-4 w-4 text-emerald-600" /> }
              </li>
            } @empty {
              @if (!searching()) {
                <li class="px-3 py-4 text-center text-sm text-stone-500">
                  Sin coincidencias{{ query() ? ' para «' + query() + '»' : '' }}.
                </li>
              }
            }
            @if (searching(); as msg) {
              <li class="flex items-center gap-2 px-3 py-3 text-sm text-blue-700" animate.enter="anim-fade-in">
                <span class="h-4 w-4 shrink-0 rounded-full border-2 border-blue-200 border-t-blue-600 anim-spin"></span> {{ msg }}
              </li>
            }
            @if (createText() && query()) {
              <li class="ac-opt ac-create" [class.ac-active]="active() === filtered().length"
                  (mousedown)="$event.preventDefault(); emitCreate()">
                <app-admin-icon name="plus" cls="h-4 w-4" /> {{ createText() }} «{{ query() }}»
              </li>
            }
          </ul>
        }
      </div>
      @if (createText()) {
        <button type="button" class="btn-ghost shrink-0 !px-2.5" [disabled]="disabled() || !canCreate()" (click)="emitCreate()"
                [appTooltip]="canCreate() ? createText() + (query() ? ' «' + query() + '»' : '') : 'Escribe un nombre o documento que no exista para agregarlo'">
          <app-admin-icon name="plus" cls="h-4 w-4" />
        </button>
      }
    </div>
  `,
  styles: `
    .ac-mini { display: inline-flex; border-radius: 4px; padding: 0.25rem; color: #78716c; }
    .ac-mini:hover:not(:disabled) { background: #f5f5f4; color: #0c0a09; }
    .ac-picked { font-weight: 500; color: #0c0a09; }
    .input.is-invalid { border-color: #dc2626 !important; box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.1) !important; }
    .ac-list {
      position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 40; max-height: 18rem; overflow-y: auto;
      border: 1px solid #e7e5e4; border-radius: 6px; background: #fff; padding: 0.25rem;
      box-shadow: 0 12px 28px -10px rgba(15, 23, 42, 0.25);
    }
    .ac-opt { display: flex; cursor: pointer; align-items: center; gap: 0.5rem; border-radius: 4px; padding: 0.45rem 0.6rem; font-size: 13.5px; }
    .ac-active { background: #f5f5f4; }
    .ac-sel { background: #eff6ff; }
    .ac-off { cursor: not-allowed; opacity: 0.55; }
    .ac-create { margin-top: 0.25rem; border-top: 1px solid #f5f5f4; font-weight: 600; color: #1d4ed8; }
  `,
})
export class Autocomplete<T extends { id: number }> implements ControlValueAccessor {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  readonly items = input.required<T[]>();
  readonly label = input.required<(t: T) => string>();
  readonly sublabel = input<((t: T) => string) | null>(null);
  /** Texto donde se busca (por defecto, etiqueta + subetiqueta). */
  readonly searchText = input<((t: T) => string) | null>(null);
  /** Motivo por el que una opción no se puede elegir (o null). */
  readonly disabledReason = input<(t: T) => string | null>(() => null);
  readonly placeholder = input('Buscar…');
  readonly inputId = input<string | null>(null);
  readonly invalid = input(false);
  /** Si se indica, permite crear uno nuevo con lo escrito. */
  readonly createText = input<string | null>(null);
  /** Mensaje mientras se busca fuera de la lista (ej. «Buscando en SUNAT…»). */
  readonly searching = input<string | null>(null);

  readonly picked = output<T | null>();
  readonly create = output<string>();
  /** Lo que se va escribiendo (para buscar fuera de la lista). */
  readonly typed = output<string>();

  protected readonly value = signal<number | null>(null);
  protected readonly query = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(0);
  protected readonly disabled = signal(false);
  private readonly typing = signal(false);

  protected readonly selected = computed(() => this.items().find((i) => i.id === this.value()) ?? null);
  protected readonly text = computed(() => (this.typing() || !this.selected() ? this.query() : this.label()(this.selected()!)));

  protected readonly filtered = computed(() => {
    const words = norm(this.query()).split(/\s+/).filter(Boolean);
    const hay = this.searchText() ?? ((t: T) => this.label()(t) + ' ' + (this.sublabel()?.(t) ?? ''));
    const list = words.length ? this.items().filter((it) => { const h = norm(hay(it)); return words.every((w) => h.includes(w)); }) : this.items();
    return list.slice(0, 60);
  });
  /** Se puede crear cuando lo escrito no coincide con nada. */
  protected readonly canCreate = computed(() => !this.selected() && (!this.query() || this.filtered().length === 0));

  private onChange: (v: number | null) => void = () => undefined;
  protected touched: () => void = () => undefined;

  writeValue(v: number | null): void {
    this.value.set(v ? Number(v) : null);
    this.typing.set(false);
    this.query.set('');
    if (v) this.open.set(false);
  }
  registerOnChange(fn: (v: number | null) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.touched = fn;
  }
  setDisabledState(d: boolean): void {
    this.disabled.set(d);
  }

  protected reason(t: T) {
    return this.disabledReason()(t);
  }

  protected onType(v: string) {
    this.typing.set(true);
    this.query.set(v);
    this.active.set(0);
    this.open.set(true);
    this.typed.emit(v);
    if (this.value() !== null) {
      this.value.set(null);
      this.onChange(null);
      this.picked.emit(null);
    }
  }

  protected openList() {
    if (!this.disabled()) this.open.set(true);
  }

  protected toggle() {
    this.open.update((o) => !o);
    if (this.open()) this.box()?.nativeElement.focus();
  }

  protected onKey(e: KeyboardEvent) {
    const n = this.filtered().length + (this.createText() && this.query() ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.open.set(true);
      this.active.update((i) => Math.min(i + 1, Math.max(n - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.active.update((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && this.open()) {
      e.preventDefault();
      const it = this.filtered()[this.active()];
      if (it) this.pick(it);
      else if (this.createText() && this.query()) this.emitCreate();
    } else if (e.key === 'Escape' && this.open()) {
      e.stopPropagation();
      this.close();
    } else if (e.key === 'Tab') {
      this.close();
    }
  }

  protected pick(it: T) {
    if (this.reason(it)) return;
    this.value.set(it.id);
    this.typing.set(false);
    this.query.set('');
    this.onChange(it.id);
    this.picked.emit(it);
    this.close();
  }

  protected clear() {
    this.value.set(null);
    this.query.set('');
    this.onChange(null);
    this.picked.emit(null);
    this.box()?.nativeElement.focus();
  }

  protected emitCreate() {
    this.create.emit(this.query().trim());
    this.close();
  }

  /** Elige un elemento desde fuera (ej. el proveedor recién creado). */
  select(it: T) {
    this.pick(it);
  }

  protected onOutside(e: MouseEvent) {
    if (this.open() && !this.host.nativeElement.contains(e.target as Node)) this.close();
  }

  private close() {
    this.open.set(false);
    if (!this.selected()) this.typing.set(true); // deja lo escrito para que se vea qué no coincidió
  }
}
