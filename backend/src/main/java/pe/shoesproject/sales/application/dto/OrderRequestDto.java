package pe.shoesproject.sales.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import pe.shoesproject.purchasing.domain.entities.PaymentCondition;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Nueva venta. {@code paymentCondition} vacío = CONTADO; al crédito, {@code dueDate} vacío = 30 días.
 * {@code documentType} vacío = nota de venta; {@code seriesId} vacío = serie por defecto del tipo.
 * {@code payments}: cobros registrados en el mismo momento (pueden ser varios medios; al crédito, cuota inicial).
 */
public record OrderRequestDto(
        @NotNull Long customerId,
        @Size(max = 500) String notes,
        @NotEmpty List<@Valid Item> items,
        PaymentCondition paymentCondition,
        LocalDate dueDate,
        SaleDocumentType documentType,
        Long seriesId,
        List<@Valid Payment> payments) {

    public OrderRequestDto(Long customerId, String notes, List<Item> items) {
        this(customerId, notes, items, PaymentCondition.CONTADO, null, null, null, null);
    }

    /** {@code unitPrice} vacío = precio de lista del fardo (con IGV). */
    public record Item(@NotNull Long baleId, @NotNull @Min(1) Integer quantity,
                       @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal unitPrice) {

        public Item(Long baleId, Integer quantity) {
            this(baleId, quantity, null);
        }
    }

    public record Payment(@NotNull PaymentMethod method,
                          @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
                          @Size(max = 60) String reference) {
    }
}
