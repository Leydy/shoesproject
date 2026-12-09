-- Roles dinámicos por empresa: company_id NULL = rol del sistema (ADMIN, VENDEDOR, SUPERADMIN), compartido por todas.
ALTER TABLE roles ADD COLUMN company_id BIGINT REFERENCES companies (id);
CREATE INDEX idx_roles_company ON roles (company_id);

-- El ADMIN de cada empresa administra sus roles y accesos (Configuración → Roles y accesos, después de Usuarios)
UPDATE modules SET sort_order = sort_order + 1
WHERE parent_module_id = (SELECT parent_module_id FROM modules WHERE link = '/admin/users') AND sort_order >= 3;
UPDATE modules SET sort_order = 3 WHERE link = '/admin/roles';
INSERT INTO role_modules (role_id, module_id)
SELECT r.id, m.id FROM roles r JOIN modules m ON m.link = '/admin/roles'
WHERE r.code = 'ADMIN' AND NOT EXISTS (SELECT 1 FROM role_modules x WHERE x.role_id = r.id AND x.module_id = m.id);
