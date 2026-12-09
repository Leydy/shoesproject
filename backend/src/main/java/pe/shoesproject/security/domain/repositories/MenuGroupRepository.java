package pe.shoesproject.security.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.security.domain.entities.MenuGroup;

@ApplicationScoped
public class MenuGroupRepository implements PanacheRepository<MenuGroup> {
}
