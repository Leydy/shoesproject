-- Menú pensado por tareas y con palabras simples. La contabilidad completa sigue funcionando por detrás
-- (asientos automáticos), pero en el menú solo queda lo que se usa para declarar a SUNAT.

UPDATE parent_modules SET title = 'Vender', subtitle = 'Ventas, clientes y cobros', icon = '🛒', sort_order = 1 WHERE title = 'Ventas';
UPDATE parent_modules SET title = 'Productos', subtitle = 'Fardos, stock e inventario', icon = '📦', sort_order = 2 WHERE title = 'Catálogo';
UPDATE parent_modules SET title = 'Compras', subtitle = 'Proveedores y pagos', icon = '🚚', sort_order = 3 WHERE title = 'Compras e inventario';
UPDATE parent_modules SET title = 'Caja y SUNAT', subtitle = 'Caja del día e impuestos', icon = '💰', sort_order = 4 WHERE title = 'Contabilidad';
UPDATE parent_modules SET title = 'Configuración', subtitle = 'Tu empresa y tus usuarios', icon = '⚙️', sort_order = 5 WHERE title = 'Administración';

-- Vender
UPDATE modules SET title = 'Inicio', icon = '🏠', sort_order = 1 WHERE link = '/admin/dashboard';
UPDATE modules SET title = 'Mis ventas', icon = '🧾', sort_order = 3 WHERE link = '/admin/orders';
UPDATE modules SET title = 'Clientes', icon = '👥', sort_order = 4 WHERE link = '/admin/customers';
UPDATE modules SET title = 'Por cobrar', icon = '💳', sort_order = 5 WHERE link = '/admin/receivables';
UPDATE modules SET title = 'Reservas', icon = '📌', sort_order = 6 WHERE link = '/admin/reservations';
UPDATE modules SET title = 'Consultas', icon = '💬', sort_order = 7 WHERE link = '/admin/inquiries';

INSERT INTO modules (parent_module_id, title, icon, link, sort_order, active, created_at)
SELECT p.id, 'Nueva venta', '➕', '/admin/orders/new', 2, TRUE, CURRENT_TIMESTAMP FROM parent_modules p WHERE p.title = 'Vender';
INSERT INTO role_modules (role_id, module_id)
SELECT r.id, m.id FROM roles r JOIN modules m ON m.link = '/admin/orders/new' WHERE r.code IN ('ADMIN', 'VENDEDOR');

-- Productos (el kardex y el inventario pasan aquí)
UPDATE modules SET title = 'Fardos', icon = '👟', sort_order = 1 WHERE link = '/admin/bales';
UPDATE modules SET title = 'Categorías', icon = '🏷️', sort_order = 2 WHERE link = '/admin/categories';
UPDATE modules SET title = 'Entradas y salidas', icon = '📋', sort_order = 3,
       parent_module_id = (SELECT id FROM parent_modules WHERE title = 'Productos') WHERE link = '/admin/kardex';
UPDATE modules SET title = 'Inventario y ganancias', icon = '📈', sort_order = 4,
       parent_module_id = (SELECT id FROM parent_modules WHERE title = 'Productos') WHERE link = '/admin/inventory';

-- Compras
UPDATE modules SET title = 'Proveedores', icon = '🏭', sort_order = 1 WHERE link = '/admin/suppliers';
UPDATE modules SET title = 'Registrar compras', icon = '🛍️', sort_order = 2 WHERE link = '/admin/purchases';
UPDATE modules SET title = 'Por pagar', icon = '📅', sort_order = 3 WHERE link = '/admin/payables';

-- Caja y SUNAT: fuera los libros contables
UPDATE modules SET title = 'Caja del día', icon = '💵', sort_order = 1 WHERE link = '/admin/cash';
UPDATE modules SET active = FALSE
WHERE link IN ('/admin/journal', '/admin/ledger', '/admin/financials', '/admin/tax-books', '/admin/accounts');

INSERT INTO modules (parent_module_id, title, icon, link, sort_order, active, created_at)
SELECT p.id, 'SUNAT del mes', '🧾', '/admin/sunat', 2, TRUE, CURRENT_TIMESTAMP FROM parent_modules p WHERE p.title = 'Caja y SUNAT';
INSERT INTO role_modules (role_id, module_id)
SELECT r.id, m.id FROM roles r JOIN modules m ON m.link = '/admin/sunat' WHERE r.code = 'ADMIN';

-- Configuración
UPDATE modules SET title = 'Mi empresa', icon = '🏪', sort_order = 1 WHERE link = '/admin/company';
UPDATE modules SET title = 'Usuarios', icon = '👤', sort_order = 2 WHERE link = '/admin/users';
UPDATE modules SET title = 'Series de boletas y facturas', icon = '🔢', sort_order = 3,
       parent_module_id = (SELECT id FROM parent_modules WHERE title = 'Configuración') WHERE link = '/admin/document-series';
UPDATE modules SET sort_order = 7 WHERE link = '/admin/roles';
UPDATE modules SET sort_order = 8 WHERE link = '/admin/menu-groups';
UPDATE modules SET sort_order = 9 WHERE link = '/admin/menu-options';
