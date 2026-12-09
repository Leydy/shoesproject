package pe.shoesproject.security.application.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** Grupo del menú (request y response; {@code id} y {@code optionCount} se ignoran al guardar). */
public record MenuGroupDto(
        Long id,
        @NotBlank @Size(max = 100) String title,
        @Size(max = 150) String subtitle,
        @Size(max = 50) String icon,
        @NotNull Integer sortOrder,
        Boolean active,
        Long optionCount) {
}
