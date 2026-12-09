package pe.shoesproject.purchasing.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import pe.shoesproject.purchasing.domain.entities.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs de proveedores, compras, pagos y cuentas por pagar. */
public final class PurchasingDtos {

    private PurchasingDtos() {
    }

    // ------------------------------------------------------------ proveedores

    public record SupplierRequest(
            @NotBlank @Pattern(regexp = "\\d{8}|\\d{11}", message = "RUC (11 dígitos) o DNI (8)") String documentNumber,
            @NotBlank @Size(max = 150) String name,
            @Size(max = 150) String contactName,
            @Size(max = 30) String phone,
            @Email @Size(max = 150) String email,
            @Size(max = 255) String address,
            @NotNull @Min(0) @Max(365) Integer creditDays,
            Boolean active) {
    }

    public record SupplierResponse(
            Long id, String documentNumber, String name, String contactName, String phone, String email, String address,
            Integer creditDays, boolean active, BigDecimal balanceDue, long purchases) {
    }

    // ------------------------------------------------------------ compras

    public record PurchaseItemRequest(
            @NotNull Long baleId,
            @NotNull @Min(1) @Max(10000) Integer quantity,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 4) BigDecimal unitCost,
            /** Solo productos con control por lotes: código del lote (vacío = se genera solo) y vencimiento. */
            @Size(max = 40) String lotCode,
            LocalDate expiresAt) {
    }

    /** Cuota del calendario de pago (compras al crédito). */
    public record InstallmentRequest(
            @NotNull LocalDate dueDate,
            @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount) {
    }

    public record PurchaseRequest(
            @NotNull Long supplierId,
            @NotNull DocumentType documentType,
            @Size(max = 40) String documentNumber,
            @NotNull @PastOrPresent LocalDate issueDate,
            @NotNull PaymentCondition paymentCondition,
            /** Solo crédito; vacío = fecha de emisión + días de crédito del proveedor. */
            LocalDate dueDate,
            /** Solo contado: cómo se pagó. */
            PaymentMethod paymentMethod,
            @Size(max = 60) String paymentReference,
            @Size(max = 500) String notes,
            @NotEmpty @Size(max = 100) List<@Valid PurchaseItemRequest> items,
            /** Solo crédito: cuotas que suman el total. Vacío = una sola cuota al vencimiento. */
            @Size(max = 60) List<@Valid InstallmentRequest> installments) {
    }

    /** Estado de una cuota según lo pagado de la compra (aplicado de la más antigua a la más nueva). */
    public enum InstallmentStatus { PAGADA, PARCIAL, PENDIENTE, VENCIDA }

    public record InstallmentResponse(Integer number, LocalDate dueDate, BigDecimal amount, BigDecimal paid,
                                      BigDecimal balance, InstallmentStatus status, Long daysOverdue) {
    }

    /** Una cuota pendiente en el calendario de pagos a proveedores. */
    public record ScheduledInstallment(Long purchaseId, String purchaseCode, Long supplierId, String supplierName,
                                       String supplierPhone, String document, Integer number, Integer of,
                                       LocalDate dueDate, BigDecimal amount, BigDecimal balance,
                                       InstallmentStatus status, Long daysOverdue) {
    }

    public record PurchaseItemResponse(Long baleId, String baleCode, String baleName, Integer quantity,
                                       BigDecimal unitCost, BigDecimal subtotal, String lotCode, LocalDate expiresAt) {
    }

    public record PaymentResponse(Long id, String code, Long purchaseId, String purchaseCode, String supplierName,
                                  LocalDate paymentDate, BigDecimal amount, PaymentMethod method, String reference,
                                  String notes, boolean active, LocalDateTime createdAt) {
    }

    public record PurchaseResponse(
            Long id, String code, Long supplierId, String supplierName, String supplierDocument,
            DocumentType documentType, String documentNumber, LocalDate issueDate, PaymentCondition paymentCondition,
            LocalDate dueDate, BigDecimal subtotal, BigDecimal igv, BigDecimal total, BigDecimal paid, BigDecimal balance, PurchaseStatus status,
            Long daysOverdue, String notes, LocalDateTime createdAt, List<PurchaseItemResponse> items,
            List<PaymentResponse> payments, List<InstallmentResponse> installments, Long branchId, String branchName) {
    }

    // ------------------------------------------------------------ pagos

    public record PaymentRequest(
            @NotNull @PastOrPresent LocalDate paymentDate,
            @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
            @NotNull PaymentMethod method,
            @Size(max = 60) String reference,
            @Size(max = 255) String notes) {
    }

    // ------------------------------------------------------------ cuentas por pagar

    /** Deuda con un proveedor, con antigüedad (aging) de saldos. */
    public record PayableSupplier(
            Long supplierId, String supplierName, String documentNumber, String phone,
            BigDecimal total, BigDecimal current, BigDecimal overdue1to30, BigDecimal overdue31to60,
            BigDecimal overdueOver60, List<PurchaseResponse> purchases) {
    }

    public record Payables(BigDecimal totalDue, BigDecimal totalOverdue, BigDecimal dueNext7Days,
                           List<PayableSupplier> suppliers) {
    }
}
