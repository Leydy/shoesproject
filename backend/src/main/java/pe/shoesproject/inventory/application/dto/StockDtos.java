package pe.shoesproject.inventory.application.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** Stock por sucursal y traslados. */
public final class StockDtos {

    private StockDtos() {
    }

    /** Fardos de un modelo en una sucursal. */
    public record BranchStockRow(Long baleId, Long branchId, String branchName, int stock) {
    }

    public record TransferItemRequest(@NotNull Long baleId, @NotNull @Min(1) @Max(10000) Integer quantity) {
    }

    public record TransferRequest(
            @NotNull Long fromBranchId,
            @NotNull Long toBranchId,
            @Size(max = 255) String notes,
            @NotEmpty @Size(max = 100) List<@Valid TransferItemRequest> items) {
    }

    public record TransferItemResponse(Long baleId, String baleCode, String baleName, int quantity) {
    }

    public record TransferResponse(Long id, String code, Long fromBranchId, String fromBranchName, Long toBranchId,
                                   String toBranchName, LocalDate transferDate, String notes, String createdBy,
                                   LocalDateTime createdAt, int totalUnits, List<TransferItemResponse> items) {
    }
}
