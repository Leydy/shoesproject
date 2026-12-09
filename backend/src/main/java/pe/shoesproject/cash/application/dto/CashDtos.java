package pe.shoesproject.cash.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.cash.domain.entities.CashMovementType;
import pe.shoesproject.cash.domain.entities.CashSessionStatus;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/** DTOs de caja y arqueo. */
public final class CashDtos {

    private CashDtos() {
    }

    public record OpenRequest(@NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal openingAmount,
                              @Size(max = 500) String notes) {
    }

    /** Arqueo: lo contado (total) y, opcionalmente, el detalle por denominación. */
    public record CloseRequest(@NotNull @DecimalMin("0.00") @Digits(integer = 12, fraction = 2) BigDecimal countedCash,
                               @Size(max = 500) String countDetail,
                               @Size(max = 500) String notes) {
    }

    /** Gasto (clase 6) o ingreso (clase 7) registrado en caja. */
    public record MovementRequest(
            @NotNull CashMovementType type,
            @NotNull PaymentMethod method,
            @NotNull @DecimalMin("0.01") @Digits(integer = 12, fraction = 2) BigDecimal amount,
            @NotBlank @Size(max = 200) String description,
            @Size(max = 60) String reference,
            @Size(max = 10) String accountCode,
            /** Destino del gasto: "94" administración o "95" ventas. */
            @Pattern(regexp = "94|95") String destination) {
    }

    public record MovementResponse(
            Long id, LocalDateTime date, CashMovementType type, String direction, PaymentMethod method, BigDecimal amount,
            String description, String reference, String sourceRef, String accountCode, String createdBy, boolean active) {
    }

    public record SessionResponse(
            Long id, String code, CashSessionStatus status, LocalDateTime openedAt, String openedBy,
            BigDecimal openingAmount, LocalDateTime closedAt, String closedBy, BigDecimal expectedCash,
            BigDecimal countedCash, BigDecimal difference, String countDetail, String notes,
            BigDecimal cashIn, BigDecimal cashOut, BigDecimal currentCash,
            /** Totales por medio de pago: ingresos − egresos. */
            Map<PaymentMethod, BigDecimal> netByMethod,
            Map<CashMovementType, BigDecimal> totalsByType,
            List<MovementResponse> movements,
            Long branchId, String branchName) {
    }

    // ------------------------------------------------------------ reporte de cajas por día

    /** Un día del mes en el reporte: cuántos turnos hubo y cómo cerraron. */
    public record DaySummary(LocalDate date, int sessions, int open, BigDecimal income, BigDecimal outcome,
                             BigDecimal difference) {
    }

    /**
     * Reporte de un día: todos los turnos abiertos ese día (de una sucursal o de todas) con su arqueo y movimientos,
     * los totales del día y el resumen de cada día del mes para navegar.
     */
    public record DayReport(
            LocalDate date, Long branchId, int sessions, int closed, int open,
            BigDecimal openingAmount, BigDecimal cashIn, BigDecimal cashOut, BigDecimal expectedCash,
            BigDecimal countedCash, BigDecimal difference,
            /** Ingresos y egresos de todos los medios de pago. */
            BigDecimal income, BigDecimal outcome,
            Map<PaymentMethod, BigDecimal> netByMethod,
            Map<CashMovementType, BigDecimal> totalsByType,
            List<SessionResponse> sessionList,
            List<DaySummary> month) {
    }
}
