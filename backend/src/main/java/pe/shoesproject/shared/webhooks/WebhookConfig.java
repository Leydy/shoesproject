package pe.shoesproject.shared.webhooks;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;

import java.util.List;
import java.util.Optional;

/** {@code app.webhook.*}: a dónde y qué eventos enviar (p. ej. un Webhook node de n8n). */
@ConfigMapping(prefix = "app.webhook")
public interface WebhookConfig {

    /** URL del webhook. Sin valor = webhooks desactivados. */
    Optional<String> url();

    /** Secreto para firmar el cuerpo (HMAC-SHA256 en la cabecera X-ShoesProject-Signature). */
    Optional<String> secret();

    /** Eventos a enviar; {@code *} = todos. */
    @WithDefault("*")
    List<String> events();

    @WithDefault("3")
    int maxAttempts();

    @WithDefault("10")
    int timeoutSeconds();
}
