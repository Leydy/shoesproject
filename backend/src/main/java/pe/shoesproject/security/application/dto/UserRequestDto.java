package pe.shoesproject.security.application.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

/** Alta/edición de usuario. En edición, {@code password} vacío = no cambiarla. */
public record UserRequestDto(
        @NotBlank @Email @Size(max = 150) String email,
        @NotBlank @Size(max = 150) String fullName,
        @Size(max = 72) String password,
        Boolean active,
        @NotEmpty(message = "asigna al menos un rol") List<Long> roleIds,
        Long branchId) {
}
