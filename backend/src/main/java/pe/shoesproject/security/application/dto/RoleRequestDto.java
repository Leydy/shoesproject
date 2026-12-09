package pe.shoesproject.security.application.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record RoleRequestDto(
        @NotBlank @Size(max = 30) @Pattern(regexp = "[A-Za-z0-9_]+", message = "solo letras, números y _") String code,
        @NotBlank @Size(max = 100) String name,
        @Size(max = 255) String description,
        Boolean active) {
}
