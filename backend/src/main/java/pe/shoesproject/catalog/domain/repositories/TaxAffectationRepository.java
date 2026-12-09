package pe.shoesproject.catalog.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.catalog.domain.entities.TaxAffectation;

@ApplicationScoped
public class TaxAffectationRepository implements PanacheRepositoryBase<TaxAffectation, String> {
}
