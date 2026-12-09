import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import {
  Account,
  AccountRequest,
  ApiResponse,
  AppRole,
  BalanceSheet,
  CashMovement,
  CashMovementType,
  CashSession,
  IncomeStatement,
  JournalEntry,
  Ledger,
  ManualEntryRequest,
  PaymentMethod,
  Receipt,
  ReceiptRequest,
  Receivables,
  TaxBooks,
  TrialBalance,
  AppUser,
  Bale,
  BaleRequest,
  Category,
  ChatReply,
  CheckoutRequest,
  Customer,
  Inquiry,
  InquiryRequest,
  InquiryStatus,
  Kardex,
  KardexLine,
  MovementType,
  Payables,
  ScheduledInstallment,
  BranchStockRow,
  StockTransfer,
  StockTransferRequest,
  Lot,
  LotTrace,
  PaymentRequest,
  Profit,
  Purchase,
  PurchaseRequest,
  Supplier,
  SupplierPayment,
  SupplierRequest,
  Valuation,
  Reservation,
  ReservationRequest,
  ReservationStatus,
  StoreInfo,
  Tracking,
  CustomerRequest,
  MenuGroup,
  MenuGroupRequest,
  MenuOption,
  MenuOptionRequest,
  Order,
  OrderRequest,
  DocumentSeries,
  PlatformSummary,
  Plan,
  PlanRequest,
  Company,
  CompanyCreateRequest,
  CompanyUpdateRequest,
  CompanyProfile,
  TaxRegime,
  CompanySettings,
  Branch,
  BranchRequest,
  DocumentSeriesRequest,
  OrderStatus,
  Page,
  RoleRequest,
  UserRequest,
} from './models';

const API = '/api/v1';

type Query = Record<string, string | number | boolean | null | undefined>;

/** Extrae un mensaje legible de un error HTTP del backend. */
export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    return err.error?.message ?? err.message;
  }
  return 'Error inesperado';
}

/** Cliente único de la API REST. Desenvuelve ApiResponse<T> y devuelve solo `data`. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private http = inject(HttpClient);

  // ---- Categorías
  categories(onlyActive = false) {
    return this.get<Category[]>('/categories', { active: onlyActive });
  }
  saveCategory(c: Partial<Category>, id?: number) {
    return id ? this.put<Category>(`/categories/${id}`, c) : this.post<Category>('/categories', c);
  }
  deleteCategory(id: number) {
    return this.delete(`/categories/${id}`);
  }

  // ---- Fardos
  bales(q: Query = {}) {
    return this.get<Page<Bale>>('/bales', q);
  }
  saveBale(b: BaleRequest, id?: number) {
    return id ? this.put<Bale>(`/bales/${id}`, b) : this.post<Bale>('/bales', b);
  }
  deleteBale(id: number) {
    return this.delete(`/bales/${id}`);
  }

  // ---- Clientes
  customers(q: Query = {}) {
    return this.get<Page<Customer>>('/customers', q);
  }
  saveCustomer(c: CustomerRequest, id?: number) {
    return id ? this.put<Customer>(`/customers/${id}`, c) : this.post<Customer>('/customers', c);
  }

  // ---- Pedidos
  orders(q: Query = {}) {
    return this.get<Page<Order>>('/orders', q);
  }
  order(id: number) {
    return this.get<Order>(`/orders/${id}`);
  }
  createOrder(o: OrderRequest) {
    return this.post<Order>('/orders', o);
  }

  // ---- Plataforma (superadmin)
  platformSummary() {
    return this.get<PlatformSummary>('/platform/summary');
  }
  plans() {
    return this.get<Plan[]>('/platform/plans');
  }
  savePlan(p: PlanRequest, id?: number) {
    return id ? this.put<Plan>(`/platform/plans/${id}`, p) : this.post<Plan>('/platform/plans', p);
  }
  companies() {
    return this.get<Company[]>('/platform/companies');
  }
  createCompany(c: CompanyCreateRequest) {
    return this.post<Company>('/platform/companies', c);
  }
  updateCompany(id: number, c: CompanyUpdateRequest) {
    return this.put<Company>(`/platform/companies/${id}`, c);
  }
  renewCompany(id: number, months: number) {
    return this.post<Company>(`/platform/companies/${id}/renew`, { months });
  }
  setCompanyActive(id: number, active: boolean) {
    return this.post<Company>(`/platform/companies/${id}/${active ? 'activate' : 'suspend'}`, {});
  }

  // ---- Mi empresa
  myCompany() {
    return this.get<CompanyProfile>('/company');
  }
  saveMyCompany(c: CompanySettings) {
    return this.put<CompanyProfile>('/company', c);
  }
  branches() {
    return this.get<Branch[]>('/company/branches');
  }
  saveBranch(b: BranchRequest, id?: number) {
    return id ? this.put<Branch>(`/company/branches/${id}`, b) : this.post<Branch>('/company/branches', b);
  }

  setTaxRegime(taxRegime: TaxRegime) {
    return this.put<CompanyProfile>('/company/tax-regime', { taxRegime });
  }

  // ---- Stock por sucursal y traslados
  /** Stock de la sucursal en la que se trabaja. */
  branchStock() {
    return this.get<BranchStockRow[]>('/stock');
  }
  /** Stock de todas las sucursales (solo ADMIN). */
  allBranchStock() {
    return this.get<BranchStockRow[]>('/stock/all');
  }
  transfers() {
    return this.get<StockTransfer[]>('/stock/transfers');
  }
  createTransfer(t: StockTransferRequest) {
    return this.post<StockTransfer>('/stock/transfers', t);
  }

  // ---- Lotes
  lots(q: Query = {}) {
    return this.get<Lot[]>('/lots', q);
  }
  lotTrace(id: number) {
    return this.get<LotTrace[]>(`/lots/${id}/trace`);
  }

  // ---- SUNAT
  sunatMonthly<T>(year: number, month: number) {
    return this.get<T>('/sunat/monthly', { year, month });
  }

  // ---- Series de comprobantes
  documentSeries() {
    return this.get<DocumentSeries[]>('/document-series');
  }
  saveDocumentSeries(s: DocumentSeriesRequest, id?: number) {
    return id ? this.put<DocumentSeries>(`/document-series/${id}`, s) : this.post<DocumentSeries>('/document-series', s);
  }
  /** Al pasar a PAGADO con saldo, el backend registra el cobro con {@code paymentMethod}. */
  changeOrderStatus(id: number, status: OrderStatus, paymentMethod?: PaymentMethod | null, reference?: string) {
    return this.http
      .patch<ApiResponse<Order>>(`${API}/orders/${id}/status`, { status, paymentMethod, reference })
      .pipe(map((r) => r.data));
  }

  // ---- Cobranzas
  collect(orderId: number, body: ReceiptRequest) {
    return this.post<Order>(`/receivables/orders/${orderId}/receipts`, body);
  }
  receiptsOf(orderId: number) {
    return this.get<Receipt[]>(`/receivables/orders/${orderId}/receipts`);
  }
  voidReceipt(id: number) {
    return this.post<Order>(`/receivables/receipts/${id}/void`, {});
  }
  receipts(q: Query = {}) {
    return this.get<Receipt[]>('/receivables/receipts', q);
  }
  receivables() {
    return this.get<Receivables>('/receivables');
  }

  // ---- Caja
  cashCurrent() {
    return this.get<CashSession | null>('/cash/current');
  }
  cashOpen(openingAmount: number, notes?: string) {
    return this.post<CashSession>('/cash/open', { openingAmount, notes });
  }
  cashClose(countedCash: number, countDetail?: string, notes?: string) {
    return this.post<CashSession>('/cash/close', { countedCash, countDetail, notes });
  }
  cashMovement(body: { type: CashMovementType; method: PaymentMethod; amount: number; description: string; reference?: string; accountCode?: string; destination?: string }) {
    return this.post<CashMovement>('/cash/movements', body);
  }
  cashVoidMovement(id: number) {
    return this.post<CashSession | null>(`/cash/movements/${id}/void`, {});
  }
  cashSessions(q: Query = {}) {
    return this.get<CashSession[]>('/cash/sessions', q);
  }
  cashSession(id: number) {
    return this.get<CashSession>(`/cash/sessions/${id}`);
  }

  // ---- Contabilidad
  accounts() {
    return this.get<Account[]>('/accounting/accounts');
  }
  saveAccount(a: AccountRequest, id?: number) {
    return id ? this.put<Account>(`/accounting/accounts/${id}`, a) : this.post<Account>('/accounting/accounts', a);
  }
  deleteAccount(id: number) {
    return this.delete(`/accounting/accounts/${id}`);
  }
  journal(q: Query = {}) {
    return this.get<JournalEntry[]>('/accounting/entries', q);
  }
  createEntry(body: ManualEntryRequest) {
    return this.post<JournalEntry>('/accounting/entries', body);
  }
  reverseEntry(id: number, reason?: string) {
    return this.post<JournalEntry>(`/accounting/entries/${id}/reverse`, { reason });
  }
  ledger(code: string, q: Query = {}) {
    return this.get<Ledger>(`/accounting/ledger/${code}`, q);
  }
  trialBalance(q: Query = {}) {
    return this.get<TrialBalance>('/accounting/trial-balance', q);
  }
  incomeStatement(q: Query = {}) {
    return this.get<IncomeStatement>('/accounting/income-statement', q);
  }
  balanceSheet(q: Query = {}) {
    return this.get<BalanceSheet>('/accounting/balance-sheet', q);
  }
  taxBooks(q: Query = {}) {
    return this.get<TaxBooks>('/accounting/tax-books', q);
  }

  // ---- Usuarios
  users(q = '') {
    return this.get<AppUser[]>('/users', { q });
  }
  saveUser(u: UserRequest, id?: number) {
    return id ? this.put<AppUser>(`/users/${id}`, u) : this.post<AppUser>('/users', u);
  }
  deleteUser(id: number) {
    return this.delete(`/users/${id}`);
  }

  // ---- Roles y accesos
  roles() {
    return this.get<AppRole[]>('/roles');
  }
  saveRole(r: RoleRequest, id?: number) {
    return id ? this.put<AppRole>(`/roles/${id}`, r) : this.post<AppRole>('/roles', r);
  }
  deleteRole(id: number) {
    return this.delete(`/roles/${id}`);
  }
  roleModules(id: number) {
    return this.get<number[]>(`/roles/${id}/modules`);
  }
  saveRoleModules(id: number, moduleIds: number[]) {
    return this.put<number[]>(`/roles/${id}/modules`, { moduleIds });
  }

  // ---- Menú (grupos y opciones)
  menuGroups() {
    return this.get<MenuGroup[]>('/menu/groups');
  }
  saveMenuGroup(g: MenuGroupRequest, id?: number) {
    return id ? this.put<MenuGroup>(`/menu/groups/${id}`, g) : this.post<MenuGroup>('/menu/groups', g);
  }
  deleteMenuGroup(id: number) {
    return this.delete(`/menu/groups/${id}`);
  }
  menuOptions() {
    return this.get<MenuOption[]>('/menu/options');
  }
  saveMenuOption(o: MenuOptionRequest, id?: number) {
    return id ? this.put<MenuOption>(`/menu/options/${id}`, o) : this.post<MenuOption>('/menu/options', o);
  }
  deleteMenuOption(id: number) {
    return this.delete(`/menu/options/${id}`);
  }

  // ---- Tienda en línea (pública)
  storeInfo() {
    return this.get<StoreInfo>('/store/info');
  }
  checkout(body: CheckoutRequest) {
    return this.post<Order>('/store/orders', body);
  }
  reserve(body: ReservationRequest) {
    return this.post<Reservation>('/store/reservations', body);
  }
  ask(body: InquiryRequest) {
    return this.post<Inquiry>('/store/inquiries', body);
  }
  track(code: string, key: string) {
    return this.get<Tracking>('/store/track', { code, key });
  }
  chat(message: string) {
    return this.post<ChatReply>('/store/chat', { message });
  }

  // ---- Reservas y consultas (panel)
  reservations(status: ReservationStatus | null = null) {
    return this.get<Reservation[]>('/reservations', { status });
  }
  cancelReservation(id: number) {
    return this.post<Reservation>(`/reservations/${id}/cancel`, {});
  }
  convertReservation(id: number) {
    return this.post<Reservation>(`/reservations/${id}/convert`, {});
  }
  inquiries(status: InquiryStatus | null = null) {
    return this.get<Inquiry[]>('/inquiries', { status });
  }
  answerInquiry(id: number, answer: string) {
    return this.put<Inquiry>(`/inquiries/${id}/answer`, { answer });
  }
  closeInquiry(id: number) {
    return this.post<Inquiry>(`/inquiries/${id}/close`, {});
  }

  // ---- Proveedores, compras y pagos
  suppliers(q = '') {
    return this.get<Supplier[]>('/suppliers', { q });
  }
  saveSupplier(s: SupplierRequest, id?: number) {
    return id ? this.put<Supplier>(`/suppliers/${id}`, s) : this.post<Supplier>('/suppliers', s);
  }
  deleteSupplier(id: number) {
    return this.delete(`/suppliers/${id}`);
  }
  purchases(q: Query = {}) {
    return this.get<Purchase[]>('/purchases', q);
  }
  purchase(id: number) {
    return this.get<Purchase>(`/purchases/${id}`);
  }
  createPurchase(p: PurchaseRequest) {
    return this.post<Purchase>('/purchases', p);
  }
  voidPurchase(id: number) {
    return this.post<Purchase>(`/purchases/${id}/void`, {});
  }
  payPurchase(id: number, p: PaymentRequest) {
    return this.post<Purchase>(`/purchases/${id}/payments`, p);
  }
  voidSupplierPayment(id: number) {
    return this.post<Purchase>(`/supplier-payments/${id}/void`, {});
  }
  supplierPayments(q: Query = {}) {
    return this.get<SupplierPayment[]>('/supplier-payments', q);
  }
  payables() {
    return this.get<Payables>('/payables');
  }
  payablesSchedule() {
    return this.get<ScheduledInstallment[]>('/payables/schedule');
  }

  // ---- Inventario y kardex
  kardex(baleId: number, q: Query = {}) {
    return this.get<Kardex>(`/inventory/kardex/${baleId}`, q);
  }
  openKardex(baleId: number, unitCost: number) {
    return this.post<KardexLine>('/inventory/opening', { baleId, unitCost });
  }
  adjustInventory(body: { baleId: number; type: MovementType; quantity: number; unitCost?: number | null; reason: string }) {
    return this.post<KardexLine>('/inventory/adjustments', body);
  }
  valuation() {
    return this.get<Valuation>('/inventory/valuation');
  }
  profit(q: Query = {}) {
    return this.get<Profit>('/inventory/profit', q);
  }

  // ---- Mi cuenta
  changePassword(currentPassword: string, newPassword: string) {
    return this.put<void>('/auth/password', { currentPassword, newPassword });
  }

  // ---- helpers
  private get<T>(path: string, q: Query = {}): Observable<T> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) {
      if (v !== null && v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return this.http.get<ApiResponse<T>>(API + path, { params }).pipe(map((r) => r.data));
  }
  private post<T>(path: string, body: unknown): Observable<T> {
    return this.http.post<ApiResponse<T>>(API + path, body).pipe(map((r) => r.data));
  }
  private put<T>(path: string, body: unknown): Observable<T> {
    return this.http.put<ApiResponse<T>>(API + path, body).pipe(map((r) => r.data));
  }
  private delete(path: string): Observable<void> {
    return this.http.delete<ApiResponse<void>>(API + path).pipe(map(() => undefined));
  }
}
