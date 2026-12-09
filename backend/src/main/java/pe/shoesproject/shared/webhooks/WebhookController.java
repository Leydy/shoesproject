package pe.shoesproject.shared.webhooks;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** Estado del webhook y envío de prueba (para conectar n8n). */
@Path("/api/v1/webhooks")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Webhooks (n8n)")
public class WebhookController {

    @Inject
    WebhookConfig config;

    @Inject
    WebhookDispatcher dispatcher;

    public record Status(boolean enabled, String url, boolean signed, List<String> events, List<String> available) {
    }

    @GET
    public ApiResponse<Status> status() {
        return ApiResponse.success("Webhook", new Status(dispatcher.enabled(), config.url().map(WebhookController::mask).orElse(null),
                config.secret().filter(s -> !s.isBlank()).isPresent(), config.events(), WebhookEvents.ALL));
    }

    /** Envía un evento {@code webhook.ping} y espera la respuesta del receptor. */
    @POST
    @Path("/test")
    public ApiResponse<Map<String, Object>> test() throws Exception {
        if (!dispatcher.enabled()) {
            throw new BusinessException("Configura N8N_WEBHOOK_URL (app.webhook.url) para activar el webhook");
        }
        int status = dispatcher.send(WebhookEvent.of(WebhookEvents.PING, Map.of("message", "Prueba desde ShoesProject")))
                .get(config.timeoutSeconds() * (long) config.maxAttempts() + 30, TimeUnit.SECONDS);
        boolean ok = status >= 200 && status < 300;
        return ApiResponse.success(ok ? "Webhook entregado" : "El receptor no aceptó el webhook",
                Map.of("delivered", ok, "httpStatus", status));
    }

    /** Oculta la ruta (puede contener tokens): https://n8n.midominio.com/webhook/… */
    private static String mask(String url) {
        int i = url.indexOf("/webhook");
        return i > 0 ? url.substring(0, i) + "/webhook…" : url.replaceAll("(https?://[^/]+).*", "$1/…");
    }
}
