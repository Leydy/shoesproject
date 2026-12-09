package pe.shoesproject.customers.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.customers.domain.repositories.CustomerRepository;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** Lista de clientes paginada con filtros, indicadores y eliminación (como Proveedores). */
@ApplicationScoped
public class CustomerListService {

    @Inject
    CustomerRepository customers;

    /** Fila de la lista: el cliente con sus ventas, lo que debe y su última compra. */
    public record CustomerRow(Long id, String fullName, String documentNumber, String phone, String email, String address,
                              Boolean active, long orders, BigDecimal totalSold, BigDecimal balanceDue, LocalDate lastPurchase) {
    }

    public record CustomerStats(long total, long active, long inactive, long withBalance, BigDecimal balanceDue,
                                long buyers) {
    }

    /** Filtros (todos opcionales): type RUC|DNI, active, balance y orders WITH|WITHOUT. */
    public record CustomerFilter(String q, String type, Boolean active, String balance, String orders) {
    }

    private static final Map<String, String> SORT = Map.of(
            "fullName", "c.fullName", "documentNumber", "c.documentNumber", "createdAt", "c.createdAt");

    @Transactional
    public PageResponse<CustomerRow> page(CustomerFilter f, int page, int size, String sort, String dir) {
        StringBuilder where = new StringBuilder("from Customer c where 1 = 1");
        Map<String, Object> params = new HashMap<>();
        if (f.q() != null && !f.q().isBlank()) {
            where.append(" and (lower(c.fullName) like :q or c.documentNumber like :q or lower(coalesce(c.email, '')) like :q"
                    + " or coalesce(c.phone, '') like :q)");
            params.put("q", "%" + f.q().trim().toLowerCase() + "%");
        }
        if ("RUC".equalsIgnoreCase(f.type())) where.append(" and length(c.documentNumber) = 11");
        if ("DNI".equalsIgnoreCase(f.type())) where.append(" and length(c.documentNumber) = 8");
        if (f.active() != null) { where.append(" and c.active = :active"); params.put("active", f.active()); }
        String open = "exists (select 1 from SaleOrder o where o.customer = c and o.status <> :cancel and o.total > o.paid)";
        String any = "exists (select 1 from SaleOrder o where o.customer = c and o.status <> :cancel)";
        boolean cancel = false;
        if ("WITH".equalsIgnoreCase(f.balance())) { where.append(" and ").append(open); cancel = true; }
        if ("WITHOUT".equalsIgnoreCase(f.balance())) { where.append(" and not ").append(open); cancel = true; }
        if ("WITH".equalsIgnoreCase(f.orders())) { where.append(" and ").append(any); cancel = true; }
        if ("WITHOUT".equalsIgnoreCase(f.orders())) { where.append(" and not ").append(any); cancel = true; }
        if (cancel) params.put("cancel", OrderStatus.CANCELADO);

        String column = SORT.getOrDefault(sort == null ? "" : sort, "c.fullName");
        String direction = "desc".equalsIgnoreCase(dir) ? "desc" : "asc";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        var em = customers.getEntityManager();
        var count = em.createQuery("select count(c) " + where, Long.class);
        params.forEach(count::setParameter);
        long total = count.getSingleResult();
        var query = em.createQuery("select c " + where + " order by " + column + " " + direction + ", c.id", Customer.class);
        params.forEach(query::setParameter);
        List<Customer> rows = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize).getResultList();

        Map<Long, Object[]> agg = new HashMap<>();
        if (!rows.isEmpty()) {
            em.createQuery("""
                            select o.customer.id, count(o), coalesce(sum(o.total), 0), coalesce(sum(o.total - o.paid), 0), max(o.issueDate)
                            from SaleOrder o where o.status <> :cancel and o.customer.id in :ids group by o.customer.id""", Object[].class)
                    .setParameter("cancel", OrderStatus.CANCELADO)
                    .setParameter("ids", rows.stream().map(Customer::getId).toList())
                    .getResultList().forEach(r -> agg.put((Long) r[0], r));
        }
        List<CustomerRow> content = rows.stream().map(c -> {
            Object[] a = agg.get(c.getId());
            return new CustomerRow(c.getId(), c.getFullName(), c.getDocumentNumber(), c.getPhone(), c.getEmail(), c.getAddress(),
                    c.getActive(), a == null ? 0 : (Long) a[1], a == null ? BigDecimal.ZERO : money(a[2]),
                    a == null ? BigDecimal.ZERO : money(a[3]), a == null ? null : (LocalDate) a[4]);
        }).toList();
        return new PageResponse<>(content, pageIndex, pageSize, total, (int) Math.ceil(total / (double) pageSize));
    }

    @Transactional
    public CustomerStats stats() {
        long total = customers.count();
        long active = customers.count("active", true);
        var em = customers.getEntityManager();
        Object[] debt = em.createQuery("""
                        select count(distinct o.customer.id), coalesce(sum(o.total - o.paid), 0) from SaleOrder o
                        where o.status <> :cancel and o.total > o.paid""", Object[].class)
                .setParameter("cancel", OrderStatus.CANCELADO).getSingleResult();
        long buyers = em.createQuery("select count(distinct o.customer.id) from SaleOrder o where o.status <> :cancel", Long.class)
                .setParameter("cancel", OrderStatus.CANCELADO).getSingleResult();
        return new CustomerStats(total, active, total - active, (Long) debt[0], money(debt[1]), buyers);
    }

    @Transactional
    public void delete(Long id) {
        Customer c = customers.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Cliente no encontrado: " + id));
        var em = customers.getEntityManager();
        long sales = em.createQuery("select count(o) from SaleOrder o where o.customer.id = :id", Long.class)
                .setParameter("id", id).getSingleResult();
        if (sales > 0) {
            throw new BusinessException("El cliente tiene ventas registradas; desactívalo en lugar de eliminarlo");
        }
        customers.delete(c);
    }

    private static BigDecimal money(Object v) {
        return ((BigDecimal) v).setScale(2, RoundingMode.HALF_UP);
    }
}
