package pe.shoesproject.platform.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.platform.domain.entities.Company;

@ApplicationScoped
public class CompanyRepository implements PanacheRepository<Company> {
}
