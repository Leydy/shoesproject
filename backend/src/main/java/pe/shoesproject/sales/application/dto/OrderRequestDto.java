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
 * {@code payments}: cobros registrados en el mismo momento (pueden ser varios medios; al crédito, pago inicial).
 * {@code installments}: al crédito, calendario de cuotas del saldo (vacío = una sola cuota al {@code dueDate}).
 */
public record OrderRequestDto(
        @NotNull Long customerId,
        @Size(max = 500) String notes,
        @NotEmpty List<@Valid Item> items,
        PaymentCondition paymentCondition,
        LocalDate dueDate,
        SaleDocumentType documentType,
        Long seriesId,
        List<@Valid Payment> payments,
        List<@Valid Installment> installments) {

    public OrderRequestDto(Long customerId, String notes, List<Item> items) {
        this(customerId, notes, items, PaymentCondition.CONTADO, null, null, null, null, null);
    }

    public OrderRequestDto(Long customerId, String notes, List<Item> items, PaymentCondition paymentCondition, LocalDate dueDate,
                           SaleDocumentType documentType, Long seriesId, List<Payment> payments) {
        this(customerId, notes, items, paymentCondition, dueDate, documentType, seriesId, payments, null);
    }

    /**
     * {@code unitPrice} vacío = precio que rige (lista de precios vigente o precio del fardo, con IGV).
     * {@code lots}: de qué lotes sale (opcional); lo que no se elija sale solo del que vence antes.
     * {@code taxAffectationCode}: afectación del IGV (vacío = la del fardo).
     */
    public record Item(@NotNull Long baleId, @NotNull @Min(1) Integer quantity,
                       @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal unitPrice,
                       List<@Valid LotPick> lots,
                       @Size(max = 2) String taxAffectationCode) {

        public Item(Long baleId, Integer quantity) {
            this(baleId, quantity, null, null, null);
        }

        public Item(Long baleId, Integer quantity, BigDecimal unitPrice) {
            this(baleId, quantity, unitPrice, null, null);
        }

        public Item(Long baleId, Integer quantity, BigDecimal unitPrice, List<LotPick> lots) {
            this(baleId, quantity, unitPrice, lots, null);
        }
    }

    public record LotPick(@NotNull Long lotId, @NotNull @Min(1) Integer quantity) {
    }

    /** {@code paymentMethodId}: forma de pago configurada; sin ella se usa la primera activa del tipo {@code method}. */
    public record Payment(PaymentMethod method,
                          @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
                          @Size(max = 60) String reference,
                          Long paymentMethodId) {

        public Payment(PaymentMethod method, BigDecimal amount, String reference) {
            this(method, amount, reference, null);
        }
    }

    public record Installment(@NotNull LocalDate dueDate,
                              @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount) {
    }
}
