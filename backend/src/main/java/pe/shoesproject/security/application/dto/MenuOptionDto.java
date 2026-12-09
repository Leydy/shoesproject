package pe.shoesproject.security.application.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Opción del menú (request y response; {@code id} y {@code groupTitle} se ignoran al guardar). */
public record MenuOptionDto(
        Long id,
        @NotNull Long groupId,
        String groupTitle,
        @NotBlank @Size(max = 100) String title,
        @Size(max = 50) String icon,
        @NotBlank @Size(max = 200) @Pattern(regexp = "/admin/[a-z0-9/-]+", message = "debe ser una ruta del panel, p. ej. /admin/orders") String link,
        @NotNull Integer sortOrder,
        Boolean active) {
}
