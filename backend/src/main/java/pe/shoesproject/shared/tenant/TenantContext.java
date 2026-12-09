package pe.shoesproject.shared.tenant;

import jakarta.enterprise.context.RequestScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.jwt.JsonWebToken;

/**
 * Empresa (y sucursal) con la que trabaja la petición actual. Se toma, en este orden, de:
 * <ol>
 *   <li>una empresa fijada a mano (procesos internos, alta de empresas, login);</li>
 *   <li>el JWT del usuario (claim {@code cid});</li>
 *   <li>la cabecera {@code X-Store} de la tienda pública ({@code /t/{slug}}).</li>
 * </ol>
 */
@RequestScoped
public class TenantContext {

    public static final String CLAIM_COMPANY = "cid";
    public static final String CLAIM_BRANCH = "bid";

    @Inject
    JsonWebToken jwt;

    @Inject
    CompanyDirectory directory;

    private Long override;
    private String storeSlug;
    private Long requestedBranch;

    /** Id de la empresa actual o {@code null} si la petición no pertenece a ninguna. */
    public Long companyId() {
        if (override != null) {
            return override;
        }
        Long fromToken = claim(CLAIM_COMPANY);
        if (fromToken != null) {
            return fromToken;
        }
        return storeSlug != null ? directory.activeCompanyId(storeSlug) : null;
    }

    public Long branchId() {
        return claim(CLAIM_BRANCH);
    }

    /** Empresa actual o error si no hay ninguna (para operaciones que siempre son de una empresa). */
    public Long requireCompanyId() {
        Long id = companyId();
        if (id == null) {
            throw new pe.shoesproject.shared.exceptions.NotFoundException("Tienda no encontrada");
        }
        return id;
    }

    /** Sucursal pedida por la cabecera X-Branch (la valida BranchContext). */
    public Long requestedBranchId() {
        return requestedBranch;
    }

    public void requestBranch(String id) {
        try {
            this.requestedBranch = id == null || id.isBlank() ? null : Long.valueOf(id.trim());
        } catch (NumberFormatException e) {
            this.requestedBranch = null;
        }
    }

    public void use(Long companyId) {
        this.override = companyId;
    }

    public void useStore(String slug) {
        this.storeSlug = slug == null || slug.isBlank() ? null : slug.trim().toLowerCase();
    }

    private Long claim(String name) {
        try {
            Object v = jwt != null ? jwt.getClaim(name) : null;
            return v == null ? null : Long.valueOf(v.toString());
        } catch (RuntimeException e) {
            return null;
        }
    }
}
