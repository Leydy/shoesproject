import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, OnInit, signal, untracked, viewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, forkJoin, map, of, switchMap, throwError } from 'rxjs';
import { ApiService, errorMessage, mediaUrl } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { BranchService } from '../../../core/branch.service';
import { downloadCsv } from '../../../core/csv';
import { Bale, BALE_GENDERS, BALE_GRADES, BaleGender, BaleImage, BaleFilter, BaleGrade, BaleRequest, BaleSort, BaleStats, BranchStockRow, Category, Page, TaxAffectation } from '../../../core/models';
import { ConfirmDialog, FilterChip, FilterChips, Kpi, KpiCards, Pager, SearchBox, Toast, Toaster } from '../../../shared/list';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';
import { BaleImagesEditor } from './bale-images-editor';

type FilterKey = keyof BaleFilter;

const EMPTY_FILTER: Required<BaleFilter> = { q: '', categoryId: '', grade: '', active: '', stock: '', tax: '', lots: '' };

const STOCK_LABEL: Record<string, string> = { IN: 'Con stock', OUT: 'Sin stock', LOW: 'Stock bajo (1–2)' };

/** Fardos (catálogo de productos): lista paginada en el servidor con indicadores, filtros, orden, exportación y formulario lateral. */
@Component({
  selector: 'app-bales-page',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [ReactiveFormsModule, FormsModule, CurrencyPipe, DecimalPipe, AdminIcon, Tooltip, KpiCards, SearchBox, FilterChips, Pager, ConfirmDialog, Toast, BaleImagesEditor],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Fardos</h1>
        <p class="mt-1 text-sm text-stone-500">Tu catálogo de productos: precios, stock{{ branch.multi() ? ' en ' + (branch.current()?.name ?? 'esta sucursal') : '' }}, afectación del IGV y control por lotes.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los fardos filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !data()?.totalElements">
          @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
          @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
          Exportar
        </button>
        @if (auth.isAdmin()) {
          <button class="btn-primary" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo fardo</button>
        }
      </div>
    </div>

    <app-kpi-cards [items]="kpis()" [loading]="!stats()" />

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <app-search-box placeholder="Buscar por nombre, código o código de barras" [value]="search()" (valueChange)="onSearch($event)" />
        <select class="input w-auto" [ngModel]="filter().categoryId" (ngModelChange)="set('categoryId', $event)" aria-label="Categoría">
          <option [ngValue]="''">Todas las categorías</option>
          @for (c of categories(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
        </select>
        <select class="input w-auto" [ngModel]="filter().active" (ngModelChange)="set('active', $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="filter().stock" (ngModelChange)="set('stock', $event)" aria-label="Stock">
          <option value="">Todo el stock</option>
          <option value="IN">Con stock</option>
          <option value="LOW">Stock bajo (1–2)</option>
          <option value="OUT">Sin stock</option>
        </select>
        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Calidad, afectación del IGV y control por lotes'" [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) { <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span> }
        </button>
        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="bl-sort">Ordenar</label>
          <select id="bl-sort" class="input w-auto" [ngModel]="sort() + ':' + dir()" (ngModelChange)="setSortKey($event)">
            <option value="name:asc">Nombre (A–Z)</option>
            <option value="name:desc">Nombre (Z–A)</option>
            <option value="code:asc">Código</option>
            <option value="price:desc">Precio (mayor primero)</option>
            <option value="price:asc">Precio (menor primero)</option>
            <option value="stock:asc">Stock (menor primero)</option>
            <option value="stock:desc">Stock (mayor primero)</option>
            <option value="createdAt:desc">Registrados recientemente</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()"><app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" /></button>
        </div>
      </div>

      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-3" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Calidad</span>
            <div class="seg">
              <button type="button" [class.seg-on]="!filter().grade" (click)="set('grade', '')">Todas</button>
              @for (g of grades; track g) { <button type="button" [class.seg-on]="filter().grade === g" (click)="set('grade', g)">{{ gradeName(g) }}</button> }
            </div>
          </div>
          <div>
            <label class="label" for="bl-tax">Afectación IGV (SUNAT)</label>
            <select id="bl-tax" class="input" [ngModel]="filter().tax" (ngModelChange)="set('tax', $event)">
              <option value="">Todas</option>
              @for (a of affectations(); track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.description }}</option> }
            </select>
          </div>
          <div>
            <span class="label">Control por lotes</span>
            <div class="seg">
              <button type="button" [class.seg-on]="!filter().lots" (click)="set('lots', '')">Todos</button>
              <button type="button" [class.seg-on]="filter().lots === 'true'" (click)="set('lots', 'true')">Con lotes</button>
              <button type="button" [class.seg-on]="filter().lots === 'false'" (click)="set('lots', 'false')">Sin lotes</button>
            </div>
          </div>
        </div>
      }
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
      @if (loading() && data()) { <div class="loading-bar" animate.enter="anim-fade-in" animate.leave="anim-fade-out"></div> }
      <div class="overflow-x-auto">
        <table class="table" [class.opacity-60]="loading() && data()">
          <thead>
            <tr>
              <th><button class="th-sort" (click)="toggleSort('code')">Código <app-admin-icon [name]="sortIcon('code')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('name')">Fardo <app-admin-icon [name]="sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('category')">Categoría <app-admin-icon [name]="sortIcon('category')" cls="h-3.5 w-3.5" /></button></th>
              <th>Afectación IGV</th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="toggleSort('price')">Precio <app-admin-icon [name]="sortIcon('price')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right"><button class="th-sort ml-auto" (click)="toggleSort('stock')">{{ branch.multi() ? 'Stock aquí' : 'Stock' }} <app-admin-icon [name]="sortIcon('stock')" cls="h-3.5 w-3.5" /></button></th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!data()) {
              @for (i of [1, 2, 3, 4, 5, 6]; track i) {
                <tr>@for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }</tr>
              }
            } @else {
              @for (b of data()!.content; track b.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!b.active">
                  <td class="whitespace-nowrap">
                    <span class="font-mono text-[13px] tracking-wide text-stone-800">{{ b.code }}</span>
                    @if (b.barcode) { <span class="mt-0.5 flex items-center gap-1 font-mono text-[11px] text-stone-500" appTooltip="Código de barras"><app-admin-icon name="barcode" cls="h-3 w-3" /> {{ b.barcode }}</span> }
                  </td>
                  <td>
                    <div class="flex items-center gap-3">
                      @if (b.imageUrl) {
                        <img [src]="media(b.imageUrl)" alt="" class="h-9 w-9 shrink-0 rounded border border-stone-200 object-cover" loading="lazy" />
                      } @else {
                        <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded border border-stone-200 bg-stone-50 text-stone-400"><app-admin-icon name="cube" cls="h-4 w-4" /></span>
                      }
                      <div class="min-w-0">
                        @if (auth.isAdmin()) {
                          <button class="text-left font-semibold text-stone-900 hover:underline" (click)="edit(b)" appTooltip="Ver y editar">{{ b.name }}</button>
                        } @else { <span class="font-semibold text-stone-900">{{ b.name }}</span> }
                        <span class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                          {{ gradeName(b.grade) }}{{ b.origin ? ' · ' + b.origin : '' }}
                          @if (b.lotControl) { <span class="tag tag-violet" appTooltip="Control por lotes"><app-admin-icon name="bookmark" cls="h-3 w-3" /> lotes</span> }
                        </span>
                      </div>
                    </div>
                  </td>
                  <td class="text-stone-700">{{ b.categoryName }}</td>
                  <td class="whitespace-nowrap text-xs">
                    <span class="tag" [class]="affTone(b.taxAffectationCode)" [appTooltip]="affName(b.taxAffectationCode)">{{ b.taxAffectationCode ?? '10' }}</span>
                    <span class="ml-1 text-stone-500">{{ affShort(b.taxAffectationCode) }}</span>
                  </td>
                  <td class="whitespace-nowrap text-right tabular-nums">{{ b.price | currency: 'PEN' : 'S/ ' }}</td>
                  <td class="whitespace-nowrap text-right tabular-nums" [appTooltip]="breakdown(b)">
                    <span class="font-semibold" [class.text-red-700]="here(b) <= 2">{{ here(b) | number }}</span>
                    @if (branch.multi()) { <span class="block text-xs text-stone-400">{{ b.stock | number }} en total</span> }
                  </td>
                  <td>
                    <span class="tag" [class.tag-green]="b.active" [class.tag-stone]="!b.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="b.active" [class.bg-stone-400]="!b.active"></span>
                      {{ b.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td>
                    @if (auth.isAdmin()) {
                      <div class="flex justify-end gap-0.5">
                        <button class="icon-btn" (click)="edit(b)" [disabled]="!stockLoaded()" appTooltip="Editar fardo"><app-admin-icon name="pencil" cls="h-4 w-4" /></button>
                        <button class="icon-btn" [class.text-emerald-700]="!b.active" (click)="toggleActive(b)" [disabled]="busyId() === b.id || !stockLoaded()"
                                [appTooltip]="b.active ? 'Desactivar (no aparecerá al vender)' : 'Activar fardo'"><app-admin-icon name="power" cls="h-4 w-4" /></button>
                        <button class="icon-btn icon-btn-danger" (click)="toDelete.set(b)" appTooltip="Eliminar fardo"><app-admin-icon name="trash" cls="h-4 w-4" /></button>
                      </div>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="cube" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún fardo coincide con los filtros' : 'Aún no tienes fardos' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Registra tu primer fardo para empezar a vender.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else if (auth.isAdmin()) { <button class="btn-primary mt-2" (click)="openNew()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo fardo</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>
      @if (data(); as d) {
        <app-pager [page]="page()" [size]="size()" [total]="d.totalElements" noun="fardo(s)" (pageChange)="go($event)" (sizeChange)="setSize($event)" />
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (showForm()) {
      <div class="fixed inset-0 z-50 flex justify-end" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/30" animate.enter="anim-fade-in" (click)="close()"></div>
        <form class="relative flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" animate.enter="anim-drawer-in" [formGroup]="form" (ngSubmit)="save()"
              role="dialog" aria-modal="true" [attr.aria-label]="editingId() ? 'Editar fardo' : 'Nuevo fardo'">
          <header class="flex items-start justify-between border-b border-stone-200 px-5 py-4">
            <div>
              <p class="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-orange-600">{{ editingId() ? 'Editar fardo' : 'Nuevo fardo' }}</p>
              <h2 class="text-lg font-bold text-stone-900">{{ form.value.name || 'Fardo' }}</h2>
            </div>
            <button type="button" class="icon-btn" appTooltip="Cerrar (Esc)" (click)="close()"><app-admin-icon name="x" cls="h-5 w-5" /></button>
          </header>
          <div class="flex-1 space-y-4 overflow-y-auto px-5 py-5">
            <div class="grid gap-4 sm:grid-cols-3">
              <div><label class="label" for="bl-code">Código *</label><input id="bl-code" class="input font-mono" formControlName="code" /></div>
              <div class="sm:col-span-2"><label class="label" for="bl-name">Nombre *</label><input id="bl-name" class="input" formControlName="name" /></div>
            </div>
            <div>
              <label class="label" for="bl-barcode">Código de barras</label>
              <div class="flex gap-2">
                <input id="bl-barcode" class="input font-mono" formControlName="barcode" placeholder="Escanea o escribe" maxlength="50"
                       (keydown.enter)="$event.preventDefault()" />
                <button type="button" class="btn-ghost whitespace-nowrap" appTooltip="Generar un código EAN-13 interno" (click)="generateBarcode()">
                  <app-admin-icon name="barcode" cls="h-4 w-4" /> Generar
                </button>
              </div>
              <p class="mt-1 text-xs text-stone-500">Escanéalo con la lectora o escríbelo. Si el fardo no trae código, genera uno interno e imprímelo.</p>
              @if (form.controls.barcode.invalid) { <p class="mt-1 text-xs text-red-600">Solo letras, números, punto y guion (máx. 50).</p> }
            </div>
            <div class="grid gap-4 sm:grid-cols-3">
              <div>
                <label class="label" for="bl-cat">Categoría *</label>
                <select id="bl-cat" class="input" formControlName="categoryId">
                  @for (c of categories(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select>
              </div>
              <div>
                <label class="label" for="bl-grade">Calidad *</label>
                <select id="bl-grade" class="input" formControlName="grade">
                  @for (g of grades; track g) { <option [ngValue]="g">{{ g }}</option> }
                </select>
              </div>
              <div><label class="label" for="bl-origin">Origen</label><input id="bl-origin" class="input" formControlName="origin" /></div>
            </div>
            <div class="grid gap-4 sm:grid-cols-4">
              <div><label class="label" for="bl-weight">Peso (kg)</label><input id="bl-weight" class="input" type="number" formControlName="weightKg" /></div>
              <div><label class="label" for="bl-pairs">Pares aprox.</label><input id="bl-pairs" class="input" type="number" formControlName="pairsApprox" /></div>
              <div><label class="label" for="bl-price" appTooltip="Precio base: la tienda web y las ventas usan el más caro de las listas de precios vigentes; este rige si el fardo no está en ninguna">Precio base (S/) *</label><input id="bl-price" class="input" type="number" formControlName="price" /></div>
              <div><label class="label" for="bl-stock">{{ branch.multi() ? 'Stock en ' + (branch.current()?.name ?? '') : 'Stock' }} *</label><input id="bl-stock" class="input" type="number" formControlName="stock" /></div>
            </div>
            <div>
              <label class="label" for="bl-tax-f" appTooltip="Tipo de afectación del IGV (SUNAT Catálogo N.° 07)">Afectación IGV (SUNAT) *</label>
              <select id="bl-tax-f" class="input" formControlName="taxAffectationCode">
                @for (a of affectations(); track a.code) { <option [value]="a.code">{{ a.code }} · {{ a.description }}</option> }
              </select>
            </div>
            <app-bale-images-editor [baleId]="editingId()" (changed)="onImagesChanged($event)" />
            <fieldset class="space-y-4 rounded border border-stone-200 p-4">
              <legend class="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-500">Ficha en la tienda web</legend>
              <div class="grid gap-4 sm:grid-cols-2">
                <div><label class="label" for="bl-brands">Marcas</label>
                  <input id="bl-brands" class="input" formControlName="brands" maxlength="200" placeholder="Nike, Adidas, Puma" /></div>
                <div><label class="label" for="bl-sizes">Tallas</label>
                  <input id="bl-sizes" class="input" formControlName="sizeRange" maxlength="60" placeholder="35 – 43" /></div>
                <div><label class="label" for="bl-gender">Para</label>
                  <select id="bl-gender" class="input" formControlName="gender">
                    <option value="">Sin indicar</option>
                    @for (g of genders; track g.value) { <option [value]="g.value">{{ g.label }}</option> }
                  </select></div>
                <div><label class="label" for="bl-colors">Colores</label>
                  <input id="bl-colors" class="input" formControlName="colors" maxlength="200" placeholder="negro, blanco, gris" /></div>
              </div>
              <div>
                <label class="label" for="bl-high">Acerca de este fardo <span class="font-normal text-stone-400">(un punto por línea)</span></label>
                <textarea id="bl-high" class="input" rows="4" formControlName="highlights" maxlength="2000"
                          placeholder="Calidad primera: pares seleccionados, sin uso o casi nuevos.&#10;Tallas de la 38 a la 44.&#10;Aprox. 40 pares por fardo."></textarea>
              </div>
              <div><label class="label" for="bl-desc">Descripción</label><textarea id="bl-desc" class="input" rows="3" formControlName="description" maxlength="1000"></textarea></div>
            </fieldset>
            <label class="flex items-center gap-2 text-sm text-stone-700"><input type="checkbox" formControlName="active" /> Activo (aparece al vender)</label>
            <label class="flex cursor-pointer items-start gap-2 rounded border border-violet-100 bg-violet-50/50 p-3 text-sm">
              <input type="checkbox" class="mt-1" formControlName="lotControl" />
              <span><b class="inline-flex items-center gap-1 text-stone-900"><app-admin-icon name="bookmark" cls="h-4 w-4 text-violet-700" /> Control por lotes</b><br />
                <span class="text-xs text-stone-500">Cada compra entra como un lote (con su código y, si quieres, fecha de vencimiento). Al vender sale solo el que vence antes o el más antiguo.</span></span>
            </label>
            @if (formError()) {
              <p class="flex items-center gap-2 rounded border border-red-200 bg-red-50 p-2.5 text-sm text-red-800" animate.enter="anim-scale-in"><app-admin-icon name="warning" cls="h-4 w-4" /> {{ formError() }}</p>
            }
          </div>
          <footer class="flex justify-end gap-2 border-t border-stone-200 px-5 py-4">
            <button type="button" class="btn-ghost" (click)="close()">Cancelar</button>
            <button class="btn-primary" [disabled]="form.invalid || saving()">
              @if (saving()) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
              @else { <app-admin-icon name="check" cls="h-4 w-4" /> }
              Guardar
            </button>
          </footer>
        </form>
      </div>
    }

    @if (toDelete(); as b) {
      <app-confirm-dialog title="Eliminar fardo" [busy]="busyId() === b.id" (cancel)="toDelete.set(null)" (confirm)="confirmDelete(b)">
        Se eliminará el fardo <b>{{ b.code }}</b> · {{ b.name }}. Esta acción no se puede deshacer.
        <p class="mt-3 text-xs text-stone-500">Si ya figura en ventas no se podrá eliminar: desactívalo para que no aparezca al vender.</p>
      </app-confirm-dialog>
    }

    <app-toast [toast]="toast.current()" />
  `,
})
export class BalesPage implements OnInit {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);
  protected auth = inject(AuthService);
  protected branch = inject(BranchService);
  protected readonly toast = new Toaster();
  /** Stock de cada fardo por sucursal. */
  private readonly perBranch = signal(new Map<number, BranchStockRow[]>());
  protected readonly stockLoaded = signal(false);

  readonly grades = BALE_GRADES;
  readonly categories = signal<Category[]>([]);
  readonly affectations = signal<TaxAffectation[]>([]);

  protected readonly filter = signal<Required<BaleFilter>>({ ...EMPTY_FILTER });
  protected readonly search = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<BaleSort>('name');
  protected readonly dir = signal<'asc' | 'desc'>('asc');
  protected readonly data = signal<Page<Bale> | null>(null);
  protected readonly stats = signal<BaleStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);

  readonly showForm = signal(false);
  protected readonly editingId = signal<number | null>(null);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly toDelete = signal<Bale | null>(null);
  protected readonly busyId = signal<number | null>(null);
  private readonly imagesEditor = viewChild(BaleImagesEditor);
  /** La galería cambió mientras el formulario estaba abierto: al cerrarlo se recarga la lista. */
  private imagesDirty = false;

  private searchTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  readonly form = inject(FormBuilder).group({
    code: ['', Validators.required],
    name: ['', Validators.required],
    description: [''],
    categoryId: [null as number | null, Validators.required],
    grade: ['PRIMERA' as BaleGrade, Validators.required],
    origin: [''],
    weightKg: [null as number | null],
    pairsApprox: [null as number | null],
    price: [null as number | null, [Validators.required, Validators.min(0)]],
    stock: [0, [Validators.required, Validators.min(0)]],
    imageUrl: [''],
    active: [true],
    lotControl: [false],
    taxAffectationCode: ['10', Validators.required],
    barcode: ['', [Validators.maxLength(50), Validators.pattern(/^[A-Za-z0-9.\-]*$/)]],
    brands: [''],
    sizeRange: [''],
    gender: ['' as BaleGender | ''],
    colors: [''],
    highlights: [''],
  });
  protected readonly genders = BALE_GENDERS;

  constructor() {
    // Al cambiar de sucursal cambia el stock que se muestra, filtra y ordena
    effect(() => {
      this.branch.currentId();
      untracked(() => this.reload());
    });
  }

  protected readonly advancedCount = computed(() => [this.filter().grade, this.filter().tax, this.filter().lots].filter((v) => v).length);

  protected readonly chips = computed(() => {
    const f = this.filter();
    const out: FilterChip[] = [];
    if (f.q) out.push({ key: 'q', label: `«${f.q}»` });
    if (f.categoryId !== '') out.push({ key: 'categoryId', label: this.categories().find((c) => c.id === f.categoryId)?.name ?? 'Categoría' });
    if (f.active) out.push({ key: 'active', label: f.active === 'true' ? 'Activos' : 'Inactivos' });
    if (f.stock) out.push({ key: 'stock', label: STOCK_LABEL[f.stock] });
    if (f.grade) out.push({ key: 'grade', label: `Calidad ${this.gradeName(f.grade).toLowerCase()}` });
    if (f.tax) out.push({ key: 'tax', label: `IGV ${f.tax} · ${this.affShort(f.tax)}` });
    if (f.lots) out.push({ key: 'lots', label: f.lots === 'true' ? 'Con lotes' : 'Sin lotes' });
    return out;
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const s = this.stats();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    return [
      { key: 'total', label: 'Fardos', icon: 'cube', value: s?.total ?? 0, sub: `${s?.active ?? 0} activos · ${s?.inactive ?? 0} inactivos`, tip: 'Ver todos', apply: () => this.clearAll() },
      { key: 'units', label: this.branch.multi() ? 'Unidades aquí' : 'Unidades en stock', icon: 'layers', value: (s?.units ?? 0).toLocaleString('es-PE'),
        sub: `${money.format(s?.valueAtPrice ?? 0)} a precio de venta`, tip: 'Filtrar fardos con stock', on: f.stock === 'IN',
        apply: () => this.set('stock', f.stock === 'IN' ? '' : 'IN') },
      { key: 'low', label: 'Stock bajo', icon: 'warning', value: s?.lowStock ?? 0, color: 'text-amber-700', sub: 'Activos con 1 o 2 unidades',
        tip: 'Filtrar stock bajo', on: f.stock === 'LOW', apply: () => this.set('stock', f.stock === 'LOW' ? '' : 'LOW') },
      { key: 'out', label: 'Sin stock', icon: 'x-circle', value: s?.outOfStock ?? 0, color: 'text-red-700', sub: `Activos agotados · ${s?.withLots ?? 0} con lotes`,
        tip: 'Filtrar fardos sin stock', on: f.stock === 'OUT', apply: () => this.set('stock', f.stock === 'OUT' ? '' : 'OUT') },
    ];
  });

  ngOnInit() {
    this.api.categories(true).subscribe((c) => this.categories.set(c));
    this.api.taxAffectations(true).subscribe((a) => this.affectations.set(a));
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
  }

  protected reload() {
    this.load();
    this.api.baleStats().subscribe({ next: (s) => this.stats.set(s), error: () => undefined });
    (this.auth.isAdmin() ? this.api.allBranchStock() : this.api.branchStock()).subscribe({
      next: (rows) => {
        const map = new Map<number, BranchStockRow[]>();
        rows.forEach((r) => map.set(r.baleId, [...(map.get(r.baleId) ?? []), r]));
        this.perBranch.set(map);
        this.stockLoaded.set(true);
      },
      error: () => this.stockLoaded.set(true),
    });
  }

  protected load() {
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.balePage(this.query(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        if (id !== this.requestId) return;
        if (p.totalPages && this.page() >= p.totalPages) {
          this.page.set(p.totalPages - 1);
          this.load();
          return;
        }
        this.data.set(p);
        this.loading.set(false);
      },
      error: (e) => {
        if (id !== this.requestId) return;
        this.loading.set(false);
        this.data.set(this.data() ?? { content: [], page: 0, size: this.size(), totalElements: 0, totalPages: 0 });
        this.error.set(errorMessage(e));
      },
    });
  }

  private query(): BaleFilter {
    const f = this.filter();
    return { ...f, q: f.q || undefined };
  }

  // ---------------------------------------------------------------- afectación IGV y stock

  affName(code?: string | null) {
    const a = this.affectations().find((x) => x.code === (code ?? '10'));
    return a ? `${a.code} · ${a.description}` : code ?? '10';
  }

  /** Gravado, exonerado, inafecto, exportación o gratuito (según el catálogo N.° 07). */
  affShort(code?: string | null) {
    const c = code ?? '10';
    if (c === '10') return 'Gravado';
    if (c === '20') return 'Exonerado';
    if (c === '30') return 'Inafecto';
    if (c === '17') return 'IVAP';
    if (c === '40') return 'Exportación';
    return 'Gratuito / retiro';
  }

  affTone(code?: string | null) {
    const c = code ?? '10';
    return c === '10' ? 'tag-blue' : c === '20' ? 'tag-amber' : c === '30' ? 'tag-stone' : c === '40' ? 'tag-green' : 'tag-red';
  }

  gradeName(g: BaleGrade) {
    return g === 'PRIMERA' ? 'Primera' : g === 'SEGUNDA' ? 'Segunda' : 'Mixto';
  }

  /** Fardos en la sucursal en la que se trabaja. */
  here(b: Bale): number {
    if (!this.branch.multi()) return b.stock;
    return this.perBranch().get(b.id)?.find((r) => r.branchId === this.branch.currentId())?.stock ?? 0;
  }

  breakdown(b: Bale): string {
    return (this.perBranch().get(b.id) ?? []).map((r) => r.branchName + ': ' + r.stock).join(' · ');
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), value ? 350 : 0);
  }

  protected set<K extends FilterKey>(key: K, value: Required<BaleFilter>[K]) {
    if (this.filter()[key] === value) return;
    this.filter.update((f) => ({ ...f, [key]: value }));
    this.page.set(0);
    this.load();
  }

  protected clear(key: FilterKey) {
    if (key === 'q') this.search.set('');
    this.set(key, EMPTY_FILTER[key] as never);
  }

  protected clearAll() {
    this.search.set('');
    this.filter.set({ ...EMPTY_FILTER });
    this.page.set(0);
    this.load();
  }

  protected toggleSort(col: BaleSort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'createdAt' || col === 'price' ? 'desc' : 'asc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [BaleSort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: BaleSort) {
    return this.sort() !== col ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }

  protected go(p: number) {
    this.page.set(p);
    this.load();
  }

  protected setSize(n: number) {
    this.size.set(n);
    this.page.set(0);
    this.load();
  }

  // ---------------------------------------------------------------- formulario

  /** Código EAN-13 interno (prefijo 200, de uso interno de la tienda) con su dígito de control. */
  generateBarcode() {
    const body = '200' + String(Date.now()).slice(-9);
    const sum = [...body].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0);
    this.form.controls.barcode.setValue(body + ((10 - (sum % 10)) % 10));
  }

  openNew() {
    this.editingId.set(null);
    this.form.reset({ grade: 'PRIMERA', stock: 0, active: true, lotControl: false, taxAffectationCode: '10' });
    this.formError.set(null);
    this.showForm.set(true);
    setTimeout(() => document.getElementById('bl-code')?.focus(), 250);
  }

  edit(b: Bale) {
    this.editingId.set(b.id);
    this.form.reset({
      code: b.code,
      name: b.name,
      description: b.description ?? '',
      categoryId: b.categoryId,
      grade: b.grade,
      origin: b.origin ?? '',
      weightKg: b.weightKg ?? null,
      pairsApprox: b.pairsApprox ?? null,
      price: b.price,
      stock: this.here(b),
      imageUrl: b.imageUrl ?? '',
      active: b.active,
      lotControl: b.lotControl ?? false,
      taxAffectationCode: b.taxAffectationCode ?? '10',
      barcode: b.barcode ?? '',
      brands: b.brands ?? '',
      sizeRange: b.sizeRange ?? '',
      gender: b.gender ?? '',
      colors: b.colors ?? '',
      highlights: b.highlights ?? '',
    });
    this.formError.set(null);
    this.showForm.set(true);
  }

  close() {
    this.showForm.set(false);
    this.formError.set(null);
    if (this.imagesDirty) {
      this.imagesDirty = false;
      this.reload();
    }
  }

  protected readonly media = mediaUrl;

  /** La principal de la galería es la imageUrl del fardo (así guardar el formulario no la cambia). */
  protected onImagesChanged(list: BaleImage[]) {
    this.form.controls.imageUrl.setValue(list[0]?.url ?? '');
    this.imagesDirty = true;
  }

  protected onEscape() {
    if (this.imagesEditor()?.overlayOpen()) return; // Esc cierra primero la vista previa o la confirmación
    if (this.toDelete()) this.toDelete.set(null);
    else if (this.showForm()) this.close();
  }

  save() {
    if (this.form.invalid) return;
    this.formError.set(null);
    this.saving.set(true);
    const body = this.form.getRawValue() as unknown as BaleRequest;
    const isNew = !this.editingId();
    const editor = this.imagesEditor();
    this.api.saveBale(body, this.editingId() ?? undefined).pipe(
      // Las imágenes en cola (fardo nuevo) se suben en cuanto el fardo tiene id
      switchMap((b) => (editor?.hasQueue() ? editor.flush(b.id) : of(null)).pipe(
        map(() => b),
        catchError((e) => {
          // El fardo ya quedó guardado: se pasa a modo edición para reintentar las imágenes que faltan
          this.editingId.set(b.id);
          this.imagesDirty = true;
          return throwError(() => new Error(`El fardo se guardó, pero no se pudieron subir todas las imágenes: ${errorMessage(e)}`));
        }),
      )),
    ).subscribe({
      next: (b) => {
        this.saving.set(false);
        this.imagesDirty = false;
        this.close();
        this.toast.ok(isNew ? `Fardo «${b.name}» registrado` : `Cambios de «${b.name}» guardados`);
        this.reload();
      },
      error: (e) => {
        this.saving.set(false);
        this.formError.set(e instanceof Error ? e.message : errorMessage(e));
      },
    });
  }

  // ---------------------------------------------------------------- acciones

  /** Activa o desactiva conservando todo lo demás (incluido el stock de esta sucursal). */
  protected toggleActive(b: Bale) {
    this.busyId.set(b.id);
    const body: BaleRequest = {
      code: b.code, name: b.name, description: b.description, categoryId: b.categoryId, grade: b.grade, origin: b.origin,
      weightKg: b.weightKg, pairsApprox: b.pairsApprox, price: b.price, stock: this.here(b), imageUrl: b.imageUrl,
      active: !b.active, lotControl: b.lotControl ?? false, taxAffectationCode: b.taxAffectationCode ?? '10', barcode: b.barcode ?? '',
    };
    this.api.saveBale(body, b.id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.toast.ok(`«${u.name}» ${u.active ? 'activado' : 'desactivado'}`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  protected confirmDelete(b: Bale) {
    this.busyId.set(b.id);
    this.api.deleteBale(b.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.ok(`Fardo ${b.code} eliminado`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.toast.warn(errorMessage(e));
      },
    });
  }

  /** Descarga todos los fardos que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const size = 100;
    this.api.balePage(this.query(), 0, size, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) => this.api.balePage(this.query(), i + 1, size, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const multi = this.branch.multi();
        const rows = pages.flatMap((p) => p.content).map((b) => [
          b.code, b.barcode, b.name, b.categoryName, this.gradeName(b.grade), b.origin, b.weightKg, b.pairsApprox, b.price,
          b.taxAffectationCode ?? '10', this.affShort(b.taxAffectationCode), ...(multi ? [this.here(b)] : []), b.stock,
          b.lotControl ? 'Sí' : 'No', b.active ? 'Activo' : 'Inactivo',
        ]);
        downloadCsv(`fardos_${new Date().toISOString().slice(0, 10)}.csv`,
          ['Código', 'Código de barras', 'Nombre', 'Categoría', 'Calidad', 'Origen', 'Peso (kg)', 'Pares aprox.', 'Precio',
            'Afectación IGV', 'Tipo', ...(multi ? ['Stock aquí'] : []), multi ? 'Stock total' : 'Stock', 'Lotes', 'Estado'], rows);
        this.exporting.set(false);
        this.toast.ok(`${rows.length} fardo(s) exportados`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.toast.warn(errorMessage(e));
      },
    });
  }
}
