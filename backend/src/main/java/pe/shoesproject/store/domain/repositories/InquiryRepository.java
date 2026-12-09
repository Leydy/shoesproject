package pe.shoesproject.store.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.store.domain.entities.Inquiry;
import pe.shoesproject.store.domain.entities.InquiryStatus;

import java.util.List;
import java.util.Optional;

@ApplicationScoped
public class InquiryRepository implements PanacheRepository<Inquiry> {

    public List<Inquiry> listByStatus(InquiryStatus status) {
        String q = "from Inquiry i left join fetch i.bale";
        Sort sort = Sort.descending("i.createdAt");
        return status == null ? list(q, sort) : list(q + " where i.status = ?1", sort, status);
    }

    public Optional<Inquiry> findByCode(String code) {
        return find("upper(code) = upper(?1)", code.trim()).firstResultOptional();
    }
}
