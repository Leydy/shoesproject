package pe.shoesproject.purchasing.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.purchasing.domain.entities.Purchase;

@ApplicationScoped
public class PurchaseRepository implements PanacheRepository<Purchase> {
}
