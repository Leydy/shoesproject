import { CurrencyPipe } from '@angular/common';
import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { AuthService } from '../../../core/auth/auth.service';
import { Bale, BALE_GRADES, BaleGrade, BaleRequest, BranchStockRow, Category } from '../../../core/models';
import { BranchService } from '../../../core/branch.service';

@Component({
  selector: 'app-bales-page',
  imports: [ReactiveFormsModule, FormsModule, CurrencyPipe],
  template: `
    <div class="mb-6 flex items-center justify-between">
      <h1 class="text-2xl font-bold">Fardos</h1>
      @if (auth.isAdmin() && !showForm()) {
        <button class="btn-primary" (click)="openNew()">+ Nuevo fardo</button>
      }
    </div>

    @if (showForm()) {
      <form class="card mb-6 grid gap-3 p-4 sm:grid-cols-4" [formGroup]="form" (ngSubmit)="save()">
        <div><label class="label">Código</label><input class="input" formControlName="code" /></div>
        <div class="sm:col-span-2"><label class="label">Nombre</label><input class="input" formControlName="name" /></div>
        <div>
          <label class="label">Categoría</label>
          <select class="input" formControlName="categoryId">
            @for (c of categories(); track c.id) {
              <option [ngValue]="c.id">{{ c.name }}</option>
            }
          </select>
        </div>
        <div>
          <label class="label">Calidad</label>
          <select class="input" formControlName="grade">
            @for (g of grades; track g) {
              <option [ngValue]="g">{{ g }}</option>
            }
          </select>
        </div>
        <div><label class="label">Origen</label><input class="input" formControlName="origin" /></div>
        <div><label class="label">Peso (kg)</label><input class="input" type="number" formControlName="weightKg" /></div>
        <div><label class="label">Pares aprox.</label><input class="input" type="number" formControlName="pairsApprox" /></div>
        <div><label class="label">Precio (S/)</label><input class="input" type="number" formControlName="price" /></div>
        <div><label class="label">{{ branch.multi() ? 'Stock en ' + (branch.current()?.name ?? '') : 'Stock' }}</label><input class="input" type="number" formControlName="stock" /></div>
        <div class="sm:col-span-2"><label class="label">URL de imagen</label><input class="input" formControlName="imageUrl" /></div>
        <div class="sm:col-span-4"><label class="label">Descripción</label><textarea class="input" rows="2" formControlName="description"></textarea></div>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" formControlName="active" /> Activo</label>
        <label class="flex cursor-pointer items-start gap-2 rounded-xl border border-pink-100 bg-brand-50/40 p-2 text-sm sm:col-span-3">
          <input type="checkbox" class="mt-1" formControlName="lotControl" />
          <span><b>🔖 Control por lotes</b><br />
            <span class="text-xs text-slate-500">Cada compra entra como un lote (con su código y, si quieres, fecha de vencimiento). Al vender sale solo el que vence antes o el más antiguo.</span></span>
        </label>
        <div class="flex justify-end gap-2 sm:col-span-4">
          <button type="button" class="btn-ghost" (click)="close()">Cancelar</button>
          <button class="btn-primary" [disabled]="form.invalid">Guardar</button>
        </div>
      </form>
    }
    @if (error()) {
      <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p>
    }

    <input class="input mb-4 max-w-sm" placeholder="Buscar…" [(ngModel)]="q" (keyup.enter)="load()" />

    <div class="card overflow-x-auto">
      <table class="table">
        <thead>
          <tr><th>Código</th><th>Nombre</th><th>Categoría</th><th>Calidad</th><th class="text-right">Precio</th><th class="text-right">{{ branch.multi() ? 'Stock aquí' : 'Stock' }}</th><th>Estado</th><th></th></tr>
        </thead>
        <tbody>
          @for (b of items(); track b.id) {
            <tr>
              <td class="font-mono text-xs">{{ b.code }}</td>
              <td class="font-medium">{{ b.name }} @if (b.lotControl) { <span class="ml-1 rounded-full bg-lilac-100 px-2 py-0.5 text-xs text-lilac-600" title="Control por lotes">🔖 lotes</span> }</td>
              <td>{{ b.categoryName }}</td>
              <td>{{ b.grade }}</td>
              <td class="text-right">{{ b.price | currency: 'PEN' : 'S/' }}</td>
              <td class="text-right" [title]="breakdown(b)">
                <span class="font-semibold" [class.text-red-600]="here(b) <= 2">{{ here(b) }}</span>
                @if (branch.multi()) { <span class="block text-xs text-slate-400">{{ b.stock }} en total</span> }
              </td>
              <td>{{ b.active ? 'Activo' : 'Inactivo' }}</td>
              <td class="text-right whitespace-nowrap">
                @if (auth.isAdmin()) {
                  <button class="btn-ghost" (click)="edit(b)">Editar</button>
                  <button class="btn-ghost text-red-600" (click)="remove(b)">Eliminar</button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="8" class="text-center text-slate-500">Sin resultados</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class BalesPage implements OnInit {
  private api = inject(ApiService);
  protected auth = inject(AuthService);
  protected branch = inject(BranchService);
  /** Stock de cada fardo por sucursal. */
  private readonly perBranch = signal(new Map<number, BranchStockRow[]>());

  readonly grades = BALE_GRADES;
  readonly items = signal<Bale[]>([]);
  readonly categories = signal<Category[]>([]);
  readonly showForm = signal(false);
  readonly error = signal<string | null>(null);
  private editingId: number | null = null;
  q = '';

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
  });

  ngOnInit() {
    this.api.categories(true).subscribe((c) => this.categories.set(c));
    this.load();
  }

  load() {
    this.api.bales({ q: this.q, size: 100 }).subscribe((p) => this.items.set(p.content));
    (this.auth.isAdmin() ? this.api.allBranchStock() : this.api.branchStock()).subscribe((rows) => {
      const map = new Map<number, BranchStockRow[]>();
      rows.forEach((r) => map.set(r.baleId, [...(map.get(r.baleId) ?? []), r]));
      this.perBranch.set(map);
    });
  }

  /** Fardos en la sucursal en la que se trabaja. */
  here(b: Bale): number {
    if (!this.branch.multi()) return b.stock;
    return this.perBranch().get(b.id)?.find((r) => r.branchId === this.branch.currentId())?.stock ?? 0;
  }

  breakdown(b: Bale): string {
    return (this.perBranch().get(b.id) ?? []).map((r) => r.branchName + ": " + r.stock).join(" · ");
  }

  openNew() {
    this.editingId = null;
    this.form.reset({ grade: 'PRIMERA', stock: 0, active: true, lotControl: false });
    this.showForm.set(true);
  }

  edit(b: Bale) {
    this.editingId = b.id;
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
    });
    this.showForm.set(true);
  }

  close() {
    this.showForm.set(false);
    this.error.set(null);
  }

  save() {
    this.error.set(null);
    const body = this.form.getRawValue() as unknown as BaleRequest;
    this.api.saveBale(body, this.editingId ?? undefined).subscribe({
      next: () => {
        this.close();
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }

  remove(b: Bale) {
    if (!confirm(`¿Eliminar el fardo ${b.code}?`)) return;
    this.api.deleteBale(b.id).subscribe({
      next: () => this.load(),
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
