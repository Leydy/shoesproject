package pe.shoesproject.sales.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import io.quarkus.panache.common.Page;
import io.quarkus.panache.common.Parameters;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderStatus;

import java.util.ArrayList;
import java.util.List;

@ApplicationScoped
public class OrderRepository implements PanacheRepository<Order> {

    public PanacheQuery<Order> search(OrderStatus status, Long customerId, Long branchId, int page, int size) {
        List<String> where = new ArrayList<>();
        Parameters params = new Parameters();
        if (status != null) {
            where.add("status = :status");
            params.and("status", status);
        }
        if (branchId != null) {
            where.add("branchId = :branchId");
            params.and("branchId", branchId);
        }
        if (customerId != null) {
            where.add("customer.id = :customerId");
            params.and("customerId", customerId);
        }
        Sort sort = Sort.descending("createdAt");
        PanacheQuery<Order> query = where.isEmpty()
                ? findAll(sort)
                : find(String.join(" and ", where), sort, params);
        return query.page(Page.of(page, size));
    }
}
