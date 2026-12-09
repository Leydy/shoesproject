package pe.shoesproject.security.application.dto;

public record RoleResponseDto(Long id, String code, String name, String description, boolean active,
                              int moduleCount, long userCount) {
}
