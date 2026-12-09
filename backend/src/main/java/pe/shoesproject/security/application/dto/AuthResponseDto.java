package pe.shoesproject.security.application.dto;

import java.util.List;

public record AuthResponseDto(String token, long expiresIn, UserDto user) {

    /** companyId/companyName/companySlug nulos para el superadmin; subscriptionDaysLeft = días hasta el vencimiento. */
    public record UserDto(Long id, String email, String fullName, List<String> roles, Long companyId, String companyName,
                          String companySlug, Long branchId, Long subscriptionDaysLeft) {
    }
}
