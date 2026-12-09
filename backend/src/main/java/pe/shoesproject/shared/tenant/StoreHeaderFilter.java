package pe.shoesproject.shared.tenant;

import jakarta.inject.Inject;
import jakarta.ws.rs.container.ContainerRequestContext;
import org.jboss.resteasy.reactive.server.ServerRequestFilter;

/** Toma la sucursal elegida (X-Branch) y el slug de la tienda pública (cabecera X-Store) para las peticiones sin usuario logueado. */
public class StoreHeaderFilter {

    @Inject
    TenantContext tenant;

    @ServerRequestFilter
    public void readStore(ContainerRequestContext ctx) {
        String slug = ctx.getHeaderString(Tenancy.STORE_HEADER);
        if (slug != null) {
            tenant.useStore(slug);
        }
        tenant.requestBranch(ctx.getHeaderString(Tenancy.BRANCH_HEADER));
    }
}
