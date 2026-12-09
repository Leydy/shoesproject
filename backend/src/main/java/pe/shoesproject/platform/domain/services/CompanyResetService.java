package pe.shoesproject.platform.domain.services;

import io.quarkus.elytron.security.common.BcryptUtil;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import org.jboss.logging.Logger;
import pe.shoesproject.platform.domain.entities.Company;
import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * «Pase a producción»: borra los datos de prueba (capacitación) de la empresa actual sin tocar las demás empresas.
 *
 * <ul>
 *   <li>{@link Scope#MOVEMENTS}: ventas, compras, caja, stock, kardex, lotes, cobros y pagos, asientos, reservas, chats y
 *   consultas; el stock queda en 0 y los correlativos de boletas/facturas vuelven a empezar. Se quedan los productos,
 *   clientes, proveedores y listas de precios.</li>
 *   <li>{@link Scope#ALL}: además borra productos (con imágenes), categorías, clientes, proveedores y listas de precios.</li>
 * </ul>
 * Nunca toca la empresa, usuarios, roles, sucursales, series, formas de pago ni el plan de cuentas.
 */
@ApplicationScoped
public class CompanyResetService {

    private static final Logger LOG = Logger.getLogger(CompanyResetService.class);

    public enum Scope { MOVEMENTS, ALL }

    public record ResetResult(Scope scope, long totalRows, Map<String, Integer> deleted) {
    }

    @Inject
    EntityManager em;

    @Inject
    CompanyService companies;

    @Inject
    UserRepository users;

    /**
     * @param confirmName nombre comercial de la empresa, escrito por el usuario para confirmar
     * @param password    contraseña del administrador que lo pide
     */
    @Transactional
    public ResetResult reset(String email, Scope scope, String confirmName, String password) {
        Company company = companies.current();
        if (confirmName == null || !confirmName.trim().equalsIgnoreCase(company.getTradeName().trim())) {
            throw new BusinessException("Escribe el nombre de la empresa tal como aparece («" + company.getTradeName() + "») para confirmar");
        }
        var user = users.findByEmail(email).orElseThrow(() -> new BusinessException("Usuario no encontrado"));
        if (password == null || !BcryptUtil.matches(password, user.getPasswordHash())) {
            throw new BusinessException("La contraseña no es correcta");
        }
        if (!company.getId().equals(user.getCompanyId())) {
            throw new BusinessException("Solo un administrador de la empresa puede pasarla a producción");
        }

        Long c = company.getId();
        Map<String, Integer> out = new LinkedHashMap<>();

        // Caja y cobros/pagos (apuntan a asientos, pedidos y compras)
        del(out, "cash_movements", "DELETE FROM cash_movements WHERE company_id = ?1", c);
        del(out, "customer_receipts", "DELETE FROM customer_receipts WHERE company_id = ?1", c);
        del(out, "supplier_payments", "DELETE FROM supplier_payments WHERE company_id = ?1", c);
        del(out, "cash_sessions", "DELETE FROM cash_sessions WHERE company_id = ?1", c);

        // Inventario: lotes, kardex, ajustes y traslados
        del(out, "lot_allocations", "DELETE FROM lot_allocations WHERE company_id = ?1", c);
        del(out, "inventory_movements", "DELETE FROM inventory_movements WHERE company_id = ?1", c);
        del(out, "inventory_adjustment_items",
                "DELETE FROM inventory_adjustment_items WHERE adjustment_id IN (SELECT id FROM inventory_adjustments WHERE company_id = ?1)", c);
        del(out, "inventory_adjustments", "DELETE FROM inventory_adjustments WHERE company_id = ?1", c);
        del(out, "stock_transfer_items",
                "DELETE FROM stock_transfer_items WHERE transfer_id IN (SELECT id FROM stock_transfers WHERE company_id = ?1)", c);
        del(out, "stock_transfers", "DELETE FROM stock_transfers WHERE company_id = ?1", c);

        // Tienda: reservas, consultas y chats
        del(out, "reservation_items",
                "DELETE FROM reservation_items WHERE reservation_id IN (SELECT id FROM reservations WHERE company_id = ?1)", c);
        del(out, "reservations", "DELETE FROM reservations WHERE company_id = ?1", c);
        del(out, "inquiries", "DELETE FROM inquiries WHERE company_id = ?1", c);
        del(out, "chat_sessions", "DELETE FROM chat_sessions WHERE company_id = ?1", c);

        // Ventas
        del(out, "order_installments", "DELETE FROM order_installments WHERE order_id IN (SELECT id FROM orders WHERE company_id = ?1)", c);
        del(out, "order_items", "DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE company_id = ?1)", c);
        del(out, "orders", "DELETE FROM orders WHERE company_id = ?1", c);

        // Lotes (sus precios en listas se van con ellos) y compras
        del(out, "price_list_items (de lotes)", "DELETE FROM price_list_items WHERE company_id = ?1 AND lot_id IS NOT NULL", c);
        del(out, "lot_stock", "DELETE FROM lot_stock WHERE company_id = ?1", c);
        del(out, "lots", "DELETE FROM lots WHERE company_id = ?1", c);
        del(out, "purchase_installments",
                "DELETE FROM purchase_installments WHERE purchase_id IN (SELECT id FROM purchases WHERE company_id = ?1)", c);
        del(out, "purchase_items", "DELETE FROM purchase_items WHERE purchase_id IN (SELECT id FROM purchases WHERE company_id = ?1)", c);
        del(out, "purchases", "DELETE FROM purchases WHERE company_id = ?1", c);

        // Contabilidad (las reversiones apuntan a otros asientos)
        em.createNativeQuery("UPDATE journal_entries SET reversal_of = NULL WHERE company_id = ?1").setParameter(1, c).executeUpdate();
        del(out, "journal_lines", "DELETE FROM journal_lines WHERE entry_id IN (SELECT id FROM journal_entries WHERE company_id = ?1)", c);
        del(out, "journal_entries", "DELETE FROM journal_entries WHERE company_id = ?1", c);

        // Stock en cero y correlativos desde el inicio
        del(out, "branch_stock", "DELETE FROM branch_stock WHERE company_id = ?1", c);
        em.createNativeQuery("UPDATE bales SET stock = 0 WHERE company_id = ?1").setParameter(1, c).executeUpdate();
        em.createNativeQuery("UPDATE document_series SET last_number = 0 WHERE company_id = ?1").setParameter(1, c).executeUpdate();

        if (scope == Scope.ALL) {
            del(out, "price_list_items", "DELETE FROM price_list_items WHERE company_id = ?1", c);
            del(out, "price_lists", "DELETE FROM price_lists WHERE company_id = ?1", c);
            del(out, "bale_images", "DELETE FROM bale_images WHERE company_id = ?1", c);
            del(out, "bales", "DELETE FROM bales WHERE company_id = ?1", c);
            del(out, "categories", "DELETE FROM categories WHERE company_id = ?1", c);
            del(out, "customers", "DELETE FROM customers WHERE company_id = ?1", c);
            del(out, "suppliers", "DELETE FROM suppliers WHERE company_id = ?1", c);
        }

        em.flush();
        em.clear();
        long total = out.values().stream().mapToLong(Integer::longValue).sum();
        LOG.infof("Pase a producción (%s) de la empresa %d por %s: %d filas borradas", scope, c, email, total);
        return new ResetResult(scope, total, out);
    }

    private void del(Map<String, Integer> out, String label, String sql, Long companyId) {
        int n = em.createNativeQuery(sql).setParameter(1, companyId).executeUpdate();
        if (n > 0) {
            out.put(label, n);
        }
    }
}
