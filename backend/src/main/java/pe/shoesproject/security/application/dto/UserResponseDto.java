package pe.shoesproject.security.application.dto;

import java.time.LocalDateTime;
import java.util.List;

public record UserResponseDto(Long id, String email, String fullName, boolean active,
                              List<RoleRef> roles, LocalDateTime createdAt,
                              Long branchId, String branchName) {

    public record RoleRef(Long id, String code, String name) {
    }
}
