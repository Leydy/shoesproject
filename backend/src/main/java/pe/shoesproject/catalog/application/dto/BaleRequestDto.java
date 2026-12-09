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
        @Size(max = 500) String imageUrl,
        Boolean active,
        Boolean lotControl) {
}
