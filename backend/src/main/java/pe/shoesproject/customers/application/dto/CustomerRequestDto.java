package pe.shoesproject.customers.application.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CustomerRequestDto(
        @NotBlank @Size(max = 150) String fullName,
        @NotBlank @Pattern(regexp = "\\d{8}|\\d{11}", message = "debe ser DNI (8 dígitos) o RUC (11 dígitos)") String documentNumber,
        @Size(max = 30) String phone,
        @Email @Size(max = 150) String email,
        @Size(max = 255) String address,
        Boolean active) {
}
