package pe.shoesproject.sales.application.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;

/** Series de comprobantes. */
public final class DocumentSeriesDtos {

    private DocumentSeriesDtos() {
    }

    public record SeriesRequest(
            @NotNull SaleDocumentType documentType,
            @NotNull @Pattern(regexp = "[A-Za-z0-9]{4}", message = "La serie tiene 4 caracteres (ej. B001)") String series,
            Boolean isDefault,
            Boolean active,
            /** Sucursal que usa la serie; vacío = la sucursal en la que se trabaja. */
            Long branchId) {
    }

    public record SeriesResponse(Long id, SaleDocumentType documentType, String documentLabel, String series,
                                 int lastNumber, String nextDocument, boolean isDefault, boolean active,
                                 Long branchId, String branchName) {
    }
}
