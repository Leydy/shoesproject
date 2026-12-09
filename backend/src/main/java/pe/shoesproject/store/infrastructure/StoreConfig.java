package pe.shoesproject.store.infrastructure;

import io.smallrye.config.ConfigMapping;

import java.util.List;

/** Datos públicos de la tienda ({@code app.store.*} en application.yml). */
@ConfigMapping(prefix = "app.store")
public interface StoreConfig {
    String name();

    String slogan();

    /** Razón social y RUC del emisor (salen en el comprobante impreso). */
    java.util.Optional<String> legalName();

    java.util.Optional<String> ruc();

    String whatsapp();

    String phone();

    String email();

    String address();

    String hours();

    List<String> paymentMethods();

    String shipping();

    int reservationHours();
}
