package pe.shoesproject.catalog.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import io.quarkus.panache.common.Page;
import io.quarkus.panache.common.Parameters;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.BaleGrade;

import java.util.ArrayList;
import java.util.List;

@ApplicationScoped
public class BaleRepository implements PanacheRepository<Bale> {

    public boolean existsByCode(String code, Long excludeId) {
        return count("upper(code) = upper(?1) and id <> ?2", code, excludeId == null ? -1L : excludeId) > 0;
    }

    /** Búsqueda filtrada y paginada. Los filtros nulos se ignoran. */
    public PanacheQuery<Bale> search(String q, Long categoryId, BaleGrade grade, boolean onlyActive, int page, int size) {
        List<String> where = new ArrayList<>();
        Parameters params = new Parameters();
        if (q != null && !q.isBlank()) {
            where.add("(upper(name) like :q or upper(code) like :q or upper(barcode) like :q)");
            params.and("q", "%" + q.trim().toUpperCase() + "%");
        }
        if (categoryId != null) {
            where.add("category.id = :categoryId");
            params.and("categoryId", categoryId);
        }
        if (grade != null) {
            where.add("grade = :grade");
            params.and("grade", grade);
        }
        if (onlyActive) {
            where.add("active = true");
        }
        PanacheQuery<Bale> query = where.isEmpty()
                ? findAll(Sort.by("name"))
                : find(String.join(" and ", where), Sort.by("name"), params);
        return query.page(Page.of(page, size));
    }
}
