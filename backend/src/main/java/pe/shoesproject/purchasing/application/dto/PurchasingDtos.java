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

    /** Resultado de verificar un RUC/DNI: si es válido y si ya está registrado en la empresa. */
    public record DocumentCheck(String documentNumber, String type, boolean valid, String message,
                                boolean exists, Long supplierId, String supplierName) {
    }

    /** Indicadores de la pantalla de proveedores. */
    public record SupplierStats(long total, long active, long inactive, long withBalance, BigDecimal balanceDue) {
    }

    // ------------------------------------------------------------ compras

    public record PurchaseItemRequest(
            @NotNull Long baleId,
            @NotNull @Min(1) @Max(10000) Integer quantity,
            @NotNull @DecimalMin(value = "0.01") @Digits(integer = 10, fraction = 4) BigDecimal unitCost,
            /** Solo productos con control por lotes: código del lote (vacío = se genera solo) y vencimiento. */
            @Size(max = 40) String lotCode,
            LocalDate expiresAt,
            /** Afectación IGV de la línea; vacío = la del fardo. */
            @Pattern(regexp = "\\d{2}", message = "Código de afectación de 2 dígitos") String taxAffectationCode,
            /** Lotes en que entra la línea (suman la cantidad). Con lotes, el fardo pasa a controlarse por lotes. */
            @Valid @Size(max = 50) List<PurchaseLotRequest> lots) {
    }

    /** Un lote de una línea de compra: código (vacío = correlativo automático), cantidad y vencimiento opcional. */
    public record PurchaseLotRequest(
            @Size(max = 40) @Pattern(regexp = "^[A-Za-z0-9][A-Za-z0-9._/-]*$", message = "El lote solo admite letras, números y . _ / -") String code,
            @NotNull @Min(1) @Max(10000) Integer quantity,
            LocalDate expiresAt) {
    }

    public record PurchaseLotResponse(Long id, String code, Integer quantity, LocalDate expiresAt) {
    }

    /** Un pago dentro de la compra: se puede pagar con varias formas (ej. Plin 20 + Efectivo 20 + Yape 60). */
    public record PurchasePaymentRequest(
            @NotNull Long paymentMethodId,
            @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
            @Size(max = 60) String reference) {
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
            @Size(max = 60) List<@Valid InstallmentRequest> installments,
            /** Contado: pagos que suman el total. Crédito: adelanto opcional (menor al total). */
            @Size(max = 20) List<@Valid PurchasePaymentRequest> payments) {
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
                                       BigDecimal unitCost, BigDecimal subtotal, String lotCode, LocalDate expiresAt,
                                       String taxAffectationCode, BigDecimal igv, List<PurchaseLotResponse> lots) {
    }

    /** Totales del comprobante según SUNAT: operaciones gravadas, exoneradas, inafectas y de exportación. */
    public record TaxSummary(BigDecimal taxed, BigDecimal exempt, BigDecimal unaffected, BigDecimal export, BigDecimal igv) {
    }

    public record PaymentResponse(Long id, String code, Long purchaseId, String purchaseCode, String supplierName,
                                  LocalDate paymentDate, BigDecimal amount, PaymentMethod method, String reference,
                                  String notes, boolean active, LocalDateTime createdAt,
                                  Long paymentMethodId, String paymentMethodName) {
    }

    public record PurchaseResponse(
            Long id, String code, Long supplierId, String supplierName, String supplierDocument,
            DocumentType documentType, String documentNumber, LocalDate issueDate, PaymentCondition paymentCondition,
            LocalDate dueDate, BigDecimal subtotal, BigDecimal igv, BigDecimal total, BigDecimal paid, BigDecimal balance, PurchaseStatus status,
            Long daysOverdue, String notes, LocalDateTime createdAt, List<PurchaseItemResponse> items,
            List<PaymentResponse> payments, List<InstallmentResponse> installments, Long branchId, String branchName,
            TaxSummary taxSummary) {
    }

    // ------------------------------------------------------------ pagos

    public record PaymentRequest(
            @NotNull @PastOrPresent LocalDate paymentDate,
            @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
            /** Tipo antiguo (se usa la primera forma activa de ese tipo); mejor enviar paymentMethodId. */
            PaymentMethod method,
            @Size(max = 60) String reference,
            @Size(max = 255) String notes,
            Long paymentMethodId) {
    }

    // ------------------------------------------------------------ cuentas por pagar

    /** Deuda con un proveedor, con antigüedad (aging) de saldos. */
    public record PayableSupplier(
            Long supplierId, String supplierName, String documentNumber, String phone,
            BigDecimal total, BigDecimal current, BigDecimal overdue1to30, BigDecimal overdue31to60,
            BigDecimal overdueOver60, List<PurchaseResponse> purchases,
            /** Cuotas con saldo, próxima a vencer, mayor atraso en días y monto vencido. */
            int pendingInstallments, LocalDate nextDueDate, long maxDaysLate, BigDecimal overdue) {
    }

    public record Payables(BigDecimal totalDue, BigDecimal totalOverdue, BigDecimal dueNext7Days,
                           List<PayableSupplier> suppliers) {
    }

    /** Página de compras con los totales de todo lo filtrado (sin anuladas). */
    public record PurchasePage(List<PurchaseResponse> content, int page, int size, long totalElements, int totalPages,
                               BigDecimal sumTotal, BigDecimal sumBalance) {
    }

    public record PurchaseStats(long monthCount, BigDecimal monthTotal, long openCount, BigDecimal openBalance,
                                long overdueCount, BigDecimal overdueBalance, long soonCount, BigDecimal soonBalance) {
    }

    /** Pago a un proveedor con una o varias formas de pago; se aplica a sus cuotas de la más antigua a la más nueva. */
    public record SupplierPayRequest(
            @NotNull @PastOrPresent LocalDate paymentDate,
            @NotEmpty @Size(max = 10) @Valid List<PurchasePaymentRequest> payments,
            @Size(max = 255) String notes) {
    }

    public record SupplierPayResult(Long supplierId, String supplierName, BigDecimal paid, BigDecimal balance,
                                    List<PaymentResponse> payments) {
    }

    /** Estado de cuenta con un proveedor (o todos), en dos columnas: lo que se debe (haber) y lo que se pagó (debe). */
    public record Ledger(LocalDate from, LocalDate to, BigDecimal openingBalance, List<LedgerDebt> debts,
                         List<LedgerPayment> payments, BigDecimal totalDebts, BigDecimal totalPayments,
                         BigDecimal closingBalance, BigDecimal systemBalance, boolean balanced, BigDecimal overdue,
                         long maxDaysLate) {
    }

    /** Una deuda (cuota) del estado de cuenta, con cuándo se terminó de pagar y sus días de atraso. */
    public record LedgerDebt(Long purchaseId, String purchaseCode, Long supplierId, String supplierName, String document,
                             LocalDate issueDate, LocalDate dueDate, Integer number, Integer of, boolean advance,
                             BigDecimal amount, BigDecimal paid, BigDecimal balance, LocalDate paidOn, long daysLate,
                             String status, List<LedgerDebtPayment> payments) {
    }

    /** Parte de un pago aplicada a una cuota: con qué forma de pago se pagó. */
    public record LedgerDebtPayment(String paymentCode, LocalDate paymentDate, String method, String reference,
                                    BigDecimal amount) {
    }

    /** Un pago del estado de cuenta: a qué cuotas se aplicó y con cuántos días de atraso se pagó. */
    public record LedgerPayment(Long id, String code, LocalDate paymentDate, Long purchaseId, String purchaseCode,
                                Long supplierId, String supplierName, String method, String reference, BigDecimal amount,
                                String appliedTo, long daysLate, boolean active) {
    }
}
