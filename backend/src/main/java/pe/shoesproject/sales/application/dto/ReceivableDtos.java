package pe.shoesproject.sales.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.purchasing.domain.entities.PaymentCondition;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.sales.domain.entities.OrderStatus;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs de cobranzas y cuentas por cobrar. */
public final class ReceivableDtos {

    private ReceivableDtos() {
    }

    public record ReceiptRequest(
            @NotNull @PastOrPresent LocalDate receiptDate,
            @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
            @NotNull PaymentMethod method,
            @Size(max = 60) String reference,
            @Size(max = 255) String notes) {
    }

    public record ReceiptResponse(
            Long id, String code, Long orderId, String orderCode, String customerName, LocalDate receiptDate,
            BigDecimal amount, PaymentMethod method, String reference, String notes, boolean active, LocalDateTime createdAt) {
    }

    public record ReceivableOrder(
            Long orderId, String orderCode, LocalDate issueDate, PaymentCondition paymentCondition, LocalDate dueDate,
            OrderStatus status, BigDecimal total, BigDecimal paid, BigDecimal balance, long daysOverdue,
            List<ReceiptResponse> receipts) {
    }

    public record ReceivableCustomer(
            Long customerId, String customerName, String documentNumber, String phone,
            BigDecimal total, BigDecimal current, BigDecimal overdue1to30, BigDecimal overdue31to60,
            BigDecimal overdueOver60, List<ReceivableOrder> orders) {
    }

    public record Receivables(BigDecimal totalDue, BigDecimal totalOverdue, BigDecimal dueNext7Days,
                              List<ReceivableCustomer> customers) {
    }
}
