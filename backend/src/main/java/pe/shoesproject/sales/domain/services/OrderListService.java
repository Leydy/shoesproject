package pe.shoesproject.sales.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.purchasing.domain.entities.PaymentCondition;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.application.mapper.OrderMapper;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;
import pe.shoesproject.sales.domain.repositories.OrderRepository;
import pe.shoesproject.shared.response.PageResponse;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** «Mis ventas»: lista paginada en el servidor con filtros, orden e indicadores (como Proveedores / Clientes). */
@ApplicationScoped
public class OrderListService {

    @Inject
    OrderRepository orders;

    @Inject
    OrderMapper mapper;

    @Inject
    BranchContext branchContext;

    /**
     * Filtros (todos opcionales). q busca en código, serie-número, cliente y su documento; balance WITH|WITHOUT
     * (saldo por cobrar); from/to sobre la fecha de emisión.
     */
    public record OrderFilter(String q, OrderStatus status, SaleDocumentType documentType, PaymentCondition condition,
                              OrderChannel channel, Long customerId, LocalDate from, LocalDate to, String balance) {
    }

    /** Indicadores del periodo filtrado (sin contar los filtros de estado y saldo, que se aplican desde ellos). */
    public record OrderStats(long count, BigDecimal sold, BigDecimal collected, BigDecimal receivable, long withBalance,
                             long voided, BigDecimal voidedTotal, long pending) {
    }

    private static final Map<String, String> SORT = Map.of(
            "issueDate", "o.issueDate", "total", "o.total", "customer", "o.customer.fullName",
            "balance", "(o.total - o.paid)", "documentCode", "o.series", "createdAt", "o.createdAt");

    private static final Pattern DOC = Pattern.compile("^([A-Za-z0-9]{4})-?0*(\\d{1,8})$");

    @Transactional
    public PageResponse<OrderResponseDto> page(OrderFilter f, int page, int size, String sort, String dir) {
        Map<String, Object> params = new HashMap<>();
        StringBuilder where = base(f, params);
        if (f.status() != null) { where.append(" and o.status = :status"); params.put("status", f.status()); }
        if ("WITH".equalsIgnoreCase(f.balance())) {
            where.append(" and o.status <> :cancel and o.total > o.paid");
            params.put("cancel", OrderStatus.CANCELADO);
        }
        if ("WITHOUT".equalsIgnoreCase(f.balance())) where.append(" and o.total <= o.paid");

        String column = SORT.getOrDefault(sort == null ? "" : sort, "o.issueDate");
        String direction = "asc".equalsIgnoreCase(dir) ? "asc" : "desc";
        String extra = "documentCode".equals(sort) ? ", o.docNumber " + direction : "";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        var em = orders.getEntityManager();
        var count = em.createQuery("select count(o) " + where, Long.class);
        params.forEach(count::setParameter);
        long total = count.getSingleResult();
        var query = em.createQuery("select o " + where + " order by " + column + " " + direction + extra + ", o.id " + direction, Order.class);
        params.forEach(query::setParameter);
        List<Order> rows = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize).getResultList();
        return new PageResponse<>(mapper.toDtos(rows), pageIndex, pageSize, total, (int) Math.ceil(total / (double) pageSize));
    }

    @Transactional
    public OrderStats stats(OrderFilter f) {
        Map<String, Object> params = new HashMap<>();
        StringBuilder where = base(f, params);
        params.put("cancel", OrderStatus.CANCELADO);
        params.put("pending", OrderStatus.PENDIENTE);
        var em = orders.getEntityManager();
        var q = em.createQuery("""
                select
                  coalesce(sum(case when o.status <> :cancel then 1 else 0 end), 0),
                  coalesce(sum(case when o.status <> :cancel then o.total else 0 end), 0),
                  coalesce(sum(case when o.status <> :cancel then o.paid else 0 end), 0),
                  coalesce(sum(case when o.status <> :cancel and o.total > o.paid then o.total - o.paid else 0 end), 0),
                  coalesce(sum(case when o.status <> :cancel and o.total > o.paid then 1 else 0 end), 0),
                  coalesce(sum(case when o.status = :cancel then 1 else 0 end), 0),
                  coalesce(sum(case when o.status = :cancel then o.total else 0 end), 0),
                  coalesce(sum(case when o.status = :pending then 1 else 0 end), 0)
                """ + where, Object[].class);
        params.forEach(q::setParameter);
        Object[] r = q.getSingleResult();
        return new OrderStats(num(r[0]), money(r[1]), money(r[2]), money(r[3]), num(r[4]), num(r[5]), money(r[6]), num(r[7]));
    }

    /** Filtros comunes a la lista y a los indicadores (sucursal actual incluida). */
    private StringBuilder base(OrderFilter f, Map<String, Object> params) {
        StringBuilder where = new StringBuilder("from SaleOrder o where 1 = 1");
        Long branchId = branchContext.id();
        if (branchId != null) { where.append(" and o.branchId = :branchId"); params.put("branchId", branchId); }
        if (f.q() != null && !f.q().isBlank()) {
            String q = f.q().trim();
            where.append(" and (lower(o.code) like :q or lower(o.customer.fullName) like :q or o.customer.documentNumber like :q");
            params.put("q", "%" + q.toLowerCase() + "%");
            Matcher m = DOC.matcher(q);
            if (m.matches()) {
                where.append(" or (upper(o.series) = :series and o.docNumber = :docNumber)");
                params.put("series", m.group(1).toUpperCase());
                params.put("docNumber", Integer.parseInt(m.group(2)));
            } else if (q.length() <= 4) {
                where.append(" or upper(coalesce(o.series, '')) like :seriesLike");
                params.put("seriesLike", q.toUpperCase() + "%");
            }
            where.append(")");
        }
        if (f.documentType() != null) { where.append(" and o.documentType = :documentType"); params.put("documentType", f.documentType()); }
        if (f.condition() != null) { where.append(" and o.paymentCondition = :condition"); params.put("condition", f.condition()); }
        if (f.channel() != null) { where.append(" and o.channel = :channel"); params.put("channel", f.channel()); }
        if (f.customerId() != null) { where.append(" and o.customer.id = :customerId"); params.put("customerId", f.customerId()); }
        if (f.from() != null) { where.append(" and o.issueDate >= :from"); params.put("from", f.from()); }
        if (f.to() != null) { where.append(" and o.issueDate <= :to"); params.put("to", f.to()); }
        return where;
    }

    private static long num(Object v) {
        return v == null ? 0 : ((Number) v).longValue();
    }

    private static BigDecimal money(Object v) {
        return v == null ? BigDecimal.ZERO : new BigDecimal(v.toString()).setScale(2, RoundingMode.HALF_UP);
    }
}
