package pe.shoesproject.catalog.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.application.mapper.CatalogMapper;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.shared.response.PageResponse;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Lista de fardos paginada en el servidor con filtros e indicadores (como Proveedores y Clientes).
 * El stock que se filtra y ordena es el de la sucursal en la que se trabaja (el mismo que muestra la lista).
 */
@ApplicationScoped
public class BaleListService {

    /** Desde cuántas unidades (inclusive) se considera stock bajo. */
    public static final int LOW_STOCK = 2;

    @Inject
    BaleRepository bales;

    @Inject
    BranchContext branchContext;

    @Inject
    CatalogMapper mapper;

    /**
     * Filtros (todos opcionales): categoryId, grade, active, stock IN|OUT|LOW (en la sucursal actual),
     * tax (código de afectación IGV) y lots (control por lotes).
     */
    public record BaleFilter(String q, Long categoryId, BaleGrade grade, Boolean active, String stock, String tax, Boolean lots) {
    }

    public record BaleStats(long total, long active, long inactive, long outOfStock, long lowStock, long withLots,
                            long units, BigDecimal valueAtPrice) {
    }

    private static final Map<String, String> SORT = Map.of(
            "name", "b.name", "code", "b.code", "price", "b.price", "stock", "coalesce(s.stock, 0)",
            "category", "b.category.name", "createdAt", "b.createdAt");

    private static final String FROM = "from Bale b left join BranchStock s on s.bale = b and s.branchId = :branch where 1 = 1";

    @Transactional
    public PageResponse<BaleResponseDto> page(BaleFilter f, int page, int size, String sort, String dir) {
        StringBuilder where = new StringBuilder(FROM);
        Map<String, Object> params = new HashMap<>();
        params.put("branch", branchContext.id());
        if (f.q() != null && !f.q().isBlank()) {
            where.append(" and (upper(b.name) like :q or upper(b.code) like :q or upper(coalesce(b.barcode, '')) like :q)");
            params.put("q", "%" + f.q().trim().toUpperCase() + "%");
        }
        if (f.categoryId() != null) { where.append(" and b.category.id = :categoryId"); params.put("categoryId", f.categoryId()); }
        if (f.grade() != null) { where.append(" and b.grade = :grade"); params.put("grade", f.grade()); }
        if (f.active() != null) { where.append(" and b.active = :active"); params.put("active", f.active()); }
        if (f.lots() != null) { where.append(" and b.lotControl = :lots"); params.put("lots", f.lots()); }
        if (f.tax() != null && !f.tax().isBlank()) { where.append(" and b.taxAffectationCode = :tax"); params.put("tax", f.tax().trim()); }
        if ("IN".equalsIgnoreCase(f.stock())) where.append(" and coalesce(s.stock, 0) > 0");
        if ("OUT".equalsIgnoreCase(f.stock())) where.append(" and coalesce(s.stock, 0) <= 0");
        if ("LOW".equalsIgnoreCase(f.stock())) where.append(" and coalesce(s.stock, 0) between 1 and " + LOW_STOCK);

        String column = SORT.getOrDefault(sort == null ? "" : sort, "b.name");
        String direction = "desc".equalsIgnoreCase(dir) ? "desc" : "asc";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        var em = bales.getEntityManager();
        var count = em.createQuery("select count(b) " + where, Long.class);
        params.forEach(count::setParameter);
        long total = count.getSingleResult();
        var query = em.createQuery("select b " + where + " order by " + column + " " + direction + ", b.id", Bale.class);
        params.forEach(query::setParameter);
        List<Bale> rows = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize).getResultList();
        int totalPages = (int) Math.ceil(total / (double) pageSize);
        return new PageResponse<>(mapper.toBaleDtos(rows), pageIndex, pageSize, total, totalPages);
    }

    @Transactional
    public BaleStats stats() {
        Object[] r = bales.getEntityManager().createQuery("""
                        select count(b),
                               coalesce(sum(case when b.active = true then 1 else 0 end), 0),
                               coalesce(sum(case when b.active = true and coalesce(s.stock, 0) <= 0 then 1 else 0 end), 0),
                               coalesce(sum(case when b.active = true and coalesce(s.stock, 0) between 1 and %d then 1 else 0 end), 0),
                               coalesce(sum(case when b.lotControl = true then 1 else 0 end), 0),
                               coalesce(sum(case when coalesce(s.stock, 0) > 0 then s.stock else 0 end), 0),
                               coalesce(sum(case when coalesce(s.stock, 0) > 0 then b.price * s.stock else 0 end), 0)
                        """.formatted(LOW_STOCK) + FROM, Object[].class)
                .setParameter("branch", branchContext.id())
                .getSingleResult();
        long total = num(r[0]);
        long active = num(r[1]);
        BigDecimal value = r[6] instanceof BigDecimal bd ? bd : new BigDecimal(String.valueOf(r[6]));
        return new BaleStats(total, active, total - active, num(r[2]), num(r[3]), num(r[4]), num(r[5]), value);
    }

    private static long num(Object o) {
        return o instanceof Number n ? n.longValue() : 0L;
    }
}
