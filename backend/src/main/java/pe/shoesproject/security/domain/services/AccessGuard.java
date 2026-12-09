package pe.shoesproject.security.domain.services;

import io.quarkus.security.ForbiddenException;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.jwt.JsonWebToken;
import pe.shoesproject.security.domain.entities.MenuOption;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.repositories.MenuOptionRepository;

import java.util.Collection;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Comprueba accesos por pantalla con los roles reales del usuario (claim {@value #CLAIM_ROLES} del JWT), no con el
 * nivel de API que otorgan los roles de empresa: así un rol con nivel ADMIN no puede gestionar usuarios o roles si no
 * tiene esas pantallas.
 */
@RequestScoped
public class AccessGuard {

    public static final String CLAIM_ROLES = "roles";

    @Inject
    SecurityIdentity identity;

    @Inject
    JsonWebToken jwt;

    @Inject
    MenuOptionRepository options;

    private Set<String> links;

    /** Roles asignados al usuario (sin los niveles derivados). Tokens antiguos: los grupos. */
    public Collection<String> realRoles() {
        Object claim = jwt.getClaim(CLAIM_ROLES);
        if (claim instanceof Collection<?> c) {
            return c.stream().map(o -> o.toString().replace("\"", "")).collect(Collectors.toSet());
        }
        if (claim instanceof jakarta.json.JsonArray a) {
            return a.stream().map(v -> v.toString().replace("\"", "")).collect(Collectors.toSet());
        }
        return jwt.getGroups();
    }

    /** Lanza 403 si el usuario no tiene ninguna de esas pantallas (el superadmin pasa siempre). */
    public void require(String... anyOfLinks) {
        if (identity.hasRole(Roles.SUPERADMIN)) {
            return;
        }
        if (links == null) {
            links = options.findMenuForRoles(realRoles()).stream().map(MenuOption::getLink).collect(Collectors.toSet());
        }
        for (String l : anyOfLinks) {
            if (links.contains(l)) {
                return;
            }
        }
        throw new ForbiddenException("No tienes acceso a esta opción");
    }
}
