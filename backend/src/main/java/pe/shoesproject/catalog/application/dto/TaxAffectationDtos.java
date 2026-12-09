package pe.shoesproject.catalog.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.catalog.domain.entities.IgvType;

import java.math.BigDecimal;

/** DTOs del catálogo de tipos de afectación del IGV (SUNAT Catálogo N.° 07). */
public final class TaxAffectationDtos {

    private TaxAffectationDtos() {
    }

    public record TaxAffectationRequest(
            @NotBlank @Pattern(regexp = "\\d{2}", message = "El código SUNAT tiene 2 dígitos") String code,
            @NotBlank @Size(max = 120) String description,
            @NotNull IgvType igvType,
            @NotBlank @Pattern(regexp = "\\d{4}", message = "El código de tributo tiene 4 dígitos") String tributeCode,
            @NotBlank @Size(max = 10) String tributeName,
            @NotNull @DecimalMin("0.00") @DecimalMax("100.00") @Digits(integer = 3, fraction = 2) BigDecimal rate,
            @NotNull Boolean onerous,
            @Min(0) Integer sortOrder,
            Boolean active) {
    }

    public record TaxAffectationResponse(String code, String description, IgvType igvType, String tributeCode,
                                         String tributeName, BigDecimal rate, boolean onerous, int sortOrder,
                                         boolean active, long products) {
    }
}
