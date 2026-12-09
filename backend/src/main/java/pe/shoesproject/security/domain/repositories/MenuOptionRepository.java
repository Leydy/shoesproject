package pe.shoesproject.security.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.security.domain.entities.MenuOption;

import java.util.Collection;
import java.util.List;

@ApplicationScoped
public class MenuOptionRepository implements PanacheRepository<MenuOption> {

    public List<MenuOption> listAllOrdered() {
        return list("from MenuOption o join fetch o.group g order by g.sortOrder, g.id, o.sortOrder, o.id");
    }

    /** Opciones activas (de grupos activos) asignadas a alguno de los roles activos indicados. */
    public List<MenuOption> findMenuForRoles(Collection<String> roleCodes) {
        if (roleCodes.isEmpty()) {
            return List.of();
        }
        return list("""
                select distinct o from Role r join r.modules o join fetch o.group g
                where r.code in ?1 and r.active = true and o.active = true and g.active = true
                order by g.sortOrder, g.id, o.sortOrder, o.id""", roleCodes);
    }

    public boolean existsByLink(String link, Long excludeId) {
        return excludeId == null
                ? count("link", link) > 0
                : count("link = ?1 and id <> ?2", link, excludeId) > 0;
    }
}
