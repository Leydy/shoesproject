package pe.shoesproject.customers.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import io.quarkus.hibernate.orm.panache.PanacheRepository;
import io.quarkus.panache.common.Page;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.customers.domain.entities.Customer;

@ApplicationScoped
public class CustomerRepository implements PanacheRepository<Customer> {

    public boolean existsByDocument(String documentNumber, Long excludeId) {
        return count("documentNumber = ?1 and id <> ?2", documentNumber, excludeId == null ? -1L : excludeId) > 0;
    }

    public PanacheQuery<Customer> search(String q, int page, int size) {
        PanacheQuery<Customer> query = (q == null || q.isBlank())
                ? findAll(Sort.by("fullName"))
                : find("upper(fullName) like ?1 or documentNumber like ?1", Sort.by("fullName"),
                "%" + q.trim().toUpperCase() + "%");
        return query.page(Page.of(page, size));
    }
}
