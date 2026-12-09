package pe.shoesproject.shared.webhooks;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.enterprise.event.TransactionPhase;
import jakarta.inject.Inject;
import org.jboss.logging.Logger;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HexFormat;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Envía los eventos por HTTP POST (JSON) a la URL configurada, en segundo plano y con reintentos.
 * Un fallo del webhook nunca afecta la operación de negocio: solo se registra en el log.
 */
@ApplicationScoped
public class WebhookDispatcher {

    private static final Logger LOG = Logger.getLogger(WebhookDispatcher.class);

    @Inject
    WebhookConfig config;

    @Inject
    ObjectMapper mapper;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    /** Solo tras confirmar la transacción. Si no hay transacción activa, se invoca de inmediato. */
    void onEvent(@Observes(during = TransactionPhase.AFTER_SUCCESS) WebhookEvent event) {
        if (enabled() && wanted(event.event())) {
            send(event);
        }
    }

    public boolean enabled() {
        return config.url().filter(u -> !u.isBlank()).isPresent();
    }

    /** Envía el evento y devuelve el código HTTP final (o -1 si no se pudo). */
    public CompletableFuture<Integer> send(WebhookEvent event) {
        if (!enabled()) {
            return CompletableFuture.completedFuture(-1);
        }
        final String body;
        try {
            body = mapper.writeValueAsString(event);
        } catch (Exception e) {
            LOG.errorf(e, "Webhook %s: no se pudo serializar", event.event());
            return CompletableFuture.completedFuture(-1);
        }
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(config.url().get().trim()))
                .timeout(Duration.ofSeconds(config.timeoutSeconds()))
                .header("Content-Type", "application/json; charset=utf-8")
                .header("User-Agent", "ShoesProject-Webhook/1.0")
                .header("X-ShoesProject-Event", event.event())
                .header("X-ShoesProject-Delivery", event.id())
                .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
        config.secret().filter(s -> !s.isBlank())
                .ifPresent(s -> req.header("X-ShoesProject-Signature", "sha256=" + hmac(s, body)));
        return attempt(req.build(), event, 1);
    }

    private CompletableFuture<Integer> attempt(HttpRequest request, WebhookEvent event, int n) {
        return http.sendAsync(request, HttpResponse.BodyHandlers.discarding())
                .thenApply(HttpResponse::statusCode)
                .exceptionally(e -> {
                    LOG.warnf("Webhook %s (intento %d): %s", event.event(), n, e.getMessage());
                    return -1;
                })
                .thenCompose(status -> {
                    if (status >= 200 && status < 300) {
                        LOG.debugf("Webhook %s entregado (%d)", event.event(), status);
                        return CompletableFuture.completedFuture(status);
                    }
                    // 4xx (salvo 408/429) no se reintenta: es un problema de configuración del receptor
                    boolean retryable = status < 0 || status >= 500 || status == 408 || status == 429;
                    if (!retryable || n >= config.maxAttempts()) {
                        LOG.errorf("Webhook %s NO entregado tras %d intento(s); último estado %d", event.event(), n, status);
                        return CompletableFuture.completedFuture(status);
                    }
                    long delay = (long) Math.pow(3, n); // 3 s, 9 s, …
                    return CompletableFuture.supplyAsync(() -> null,
                                    CompletableFuture.delayedExecutor(delay, TimeUnit.SECONDS))
                            .thenCompose(x -> attempt(request, event, n + 1));
                });
    }

    private boolean wanted(String event) {
        return config.events().contains("*") || config.events().contains(event);
    }

    static String hmac(String secret, String body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo firmar el webhook", e);
        }
    }
}
