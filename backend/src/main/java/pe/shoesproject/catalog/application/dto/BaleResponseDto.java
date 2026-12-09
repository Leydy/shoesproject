package pe.shoesproject.catalog.application.dto;

import pe.shoesproject.catalog.domain.entities.BaleGrade;

import java.math.BigDecimal;

public record BaleResponseDto(
        Long id,
        String code,
        String name,
        String description,
        Long categoryId,
        String categoryName,
        BaleGrade grade,
        String origin,
        BigDecimal weightKg,
        Integer pairsApprox,
        BigDecimal price,
        Integer stock,
        String imageUrl,
        Boolean active,
        Boolean lotControl) {
}
