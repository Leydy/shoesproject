package pe.shoesproject.catalog.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.catalog.domain.entities.Category;

@ApplicationScoped
public class CategoryRepository implements PanacheRepository<Category> {

    public boolean existsByName(String name, Long excludeId) {
        return count("upper(name) = upper(?1) and id <> ?2", name, excludeId == null ? -1L : excludeId) > 0;
    }
}
