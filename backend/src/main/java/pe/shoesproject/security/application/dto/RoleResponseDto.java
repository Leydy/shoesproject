package pe.shoesproject.security.application.dto;

public record RoleResponseDto(Long id, String code, String name, String description, boolean active,
                              int moduleCount, long userCount,
                              /** Rol del sistema (compartido, no editable por la empresa). */
                              boolean system,
                              /** Permisos de API que otorga: ADMIN, VENDEDOR o SUPERADMIN. */
                              String accessLevel) {
}
