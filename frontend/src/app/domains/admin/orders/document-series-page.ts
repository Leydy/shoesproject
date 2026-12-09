import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService, errorMessage } from '../../../core/api.service';
import { BranchService } from '../../../core/branch.service';
import { DocumentSeries, DocumentSeriesRequest, SALE_DOCUMENT_LABELS, SaleDocumentType } from '../../../core/models';

/** Series de comprobantes (B001, F001, NV01…) y su correlativo. */
@Component({
  selector: 'app-document-series-page',
  imports: [FormsModule],
  template: `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 class="text-2xl font-bold">Series de comprobantes</h1>
        <p class="text-sm text-slate-500">Factura: serie F### · Boleta: B### · Nota de venta: 4 caracteres. El correlativo avanza solo al emitir.
          @if (branch.multi()) { <br />Cada sucursal emite con sus propias series (al crear una sucursal se crean solas). }</p>
      </div>
      @if (!form()) { <button class="btn-primary" (click)="create()">+ Nueva serie</button> }
    </div>
    @if (error()) { <p class="mb-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{{ error() }}</p> }

    @if (form(); as f) {
      <div class="card mb-6 grid gap-3 p-4 sm:grid-cols-5">
        <div><label class="label">Comprobante</label>
          <select class="input" [(ngModel)]="f.documentType" [disabled]="locked()">
            @for (t of types; track t) { <option [value]="t">{{ labels[t] }}</option> }
          </select></div>
        <div><label class="label">Serie</label>
          <input class="input font-mono uppercase" maxlength="4" [(ngModel)]="f.series" [disabled]="locked()" placeholder="B002" /></div>
        @if (branch.multi()) {
          <div><label class="label">Sucursal</label>
            <select class="input" [(ngModel)]="f.branchId">
              @for (b of branch.active(); track b.id) { <option [ngValue]="b.id">{{ b.name }}</option> }
            </select></div>
        }
        <div class="flex flex-col justify-end gap-1 text-sm">
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="f.isDefault" /> Por defecto</label>
          <label class="flex items-center gap-2"><input type="checkbox" [(ngModel)]="f.active" /> Activa</label>
        </div>
        <div class="flex items-end gap-2 sm:col-span-2">
          <button class="btn-primary" [disabled]="f.series.length !== 4" (click)="save(f)">{{ editingId() ? 'Guardar' : 'Crear serie' }}</button>
          <button class="btn-ghost" (click)="form.set(null)">Cancelar</button>
        </div>
        @if (locked()) { <p class="text-xs text-slate-500 sm:col-span-5">Esta serie ya emitió comprobantes: solo puedes activarla, desactivarla o marcarla por defecto.</p> }
      </div>
    }

    <div class="card overflow-x-auto">
      <table class="table">
        <thead><tr>@if (branch.multi()) { <th>Sucursal</th> }<th>Comprobante</th><th>Serie</th><th class="text-right">Emitidos</th><th>Próximo</th><th>Estado</th><th></th></tr></thead>
        <tbody>
          @for (s of items(); track s.id) {
            <tr [class.opacity-50]="!s.active">
              @if (branch.multi()) { <td class="font-medium">📍 {{ s.branchName }}</td> }
              <td>{{ s.documentLabel }} @if (s.isDefault) { <span class="ml-1 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-semibold text-brand-700">por defecto</span> }</td>
              <td class="font-mono font-semibold">{{ s.series }}</td>
              <td class="text-right">{{ s.lastNumber }}</td>
              <td class="font-mono text-sm">{{ s.nextDocument }}</td>
              <td>{{ s.active ? 'Activa' : 'Inactiva' }}</td>
              <td class="text-right"><button class="btn-ghost text-xs" (click)="edit(s)">Editar</button></td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="text-center text-slate-500">Sin series</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class DocumentSeriesPage implements OnInit {
  private api = inject(ApiService);
  protected branch = inject(BranchService);
  readonly types: SaleDocumentType[] = ['BOLETA', 'FACTURA', 'NOTA_VENTA'];
  readonly labels = SALE_DOCUMENT_LABELS;
  readonly items = signal<DocumentSeries[]>([]);
  readonly form = signal<DocumentSeriesRequest | null>(null);
  readonly editingId = signal<number | null>(null);
  readonly locked = signal(false);
  readonly error = signal<string | null>(null);

  ngOnInit() {
    this.load();
  }

  load() {
    this.api.documentSeries().subscribe((s) => this.items.set(s));
  }

  create() {
    this.editingId.set(null);
    this.locked.set(false);
    this.form.set({ documentType: 'BOLETA', series: '', isDefault: false, active: true, branchId: this.branch.currentId() });
  }

  edit(s: DocumentSeries) {
    this.editingId.set(s.id);
    this.locked.set(s.lastNumber > 0);
    this.form.set({ documentType: s.documentType, series: s.series, isDefault: s.isDefault, active: s.active, branchId: s.branchId });
  }

  save(f: DocumentSeriesRequest) {
    this.error.set(null);
    this.api.saveDocumentSeries({ ...f, series: f.series.toUpperCase() }, this.editingId() ?? undefined).subscribe({
      next: () => {
        this.form.set(null);
        this.load();
      },
      error: (e) => this.error.set(errorMessage(e)),
    });
  }
}
