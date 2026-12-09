package pe.shoesproject.sales.application.dto;

import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public record OrderResponseDto(
        Long id,
        String code,
        Long customerId,
        String customerName,
        String customerDocument,
        String customerAddress,
        OrderStatus status,
        SaleDocumentType documentType,
        String documentCode,
        LocalDate issueDate,
        BigDecimal taxable,
        BigDecimal exempt,
        BigDecimal unaffected,
        BigDecimal igv,
        BigDecimal discount,
        BigDecimal total,
        String notes,
        OrderChannel channel,
        pe.shoesproject.purchasing.domain.entities.PaymentCondition paymentCondition,
        LocalDate dueDate,
        BigDecimal paid,
        BigDecimal balance,
        List<OrderStatus> nextStatuses,
        LocalDateTime createdAt,
        List<Item> items,
        List<Installment> installments) {

    /** Cuota con lo cobrado aplicado en cascada; {@code status}: PAGADA, PARCIAL, PENDIENTE o VENCIDA. */
    public record Installment(Integer number, LocalDate dueDate, BigDecimal amount, BigDecimal paid, BigDecimal balance,
                              String status, long daysOverdue) {
    }

    /** {@code lots}: de qué lotes salió (solo en el detalle de la venta). */
    public record Item(Long baleId, String baleCode, String baleName, Integer quantity,
                       BigDecimal listPrice, BigDecimal unitPrice, BigDecimal subtotal, String taxAffectationCode,
                       BigDecimal igv, List<SoldLot> lots) {
    }

    public record SoldLot(Long lotId, String code, LocalDate expiresAt, int quantity, boolean returned) {
    }
}
