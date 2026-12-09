package pe.shoesproject.store.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.store.domain.entities.Reservation;
import pe.shoesproject.store.domain.entities.ReservationStatus;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@ApplicationScoped
public class ReservationRepository implements PanacheRepository<Reservation> {

    public List<Reservation> listByStatus(ReservationStatus status) {
        String q = "from Reservation r join fetch r.bale left join fetch r.order";
        Sort sort = Sort.descending("r.createdAt");
        return status == null ? list(q, sort) : list(q + " where r.status = ?1", sort, status);
    }

    public List<Reservation> findOverdue(LocalDateTime now) {
        return list("status = ?1 and expiresAt < ?2", ReservationStatus.ACTIVA, now);
    }

    public long countActiveByDocument(String documentNumber) {
        return count("status = ?1 and documentNumber = ?2", ReservationStatus.ACTIVA, documentNumber);
    }

    public Optional<Reservation> findByCode(String code) {
        return find("upper(code) = upper(?1)", code.trim()).firstResultOptional();
    }
}
