package pe.shoesproject.shared.webhooks;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Event;
import jakarta.inject.Inject;

/**
 * Punto único para emitir eventos desde los servicios. El envío real ocurre en
 * {@link WebhookDispatcher} solo si la transacción se confirma (nunca se avisa de algo que se revirtió).
 */
@ApplicationScoped
public class WebhookPublisher {

    @Inject
    Event<WebhookEvent> bus;

    public void publish(String event, Object data) {
        bus.fire(WebhookEvent.of(event, data));
    }
}
