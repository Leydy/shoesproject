package pe.shoesproject.catalog.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.catalog.domain.entities.BaleGrade;

import java.math.BigDecimal;

public record BaleRequestDto(
        @NotBlank @Size(max = 30) String code,
        @NotBlank @Size(max = 150) String name,
        @Size(max = 1000) String description,
        @NotNull Long categoryId,
        @NotNull BaleGrade grade,
        @Size(max = 60) String origin,
        @DecimalMin("0.0") BigDecimal weightKg,
        @Min(0) Integer pairsApprox,
        @NotNull @DecimalMin("0.0") BigDecimal price,
        @NotNull @Min(0) Integer stock,
        @Size(max = 1000) String imageUrl,
        Boolean active,
        Boolean lotControl,
        /** Tipo de afectación IGV (SUNAT); vacío = 10 gravado oneroso. */
        @Pattern(regexp = "\\d{2}", message = "Código de afectación de 2 dígitos") String taxAffectationCode,
        /** Código de barras; vacío = sin código. */
        @Size(max = 50) @Pattern(regexp = "^[A-Za-z0-9.\\-]*$", message = "El código de barras solo lleva letras, números, punto o guion") String barcode,
        @Size(max = 200) String brands,
        @Size(max = 60) String sizeRange,
        @Pattern(regexp = "^$|HOMBRE|MUJER|NINOS|UNISEX|MIXTO", message = "Género: HOMBRE, MUJER, NINOS, UNISEX o MIXTO") String gender,
        @Size(max = 200) String colors,
        /** Puntos de «Acerca de este fardo» (uno por línea). */
        @Size(max = 2000) String highlights) {
}
