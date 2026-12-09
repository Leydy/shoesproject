import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin, of, switchMap } from 'rxjs';
import { ApiService, errorMessage } from '../../../core/api.service';
import { downloadCsv } from '../../../core/csv';
import { Page, Supplier, SupplierFilter, SupplierSort, SupplierStats } from '../../../core/models';
import { Tooltip } from '../../../shared/ui/tooltip';
import { AdminIcon } from '../admin-icon';
import { SupplierForm } from './supplier-form';

type FilterKey = keyof SupplierFilter;

const EMPTY_FILTER: Required<SupplierFilter> = {
  q: '', type: '', active: '', condition: '', minCreditDays: null, maxCreditDays: null, balance: '', purchases: '',
};

@Component({
  selector: 'app-suppliers-page',
  host: { '(document:keydown.escape)': 'toDelete.set(null)' },
  imports: [FormsModule, CurrencyPipe, DecimalPipe, RouterLink, AdminIcon, Tooltip, SupplierForm],
  template: `
    <!-- Encabezado -->
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1>Proveedores</h1>
        <p class="mt-1 text-sm text-stone-500">Importadores y mayoristas a quienes compras fardos, con sus condiciones de crédito y saldos.</p>
      </div>
      <div class="flex gap-2">
        <button class="btn-ghost" appTooltip="Descargar los proveedores filtrados en CSV (Excel)" (click)="exportCsv()" [disabled]="exporting() || !total()">
          @if (exporting()) { <span class="h-4 w-4 rounded-full border-2 border-stone-300 border-t-stone-700 anim-spin"></span> }
          @else { <app-admin-icon name="download" cls="h-4 w-4" /> }
          Exportar
        </button>
        <button class="btn-primary" (click)="openCreate()">
          <app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo proveedor
        </button>
      </div>
    </div>

    <!-- Indicadores (al hacer clic filtran) -->
    <div class="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      @for (k of kpis(); track k.key; let i = $index) {
        <button type="button" class="card kpi text-left" [class.kpi-on]="k.on" (click)="k.apply()" [appTooltip]="k.tip"
                animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 50">
          <span class="flex items-center justify-between">
            <span class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-stone-500">{{ k.label }}</span>
            <app-admin-icon [name]="k.icon" cls="h-4 w-4 text-stone-400" />
          </span>
          @if (stats(); as s) {
            <span class="mt-2 block text-2xl font-bold tracking-tight" [class]="k.color">{{ k.value }}</span>
          } @else {
            <span class="skeleton mt-3 block h-6 w-16"></span>
          }
          <span class="mt-1 block text-xs text-stone-500">{{ k.sub }}</span>
        </button>
      }
    </div>

    <!-- Barra de filtros -->
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 p-3">
        <div class="relative min-w-64 flex-1">
          <app-admin-icon name="search" cls="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input class="input pl-9 pr-9" placeholder="Buscar por razón social, RUC/DNI, contacto, correo o teléfono"
                 [ngModel]="search()" (ngModelChange)="onSearch($event)" aria-label="Buscar proveedores" />
          @if (search()) {
            <button class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-stone-400 hover:text-stone-700"
                    appTooltip="Limpiar búsqueda" (click)="onSearch('', true)" animate.enter="anim-fade-in" animate.leave="anim-fade-out">
              <app-admin-icon name="x" cls="h-4 w-4" />
            </button>
          }
        </div>

        <select class="input w-auto" [ngModel]="filter().active" (ngModelChange)="set('active', $event)" aria-label="Estado">
          <option value="">Todos los estados</option>
          <option value="true">Activos</option>
          <option value="false">Inactivos</option>
        </select>
        <select class="input w-auto" [ngModel]="filter().type" (ngModelChange)="set('type', $event)" aria-label="Tipo de documento">
          <option value="">RUC y DNI</option>
          <option value="RUC">Solo RUC</option>
          <option value="DNI">Solo DNI</option>
        </select>

        <button class="btn-ghost" [class.adv-on]="showAdvanced()" (click)="showAdvanced.set(!showAdvanced())"
                [appTooltip]="showAdvanced() ? 'Ocultar filtros avanzados' : 'Condición de pago, días de crédito, saldo y compras'"
                [attr.aria-expanded]="showAdvanced()">
          <app-admin-icon name="funnel" cls="h-4 w-4" /> Más filtros
          @if (advancedCount()) {
            <span class="rounded-full bg-stone-900 px-1.5 text-[10px] font-semibold leading-4 text-white" animate.enter="anim-pop-in">{{ advancedCount() }}</span>
          }
        </button>

        <div class="ml-auto flex items-center gap-2">
          <label class="text-xs text-stone-500" for="sp-sort">Ordenar</label>
          <select id="sp-sort" class="input w-auto" [ngModel]="sortKey()" (ngModelChange)="setSortKey($event)">
            <option value="name:asc">Razón social (A–Z)</option>
            <option value="name:desc">Razón social (Z–A)</option>
            <option value="documentNumber:asc">RUC / DNI</option>
            <option value="creditDays:desc">Más días de crédito</option>
            <option value="creditDays:asc">Menos días de crédito</option>
            <option value="createdAt:desc">Registrados recientemente</option>
          </select>
          <button class="icon-btn" appTooltip="Recargar" (click)="reload()">
            <app-admin-icon name="swap" cls="h-4 w-4" [class.anim-spin]="loading()" />
          </button>
        </div>
      </div>

      <!-- Filtros avanzados -->
      @if (showAdvanced()) {
        <div class="grid gap-4 border-t border-stone-100 px-3 py-4 sm:grid-cols-2 lg:grid-cols-4" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <div>
            <span class="label">Condición de pago</span>
            <div class="seg">
              @for (o of conditionOptions; track o.value) {
                <button type="button" [class.seg-on]="filter().condition === o.value" (click)="set('condition', o.value)">{{ o.label }}</button>
              }
            </div>
          </div>
          <div>
            <span class="label">Días de crédito</span>
            <div class="flex items-center gap-2">
              <input class="input" type="number" min="0" max="365" placeholder="Desde" aria-label="Días de crédito desde"
                     [ngModel]="filter().minCreditDays" (ngModelChange)="setDays('minCreditDays', $event)" />
              <span class="text-stone-400">–</span>
              <input class="input" type="number" min="0" max="365" placeholder="Hasta" aria-label="Días de crédito hasta"
                     [ngModel]="filter().maxCreditDays" (ngModelChange)="setDays('maxCreditDays', $event)" />
            </div>
            @if (rangeError()) { <p class="mt-1 text-xs text-red-600" animate.enter="anim-rise-in">«Desde» no puede ser mayor que «Hasta».</p> }
          </div>
          <div>
            <span class="label">Saldo por pagar</span>
            <div class="seg">
              @for (o of withOptions; track o.value) {
                <button type="button" [class.seg-on]="filter().balance === o.value" (click)="set('balance', o.value)">{{ o.value === 'WITH' ? 'Con deuda' : o.value === 'WITHOUT' ? 'Al día' : 'Todos' }}</button>
              }
            </div>
          </div>
          <div>
            <span class="label">Historial de compras</span>
            <div class="seg">
              @for (o of withOptions; track o.value) {
                <button type="button" [class.seg-on]="filter().purchases === o.value" (click)="set('purchases', o.value)">{{ o.value === 'WITH' ? 'Con compras' : o.value === 'WITHOUT' ? 'Sin compras' : 'Todos' }}</button>
              }
            </div>
          </div>
        </div>
      }

      <!-- Filtros aplicados -->
      @if (chips().length) {
        <div class="flex flex-wrap items-center gap-2 border-t border-stone-100 px-3 py-2.5" animate.enter="anim-expand-in" animate.leave="anim-collapse-out">
          <span class="text-xs text-stone-500">Filtros:</span>
          @for (c of chips(); track c.key) {
            <span class="filter-chip" animate.enter="anim-pop-in" animate.leave="anim-scale-out">
              {{ c.label }}
              <button type="button" [appTooltip]="'Quitar filtro «' + c.label + '»'" (click)="clear(c.key)">
                <app-admin-icon name="x" cls="h-3 w-3" />
              </button>
            </span>
          }
          <button type="button" class="text-xs font-semibold text-stone-700 underline underline-offset-2 hover:text-stone-950" (click)="clearAll()">Limpiar todo</button>
        </div>
      }
    </div>

    @if (error()) {
      <div class="mb-4 flex items-center gap-2 rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800"
           animate.enter="anim-scale-in" animate.leave="anim-fade-out" role="alert">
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
              <th><button class="th-sort" (click)="toggleSort('documentNumber')" appTooltip="Ordenar por documento">RUC / DNI <app-admin-icon [name]="sortIcon('documentNumber')" cls="h-3.5 w-3.5" /></button></th>
              <th><button class="th-sort" (click)="toggleSort('name')" appTooltip="Ordenar por razón social">Proveedor <app-admin-icon [name]="sortIcon('name')" cls="h-3.5 w-3.5" /></button></th>
              <th>Contacto</th>
              <th><button class="th-sort" (click)="toggleSort('creditDays')" appTooltip="Ordenar por días de crédito">Condición <app-admin-icon [name]="sortIcon('creditDays')" cls="h-3.5 w-3.5" /></button></th>
              <th class="text-right">Compras</th>
              <th class="text-right">Saldo por pagar</th>
              <th>Estado</th>
              <th class="text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            @if (!data()) {
              @for (i of skeletonRows; track i) {
                <tr>
                  @for (j of [1, 2, 3, 4, 5, 6, 7, 8]; track j) { <td><span class="skeleton block h-4" [style.width.%]="40 + ((i * j) % 5) * 12"></span></td> }
                </tr>
              }
            } @else {
              @for (s of data()!.content; track s.id; let i = $index) {
                <tr animate.enter="anim-rise-in" [style.animation-delay.ms]="i * 25" [class.row-off]="!s.active">
                  <td class="whitespace-nowrap">
                    <span class="doc-badge" [class.doc-dni]="s.documentNumber.length === 8">{{ s.documentNumber.length === 11 ? 'RUC' : 'DNI' }}</span>
                    <span class="ml-2 font-mono text-[13px] tracking-wide text-stone-800">{{ s.documentNumber }}</span>
                  </td>
                  <td>
                    <button class="text-left font-semibold text-stone-900 hover:underline" (click)="openEdit(s)" appTooltip="Ver y editar">{{ s.name }}</button>
                    @if (s.address) {
                      <span class="mt-0.5 flex items-center gap-1 text-xs text-stone-500"><app-admin-icon name="pin" cls="h-3 w-3" /> {{ s.address }}</span>
                    }
                  </td>
                  <td class="text-xs">
                    @if (s.contactName) { <span class="block font-medium text-stone-700">{{ s.contactName }}</span> }
                    <span class="mt-0.5 flex items-center gap-3 text-stone-500">
                      @if (s.phone) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'tel:' + s.phone" [appTooltip]="'Llamar al ' + s.phone"><app-admin-icon name="phone" cls="h-3.5 w-3.5" /> {{ s.phone }}</a> }
                      @if (s.email) { <a class="inline-flex items-center gap-1 hover:text-stone-900" [href]="'mailto:' + s.email" [appTooltip]="'Escribir a ' + s.email"><app-admin-icon name="mail" cls="h-3.5 w-3.5" /></a> }
                    </span>
                    @if (!s.contactName && !s.phone && !s.email) { <span class="text-stone-400">—</span> }
                  </td>
                  <td class="whitespace-nowrap">
                    @if (s.creditDays) { <span class="tag tag-blue">Crédito {{ s.creditDays }} días</span> }
                    @else { <span class="tag tag-stone">Contado</span> }
                  </td>
                  <td class="text-right tabular-nums">{{ s.purchases | number }}</td>
                  <td class="whitespace-nowrap text-right font-semibold tabular-nums" [class.text-red-700]="s.balanceDue > 0" [class.text-stone-400]="!s.balanceDue">
                    {{ s.balanceDue | currency: 'PEN' : 'S/ ' }}
                  </td>
                  <td>
                    <span class="tag" [class.tag-green]="s.active" [class.tag-stone]="!s.active">
                      <span class="h-1.5 w-1.5 rounded-full" [class.bg-emerald-500]="s.active" [class.bg-stone-400]="!s.active"></span>
                      {{ s.active ? 'Activo' : 'Inactivo' }}
                    </span>
                  </td>
                  <td>
                    <div class="flex justify-end gap-0.5">
                      <a class="icon-btn" routerLink="/admin/purchases" [queryParams]="{ supplierId: s.id }" appTooltip="Ver compras de este proveedor">
                        <app-admin-icon name="cart" cls="h-4 w-4" />
                      </a>
                      <button class="icon-btn" (click)="openEdit(s)" appTooltip="Editar proveedor">
                        <app-admin-icon name="pencil" cls="h-4 w-4" />
                      </button>
                      <button class="icon-btn" [class.text-emerald-700]="!s.active" (click)="toggleActive(s)" [disabled]="busyId() === s.id"
                              [appTooltip]="s.active ? 'Desactivar (no aparecerá al registrar compras)' : 'Activar proveedor'">
                        <app-admin-icon name="power" cls="h-4 w-4" />
                      </button>
                      <button class="icon-btn hover:!bg-red-50 hover:!text-red-700" (click)="askDelete(s)"
                              [appTooltip]="s.purchases ? 'No se puede eliminar: tiene compras (desactívalo)' : 'Eliminar proveedor'">
                        <app-admin-icon name="trash" cls="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="8">
                    <div class="flex flex-col items-center gap-2 py-14 text-center" animate.enter="anim-fade-in">
                      <span class="flex h-12 w-12 items-center justify-center rounded-full bg-stone-100 text-stone-400"><app-admin-icon name="truck" cls="h-6 w-6" /></span>
                      <p class="font-semibold text-stone-800">{{ chips().length ? 'Ningún proveedor coincide con los filtros' : 'Aún no tienes proveedores' }}</p>
                      <p class="text-sm text-stone-500">{{ chips().length ? 'Prueba quitando algún filtro.' : 'Registra el primero para empezar a cargar compras.' }}</p>
                      @if (chips().length) { <button class="btn-ghost mt-2" (click)="clearAll()">Limpiar filtros</button> }
                      @else { <button class="btn-primary mt-2" (click)="openCreate()"><app-admin-icon name="plus" cls="h-4 w-4" /> Nuevo proveedor</button> }
                    </div>
                  </td>
                </tr>
              }
            }
          </tbody>
        </table>
      </div>

      <!-- Paginación -->
      @if (data(); as d) {
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-stone-200 bg-stone-50/60 px-4 py-3 text-sm">
          <div class="flex items-center gap-3 text-stone-600">
            <span>
              @if (d.totalElements) { Mostrando <b class="text-stone-900">{{ from() }}–{{ to() }}</b> de <b class="text-stone-900">{{ d.totalElements }}</b> }
              @else { Sin resultados }
            </span>
            <span class="hidden h-4 w-px bg-stone-300 sm:block"></span>
            <label class="hidden items-center gap-2 sm:flex">
              Filas
              <select class="input w-auto !py-1" [ngModel]="size()" (ngModelChange)="setSize($event)">
                @for (n of pageSizes; track n) { <option [ngValue]="n">{{ n }}</option> }
              </select>
            </label>
          </div>
          <nav class="flex items-center gap-1" aria-label="Paginación">
            <button class="pg" [disabled]="page() === 0" (click)="go(0)" appTooltip="Primera página"><app-admin-icon name="chevron-first" cls="h-4 w-4" /></button>
            <button class="pg" [disabled]="page() === 0" (click)="go(page() - 1)" appTooltip="Página anterior"><app-admin-icon name="chevron-left" cls="h-4 w-4" /></button>
            @for (p of pages(); track $index) {
              @if (p === -1) { <span class="px-1 text-stone-400">…</span> }
              @else { <button class="pg" [class.pg-on]="p === page()" (click)="go(p)" [attr.aria-current]="p === page() ? 'page' : null">{{ p + 1 }}</button> }
            }
            <button class="pg" [disabled]="page() >= d.totalPages - 1" (click)="go(page() + 1)" appTooltip="Página siguiente"><app-admin-icon name="chevron-right" cls="h-4 w-4" /></button>
            <button class="pg" [disabled]="page() >= d.totalPages - 1" (click)="go(d.totalPages - 1)" appTooltip="Última página"><app-admin-icon name="chevron-last" cls="h-4 w-4" /></button>
          </nav>
        </div>
      }
    </div>

    <!-- Formulario (panel lateral) -->
    @if (formOpen()) {
      <app-supplier-form [supplier]="editing()" (saved)="onSaved($event)" (closed)="formOpen.set(false)"
                         (openExisting)="openById($event)" animate.leave="anim-fade-out" />
    }

    <!-- Confirmación de eliminación -->
    @if (toDelete(); as s) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4" animate.leave="anim-fade-out">
        <div class="absolute inset-0 bg-stone-900/40" animate.enter="anim-fade-in" (click)="toDelete.set(null)"></div>
        <div class="relative w-full max-w-md rounded-md bg-white p-6 shadow-2xl" animate.enter="anim-scale-in" role="alertdialog" aria-modal="true">
          <div class="flex gap-4">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><app-admin-icon name="trash" cls="h-5 w-5" /></span>
            <div>
              <h2 class="text-lg font-bold text-stone-900">Eliminar proveedor</h2>
              <p class="mt-1 text-sm text-stone-600">
                Se eliminará <b>{{ s.name }}</b> ({{ s.documentNumber }}). Esta acción no se puede deshacer.
              </p>
              @if (s.purchases) {
                <p class="mt-3 flex gap-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                  <app-admin-icon name="warning" cls="h-4 w-4" /> Tiene {{ s.purchases }} compra(s) registradas, así que no se puede eliminar. Puedes desactivarlo.
                </p>
              }
            </div>
          </div>
          <div class="mt-6 flex justify-end gap-2">
            <button class="btn-ghost" (click)="toDelete.set(null)">Cancelar</button>
            @if (s.purchases) {
              <button class="btn-primary" (click)="toggleActive(s); toDelete.set(null)" [disabled]="!s.active">Desactivar</button>
            } @else {
              <button class="btn !bg-red-600 text-white hover:!bg-red-700" (click)="confirmDelete(s)" [disabled]="busyId() === s.id">
                @if (busyId() === s.id) { <span class="h-4 w-4 rounded-full border-2 border-white/40 border-t-white anim-spin"></span> }
                Eliminar
              </button>
            }
          </div>
        </div>
      </div>
    }

    <!-- Aviso -->
    @if (toast(); as t) {
      <div class="fixed bottom-6 right-6 z-[60] flex items-center gap-3 rounded-md bg-stone-900 px-4 py-3 text-sm text-white shadow-xl"
           animate.enter="anim-toast-in" animate.leave="anim-sink-out" role="status">
        <span [class.text-emerald-400]="t.kind === 'ok'" [class.text-amber-400]="t.kind !== 'ok'"><app-admin-icon [name]="t.kind === 'ok' ? 'check-circle' : 'warning'" cls="h-5 w-5" /></span>
        {{ t.text }}
      </div>
    }
  `,
  styles: `
    .adv-on { border-color: #1c1917 !important; }
    .kpi { padding: 1rem 1.1rem; transition: border-color 0.15s, box-shadow 0.15s, transform 0.15s; }
    .kpi:hover { border-color: #a8a29e; transform: translateY(-1px); }
    .kpi-on { border-color: #1c1917 !important; box-shadow: inset 0 0 0 1px #1c1917 !important; }
    .icon-btn {
      display: inline-flex; height: 2rem; width: 2rem; align-items: center; justify-content: center;
      border-radius: 4px; color: #57534e; transition: background 0.15s, color 0.15s;
    }
    .icon-btn:hover:not(:disabled) { background: #f5f5f4; color: #0c0a09; }
    .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .th-sort { display: inline-flex; align-items: center; gap: 0.3rem; text-transform: inherit; letter-spacing: inherit; font-weight: inherit; }
    .th-sort:hover { color: #0c0a09; }
    .doc-badge {
      display: inline-block; min-width: 2.2rem; border-radius: 3px; background: #eff6ff; padding: 0.1rem 0.35rem;
      text-align: center; font-size: 10px; font-weight: 700; letter-spacing: 0.06em; color: #1d4ed8;
    }
    .doc-dni { background: #f5f3ff; color: #6d28d9; }
    .tag {
      display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 999px; padding: 0.15rem 0.6rem;
      font-size: 11.5px; font-weight: 500; white-space: nowrap;
    }
    .tag-green { background: #ecfdf5; color: #047857; }
    .tag-stone { background: #f5f5f4; color: #57534e; }
    .tag-blue { background: #eff6ff; color: #1d4ed8; }
    .row-off td { color: #78716c; }
    .row-off td:not(:last-child) { opacity: 0.75; }
    .seg { display: inline-flex; width: 100%; border: 1px solid #d6d3d1; border-radius: 4px; overflow: hidden; }
    .seg button { flex: 1; padding: 0.45rem 0.5rem; font-size: 12.5px; color: #44403c; transition: background 0.15s, color 0.15s; }
    .seg button + button { border-left: 1px solid #d6d3d1; }
    .seg button:hover:not(.seg-on) { background: #fafaf9; }
    .seg .seg-on { background: #1c1917; color: #fff; }
    .filter-chip {
      display: inline-flex; align-items: center; gap: 0.35rem; border: 1px solid #d6d3d1; border-radius: 999px;
      background: #fff; padding: 0.15rem 0.4rem 0.15rem 0.65rem; font-size: 12px; color: #292524;
    }
    .filter-chip button { border-radius: 999px; padding: 0.15rem; color: #78716c; }
    .filter-chip button:hover { background: #f5f5f4; color: #0c0a09; }
    .pg {
      display: inline-flex; height: 2rem; min-width: 2rem; align-items: center; justify-content: center; border-radius: 4px;
      border: 1px solid transparent; padding: 0 0.5rem; font-size: 13px; color: #44403c; transition: all 0.15s;
    }
    .pg:hover:not(:disabled):not(.pg-on) { border-color: #d6d3d1; background: #fff; }
    .pg:disabled { opacity: 0.35; cursor: not-allowed; }
    .pg-on { background: #1c1917; color: #fff; font-weight: 600; }
    .loading-bar {
      position: absolute; inset: 0 0 auto 0; z-index: 1; height: 2px;
      background: linear-gradient(90deg, transparent, #2563eb, transparent); background-size: 50% 100%;
      background-repeat: no-repeat; animation: bar 1s linear infinite;
    }
    @keyframes bar { from { background-position: -50% 0; } to { background-position: 150% 0; } }
  `,
})
export class SuppliersPage implements OnInit {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);

  protected readonly pageSizes = [10, 20, 50, 100];
  protected readonly skeletonRows = [1, 2, 3, 4, 5, 6];
  protected readonly conditionOptions = [
    { value: '', label: 'Todas' },
    { value: 'CONTADO', label: 'Contado' },
    { value: 'CREDITO', label: 'Crédito' },
  ] as const;
  protected readonly withOptions = [{ value: '' }, { value: 'WITH' }, { value: 'WITHOUT' }] as const;

  // Estado de la lista
  protected readonly filter = signal<Required<SupplierFilter>>({ ...EMPTY_FILTER });
  protected readonly search = signal('');
  protected readonly page = signal(0);
  protected readonly size = signal(10);
  protected readonly sort = signal<SupplierSort>('name');
  protected readonly dir = signal<'asc' | 'desc'>('asc');
  protected readonly data = signal<Page<Supplier> | null>(null);
  protected readonly stats = signal<SupplierStats | null>(null);
  protected readonly loading = signal(false);
  protected readonly exporting = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly showAdvanced = signal(false);

  // Formulario, confirmación y avisos
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<Supplier | null>(null);
  protected readonly toDelete = signal<Supplier | null>(null);
  protected readonly busyId = signal<number | null>(null);
  protected readonly toast = signal<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  private searchTimer?: ReturnType<typeof setTimeout>;
  private toastTimer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected readonly total = computed(() => this.data()?.totalElements ?? 0);
  protected readonly from = computed(() => (this.total() ? this.page() * this.size() + 1 : 0));
  protected readonly to = computed(() => Math.min((this.page() + 1) * this.size(), this.total()));
  protected readonly sortKey = computed(() => `${this.sort()}:${this.dir()}`);
  protected readonly rangeError = computed(() => {
    const f = this.filter();
    return f.minCreditDays != null && f.maxCreditDays != null && f.minCreditDays > f.maxCreditDays;
  });
  protected readonly advancedCount = computed(() => {
    const f = this.filter();
    return [f.condition, f.minCreditDays ?? '', f.maxCreditDays ?? '', f.balance, f.purchases].filter((v) => v !== '').length;
  });

  /** Páginas a mostrar, con -1 como «…». */
  protected readonly pages = computed(() => {
    const total = this.data()?.totalPages ?? 0;
    const cur = this.page();
    if (total <= 7) return Array.from({ length: total }, (_, i) => i);
    const set = new Set([0, total - 1, cur - 1, cur, cur + 1].filter((p) => p >= 0 && p < total));
    const sorted = [...set].sort((a, b) => a - b);
    const out: number[] = [];
    sorted.forEach((p, i) => {
      if (i && p - sorted[i - 1] > 1) out.push(-1);
      out.push(p);
    });
    return out;
  });

  protected readonly chips = computed(() => {
    const f = this.filter();
    const out: { key: FilterKey; label: string }[] = [];
    if (f.q) out.push({ key: 'q', label: `«${f.q}»` });
    if (f.active) out.push({ key: 'active', label: f.active === 'true' ? 'Activos' : 'Inactivos' });
    if (f.type) out.push({ key: 'type', label: `Solo ${f.type}` });
    if (f.condition) out.push({ key: 'condition', label: f.condition === 'CONTADO' ? 'Al contado' : 'Al crédito' });
    if (f.minCreditDays != null) out.push({ key: 'minCreditDays', label: `Crédito ≥ ${f.minCreditDays} días` });
    if (f.maxCreditDays != null) out.push({ key: 'maxCreditDays', label: `Crédito ≤ ${f.maxCreditDays} días` });
    if (f.balance) out.push({ key: 'balance', label: f.balance === 'WITH' ? 'Con deuda' : 'Al día' });
    if (f.purchases) out.push({ key: 'purchases', label: f.purchases === 'WITH' ? 'Con compras' : 'Sin compras' });
    return out;
  });

  protected readonly kpis = computed(() => {
    const s = this.stats();
    const f = this.filter();
    const money = new Intl.NumberFormat('es-PE', { style: 'currency', currency: 'PEN' });
    return [
      { key: 'total', label: 'Proveedores', icon: 'truck', value: s?.total ?? 0, color: 'text-stone-900',
        sub: 'Registrados en total', tip: 'Ver todos', on: false, apply: () => this.clearAll() },
      { key: 'active', label: 'Activos', icon: 'check-circle', value: s?.active ?? 0, color: 'text-emerald-700',
        sub: 'Disponibles para comprar', tip: 'Filtrar solo activos', on: f.active === 'true',
        apply: () => this.set('active', f.active === 'true' ? '' : 'true') },
      { key: 'inactive', label: 'Inactivos', icon: 'power', value: s?.inactive ?? 0, color: 'text-stone-500',
        sub: 'Ocultos en compras', tip: 'Filtrar solo inactivos', on: f.active === 'false',
        apply: () => this.set('active', f.active === 'false' ? '' : 'false') },
      { key: 'debt', label: 'Saldo por pagar', icon: 'cash', value: money.format(s?.balanceDue ?? 0), color: 'text-red-700',
        sub: `${s?.withBalance ?? 0} proveedor(es) con deuda`, tip: 'Filtrar proveedores con deuda', on: f.balance === 'WITH',
        apply: () => this.set('balance', f.balance === 'WITH' ? '' : 'WITH') },
    ];
  });

  ngOnInit() {
    this.load();
    this.loadStats();
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.searchTimer);
      clearTimeout(this.toastTimer);
    });
  }

  // ---------------------------------------------------------------- datos

  protected load() {
    if (this.rangeError()) return;
    const id = ++this.requestId;
    this.loading.set(true);
    this.api.supplierPage(this.query(), this.page(), this.size(), this.sort(), this.dir()).subscribe({
      next: (p) => {
        if (id !== this.requestId) return; // llegó tarde: ya se pidió otra página
        // Si al filtrar la página quedó fuera de rango, vuelve a la última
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

  private loadStats() {
    this.api.supplierStats().subscribe({ next: (s) => this.stats.set(s), error: () => undefined });
  }

  protected reload() {
    this.load();
    this.loadStats();
  }

  /** Filtro listo para la API (sin vacíos). */
  private query(): SupplierFilter {
    const f = this.filter();
    return {
      q: f.q || undefined, type: f.type, active: f.active, condition: f.condition,
      minCreditDays: f.minCreditDays, maxCreditDays: f.maxCreditDays, balance: f.balance, purchases: f.purchases,
    };
  }

  // ---------------------------------------------------------------- filtros, orden y páginas

  protected onSearch(value: string, now = false) {
    this.search.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.set('q', value.trim()), now ? 0 : 350);
  }

  protected set<K extends FilterKey>(key: K, value: Required<SupplierFilter>[K]) {
    if (this.filter()[key] === value) return;
    this.filter.update((f) => ({ ...f, [key]: value }));
    this.page.set(0);
    this.load();
  }

  protected setDays(key: 'minCreditDays' | 'maxCreditDays', value: number | string | null) {
    const n = value === null || value === '' ? null : Math.max(0, Math.min(365, Math.floor(Number(value))));
    this.set(key, Number.isNaN(n) ? null : n);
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

  protected toggleSort(col: SupplierSort) {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(col === 'creditDays' ? 'desc' : 'asc');
    }
    this.page.set(0);
    this.load();
  }

  protected setSortKey(key: string) {
    const [col, dir] = key.split(':') as [SupplierSort, 'asc' | 'desc'];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
    this.load();
  }

  protected sortIcon(col: SupplierSort) {
    return this.sort() !== col ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }

  protected go(p: number) {
    const last = (this.data()?.totalPages ?? 1) - 1;
    const next = Math.max(0, Math.min(p, last));
    if (next === this.page()) return;
    this.page.set(next);
    this.load();
  }

  protected setSize(n: number) {
    this.size.set(n);
    this.page.set(0);
    this.load();
  }

  // ---------------------------------------------------------------- acciones

  protected openCreate() {
    this.editing.set(null);
    this.formOpen.set(true);
  }

  protected openEdit(s: Supplier) {
    this.editing.set(s);
    this.formOpen.set(true);
  }

  /** Abre el proveedor que ya tiene el documento ingresado. */
  protected openById(id: number) {
    const local = this.data()?.content.find((s) => s.id === id);
    if (local) return this.openEdit(local);
    this.api.suppliers().subscribe((all) => {
      const s = all.find((x) => x.id === id);
      if (s) this.openEdit(s);
    });
  }

  protected onSaved(s: Supplier) {
    const isNew = !this.editing();
    this.formOpen.set(false);
    this.notify('ok', isNew ? `Proveedor «${s.name}» registrado` : `Cambios de «${s.name}» guardados`);
    this.reload();
  }

  protected toggleActive(s: Supplier) {
    this.busyId.set(s.id);
    const { id, balanceDue, purchases, ...body } = s;
    this.api.saveSupplier({ ...body, active: !s.active }, id).subscribe({
      next: (u) => {
        this.busyId.set(null);
        this.notify('ok', `«${u.name}» ${u.active ? 'activado' : 'desactivado'}`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.notify('warn', errorMessage(e));
      },
    });
  }

  protected askDelete(s: Supplier) {
    this.toDelete.set(s);
  }

  protected confirmDelete(s: Supplier) {
    this.busyId.set(s.id);
    this.api.deleteSupplier(s.id).subscribe({
      next: () => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.notify('ok', `Proveedor «${s.name}» eliminado`);
        this.reload();
      },
      error: (e) => {
        this.busyId.set(null);
        this.toDelete.set(null);
        this.notify('warn', errorMessage(e));
      },
    });
  }

  /** Descarga todos los proveedores que cumplen los filtros (no solo la página visible). */
  protected exportCsv() {
    this.exporting.set(true);
    const pageSize = 100;
    this.api.supplierPage(this.query(), 0, pageSize, this.sort(), this.dir()).pipe(
      switchMap((first) => first.totalPages <= 1 ? of([first]) : forkJoin([
        of(first),
        ...Array.from({ length: first.totalPages - 1 }, (_, i) =>
          this.api.supplierPage(this.query(), i + 1, pageSize, this.sort(), this.dir())),
      ])),
    ).subscribe({
      next: (pages) => {
        const rows = pages.flatMap((p) => p.content).map((s) => [
          s.documentNumber.length === 11 ? 'RUC' : 'DNI', s.documentNumber, s.name, s.contactName, s.phone, s.email, s.address,
          s.creditDays ? `Crédito ${s.creditDays} días` : 'Contado', s.purchases, s.balanceDue, s.active ? 'Activo' : 'Inactivo',
        ]);
        downloadCsv(`proveedores_${new Date().toISOString().slice(0, 10)}.csv`,
          ['Tipo', 'Documento', 'Razón social', 'Contacto', 'Teléfono', 'Correo', 'Dirección', 'Condición', 'Compras', 'Saldo por pagar', 'Estado'],
          rows);
        this.exporting.set(false);
        this.notify('ok', `${rows.length} proveedor(es) exportados`);
      },
      error: (e) => {
        this.exporting.set(false);
        this.notify('warn', errorMessage(e));
      },
    });
  }

  private notify(kind: 'ok' | 'warn', text: string) {
    clearTimeout(this.toastTimer);
    this.toast.set({ kind, text });
    this.toastTimer = setTimeout(() => this.toast.set(null), 3200);
  }
}
