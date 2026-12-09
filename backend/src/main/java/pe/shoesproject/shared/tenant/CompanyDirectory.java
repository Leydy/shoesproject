package pe.shoesproject.shared.tenant;

import io.quarkus.narayana.jta.QuarkusTransaction;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Caché slug → empresa vigente (activa y sin vencer), para resolver la tienda pública sin consultar la BD en cada
 * consulta filtrada. Se invalida cuando la plataforma cambia una empresa.
 */
@ApplicationScoped
public class CompanyDirectory {

    @Inject
    EntityManager em;

    private volatile Map<String, Long> active;

    public Long activeCompanyId(String slug) {
        return snapshot().get(slug);
    }

    /** Ids de todas las empresas vigentes (para procesos programados). */
    public List<Long> activeCompanyIds() {
        return List.copyOf(snapshot().values());
    }

    public void invalidate() {
        active = null;
    }

    private Map<String, Long> snapshot() {
        Map<String, Long> m = active;
        if (m == null) {
            m = QuarkusTransaction.requiringNew().call(() -> {
                Map<String, Long> map = new ConcurrentHashMap<>();
                em.createQuery("select c.slug, c.id from Company c where c.active = true and c.status = 'ACTIVA' and c.expiresAt >= ?1",
                                Object[].class)
                        .setParameter(1, LocalDate.now())
                        .getResultList()
                        .forEach(r -> map.put((String) r[0], (Long) r[1]));
                return map;
            });
            active = m;
        }
        return m;
    }
}
