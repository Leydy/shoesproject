package pe.shoesproject.platform.domain.services;

import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import pe.shoesproject.platform.domain.entities.Branch;
import pe.shoesproject.platform.domain.repositories.BranchRepository;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.tenant.TenantContext;

/**
 * Sucursal en la que se trabaja en esta petición.
 * <ul>
 *   <li>El ADMIN puede elegir cualquiera de su empresa (cabecera {@code X-Branch}).</li>
 *   <li>El vendedor trabaja siempre en la suya (la del usuario).</li>
 *   <li>Sin elección ni sucursal asignada (tienda web, procesos internos) se usa la principal.</li>
 * </ul>
 */
@RequestScoped
public class BranchContext {

    @Inject
    TenantContext tenant;

    @Inject
    BranchRepository branches;

    @Inject
    SecurityIdentity identity;

    private Branch resolved;

    public Branch current() {
        if (resolved != null) {
            return resolved;
        }
        Long requested = tenant.requestedBranchId();
        Long own = identity.isAnonymous() ? null : tenant.branchId();
        boolean canChoose = !identity.isAnonymous() && (identity.hasRole(Roles.ADMIN) || own == null);
        Long id = requested != null && (canChoose || requested.equals(own)) ? requested : own;
        Branch b = id != null ? branches.findByIdOptional(id).filter(x -> Boolean.TRUE.equals(x.getActive())).orElse(null) : null;
        resolved = b != null ? b : main();
        return resolved;
    }

    public Long id() {
        return current().getId();
    }

    /** Sucursal principal de la empresa actual (o la primera activa). */
    public Branch main() {
        return branches.find("active = true order by isMain desc, id").firstResultOptional()
                .orElseThrow(() -> new BusinessException("Tu empresa no tiene sucursales activas; crea una en Mi empresa"));
    }

    public String name(Long branchId) {
        if (branchId == null) {
            return "";
        }
        return branches.findByIdOptional(branchId).map(Branch::getName).orElse("Sucursal " + branchId);
    }
}
