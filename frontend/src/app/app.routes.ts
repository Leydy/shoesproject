import { Routes } from '@angular/router';
import { accessGuard, authGuard } from './core/auth/auth.guard';

/** Tienda que ven los clientes al entrar a la dirección principal. */
export const DEFAULT_STORE = 'shoesproject';

export const routes: Routes = [
  // Vista del cliente: la dirección principal abre la tienda por defecto (ShoesProject)
  { path: '', pathMatch: 'full', redirectTo: `t/${DEFAULT_STORE}` },
  // Tienda pública de cada empresa: /t/{slug}
  {
    path: 't/:slug',
    loadComponent: () => import('./domains/store/store-layout').then((m) => m.StoreLayout),
    children: [
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./domains/store/catalog-page').then((m) => m.CatalogPage),
      },
      {
        path: 'fardo/:id',
        loadComponent: () => import('./domains/store/bale-detail-page').then((m) => m.BaleDetailPage),
      },
      {
        path: 'carrito',
        loadComponent: () => import('./domains/store/cart-page').then((m) => m.CartPage),
      },
      {
        path: 'seguimiento',
        loadComponent: () => import('./domains/store/tracking-page').then((m) => m.TrackingPage),
      },
      {
        path: 'contacto',
        loadComponent: () => import('./domains/store/contact-page').then((m) => m.ContactPage),
      },
    ],
  },
  {
    path: 'login',
    loadComponent: () => import('./domains/auth/login-page').then((m) => m.LoginPage),
  },
  // Panel interno: cada ruta exige que su opción esté asignada a algún rol del usuario
  {
    path: 'admin',
    canActivate: [authGuard],
    canActivateChild: [accessGuard],
    loadComponent: () => import('./domains/admin/admin-layout').then((m) => m.AdminLayout),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./domains/admin/dashboard/dashboard-page').then((m) => m.DashboardPage),
      },
      {
        path: 'orders',
        loadComponent: () => import('./domains/admin/orders/orders-page').then((m) => m.OrdersPage),
      },
      {
        path: 'orders/new',
        loadComponent: () => import('./domains/admin/orders/new-sale-page').then((m) => m.NewSalePage),
      },
      {
        path: 'orders/:id/print',
        loadComponent: () => import('./domains/admin/orders/sale-print-page').then((m) => m.SalePrintPage),
      },
      {
        path: 'document-series',
        loadComponent: () =>
          import('./domains/admin/orders/document-series-page').then((m) => m.DocumentSeriesPage),
      },
      {
        path: 'customers',
        loadComponent: () =>
          import('./domains/admin/customers/customers-page').then((m) => m.CustomersPage),
      },
      {
        path: 'reservations',
        loadComponent: () =>
          import('./domains/admin/reservations/reservations-page').then((m) => m.ReservationsPage),
      },
      {
        path: 'inquiries',
        loadComponent: () =>
          import('./domains/admin/inquiries/inquiries-page').then((m) => m.InquiriesPage),
      },
      {
        path: 'bales',
        loadComponent: () => import('./domains/admin/bales/bales-page').then((m) => m.BalesPage),
      },
      {
        path: 'categories',
        loadComponent: () =>
          import('./domains/admin/categories/categories-page').then((m) => m.CategoriesPage),
      },
      // Compras e inventario
      {
        path: 'suppliers',
        loadComponent: () => import('./domains/admin/purchasing/suppliers-page').then((m) => m.SuppliersPage),
      },
      {
        path: 'purchases',
        loadComponent: () => import('./domains/admin/purchasing/purchases-page').then((m) => m.PurchasesPage),
      },
      {
        path: 'payables',
        loadComponent: () => import('./domains/admin/purchasing/payables-page').then((m) => m.PayablesPage),
      },
      {
        path: 'kardex',
        loadComponent: () => import('./domains/admin/inventory/kardex-page').then((m) => m.KardexPage),
      },
      {
        path: 'inventory',
        loadComponent: () => import('./domains/admin/inventory/inventory-page').then((m) => m.InventoryPage),
      },
      // Cobranzas y contabilidad
      {
        path: 'receivables',
        loadComponent: () => import('./domains/admin/receivables/receivables-page').then((m) => m.ReceivablesPage),
      },
      {
        path: 'cash',
        loadComponent: () => import('./domains/admin/accounting/cash-page').then((m) => m.CashPage),
      },
      {
        path: 'cash-report',
        loadComponent: () => import('./domains/admin/accounting/cash-report-page').then((m) => m.CashReportPage),
      },
      {
        path: 'price-lists',
        loadComponent: () => import('./domains/admin/pricing/price-lists-page').then((m) => m.PriceListsPage),
      },
      {
        path: 'lots',
        loadComponent: () => import('./domains/admin/inventory/lots-page').then((m) => m.LotsPage),
      },
      {
        path: 'stock-adjustments',
        loadComponent: () => import('./domains/admin/inventory/adjustments-page').then((m) => m.AdjustmentsPage),
      },
      {
        path: 'transfers',
        loadComponent: () => import('./domains/admin/inventory/transfers-page').then((m) => m.TransfersPage),
      },
      {
        path: 'sunat',
        loadComponent: () => import('./domains/admin/accounting/sunat-page').then((m) => m.SunatPage),
      },
      // Plataforma (superadmin) y mi empresa
      {
        path: 'platform/companies',
        loadComponent: () => import('./domains/admin/platform/companies-page').then((m) => m.CompaniesPage),
      },
      {
        path: 'platform/plans',
        loadComponent: () => import('./domains/admin/platform/plans-page').then((m) => m.PlansPage),
      },
      {
        path: 'company',
        loadComponent: () => import('./domains/admin/company/company-page').then((m) => m.CompanyPage),
      },
      // Administración (usuarios, roles y accesos, menú)
      {
        path: 'users',
        loadComponent: () => import('./domains/admin/access/users-page').then((m) => m.UsersPage),
      },
      {
        path: 'roles',
        loadComponent: () => import('./domains/admin/access/roles-page').then((m) => m.RolesPage),
      },
      {
        path: 'menu-groups',
        loadComponent: () =>
          import('./domains/admin/access/menu-groups-page').then((m) => m.MenuGroupsPage),
      },
      {
        path: 'menu-options',
        loadComponent: () =>
          import('./domains/admin/access/menu-options-page').then((m) => m.MenuOptionsPage),
      },
      {
        path: 'payment-methods',
        loadComponent: () => import('./domains/admin/config/payment-methods-page').then((m) => m.PaymentMethodsPage),
      },
      {
        path: 'tax-affectations',
        loadComponent: () => import('./domains/admin/config/tax-affectations-page').then((m) => m.TaxAffectationsPage),
      },
      {
        path: 'account',
        loadComponent: () => import('./domains/admin/access/account-page').then((m) => m.AccountPage),
      },
    ],
  },
  { path: '**', redirectTo: `t/${DEFAULT_STORE}` },
];
