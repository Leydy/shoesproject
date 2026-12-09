package pe.shoesproject.security.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.security.domain.entities.Role;

import java.util.Optional;

@ApplicationScoped
public class RoleRepository implements PanacheRepository<Role> {

    public Optional<Role> findByCode(String code) {
        return find("upper(code) = upper(?1)", code.trim()).firstResultOptional();
    }

    public boolean existsByCode(String code, Long excludeId) {
        return excludeId == null
                ? count("upper(code) = upper(?1)", code.trim()) > 0
                : count("upper(code) = upper(?1) and id <> ?2", code.trim(), excludeId) > 0;
    }
}
