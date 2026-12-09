package pe.shoesproject.shared.tenant;

import io.quarkus.arc.Arc;
import io.quarkus.arc.ArcContainer;

import java.util.function.Supplier;

/**
 * Valor del parámetro del filtro {@link Tenancy#FILTER}: la empresa de la petición actual. Sin empresa devuelve
 * {@link Tenancy#NO_COMPANY}, que no coincide con ninguna fila (nunca se filtra "todo").
 */
public class CompanyIdResolver implements Supplier<Long> {

    @Override
    public Long get() {
        Long id = current();
        return id != null ? id : Tenancy.NO_COMPANY;
    }

    static Long current() {
        ArcContainer arc = Arc.container();
        if (arc == null || !arc.requestContext().isActive()) {
            return null;
        }
        return arc.instance(TenantContext.class).get().companyId();
    }
}
