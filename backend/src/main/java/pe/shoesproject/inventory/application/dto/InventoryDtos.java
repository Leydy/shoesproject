package pe.shoesproject.inventory.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.inventory.domain.entities.MovementType;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs del kardex valorizado, inventario y utilidad. */
public final class InventoryDtos {

    private InventoryDtos() {
    }

    /** Línea del kardex en formato de columnas Entradas / Salidas / Saldo. */
    public record KardexLine(
            Long id, LocalDateTime date, MovementType type, String typeLabel, String documentRef, String description,
            Integer inQty, BigDecimal inUnitCost, BigDecimal inTotal,
            Integer outQty, BigDecimal outUnitCost, BigDecimal outTotal,
            Integer balanceQty, BigDecimal balanceUnitCost, BigDecimal balanceTotal, String createdBy) {
    }

    public record Kardex(
            Long baleId, String baleCode, String baleName, String method, boolean opened,
            LocalDate from, LocalDate to,
            Integer previousQty, BigDecimal previousUnitCost, BigDecimal previousTotal,
            List<KardexLine> lines,
            Integer totalInQty, BigDecimal totalIn, Integer totalOutQty, BigDecimal totalOut,
            Integer finalQty, BigDecimal finalUnitCost, BigDecimal finalTotal) {
    }

    /** Fila del inventario valorizado. */
    public record ValuationRow(
            Long baleId, String code, String name, String categoryName, boolean active, boolean opened,
            Integer physicalQty, Integer reservedQty, Integer availableQty,
            BigDecimal unitCost, BigDecimal totalCost, BigDecimal salePrice, BigDecimal potentialMargin) {
    }

    public record Valuation(List<ValuationRow> rows, BigDecimal totalCost, BigDecimal totalAtSalePrice,
                            int openedCount, int pendingOpeningCount) {
    }

    public record OpeningRequest(@NotNull Long baleId, @NotNull @DecimalMin("0.00") @Digits(integer = 10, fraction = 4) BigDecimal unitCost) {
    }

    public record AdjustmentRequest(
            @NotNull Long baleId,
            @NotNull MovementType type,
            @NotNull @Min(1) Integer quantity,
            @DecimalMin("0.00") @Digits(integer = 10, fraction = 4) BigDecimal unitCost,
            @NotBlank @Size(max = 200) String reason) {
    }

    /** Utilidad bruta de un periodo: ventas netas − costo de ventas (kardex). */
    public record Profit(
            LocalDate from, LocalDate to, long orders, BigDecimal netSales, BigDecimal costOfSales,
            BigDecimal grossProfit, BigDecimal marginPercent, BigDecimal salesWithoutCost, List<ProfitByBale> byBale) {
    }

    public record ProfitByBale(Long baleId, String code, String name, int quantity, BigDecimal sales, BigDecimal cost,
                               BigDecimal profit) {
    }
}
