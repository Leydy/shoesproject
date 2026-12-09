// Tipos que reflejan los DTOs del backend (pe.shoesproject.*)

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  error?: string;
}

export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/** Código de rol (ADMIN, VENDEDOR o cualquiera creado desde Roles y accesos). */
export type Role = string;

export interface User {
  id: number;
  email: string;
  fullName: string;
  roles: Role[];
  /** Empresa del usuario (null para el superadmin de la plataforma). */
  companyId: number | null;
  companyName: string | null;
  companySlug: string | null;
  branchId: number | null;
  /** Días que faltan para que venza la suscripción de su empresa. */
  subscriptionDaysLeft: number | null;
}

export interface AuthResponse {
  token: string;
  expiresIn: number;
  user: User;
}

// ---- Control de accesos (usuarios, roles, menú)

export interface MenuItem {
  id: number;
  title: string;
  icon?: string;
  link: string;
}

/** Grupo del menú lateral con las opciones permitidas al usuario. */
export interface MenuSection {
  id: number;
  title: string;
  subtitle?: string;
  icon?: string;
  children: MenuItem[];
}

export interface RoleRef {
  id: number;
  code: string;
  name: string;
}

export interface AppUser {
  id: number;
  email: string;
  fullName: string;
  active: boolean;
  roles: RoleRef[];
  createdAt: string;
  branchId?: number | null;
  branchName?: string | null;
}

export interface UserRequest {
  email: string;
  fullName: string;
  password?: string;
  active: boolean;
  roleIds: number[];
  /** Sucursal donde trabaja (vacío = la principal). */
  branchId?: number | null;
}

export interface AppRole {
  id: number;
  code: string;
  name: string;
  description?: string;
  active: boolean;
  moduleCount: number;
  userCount: number;
}

export type RoleRequest = Pick<AppRole, 'code' | 'name' | 'description' | 'active'>;

export interface MenuGroup {
  id: number;
  title: string;
  subtitle?: string;
  icon?: string;
  sortOrder: number;
  active: boolean;
  optionCount: number;
}

export type MenuGroupRequest = Omit<MenuGroup, 'id' | 'optionCount'>;

export interface MenuOption {
  id: number;
  groupId: number;
  groupTitle: string;
  title: string;
  icon?: string;
  link: string;
  sortOrder: number;
  active: boolean;
}

export type MenuOptionRequest = Omit<MenuOption, 'id' | 'groupTitle'>;

export interface Category {
  id: number;
  name: string;
  description?: string;
  active: boolean;
}

export type BaleGrade = 'PRIMERA' | 'SEGUNDA' | 'MIXTO';
export const BALE_GRADES: BaleGrade[] = ['PRIMERA', 'SEGUNDA', 'MIXTO'];

export interface Bale {
  id: number;
  code: string;
  name: string;
  description?: string;
  categoryId: number;
  categoryName: string;
  grade: BaleGrade;
  origin?: string;
  weightKg?: number;
  pairsApprox?: number;
  price: number;
  stock: number;
  imageUrl?: string;
  active: boolean;
  /** Control por lotes: cada compra entra como lote y las ventas salen solas del que vence antes. */
  lotControl?: boolean;
}

export type BaleRequest = Omit<Bale, 'id' | 'categoryName'>;

export interface Customer {
  id: number;
  fullName: string;
  documentNumber: string;
  phone?: string;
  email?: string;
  address?: string;
  active: boolean;
}

export type CustomerRequest = Omit<Customer, 'id'>;

export type OrderStatus = 'PENDIENTE' | 'PAGADO' | 'ENVIADO' | 'ENTREGADO' | 'CANCELADO';
export const ORDER_STATUSES: OrderStatus[] = ['PENDIENTE', 'PAGADO', 'ENVIADO', 'ENTREGADO', 'CANCELADO'];

/** Debe coincidir con OrderStatus.next() del backend. */
export const ORDER_NEXT_STATUS: Record<OrderStatus, OrderStatus[]> = {
  PENDIENTE: ['PAGADO', 'CANCELADO'],
  PAGADO: ['ENVIADO', 'CANCELADO'],
  ENVIADO: ['ENTREGADO'],
  ENTREGADO: [],
  CANCELADO: [],
};

export interface OrderItem {
  baleId: number;
  baleCode: string;
  baleName: string;
  quantity: number;
  /** Precio de lista al vender; unitPrice puede ser menor (descuento). */
  listPrice: number;
  unitPrice: number;
  subtotal: number;
}

export type SaleDocumentType = "FACTURA" | "BOLETA" | "NOTA_VENTA";
export const SALE_DOCUMENT_LABELS: Record<SaleDocumentType, string> = {
  BOLETA: "Boleta de venta",
  FACTURA: "Factura",
  NOTA_VENTA: "Nota de venta",
};

export interface DocumentSeries {
  id: number;
  documentType: SaleDocumentType;
  documentLabel: string;
  series: string;
  lastNumber: number;
  /** Próximo comprobante, ej. B001-00000013 */
  nextDocument: string;
  isDefault: boolean;
  active: boolean;
  branchId: number;
  branchName: string;
}

export interface DocumentSeriesRequest {
  documentType: SaleDocumentType;
  series: string;
  isDefault: boolean;
  active: boolean;
  branchId?: number | null;
}

export interface Order {
  id: number;
  code: string;
  customerId: number;
  customerName: string;
  customerDocument: string;
  customerAddress?: string;
  status: OrderStatus;
  /** Nulo en pedidos anteriores a las series. */
  documentType?: SaleDocumentType;
  /** Serie-número (B001-00000012) o el código del pedido. */
  documentCode: string;
  issueDate: string;
  taxable: number;
  igv: number;
  discount: number;
  total: number;
  notes?: string;
  channel: 'TIENDA' | 'WEB';
  paymentCondition: PaymentCondition;
  dueDate?: string;
  paid: number;
  balance: number;
  /** Estados permitidos según la condición de pago (los calcula el backend). */
  nextStatuses: OrderStatus[];
  createdAt: string;
  items: OrderItem[];
}

// ---- Tienda en línea

export interface StoreInfo {
  name: string;
  legalName: string;
  ruc?: string | null;
  slogan: string;
  whatsapp: string;
  phone: string;
  email: string;
  address: string;
  hours: string;
  paymentMethods: string[];
  shipping: string;
  reservationHours: number;
  maxWebQuantity: number;
  maxReservationQuantity: number;
}

/** Datos del cliente que compra o reserva desde la web. */
export interface CustomerInfo {
  fullName: string;
  documentNumber: string;
  phone: string;
  email?: string;
  address?: string;
}

export interface CheckoutRequest {
  customer: CustomerInfo;
  notes?: string;
  items: { baleId: number; quantity: number }[];
}

export type ReservationStatus = 'ACTIVA' | 'CONVERTIDA' | 'CANCELADA' | 'VENCIDA';
export const RESERVATION_STATUSES: ReservationStatus[] = ['ACTIVA', 'CONVERTIDA', 'CANCELADA', 'VENCIDA'];

export interface Reservation {
  id: number;
  code: string;
  baleId: number;
  baleCode: string;
  baleName: string;
  quantity: number;
  unitPrice: number;
  total: number;
  customerName: string;
  documentNumber: string;
  phone: string;
  email?: string;
  notes?: string;
  status: ReservationStatus;
  expiresAt: string;
  orderCode?: string;
  createdAt: string;
}

export interface ReservationRequest {
  baleId: number;
  quantity: number;
  customer: CustomerInfo;
  notes?: string;
}

export type InquiryStatus = 'NUEVA' | 'RESPONDIDA' | 'CERRADA';
export const INQUIRY_STATUSES: InquiryStatus[] = ['NUEVA', 'RESPONDIDA', 'CERRADA'];

export interface Inquiry {
  id: number;
  code: string;
  name: string;
  email: string;
  phone?: string;
  baleId?: number;
  baleCode?: string;
  baleName?: string;
  message: string;
  status: InquiryStatus;
  answer?: string;
  answeredAt?: string;
  createdAt: string;
}

export interface InquiryRequest {
  name: string;
  email: string;
  phone?: string;
  baleId?: number | null;
  message: string;
}

export interface Tracking {
  type: 'PEDIDO' | 'RESERVA' | 'CONSULTA';
  code: string;
  status: string;
  createdAt: string;
  expiresAt?: string;
  total?: number;
  lines: string[];
  message?: string;
  answer?: string;
  steps: string[];
}

export interface ChatReply {
  reply: string;
  bales: Bale[];
  suggestions: string[];
  link?: string;
}

export interface OrderRequest {
  customerId: number;
  notes?: string;
  items: { baleId: number; quantity: number; unitPrice?: number }[];
  paymentCondition?: PaymentCondition;
  dueDate?: string | null;
  documentType?: SaleDocumentType;
  seriesId?: number | null;
  /** Cobros al emitir (varios medios); al crédito, cuota inicial. */
  payments?: { method: PaymentMethod; amount: number; reference?: string }[];
}

// ---- Cobranzas, caja y contabilidad

export interface Receipt {
  id: number;
  code: string;
  orderId: number;
  orderCode: string;
  customerName: string;
  receiptDate: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export interface ReceiptRequest {
  receiptDate: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface ReceivableOrder {
  orderId: number;
  orderCode: string;
  issueDate: string;
  paymentCondition: PaymentCondition;
  dueDate: string;
  status: OrderStatus;
  total: number;
  paid: number;
  balance: number;
  daysOverdue: number;
}

export interface ReceivableCustomer {
  customerId: number;
  customerName: string;
  documentNumber: string;
  phone?: string;
  total: number;
  current: number;
  overdue1to30: number;
  overdue31to60: number;
  overdueOver60: number;
  orders: ReceivableOrder[];
}

export interface Receivables {
  totalDue: number;
  totalOverdue: number;
  dueNext7Days: number;
  customers: ReceivableCustomer[];
}

export type CashMovementType = 'COBRO' | 'PAGO_PROVEEDOR' | 'GASTO' | 'INGRESO' | 'ANULACION';

export interface CashMovement {
  id: number;
  date: string;
  type: CashMovementType;
  direction: 'I' | 'E';
  method: PaymentMethod;
  amount: number;
  description: string;
  reference?: string;
  sourceRef?: string;
  accountCode?: string;
  createdBy?: string;
  active: boolean;
}

export interface CashSession {
  id: number;
  branchId: number;
  branchName: string;
  code: string;
  status: 'ABIERTA' | 'CERRADA';
  openedAt: string;
  openedBy: string;
  openingAmount: number;
  closedAt?: string;
  closedBy?: string;
  expectedCash?: number;
  countedCash?: number;
  difference?: number;
  countDetail?: string;
  notes?: string;
  cashIn: number;
  cashOut: number;
  currentCash: number;
  netByMethod: Partial<Record<PaymentMethod, number>>;
  totalsByType: Partial<Record<CashMovementType, number>>;
  movements: CashMovement[];
}

export type AccountType = 'ACTIVO' | 'PASIVO' | 'PATRIMONIO' | 'INGRESO' | 'GASTO' | 'COSTO' | 'ORDEN';
export const ACCOUNT_TYPES: AccountType[] = ['ACTIVO', 'PASIVO', 'PATRIMONIO', 'INGRESO', 'GASTO', 'COSTO', 'ORDEN'];

export interface Account {
  id: number;
  code: string;
  name: string;
  type: AccountType;
  nature: 'DEUDORA' | 'ACREEDORA';
  level: number;
  parentCode?: string;
  acceptsEntries: boolean;
  active: boolean;
  hasMovements: boolean;
}

export type AccountRequest = Pick<Account, 'code' | 'name' | 'type' | 'nature' | 'acceptsEntries' | 'active'>;

export type EntryOrigin =
  | 'VENTA' | 'COSTO_VENTA' | 'COBRO' | 'COMPRA' | 'PAGO' | 'INVENTARIO' | 'CAJA' | 'APERTURA' | 'MANUAL' | 'EXTORNO';
export const ENTRY_ORIGINS: EntryOrigin[] = [
  'VENTA', 'COSTO_VENTA', 'COBRO', 'COMPRA', 'PAGO', 'INVENTARIO', 'CAJA', 'APERTURA', 'MANUAL', 'EXTORNO'];

export interface EntryLine {
  lineNo: number;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  description?: string;
}

export interface JournalEntry {
  id: number;
  number: string;
  date: string;
  period: string;
  description: string;
  origin: EntryOrigin;
  sourceRef?: string;
  status: 'REGISTRADO' | 'EXTORNADO';
  totalDebit: number;
  totalCredit: number;
  reversalOf?: string;
  createdBy?: string;
  createdAt: string;
  lines: EntryLine[];
}

export interface ManualEntryRequest {
  date: string;
  description: string;
  lines: { accountCode: string; debit: number; credit: number; description?: string }[];
}

export interface LedgerLine {
  date: string;
  entryNumber: string;
  entryId: number;
  description: string;
  accountCode: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface Ledger {
  accountCode: string;
  accountName: string;
  nature: 'DEUDORA' | 'ACREEDORA';
  from: string;
  to: string;
  openingBalance: number;
  lines: LedgerLine[];
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
}

export interface TrialRow {
  code: string;
  name: string;
  debit: number;
  credit: number;
  debitBalance: number;
  creditBalance: number;
}

export interface TrialBalance {
  from: string;
  to: string;
  level: number;
  rows: TrialRow[];
  totalDebit: number;
  totalCredit: number;
  totalDebitBalance: number;
  totalCreditBalance: number;
  balanced: boolean;
}

export interface StatementRow {
  code: string;
  name: string;
  amount: number;
}

export interface IncomeStatement {
  from: string;
  to: string;
  sales: number;
  costOfSales: number;
  grossProfit: number;
  expenses: StatementRow[];
  totalExpenses: number;
  otherIncome: StatementRow[];
  totalOtherIncome: number;
  profitBeforeTax: number;
  grossMarginPercent: number;
}

export interface BalanceSheet {
  to: string;
  assets: StatementRow[];
  totalAssets: number;
  liabilities: StatementRow[];
  totalLiabilities: number;
  equity: StatementRow[];
  periodResult: number;
  totalEquity: number;
  totalLiabilitiesAndEquity: number;
  balanced: boolean;
}

export interface TaxBooks {
  from: string;
  to: string;
  sales: { date: string; code: string; customerDocument: string; customerName: string; base: number; igv: number; total: number; status: string; condition: string; documentType: string }[];
  salesBase: number;
  salesIgv: number;
  salesTotal: number;
  purchases: { date: string; code: string; documentType: string; documentNumber?: string; supplierDocument: string; supplierName: string; base: number; igv: number; total: number; status: string }[];
  purchasesBase: number;
  purchasesIgv: number;
  purchasesTotal: number;
  igvPayable: number;
}

// ---- Compras, proveedores y kardex

export type DocumentType = 'FACTURA' | 'BOLETA' | 'GUIA_REMISION' | 'NOTA_VENTA' | 'OTRO';
export const DOCUMENT_TYPES: DocumentType[] = ['FACTURA', 'BOLETA', 'GUIA_REMISION', 'NOTA_VENTA', 'OTRO'];
export type PaymentCondition = 'CONTADO' | 'CREDITO';
export type PurchaseStatus = 'PENDIENTE' | 'PARCIAL' | 'PAGADA' | 'ANULADA';
export const PURCHASE_STATUSES: PurchaseStatus[] = ['PENDIENTE', 'PARCIAL', 'PAGADA', 'ANULADA'];
export type PaymentMethod = 'EFECTIVO' | 'TRANSFERENCIA' | 'DEPOSITO' | 'YAPE_PLIN' | 'CHEQUE' | 'TARJETA';
/** Nombre amigable de cada medio de pago. */
export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  EFECTIVO: '💵 Efectivo',
  YAPE_PLIN: '📱 Yape / Plin',
  TRANSFERENCIA: '🏦 Transferencia',
  DEPOSITO: '🏧 Depósito',
  TARJETA: '💳 Tarjeta',
  CHEQUE: '🧾 Cheque',
};

export const PAYMENT_METHODS: PaymentMethod[] = ['TRANSFERENCIA', 'EFECTIVO', 'DEPOSITO', 'YAPE_PLIN', 'CHEQUE', 'TARJETA'];

export interface Supplier {
  id: number;
  documentNumber: string;
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  creditDays: number;
  active: boolean;
  balanceDue: number;
  purchases: number;
}

export type SupplierRequest = Omit<Supplier, 'id' | 'balanceDue' | 'purchases'>;

export interface PurchaseItem {
  baleId: number;
  baleCode: string;
  baleName: string;
  quantity: number;
  unitCost: number;
  subtotal: number;
  lotCode?: string;
  expiresAt?: string;
}

export type LotStatus = 'VENCIDO' | 'POR_VENCER' | 'VIGENTE' | 'AGOTADO';

export interface Lot {
  id: number;
  baleId: number;
  baleCode: string;
  baleName: string;
  code: string;
  /** Lote «SIN-LOTE»: el stock que había antes de activar el control por lotes. */
  noLot: boolean;
  supplierName?: string;
  purchaseId?: number;
  purchaseCode?: string;
  receivedDate: string;
  expiresAt?: string;
  daysToExpire?: number;
  status: LotStatus;
  initialQty: number;
  stock: number;
  branches: { branchId: number; branchName: string; stock: number }[];
}

export interface LotTrace {
  date: string;
  type: string;
  reference: string;
  who: string;
  quantity: number;
  branchName: string;
  returned: boolean;
}

export interface SupplierPayment {
  id: number;
  code: string;
  purchaseId: number;
  purchaseCode: string;
  supplierName: string;
  paymentDate: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export interface Purchase {
  id: number;
  code: string;
  supplierId: number;
  supplierName: string;
  supplierDocument: string;
  documentType: DocumentType;
  documentNumber?: string;
  issueDate: string;
  paymentCondition: PaymentCondition;
  dueDate?: string;
  /** Sin IGV. */
  subtotal: number;
  /** Solo facturas. */
  igv: number;
  total: number;
  paid: number;
  balance: number;
  status: PurchaseStatus;
  daysOverdue?: number;
  notes?: string;
  createdAt: string;
  items: PurchaseItem[];
  payments: SupplierPayment[];
  /** Calendario de cuotas (solo crédito). */
  installments: Installment[];
}

export type InstallmentStatus = 'PAGADA' | 'PARCIAL' | 'PENDIENTE' | 'VENCIDA';

export interface Installment {
  number: number;
  dueDate: string;
  amount: number;
  paid: number;
  balance: number;
  status: InstallmentStatus;
  daysOverdue?: number;
}

/** Cuota pendiente en el calendario de pagos a proveedores. */
export interface ScheduledInstallment {
  purchaseId: number;
  purchaseCode: string;
  supplierId: number;
  supplierName: string;
  supplierPhone?: string;
  document: string;
  number: number;
  of: number;
  dueDate: string;
  amount: number;
  balance: number;
  status: InstallmentStatus;
  daysOverdue?: number;
}

export interface PurchaseRequest {
  supplierId: number;
  documentType: DocumentType;
  documentNumber?: string;
  issueDate: string;
  paymentCondition: PaymentCondition;
  dueDate?: string | null;
  paymentMethod?: PaymentMethod | null;
  paymentReference?: string;
  notes?: string;
  items: { baleId: number; quantity: number; unitCost: number; lotCode?: string; expiresAt?: string | null }[];
  installments?: { dueDate: string; amount: number }[];
}

export interface PaymentRequest {
  paymentDate: string;
  amount: number;
  method: PaymentMethod;
  reference?: string;
  notes?: string;
}

export interface PayableSupplier {
  supplierId: number;
  supplierName: string;
  documentNumber: string;
  phone?: string;
  total: number;
  current: number;
  overdue1to30: number;
  overdue31to60: number;
  overdueOver60: number;
  purchases: Purchase[];
}

export interface Payables {
  totalDue: number;
  totalOverdue: number;
  dueNext7Days: number;
  suppliers: PayableSupplier[];
}

export type MovementType =
  | 'SALDO_INICIAL' | 'COMPRA' | 'VENTA' | 'DEVOLUCION_VENTA' | 'ANULACION_COMPRA' | 'AJUSTE_ENTRADA' | 'AJUSTE_SALIDA';

export interface KardexLine {
  id: number;
  date: string;
  type: MovementType;
  typeLabel: string;
  documentRef?: string;
  description?: string;
  inQty?: number;
  inUnitCost?: number;
  inTotal?: number;
  outQty?: number;
  outUnitCost?: number;
  outTotal?: number;
  balanceQty: number;
  balanceUnitCost: number;
  balanceTotal: number;
  createdBy?: string;
}

export interface Kardex {
  baleId: number;
  baleCode: string;
  baleName: string;
  method: string;
  opened: boolean;
  from?: string;
  to: string;
  previousQty: number;
  previousUnitCost: number;
  previousTotal: number;
  lines: KardexLine[];
  totalInQty: number;
  totalIn: number;
  totalOutQty: number;
  totalOut: number;
  finalQty: number;
  finalUnitCost: number;
  finalTotal: number;
}

export interface ValuationRow {
  baleId: number;
  code: string;
  name: string;
  categoryName: string;
  active: boolean;
  opened: boolean;
  physicalQty: number;
  reservedQty: number;
  availableQty: number;
  unitCost?: number;
  totalCost?: number;
  salePrice: number;
  potentialMargin?: number;
}

export interface Valuation {
  rows: ValuationRow[];
  totalCost: number;
  totalAtSalePrice: number;
  openedCount: number;
  pendingOpeningCount: number;
}

export interface Profit {
  from: string;
  to: string;
  orders: number;
  netSales: number;
  costOfSales: number;
  grossProfit: number;
  marginPercent: number;
  salesWithoutCost: number;
  byBale: { baleId: number; code: string; name: string; quantity: number; sales: number; cost: number; profit: number }[];
}

// ---- Plataforma (superadmin) y mi empresa

export type TaxRegime = 'NRUS' | 'RER' | 'MYPE' | 'GENERAL';
export const TAX_REGIMES: { value: TaxRegime; label: string; hint: string }[] = [
  { value: 'NRUS', label: 'Nuevo RUS', hint: 'Negocio pequeño: hasta S/ 8,000 al mes. Pagas una cuota fija de S/ 20 o S/ 50. Solo boletas.' },
  { value: 'RER', label: 'Régimen Especial (RER)', hint: 'Hasta S/ 525,000 al año. Pagas IGV y 1.5 % de renta cada mes.' },
  { value: 'MYPE', label: 'Régimen MYPE Tributario', hint: 'El más común. Pagas IGV y 1 % de renta (1.5 % si pasas 300 UIT al año).' },
  { value: 'GENERAL', label: 'Régimen General', hint: 'Empresas grandes. Pagas IGV y 1.5 % de renta a cuenta.' },
];
export type CompanyStatus = 'ACTIVA' | 'SUSPENDIDA';

export interface Plan {
  id: number;
  code: string;
  name: string;
  maxUsers: number;
  maxBranches: number;
  monthlyPrice: number;
  active: boolean;
  companies: number;
}
export type PlanRequest = Omit<Plan, 'id' | 'companies'>;

export interface Company {
  id: number;
  slug: string;
  tradeName: string;
  legalName: string;
  ruc?: string;
  taxRegime: TaxRegime;
  email?: string;
  phone?: string;
  planId: number;
  planName: string;
  monthlyPrice: number;
  status: CompanyStatus;
  expiresAt: string;
  daysLeft: number;
  operational: boolean;
  users: number;
  maxUsers: number;
  branches: number;
  maxBranches: number;
  adminEmail?: string;
  createdAt: string;
}

export interface CompanyCreateRequest {
  tradeName: string;
  legalName?: string;
  ruc?: string;
  slug: string;
  taxRegime: TaxRegime;
  email?: string;
  phone?: string;
  planId: number;
  months: number;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}

export interface CompanyUpdateRequest {
  tradeName: string;
  legalName: string;
  ruc?: string;
  taxRegime: TaxRegime;
  email?: string;
  phone?: string;
  planId: number;
  status: CompanyStatus;
  expiresAt: string;
}

export interface PlatformSummary {
  companies: number;
  operational: number;
  expiringSoon: number;
  expiredOrSuspended: number;
  monthlyRevenue: number;
}

export interface CompanySettings {
  tradeName: string;
  legalName: string;
  ruc?: string | null;
  taxRegime: TaxRegime;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  address?: string | null;
  slogan?: string | null;
  hours?: string | null;
  shipping?: string | null;
  paymentMethods: string[];
  reservationHours: number;
}

export interface CompanyProfile extends CompanySettings {
  id: number;
  slug: string;
  taxRegimeLabel: string;
  planName: string;
  maxUsers: number;
  maxBranches: number;
  expiresAt: string;
  daysLeft: number;
}

export interface Branch {
  id: number;
  name: string;
  address?: string;
  phone?: string;
  isMain: boolean;
  active: boolean;
}
export type BranchRequest = Omit<Branch, 'id'>;

/** Fardos de un modelo en una sucursal. */
export interface BranchStockRow {
  baleId: number;
  branchId: number;
  branchName: string;
  stock: number;
}

export interface StockTransfer {
  id: number;
  code: string;
  fromBranchId: number;
  fromBranchName: string;
  toBranchId: number;
  toBranchName: string;
  transferDate: string;
  notes?: string;
  createdBy?: string;
  createdAt: string;
  totalUnits: number;
  items: { baleId: number; baleCode: string; baleName: string; quantity: number }[];
}

export interface StockTransferRequest {
  fromBranchId: number;
  toBranchId: number;
  notes?: string;
  items: { baleId: number; quantity: number }[];
}
