import { environment } from '../../environments/environment';
import { HttpClient, HttpErrorResponse, HttpEvent, HttpParams } from '@angular/common/http';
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
  ScheduledReceivable,
  CustomerCollectRequest,
  CustomerCollectResult,
  CustomerLedger,
  TaxBooks,
  TrialBalance,
  AppUser,
  Bale,
  BaleRequest,
  Category,
  ChatReply,
  ChatTurn,
  AssignableModules,
  CashDayReport,
  CheckoutRequest,
  Customer,
  Inquiry,
  InquiryRequest,
  InquiryStatus,
  Kardex,
  KardexLine,
  MovementType,
  Payables,
  PayablesLedger,
  LookupResult,
  SupplierPayRequest,
  SupplierPayResult,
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
  DocumentCheck,
  PurchaseFilter,
  PurchasePage,
  PurchaseSort,
  PurchaseStats,
  PaymentMethodConfig,
  PaymentMethodRequest,
  ReferenceCheck,
  TaxAffectation,
  TaxAffectationRequest,
  Supplier,
  SupplierFilter,
  SupplierPayment,
  SupplierSort,
  SupplierStats,
  SupplierRequest,
  Valuation,
  Reservation,
  ReservationRequest,
  ReservationStatus,
  StoreInfo,
  Tracking,
  CustomerRequest,
  CustomerRow,
  CustomerFilter,
  CustomerSort,
  CustomerStats,
  MenuGroup,
  MenuGroupRequest,
  MenuOption,
  MenuOptionRequest,
  Order,
  OrderFilter,
  OrderSort,
  OrderStats,
  OrderRequest,
  DocumentSeries,
  PlatformSummary,
  Plan,
  PlanRequest,
  Company,
  CompanyCreateRequest,
  CompanyFilter,
  CompanySort,
  CompanyUpdateRequest,
  CompanyProfile,
  ResetResult,
  ResetScope,
  TaxRegime,
  CompanySettings,
  Branch,
  BranchRequest,
  DocumentSeriesRequest,
  OrderStatus,
  Page,
  RoleRequest,
  UserRequest,
  CellPrice,
  PriceGrid,
  PriceList,
  PriceListRequest,
  SavePricesResult,
  LotStockRow,
  ProfitReport,
  SaleLot,
  ScanResult,
  EffectivePrice,
  PriceOption,
} from './models';

export const API = `${environment.apiOrigin}/api/v1`;

/**
 * URL para mostrar una imagen. Las subidas como archivo vienen del backend como ruta relativa
 * (/api/v1/bales/images/{id}/file): se resuelven contra el mismo servidor que el API, para que funcionen
 * también cuando el front y el backend están en dominios distintos. Las URLs externas no se tocan.
 */
export function mediaUrl(url: string): string;
export function mediaUrl(url: string | null | undefined): string | null;
export function mediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (!url.startsWith('/api/')) return url;
  return environment.apiOrigin + url;
}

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
  /** Lista paginada del panel con filtros y orden. */
  balePage(f: import('./models').BaleFilter, page: number, size: number, sort: import('./models').BaleSort, dir: 'asc' | 'desc') {
    return this.get<Page<Bale>>('/bales/page', { ...f, page, size, sort, dir });
  }
  baleStats() {
    return this.get<import('./models').BaleStats>('/bales/stats');
  }
  /** Busca lo escaneado: código de barras, código del fardo o código de lote. */
  scanCode(code: string) {
    return this.get<ScanResult>(`/bales/scan/${encodeURIComponent(code.trim())}`);
  }
  /** Lotes que se pueden vender del fardo en esta tienda (el primero debe salir antes). */
  lotsForSale(baleId: number) {
    return this.get<SaleLot[]>('/lots/for-sale', { baleId });
  }
  saveBale(b: BaleRequest, id?: number) {
    return id ? this.put<Bale>(`/bales/${id}`, b) : this.post<Bale>('/bales', b);
  }
  deleteBale(id: number) {
    return this.delete(`/bales/${id}`);
  }
  /** Galería del fardo en orden (la primera es la principal). */
  /** Fotos de todos los fardos de la tienda (fardo → URLs en orden). */
  baleGallery() {
    return this.get<Record<number, string[]>>('/bales/gallery');
  }
  baleImages(id: number) {
    return this.get<import('./models').BaleImage[]>(`/bales/${id}/images`);
  }
  /** Sube imágenes (multipart, campo «files»); emite los eventos de progreso y al final la galería. */
  uploadBaleImages(id: number, files: File[]): Observable<HttpEvent<ApiResponse<import('./models').BaleImage[]>>> {
    const form = new FormData();
    files.forEach((f) => form.append('files', f, f.name));
    return this.http.post<ApiResponse<import('./models').BaleImage[]>>(`${API}/bales/${id}/images/upload`, form, {
      reportProgress: true,
      observe: 'events',
    });
  }
  addBaleImageUrl(id: number, url: string) {
    return this.post<import('./models').BaleImage[]>(`/bales/${id}/images/url`, { url });
  }
  reorderBaleImages(id: number, ids: number[]) {
    return this.put<import('./models').BaleImage[]>(`/bales/${id}/images/order`, ids);
  }
  deleteBaleImage(imageId: number) {
    return this.http.delete<ApiResponse<import('./models').BaleImage[]>>(`${API}/bales/images/${imageId}`).pipe(map((r) => r.data));
  }

  // ---- Clientes
  customers(q: Query = {}) {
    return this.get<Page<Customer>>('/customers', q);
  }
  customerPage(f: CustomerFilter, page: number, size: number, sort: CustomerSort, dir: 'asc' | 'desc') {
    return this.get<Page<CustomerRow>>('/customers/page', { ...f, page, size, sort, dir });
  }
  customerStats() {
    return this.get<CustomerStats>('/customers/stats');
  }
  deleteCustomer(id: number) {
    return this.delete(`/customers/${id}`);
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
  orderPage(f: OrderFilter, page: number, size: number, sort: OrderSort, dir: 'asc' | 'desc') {
    return this.get<Page<Order>>('/orders/page', { ...f, page, size, sort, dir });
  }
  orderStats(f: OrderFilter) {
    const { status: _s, balance: _b, ...rest } = f;
    return this.get<OrderStats>('/orders/stats', rest);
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
  companyPage(f: CompanyFilter, page: number, size: number, sort: CompanySort, dir: 'asc' | 'desc') {
    return this.get<Page<Company>>('/platform/companies/page', { ...f, page, size, sort, dir });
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
  /** Pase a producción: borra los datos de prueba de la empresa (solo el Administrador). */
  resetCompanyData(body: { scope: ResetScope; confirmName: string; password: string }) {
    return this.post<ResetResult>('/company/reset-data', body);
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
  /** Cuotas por cobrar de todos los clientes (calendario). */
  receivablesSchedule() {
    return this.get<ScheduledReceivable[]>('/receivables/schedule');
  }
  /** Cobra a un cliente con varias formas de pago; se aplica a sus cuotas de la que vence antes a la última. */
  collectFromCustomer(customerId: number, r: CustomerCollectRequest) {
    return this.post<CustomerCollectResult>(`/receivables/customers/${customerId}/receipts`, r);
  }
  /** Estado de cuenta (deudas | cobros) de un cliente o de todos. */
  receivablesLedger(q: { customerId?: number | null; from?: string; to?: string } = {}) {
    const query: Query = {};
    if (q.customerId) query['customerId'] = q.customerId;
    if (q.from) query['from'] = q.from;
    if (q.to) query['to'] = q.to;
    return this.get<CustomerLedger>('/receivables/ledger', query);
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
  cashReport(date: string, branchId: number | null) {
    return this.get<CashDayReport>('/cash/report', { date, branchId });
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
  roleAssignableModules() {
    return this.get<AssignableModules>('/roles/assignable-modules');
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
  /** Chatbot de ventas: sin sessionId abre una conversación; mensaje vacío repite el paso actual. */
  salesChat(sessionId: string | null, message: string) {
    return this.post<ChatTurn>('/store/chat/session', { sessionId, message });
  }

  // ---- Reservas y consultas (panel)
  reservation(id: number) {
    return this.get<Reservation>(`/reservations/${id}`);
  }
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
  supplierPage(f: SupplierFilter, page: number, size: number, sort: SupplierSort, dir: 'asc' | 'desc') {
    return this.get<Page<Supplier>>('/suppliers/page', { ...f, page, size, sort, dir });
  }
  supplierStats() {
    return this.get<SupplierStats>('/suppliers/stats');
  }
  checkSupplierDocument(documentNumber: string, excludeId?: number | null) {
    return this.get<DocumentCheck>('/suppliers/check-document', { documentNumber, excludeId });
  }
  saveSupplier(s: SupplierRequest, id?: number) {
    return id ? this.put<Supplier>(`/suppliers/${id}`, s) : this.post<Supplier>('/suppliers', s);
  }
  deleteSupplier(id: number) {
    return this.delete(`/suppliers/${id}`);
  }
  purchasePage(f: Partial<PurchaseFilter>, page: number, size: number, sort: PurchaseSort, dir: 'asc' | 'desc') {
    return this.get<PurchasePage>('/purchases/page', { ...f, page, size, sort, dir } as Query);
  }
  purchaseStats() {
    return this.get<PurchaseStats>('/purchases/stats');
  }
  purchases(q: Query = {}) {
    return this.get<Purchase[]>('/purchases', q);
  }
  purchase(id: number) {
    return this.get<Purchase>(`/purchases/${id}`);
  }
  // ---- Formas de pago y afectación IGV
  paymentMethods(onlyActive = false) {
    return this.get<PaymentMethodConfig[]>('/payment-methods', { active: onlyActive });
  }
  savePaymentMethod(m: PaymentMethodRequest, id?: number) {
    return id ? this.put<PaymentMethodConfig>(`/payment-methods/${id}`, m) : this.post<PaymentMethodConfig>('/payment-methods', m);
  }
  deletePaymentMethod(id: number) {
    return this.delete(`/payment-methods/${id}`);
  }
  checkOperationNumber(methodId: number, reference: string) {
    return this.get<ReferenceCheck>('/payment-methods/check-reference', { methodId, reference });
  }
  /** Próximos códigos de lote automáticos (L-000001…). */
  nextLotCodes(count = 1) {
    return this.get<string[]>('/lots/next-codes', { count });
  }
  /** true si ya existe un lote con ese código. */
  lotCodeTaken(code: string) {
    return this.get<boolean>('/lots/check-code', { code });
  }
  taxAffectations(onlyActive = false) {
    return this.get<TaxAffectation[]>('/tax-affectations', { active: onlyActive });
  }
  saveTaxAffectation(t: TaxAffectationRequest, code?: string) {
    return code ? this.put<TaxAffectation>(`/tax-affectations/${code}`, t) : this.post<TaxAffectation>('/tax-affectations', t);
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
  /** Pago de una compra con varias formas de pago a la vez (todo o nada). */
  payPurchaseSplit(id: number, r: SupplierPayRequest) {
    return this.post<Purchase>(`/purchases/${id}/payments/split`, r);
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
  /** Busca un proveedor por RUC/DNI: base local y, si no está, SUNAT (lo registra). */
  lookupSupplier(document: string) {
    return this.post<LookupResult<Supplier>>(`/suppliers/lookup/${encodeURIComponent(document)}`, {});
  }
  /** Busca un cliente por DNI/RUC: base local y, si no está, SUNAT (lo registra). */
  lookupCustomer(document: string) {
    return this.post<LookupResult<Customer>>(`/customers/lookup/${encodeURIComponent(document)}`, {});
  }
  /** Solo consulta SUNAT para completar un formulario (no registra). */
  consultDocument(document: string) {
    return this.get<LookupResult<void>>(`/document-lookup/${encodeURIComponent(document)}`);
  }
  /** Pago a un proveedor con varias formas de pago; se aplica a sus cuotas de la más antigua a la más nueva. */
  paySupplier(supplierId: number, r: SupplierPayRequest) {
    return this.post<SupplierPayResult>(`/suppliers/${supplierId}/payments`, r);
  }
  /** Estado de cuenta (deudas | pagos) de un proveedor o de todos. */
  payablesLedger(q: { supplierId?: number | null; from?: string; to?: string } = {}) {
    const query: Query = {};
    if (q.supplierId) query['supplierId'] = q.supplierId;
    if (q.from) query['from'] = q.from;
    if (q.to) query['to'] = q.to;
    return this.get<PayablesLedger>('/payables/ledger', query);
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
  profitReport(q: Query = {}) {
    return this.get<ProfitReport>('/inventory/profit-report', q);
  }
  stockByLot(all = false) {
    return this.get<LotStockRow[]>('/inventory/lots', { all });
  }
  adjustments(f: import('./models').AdjustmentFilter, page: number, size: number, sort: string, dir: 'asc' | 'desc') {
    const params = Object.fromEntries(Object.entries({ ...f, page, size, sort, dir }).filter(([, v]) => v !== '' && v !== null && v !== undefined));
    return this.get<Page<import('./models').InventoryAdjustment>>('/stock-adjustments', params as Record<string, string | number>);
  }
  adjustmentStats() {
    return this.get<import('./models').AdjustmentStats>('/stock-adjustments/stats');
  }
  adjustmentReasons() {
    return this.get<import('./models').AdjustmentReason[]>('/stock-adjustments/reasons');
  }
  createAdjustment(r: import('./models').InventoryAdjustmentRequest) {
    return this.post<import('./models').InventoryAdjustment>('/stock-adjustments', r);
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

  // ---- listas de precios
  priceLists() {
    return this.get<PriceList[]>('/price-lists');
  }
  createPriceList(r: PriceListRequest) {
    return this.post<PriceList>('/price-lists', r);
  }
  updatePriceList(id: number, r: PriceListRequest) {
    return this.put<PriceList>(`/price-lists/${id}`, r);
  }
  deletePriceList(id: number) {
    return this.delete(`/price-lists/${id}`);
  }
  priceGrid(id: number) {
    return this.get<PriceGrid>(`/price-lists/${id}/grid`);
  }
  /** Todos los precios asignados al producto hoy, del más caro al más barato. */
  priceOptions(baleId: number) {
    return this.get<PriceOption[]>('/price-lists/options', { baleId });
  }
  effectivePrice(baleId: number, lotId?: number | null) {
    return this.get<EffectivePrice>('/price-lists/effective', { baleId, lotId });
  }
  savePrices(id: number, prices: CellPrice[]) {
    return this.put<SavePricesResult>(`/price-lists/${id}/prices`, { prices });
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
