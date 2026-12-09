package pe.shoesproject.purchasing.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.purchasing.domain.entities.SupplierPayment;

@ApplicationScoped
public class SupplierPaymentRepository implements PanacheRepository<SupplierPayment> {
}
