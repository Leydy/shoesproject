package pe.shoesproject.sales.application.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.sales.domain.entities.OrderStatus;

/**
 * Cambio de estado. Al pasar a PAGADO con saldo pendiente se registra el cobro del saldo con
 * {@code paymentMethod} (obligatorio en ese caso) y {@code reference}.
 */
public record StatusChangeDto(@NotNull OrderStatus status, PaymentMethod paymentMethod, @Size(max = 60) String reference) {
}
