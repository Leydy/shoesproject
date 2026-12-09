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
  /** Rol del sistema (ADMIN, VENDEDOR…): compartido, la empresa no lo modifica. */
  system: boolean;
  /** Permisos de API que otorga: ADMIN, VENDEDOR o SUPERADMIN. */
  accessLevel: string;
}

export type RoleRequest = Pick<AppRole, 'code' | 'name' | 'description' | 'active'>;

/** Opciones del menú que se pueden dar a un rol; basicIds = las que alcanzan con nivel VENDEDOR. */
export interface AssignableModules {
  groups: MenuGroup[];
  options: MenuOption[];
  basicIds: number[];
}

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
  /** Tipo de afectación IGV (SUNAT Catálogo N.° 07): 10 gravado, 20 exonerado, 30 inafecto… */
  taxAffectationCode?: string;
  /** Código de barras (EAN-13, UPC o interno) para comprar y vender escaneando. */
  barcode?: string | null;
  /** Ficha de la tienda: marcas, tallas, género, colores y puntos de «Acerca de este fardo» (uno por línea). */
  brands?: string | null;
  sizeRange?: string | null;
  gender?: BaleGender | null;
  colors?: string | null;
  highlights?: string | null;
  /** Solo en la vitrina: el precio más caro del detalle de las listas de precios vigentes (o el base). */
  storePrice?: number | null;
  /** Solo en la vitrina: el más barato de esas listas. */
  minPrice?: number | null;
}

export type BaleGender = 'HOMBRE' | 'MUJER' | 'NINOS' | 'UNISEX' | 'MIXTO';
export const BALE_GENDERS: { value: BaleGender; label: string }[] = [
  { value: 'HOMBRE', label: 'Hombre' },
  { value: 'MUJER', label: 'Mujer' },
  { value: 'NINOS', label: 'Niños' },
  { value: 'UNISEX', label: 'Unisex' },
  { value: 'MIXTO', label: 'Mixto' },
];

/** Imagen de la galería de un fardo: URL externa o archivo subido. La primera (position 0) es la principal. */
export interface BaleImage {
  id: number;
  /** Ruta para mostrarla (la URL externa o /api/v1/bales/images/{id}/file). */
  url: string;
  source: 'URL' | 'FILE';
  fileName?: string | null;
  contentType?: string | null;
  position: number;
}

/** Filtros de la lista de fardos del panel (stock = el de la sucursal actual). */
export interface BaleFilter {
  q?: string;
  categoryId?: number | '';
  grade?: BaleGrade | '';
  active?: '' | 'true' | 'false';
  stock?: '' | 'IN' | 'OUT' | 'LOW';
  tax?: string;
  lots?: '' | 'true' | 'false';
}

export type BaleSort = 'name' | 'code' | 'price' | 'stock' | 'category' | 'createdAt';

export interface BaleStats {
  total: number;
  active: number;
  inactive: number;
  outOfStock: number;
  lowStock: number;
  withLots: number;
  units: number;
  valueAtPrice: number;
}

/** Lo encontrado al escanear: el fardo y, si se escaneó un lote, ese lote. */
export interface ScanResult {
  bale: Bale;
  lotId: number | null;
  lotCode: string | null;
  matchedBy: 'BARCODE' | 'CODE' | 'LOT';
}

/** Lote que se puede vender en la tienda (el primero es el que debe salir antes). */
export interface SaleLot {
  lotId: number;
  code: string;
  receivedDate: string;
  expiresAt: string | null;
  daysToExpire: number | null;
  stock: number;
  supplierName: string | null;
  purchaseCode: string | null;
  price: number;
  priceSource: 'LOTE' | 'PRODUCTO' | 'BASE';
  first: boolean;
}

export type BaleRequest = Omit<Bale, 'id' | 'categoryName' | 'storePrice' | 'minPrice'>;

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

/** Fila de la lista de clientes con sus ventas y lo que debe. */
export interface CustomerRow extends Customer {
  orders: number;
  totalSold: number;
  balanceDue: number;
  lastPurchase?: string;
}

export interface CustomerFilter {
  q?: string;
  type?: '' | 'RUC' | 'DNI';
  active?: '' | 'true' | 'false';
  balance?: '' | 'WITH' | 'WITHOUT';
  orders?: '' | 'WITH' | 'WITHOUT';
}

export type CustomerSort = 'fullName' | 'documentNumber' | 'createdAt';

export interface CustomerStats {
  total: number;
  active: number;
  inactive: number;
  withBalance: number;
  balanceDue: number;
  buyers: number;
}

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
  /** Afectación del IGV de la línea (Catálogo 07) e IGV incluido. */
  taxAffectationCode?: string;
  igv?: number;
  /** De qué lotes salió (en el detalle de la venta). */
  lots?: { lotId: number; code: string; expiresAt: string | null; quantity: number; returned: boolean }[];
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

/** Filtros de «Mis ventas» (GET /orders/page y /orders/stats). */
export interface OrderFilter {
  q?: string;
  status?: '' | OrderStatus;
  documentType?: '' | SaleDocumentType;
  condition?: '' | PaymentCondition;
  channel?: '' | 'TIENDA' | 'WEB';
  customerId?: number | null;
  from?: string;
  to?: string;
  balance?: '' | 'WITH' | 'WITHOUT';
}

export type OrderSort = 'issueDate' | 'total' | 'customer' | 'balance' | 'documentCode';

export interface OrderStats {
  count: number;
  sold: number;
  collected: number;
  receivable: number;
  withBalance: number;
  voided: number;
  voidedTotal: number;
  pending: number;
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
  /** Operación exonerada e inafecta (incluidas en taxable). */
  exempt?: number;
  unaffected?: number;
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
  installments?: OrderInstallment[];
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
  /** Productos de la reserva (las del chatbot pueden tener varios). */
  items: ReservationLine[];
}

export interface ReservationLine {
  baleId: number;
  baleCode: string;
  baleName: string;
  imageUrl?: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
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

// ---- Chatbot de ventas guiado (POST /store/chat/session)
export type ChatTurnType = 'TEXT' | 'PRODUCTS' | 'CART' | 'SUMMARY' | 'CONFIRMATION';
export interface ChatOption {
  label: string;
  value: string;
}
export interface ChatCartLine {
  baleId: number;
  code: string;
  name: string;
  imageUrl?: string | null;
  quantity: number;
  stock: number;
  unitPrice: number;
  total: number;
}
export interface ChatCart {
  items: ChatCartLine[];
  units: number;
  total: number;
}
export interface ChatTurn {
  sessionId: string;
  state: string;
  type: ChatTurnType;
  text: string;
  options: ChatOption[];
  products: Bale[];
  cart: ChatCart;
  customer?: { fullName: string; documentNumber?: string | null; phone?: string | null } | null;
  reservation?: Reservation | null;
  input: 'TEXT' | 'NUMBER' | 'TEL';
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
  items: { baleId: number; quantity: number; unitPrice?: number; taxAffectationCode?: string; lots?: { lotId: number; quantity: number }[] }[];
  paymentCondition?: PaymentCondition;
  dueDate?: string | null;
  documentType?: SaleDocumentType;
  seriesId?: number | null;
  /** Cobros al emitir (varios medios); al crédito, pago inicial. {@code paymentMethodId}: forma de pago configurada. */
  payments?: { method?: PaymentMethod; paymentMethodId?: number; amount: number; reference?: string }[];
  /** Al crédito: calendario de cuotas del saldo. */
  installments?: { dueDate: string; amount: number }[];
}

export interface OrderInstallment {
  number: number;
  dueDate: string;
  amount: number;
  paid: number;
  balance: number;
  status: 'PAGADA' | 'PARCIAL' | 'PENDIENTE' | 'VENCIDA';
  daysOverdue: number;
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
  documentCode?: string;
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
  pendingInstallments: number;
  nextDueDate?: string;
  maxDaysLate: number;
  overdue: number;
}

/** Cuota por cobrar del calendario de cobros. */
export interface ScheduledReceivable {
  orderId: number;
  orderCode: string;
  document: string;
  customerId: number;
  customerName: string;
  customerPhone?: string;
  /** 0 = pago inicial. */
  number: number;
  of: number;
  dueDate: string;
  amount: number;
  balance: number;
  status: 'PAGADA' | 'VENCIDA' | 'PARCIAL' | 'PENDIENTE';
  daysOverdue?: number;
}

export interface CustomerCollectRequest {
  receiptDate: string;
  payments: { paymentMethodId: number; amount: number; reference?: string }[];
  notes?: string;
}

export interface CustomerCollectResult {
  customerId: number;
  customerName: string;
  collected: number;
  balance: number;
  receipts: Receipt[];
}

export interface CustomerLedgerPart {
  receiptCode: string;
  receiptDate: string;
  method: string;
  reference?: string;
  amount: number;
}

export interface CustomerLedgerDebt {
  orderId: number;
  orderCode: string;
  customerId: number;
  customerName: string;
  document: string;
  issueDate: string;
  dueDate: string;
  number: number;
  of: number;
  advance: boolean;
  amount: number;
  paid: number;
  balance: number;
  paidOn?: string;
  daysLate: number;
  status: 'PAGADA' | 'VENCIDA' | 'PARCIAL' | 'PENDIENTE';
  payments: CustomerLedgerPart[];
}

export interface CustomerLedgerReceipt {
  id: number;
  code: string;
  receiptDate: string;
  orderId: number;
  orderCode: string;
  customerId: number;
  customerName: string;
  method: string;
  reference?: string;
  amount: number;
  appliedTo: string;
  daysLate: number;
  active: boolean;
}

export interface CustomerLedger {
  from?: string;
  to?: string;
  openingBalance: number;
  debts: CustomerLedgerDebt[];
  receipts: CustomerLedgerReceipt[];
  totalDebts: number;
  totalReceipts: number;
  closingBalance: number;
  systemBalance: number;
  balanced: boolean;
  overdue: number;
  maxDaysLate: number;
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

/** Reporte de cajas: un día del mes. */
export interface CashDaySummary {
  date: string;
  sessions: number;
  open: number;
  income: number;
  outcome: number;
  difference: number;
}

/** Reporte de cajas de un día (GET /cash/report). */
export interface CashDayReport {
  date: string;
  branchId: number | null;
  sessions: number;
  closed: number;
  open: number;
  openingAmount: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  countedCash: number;
  difference: number;
  income: number;
  outcome: number;
  netByMethod: Partial<Record<PaymentMethod, number>>;
  totalsByType: Partial<Record<CashMovementType, number>>;
  sessionList: CashSession[];
  month: CashDaySummary[];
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

/** Filtros de la lista paginada de proveedores. */
export interface SupplierFilter {
  q?: string;
  type?: '' | 'RUC' | 'DNI';
  active?: '' | 'true' | 'false';
  condition?: '' | 'CONTADO' | 'CREDITO';
  minCreditDays?: number | null;
  maxCreditDays?: number | null;
  balance?: '' | 'WITH' | 'WITHOUT';
  purchases?: '' | 'WITH' | 'WITHOUT';
}

export type SupplierSort = 'name' | 'documentNumber' | 'creditDays' | 'createdAt';

export interface SupplierStats {
  total: number;
  active: number;
  inactive: number;
  withBalance: number;
  balanceDue: number;
}

/** Resultado de verificar un RUC/DNI en el backend. */
export interface DocumentCheck {
  documentNumber: string;
  type: 'RUC' | 'DNI' | null;
  valid: boolean;
  message: string;
  exists: boolean;
  supplierId?: number;
  supplierName?: string;
}

export interface PurchaseItem {
  baleId: number;
  baleCode: string;
  baleName: string;
  quantity: number;
  unitCost: number;
  subtotal: number;
  lotCode?: string;
  expiresAt?: string;
  /** Lotes en que entró la línea. */
  lots?: PurchaseLot[];
  taxAffectationCode?: string;
  igv?: number;
}

/** Totales del comprobante según SUNAT. */
export interface TaxSummary {
  taxed: number;
  exempt: number;
  unaffected: number;
  export: number;
  igv: number;
}

export type IgvType = 'GRAVADO' | 'EXONERADO' | 'INAFECTO' | 'EXPORTACION';

/** Tipo de afectación del IGV (SUNAT Catálogo N.° 07). */
export interface TaxAffectation {
  code: string;
  description: string;
  igvType: IgvType;
  tributeCode: string;
  tributeName: string;
  rate: number;
  onerous: boolean;
  sortOrder: number;
  active: boolean;
  /** Fardos de la empresa que la usan. */
  products: number;
}

export type TaxAffectationRequest = Omit<TaxAffectation, 'products'>;

/** Forma de pago configurada por la empresa (mantenimiento). kind = tipo base para caja y contabilidad. */
export interface PaymentMethodConfig {
  id: number;
  name: string;
  kind: PaymentMethod;
  requiresReference: boolean;
  sortOrder: number;
  active: boolean;
  /** Pagos registrados con esta forma. */
  uses: number;
}

export type PaymentMethodRequest = Omit<PaymentMethodConfig, 'id' | 'uses'>;

export interface ReferenceCheck {
  reference: string;
  exists: boolean;
  usedIn?: string;
  message?: string;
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
  paymentMethodId?: number;
  paymentMethodName?: string;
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
  /** Solo en el detalle. */
  taxSummary?: TaxSummary;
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
  items: {
    baleId: number; quantity: number; unitCost: number; lotCode?: string; expiresAt?: string | null; taxAffectationCode?: string;
    lots?: { code?: string; quantity: number; expiresAt?: string | null }[];
  }[];
  installments?: { dueDate: string; amount: number }[];
  /** Contado: pagos que suman el total. Crédito: adelanto opcional. */
  payments?: { paymentMethodId: number; amount: number; reference?: string }[];
}

export interface PaymentRequest {
  paymentDate: string;
  amount: number;
  /** Mejor enviar paymentMethodId (forma de pago configurada). */
  method?: PaymentMethod;
  paymentMethodId?: number;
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
  pendingInstallments: number;
  nextDueDate?: string;
  maxDaysLate: number;
  overdue: number;
}

export interface SupplierPayLine {
  paymentMethodId: number;
  amount: number;
  reference?: string;
}

export interface SupplierPayRequest {
  paymentDate: string;
  payments: SupplierPayLine[];
  notes?: string;
}

export interface SupplierPayResult {
  supplierId: number;
  supplierName: string;
  paid: number;
  balance: number;
  payments: SupplierPayment[];
}

export interface LedgerDebt {
  purchaseId: number;
  purchaseCode: string;
  supplierId: number;
  supplierName: string;
  document: string;
  issueDate: string;
  dueDate: string;
  number: number;
  of: number;
  advance: boolean;
  amount: number;
  paid: number;
  balance: number;
  paidOn?: string;
  daysLate: number;
  status: 'PAGADA' | 'VENCIDA' | 'PARCIAL' | 'PENDIENTE';
  /** Con qué se pagó: parte de cada pago aplicada a esta cuota. */
  payments: LedgerDebtPayment[];
}

export interface LedgerDebtPayment {
  paymentCode: string;
  paymentDate: string;
  method: string;
  reference?: string;
  amount: number;
}

export interface LedgerPayment {
  id: number;
  code: string;
  paymentDate: string;
  purchaseId: number;
  purchaseCode: string;
  supplierId: number;
  supplierName: string;
  method: string;
  reference?: string;
  amount: number;
  appliedTo: string;
  daysLate: number;
  active: boolean;
}

/** Estado de cuenta en dos columnas: deudas y pagos, que deben cuadrar con el saldo por pagar. */
export interface PayablesLedger {
  from?: string;
  to?: string;
  openingBalance: number;
  debts: LedgerDebt[];
  payments: LedgerPayment[];
  totalDebts: number;
  totalPayments: number;
  closingBalance: number;
  systemBalance: number;
  balanced: boolean;
  overdue: number;
  maxDaysLate: number;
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
  /** Lotes del movimiento: "L-000001 ×2 · L-000002 ×1". */
  lots?: string | null;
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

// ---- Utilidad e inventario por producto y por lote
export interface ProductProfitRow {
  baleId: number; code: string; name: string; categoryName: string | null; lotControl: boolean;
  quantity: number; sales: number; cost: number; profit: number; marginPercent: number; salesWithoutCost: number; orders: number;
}
export interface LotProfitRow {
  lotId: number; lotCode: string; baleId: number; baleCode: string; baleName: string; supplierName: string | null;
  purchaseCode: string | null; expiresAt: string | null; quantity: number; unitCost: number | null; sales: number;
  cost: number | null; profit: number | null; marginPercent: number | null; costFromKardex: boolean;
}
export interface ProfitReport {
  from: string; to: string; orders: number; sales: number; cost: number; profit: number; marginPercent: number;
  salesWithoutCost: number; byProduct: ProductProfitRow[]; byLot: LotProfitRow[];
}
export interface LotStockRow {
  lotId: number; lotCode: string; baleId: number; baleCode: string; baleName: string; supplierName: string | null;
  purchaseCode: string | null; receivedDate: string; expiresAt: string | null; daysToExpire: number | null;
  status: 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'AGOTADO'; initialQty: number; sold: number; stock: number;
  unitCost: number | null; value: number | null; costFromKardex: boolean;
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

/** Filtros de la lista de empresas (superadmin). */
export interface CompanyFilter {
  q?: string;
  planId?: number | '';
  health?: '' | 'OPERATIVA' | 'AL_DIA' | 'POR_VENCER' | 'NO_OPERATIVA' | 'VENCIDA' | 'SUSPENDIDA';
}

export type CompanySort = 'tradeName' | 'expiresAt' | 'monthlyPrice' | 'createdAt';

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

/** Pase a producción: MOVEMENTS = solo movimientos; ALL = también productos, clientes, proveedores y listas. */
export type ResetScope = 'MOVEMENTS' | 'ALL';
export interface ResetResult {
  scope: ResetScope;
  totalRows: number;
  deleted: Record<string, number>;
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

/** Lote de una línea de compra. */
export interface PurchaseLot {
  id: number;
  code: string;
  quantity: number;
  expiresAt?: string | null;
}

/** Filtros de la lista paginada de compras ('' o null = sin filtro). */
export interface PurchaseFilter {
  q: string;
  supplierId: number | null;
  status: '' | PurchaseStatus;
  condition: '' | PaymentCondition;
  documentType: '' | DocumentType;
  from: string;
  to: string;
  /** OVERDUE vencidas · SOON vencen en 7 días · LATER vencen después. */
  due: '' | 'OVERDUE' | 'SOON' | 'LATER';
  minTotal: number | null;
  maxTotal: number | null;
  balance: '' | 'WITH' | 'WITHOUT';
  baleId: number | null;
  paymentMethodId: number | null;
  lot: string;
}

export type PurchaseSort = 'issueDate' | 'code' | 'supplier' | 'total' | 'balance' | 'dueDate';

export interface PurchasePage extends Page<Purchase> {
  /** Suma de lo filtrado (sin anuladas). */
  sumTotal: number;
  sumBalance: number;
}

export interface PurchaseStats {
  monthCount: number;
  monthTotal: number;
  openCount: number;
  openBalance: number;
  overdueCount: number;
  overdueBalance: number;
  soonCount: number;
  soonBalance: number;
}

/** Datos de un RUC o DNI traídos de SUNAT. */
export interface PersonData {
  documentNumber: string;
  type: 'RUC' | 'DNI';
  name: string;
  address?: string;
  status?: string;
  condition?: string;
  source: string;
  commercialName?: string;
  taxpayerType?: string;
}

/** Búsqueda por RUC/DNI: LOCAL (ya registrado), SUNAT (traído y registrado) o NONE (usar el formulario). */
export interface LookupResult<T> {
  documentNumber: string;
  found: boolean;
  created: boolean;
  source: 'LOCAL' | 'SUNAT' | 'NONE';
  /** Falso si no se pudo consultar SUNAT (sin internet, captcha). */
  online: boolean;
  entity?: T;
  data?: PersonData;
  message?: string;
  warning?: string;
}

// ---- Listas de precios (vigencia por fechas, precio por producto y por lote)
export type PriceListStatus = 'VIGENTE' | 'PROGRAMADA' | 'VENCIDA' | 'INACTIVA';

export interface PriceList {
  id: number;
  code: string;
  name: string;
  startDate: string;
  endDate: string | null;
  notes: string | null;
  active: boolean;
  status: PriceListStatus;
  products: number;
  lots: number;
  overlapsWith: string[];
}

export interface PriceListRequest {
  name: string;
  startDate: string;
  endDate?: string | null;
  notes?: string | null;
  active?: boolean;
  copyFromId?: number | null;
}

export interface PriceGridLot {
  lotId: number;
  code: string;
  purchaseId: number | null;
  purchaseCode: string | null;
  supplierName: string | null;
  receivedDate: string;
  expiresAt: string | null;
  unitCost: number | null;
  unitCostWithIgv: number | null;
  initialQty: number;
  stock: number;
  price: number | null;
}

export interface PriceGridRow {
  baleId: number;
  baleCode: string;
  baleName: string;
  categoryName: string | null;
  grade: string | null;
  taxAffectationCode: string;
  lotControl: boolean;
  basePrice: number;
  stock: number;
  lastCost: number | null;
  lastCostWithIgv: number | null;
  lastPurchaseDate: string | null;
  lastPurchaseCode: string | null;
  lastSupplier: string | null;
  avgCost: number | null;
  purchasedQty: number;
  price: number | null;
  lots: PriceGridLot[];
}

export interface PriceGrid {
  list: PriceList;
  rows: PriceGridRow[];
}

/** Precio que rige hoy para un producto (y lote): lista de precios vigente o precio base. */
/** Un precio asignado al producto: de una lista vigente (producto o lote) o el base. */
export interface PriceOption {
  price: number;
  source: 'LOTE' | 'PRODUCTO' | 'BASE';
  priceListId: number | null;
  priceListCode: string | null;
  priceListName: string | null;
  lotId: number | null;
  lotCode: string | null;
}

export interface EffectivePrice {
  baleId: number;
  lotId: number | null;
  date: string;
  price: number;
  source: 'LOTE' | 'PRODUCTO' | 'BASE';
  priceListId: number | null;
  priceListCode: string | null;
  priceListName: string | null;
}

export interface CellPrice {
  baleId: number;
  lotId: number | null;
  price: number | null;
}

export interface SavePricesResult {
  saved: number;
  removed: number;
  grid: PriceGrid;
}

// ---------------------------------------------------------------- ajustes de inventario
export type AdjustmentDirection = 'E' | 'S';

export interface AdjustmentReason {
  code: string;
  direction: AdjustmentDirection;
  label: string;
}

export interface AdjustmentItem {
  baleId: number;
  baleCode: string;
  baleName: string;
  quantity: number;
  unitCost: number;
  total: number;
  lots: string | null;
}

export interface InventoryAdjustment {
  id: number;
  code: string;
  direction: AdjustmentDirection;
  reason: string;
  reasonLabel: string;
  adjustmentDate: string;
  notes: string | null;
  branchId: number;
  branchName: string;
  totalUnits: number;
  totalCost: number;
  createdBy: string | null;
  createdAt: string;
  items: AdjustmentItem[];
}

export interface AdjustmentStats {
  count: number;
  ins: number;
  outs: number;
  unitsIn: number;
  unitsOut: number;
  costIn: number;
  costOut: number;
}

export interface AdjustmentFilter {
  q?: string;
  direction?: AdjustmentDirection | '';
  reason?: string;
  from?: string;
  to?: string;
}

export interface InventoryAdjustmentRequest {
  direction: AdjustmentDirection;
  reason: string;
  notes?: string;
  items: {
    baleId: number;
    quantity: number;
    unitCost?: number | null;
    lots?: { code: string; quantity: number; expiresAt: string | null }[];
    picks?: { lotId: number; quantity: number }[];
  }[];
}
