package pe.shoesproject.pricing.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Listas de precios: cabecera, grilla de precios por producto/lote y guardado por lotes de celdas. */
public final class PricingDtos {

    private PricingDtos() {
    }

    public enum PriceListStatus { VIGENTE, PROGRAMADA, VENCIDA, INACTIVA }

    public record PriceListRequest(
            @NotBlank(message = "Ponle un nombre a la lista") @Size(max = 120) String name,
            @NotNull(message = "Indica desde cuándo rige") LocalDate startDate,
            LocalDate endDate,
            @Size(max = 255) String notes,
            Boolean active,
            /** Copiar los precios de otra lista al crear. */
            Long copyFromId) {
    }

    public record PriceListRow(Long id, String code, String name, LocalDate startDate, LocalDate endDate, String notes,
                               boolean active, PriceListStatus status, long products, long lots,
                               List<String> overlapsWith) {
    }

    /** Lote de un producto con lo que costó en su compra. */
    public record GridLot(Long lotId, String code, Long purchaseId, String purchaseCode, String supplierName,
                          LocalDate receivedDate, LocalDate expiresAt, BigDecimal unitCost, BigDecimal unitCostWithIgv,
                          int initialQty, int stock, BigDecimal price) {
    }

    /** Un producto: costos sacados de las compras y su precio en la lista (null = sin precio aún). */
    public record GridRow(Long baleId, String baleCode, String baleName, String categoryName, String grade,
                          String taxAffectationCode, boolean lotControl, BigDecimal basePrice, int stock,
                          BigDecimal lastCost, BigDecimal lastCostWithIgv, LocalDate lastPurchaseDate,
                          String lastPurchaseCode, String lastSupplier, BigDecimal avgCost, int purchasedQty,
                          BigDecimal price, List<GridLot> lots) {
    }

    public record PriceGrid(PriceListRow list, List<GridRow> rows) {
    }

    public record CellPrice(@NotNull Long baleId, Long lotId,
                            @DecimalMin(value = "0.00", message = "El precio no puede ser negativo") @Digits(integer = 12, fraction = 2) BigDecimal price) {
    }

    public record SavePricesRequest(@NotNull @Size(max = 5000) List<@Valid CellPrice> prices) {
    }

    public record SavePricesResult(int saved, int removed, PriceGrid grid) {
    }

    /** Precio que rige para un producto/lote en una fecha. */
    public record EffectivePrice(Long baleId, Long lotId, LocalDate date, BigDecimal price, String source,
                                 Long priceListId, String priceListCode, String priceListName) {
    }

    /**
     * Un precio asignado al producto: de una lista vigente (del producto o de un lote) o el precio base.
     * {@code source}: PRODUCTO, LOTE o BASE.
     */
    public record PriceOption(BigDecimal price, String source, Long priceListId, String priceListCode, String priceListName,
                              Long lotId, String lotCode) {
    }
}
