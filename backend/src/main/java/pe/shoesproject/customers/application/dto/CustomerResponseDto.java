package pe.shoesproject.customers.application.dto;

public record CustomerResponseDto(
        Long id,
        String fullName,
        String documentNumber,
        String phone,
        String email,
        String address,
        Boolean active) {
}
