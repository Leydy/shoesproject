package pe.shoesproject.payments.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.payments.domain.entities.PaymentMethodConfig;

@ApplicationScoped
public class PaymentMethodConfigRepository implements PanacheRepository<PaymentMethodConfig> {
}
