-- Menú Caja y SUNAT: «Reporte de cajas» (turnos por día, arqueo y cierre) después de «Caja del día»
UPDATE modules SET sort_order = sort_order + 1
WHERE parent_module_id = (SELECT id FROM parent_modules WHERE title = 'Caja y SUNAT') AND sort_order >= 2;
INSERT INTO modules (parent_module_id, title, icon, link, sort_order, active, created_at)
SELECT p.id, 'Reporte de cajas', '📅', '/admin/cash-report', 2, TRUE, CURRENT_TIMESTAMP FROM parent_modules p WHERE p.title = 'Caja y SUNAT';
INSERT INTO role_modules (role_id, module_id)
SELECT r.id, m.id FROM roles r JOIN modules m ON m.link = '/admin/cash-report' WHERE r.code = 'ADMIN';
