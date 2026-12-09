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
        Boolean lotControl,
        String taxAffectationCode,
        String barcode,
        String brands,
        String sizeRange,
        String gender,
        String colors,
        String highlights,
        /** Precio de la tienda: el más caro de los asignados hoy (listas vigentes o el base). Solo en la vitrina. */
        java.math.BigDecimal storePrice,
        /** Precio más bajo asignado hoy (para mostrar «desde»); solo en la vitrina. */
        java.math.BigDecimal minPrice) {

    public BaleResponseDto withStorePrices(java.math.BigDecimal max, java.math.BigDecimal min) {
        return new BaleResponseDto(id, code, name, description, categoryId, categoryName, grade, origin, weightKg, pairsApprox,
                price, stock, imageUrl, active, lotControl, taxAffectationCode, barcode, brands, sizeRange, gender, colors,
                highlights, max, min);
    }
}
