package pe.shoesproject.shared.webhooks;

import java.time.LocalDateTime;
import java.util.UUID;

/**
 * Evento de negocio que se envía a n8n (u otro receptor) por webhook.
 *
 * @param id         identificador único (útil para descartar duplicados en n8n)
 * @param event      nombre del evento, p. ej. {@code order.created}
 * @param occurredAt cuándo ocurrió
 * @param data       contenido (DTO o mapa) serializado a JSON
 */
public record WebhookEvent(String id, String event, LocalDateTime occurredAt, Object data) {

    public static WebhookEvent of(String event, Object data) {
        return new WebhookEvent(UUID.randomUUID().toString(), event, LocalDateTime.now(), data);
    }
}
