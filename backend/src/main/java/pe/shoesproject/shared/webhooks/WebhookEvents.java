package pe.shoesproject.shared.webhooks;

import java.util.List;

/** Catálogo de eventos que emite el sistema. */
public final class WebhookEvents {

    public static final String ORDER_CREATED = "order.created";
    public static final String ORDER_STATUS_CHANGED = "order.status_changed";
    public static final String RESERVATION_CREATED = "reservation.created";
    public static final String RESERVATION_CONVERTED = "reservation.converted";
    public static final String RESERVATION_CANCELLED = "reservation.cancelled";
    public static final String RESERVATION_EXPIRED = "reservation.expired";
    public static final String INQUIRY_CREATED = "inquiry.created";
    public static final String INQUIRY_ANSWERED = "inquiry.answered";
    public static final String PING = "webhook.ping";

    public static final List<String> ALL = List.of(ORDER_CREATED, ORDER_STATUS_CHANGED, RESERVATION_CREATED,
            RESERVATION_CONVERTED, RESERVATION_CANCELLED, RESERVATION_EXPIRED, INQUIRY_CREATED, INQUIRY_ANSWERED);

    private WebhookEvents() {
    }
}
