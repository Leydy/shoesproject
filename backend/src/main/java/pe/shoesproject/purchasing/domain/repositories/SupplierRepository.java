package pe.shoesproject.purchasing.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.purchasing.domain.entities.Supplier;

@ApplicationScoped
public class SupplierRepository implements PanacheRepository<Supplier> {
}
