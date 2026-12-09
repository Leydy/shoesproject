package pe.shoesproject.security.application.dto;

import jakarta.validation.constraints.NotNull;

import java.util.List;

/** Opciones de menú asignadas a un rol (sus "accesos"). */
public record RoleModulesDto(@NotNull List<Long> moduleIds) {
}
