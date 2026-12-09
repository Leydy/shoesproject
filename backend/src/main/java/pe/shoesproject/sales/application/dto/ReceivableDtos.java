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
            PaymentMethod method,
            @Size(max = 60) String reference,
            @Size(max = 255) String notes,
            /** Forma de pago configurada; sin ella se usa la primera activa del tipo {@code method}. */
            Long paymentMethodId) {
    }

    public record ReceiptResponse(
            Long id, String code, Long orderId, String orderCode, String customerName, LocalDate receiptDate,
            BigDecimal amount, PaymentMethod method, String reference, String notes, boolean active, LocalDateTime createdAt) {
    }

    public record ReceivableOrder(
            Long orderId, String orderCode, String documentCode, LocalDate issueDate, PaymentCondition paymentCondition, LocalDate dueDate,
            OrderStatus status, BigDecimal total, BigDecimal paid, BigDecimal balance, long daysOverdue,
            List<ReceiptResponse> receipts) {
    }

    public record ReceivableCustomer(
            Long customerId, String customerName, String documentNumber, String phone,
            BigDecimal total, BigDecimal current, BigDecimal overdue1to30, BigDecimal overdue31to60,
            BigDecimal overdueOver60, List<ReceivableOrder> orders,
            /** Cuotas con saldo, próxima a vencer, mayor atraso en días y monto vencido. */
            int pendingInstallments, LocalDate nextDueDate, long maxDaysLate, BigDecimal overdue) {
    }

    /** Una cuota por cobrar en el calendario de cobros. */
    public record ScheduledReceivable(Long orderId, String orderCode, String document, Long customerId, String customerName,
                                      String customerPhone, Integer number, Integer of, LocalDate dueDate, BigDecimal amount,
                                      BigDecimal balance, String status, Long daysOverdue) {
    }

    public record CollectLine(@NotNull Long paymentMethodId,
                              @NotNull @DecimalMin("0.01") @Digits(integer = 10, fraction = 2) BigDecimal amount,
                              @Size(max = 60) String reference) {
    }

    /** Cobro a un cliente con una o varias formas de pago; se aplica a sus cuotas de la que vence antes a la última. */
    public record CustomerCollectRequest(@NotNull @PastOrPresent LocalDate receiptDate,
                                         @NotEmpty @Size(max = 10) @jakarta.validation.Valid List<CollectLine> payments,
                                         @Size(max = 255) String notes) {
    }

    public record CustomerCollectResult(Long customerId, String customerName, BigDecimal collected, BigDecimal balance,
                                        List<ReceiptResponse> receipts) {
    }

    /** Estado de cuenta de un cliente (o todos): lo que debe (debe, cuenta 12) y lo que pagó (haber). */
    public record CustomerLedger(LocalDate from, LocalDate to, BigDecimal openingBalance, List<CustomerLedgerDebt> debts,
                                 List<CustomerLedgerReceipt> receipts, BigDecimal totalDebts, BigDecimal totalReceipts,
                                 BigDecimal closingBalance, BigDecimal systemBalance, boolean balanced, BigDecimal overdue,
                                 long maxDaysLate) {
    }

    public record CustomerLedgerDebt(Long orderId, String orderCode, Long customerId, String customerName, String document,
                                     LocalDate issueDate, LocalDate dueDate, Integer number, Integer of, boolean advance,
                                     BigDecimal amount, BigDecimal paid, BigDecimal balance, LocalDate paidOn, long daysLate,
                                     String status, List<CustomerLedgerPart> payments) {
    }

    /** Parte de un cobro aplicada a una cuota: con qué forma de pago se pagó. */
    public record CustomerLedgerPart(String receiptCode, LocalDate receiptDate, String method, String reference, BigDecimal amount) {
    }

    public record CustomerLedgerReceipt(Long id, String code, LocalDate receiptDate, Long orderId, String orderCode,
                                        Long customerId, String customerName, String method, String reference, BigDecimal amount,
                                        String appliedTo, long daysLate, boolean active) {
    }

    public record Receivables(BigDecimal totalDue, BigDecimal totalOverdue, BigDecimal dueNext7Days,
                              List<ReceivableCustomer> customers) {
    }
}
