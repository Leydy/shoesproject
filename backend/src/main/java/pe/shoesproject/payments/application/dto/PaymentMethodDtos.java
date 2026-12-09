package pe.shoesproject.payments.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;

/** DTOs de formas de pago. */
public final class PaymentMethodDtos {

    private PaymentMethodDtos() {
    }

    public record PaymentMethodRequest(
            @NotBlank @Size(max = 60) String name,
            @NotNull PaymentMethod kind,
            Boolean requiresReference,
            @Min(0) @Max(999) Integer sortOrder,
            Boolean active) {
    }

    public record PaymentMethodResponse(Long id, String name, PaymentMethod kind, boolean requiresReference,
                                        int sortOrder, boolean active, long uses) {
    }

    /** ¿El n.° de operación ya se usó con esta forma de pago? */
    public record ReferenceCheck(String reference, boolean exists, String usedIn, String message) {
    }
}
