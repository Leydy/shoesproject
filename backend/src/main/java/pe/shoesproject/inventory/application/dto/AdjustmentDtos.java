package pe.shoesproject.inventory.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Ajustes de inventario (ingresos sin compra y salidas sin venta). */
public final class AdjustmentDtos {

    private AdjustmentDtos() {
    }

    /** Lote en que entra parte de una línea de ingreso (como en compras). Código vacío = automático. */
    public record InLot(@Size(max = 40) @Pattern(regexp = "^$|^[A-Za-z0-9][A-Za-z0-9._/-]*$", message = "El lote solo admite letras, números y . _ / -") String code,
                        @NotNull @Min(1) @Max(10000) Integer quantity,
                        LocalDate expiresAt) {
    }

    /** De qué lote sale parte de una línea de salida (como en ventas); lo no elegido sale del que vence antes. */
    public record OutLot(@NotNull Long lotId, @NotNull @Min(1) Integer quantity) {
    }

    public record ItemRequest(@NotNull Long baleId,
                              @NotNull @Min(1) @Max(10000) Integer quantity,
                              /** Solo ingresos: costo unitario (vacío = costo promedio vigente). */
                              @DecimalMin("0.00") @Digits(integer = 10, fraction = 4) BigDecimal unitCost,
                              @Valid @Size(max = 50) List<InLot> lots,
                              @Valid @Size(max = 50) List<OutLot> picks) {
    }

    public record AdjustmentRequest(@NotBlank @Pattern(regexp = "E|S", message = "Tipo: E (ingreso) o S (salida)") String direction,
                                    @NotBlank @Size(max = 30) String reason,
                                    @Size(max = 500) String notes,
                                    @NotEmpty @Size(max = 100) List<@Valid ItemRequest> items) {
    }

    public record ItemResponse(Long baleId, String baleCode, String baleName, Integer quantity, BigDecimal unitCost,
                               BigDecimal total, String lots) {
    }

    public record AdjustmentResponse(Long id, String code, String direction, String reason, String reasonLabel,
                                     LocalDate adjustmentDate, String notes, Long branchId, String branchName,
                                     Integer totalUnits, BigDecimal totalCost, String createdBy, LocalDateTime createdAt,
                                     List<ItemResponse> items) {
    }

    public record AdjustmentStats(long count, long ins, long outs, long unitsIn, long unitsOut, BigDecimal costIn,
                                  BigDecimal costOut) {
    }

    /** Motivo de ajuste con su tipo (E/S). */
    public record Reason(String code, String direction, String label) {
    }
}
