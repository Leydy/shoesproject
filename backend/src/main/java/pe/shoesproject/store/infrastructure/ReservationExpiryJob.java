package pe.shoesproject.store.infrastructure;

import io.quarkus.arc.Arc;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.jboss.logging.Logger;
import pe.shoesproject.shared.tenant.CompanyDirectory;
import pe.shoesproject.shared.tenant.TenantContext;
import pe.shoesproject.store.domain.services.StoreService;

/** Vence las reservas pasadas de plazo y devuelve su stock al catálogo, empresa por empresa. */
@ApplicationScoped
public class ReservationExpiryJob {

    private static final Logger LOG = Logger.getLogger(ReservationExpiryJob.class);

    @Inject
    StoreService storeService;

    @Inject
    CompanyDirectory directory;

    @Scheduled(every = "5m", delayed = "30s", concurrentExecution = Scheduled.ConcurrentExecution.SKIP)
    void expire() {
        for (Long companyId : directory.activeCompanyIds()) {
            var ctx = Arc.container().requestContext();
            ctx.activate();
            try {
                Arc.container().instance(TenantContext.class).get().use(companyId);
                storeService.expireOverdue();
            } catch (RuntimeException e) {
                LOG.warnf(e, "No se pudieron vencer las reservas de la empresa %d", companyId);
            } finally {
                ctx.terminate();
            }
        }
    }
}
