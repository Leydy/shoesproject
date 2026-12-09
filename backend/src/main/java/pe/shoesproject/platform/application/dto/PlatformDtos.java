package pe.shoesproject.platform.application.dto;

import jakarta.validation.constraints.*;
import pe.shoesproject.platform.domain.entities.CompanyStatus;
import pe.shoesproject.platform.domain.entities.TaxRegime;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/** DTOs de la plataforma: planes, empresas, sucursales y datos de la empresa. */
public final class PlatformDtos {

    private PlatformDtos() {
    }

    // ---- planes (superadmin)

    public record PlanRequest(
            @NotBlank @Pattern(regexp = "[A-Za-z0-9_]{2,20}") String code,
            @NotBlank @Size(max = 60) String name,
            @NotNull @Min(1) Integer maxUsers,
            @NotNull @Min(1) Integer maxBranches,
            @NotNull @DecimalMin("0") @Digits(integer = 8, fraction = 2) BigDecimal monthlyPrice,
            Boolean active) {
    }

    public record PlanResponse(Long id, String code, String name, int maxUsers, int maxBranches, BigDecimal monthlyPrice,
                               boolean active, long companies) {
    }

    // ---- empresas (superadmin)

    public record CompanyCreateRequest(
            @NotBlank @Size(max = 100) String tradeName,
            @Size(max = 150) String legalName,
            @Pattern(regexp = "(\\d{11})?", message = "El RUC tiene 11 dígitos") String ruc,
            @NotBlank @Pattern(regexp = "[a-z0-9]+(-[a-z0-9]+)*", message = "Solo minúsculas, números y guiones (ej. zapateria-juan)")
            @Size(min = 3, max = 40) String slug,
            TaxRegime taxRegime,
            @Email @Size(max = 150) String email,
            @Size(max = 30) String phone,
            @NotNull Long planId,
            @NotNull @Min(1) @Max(36) Integer months,
            @NotBlank @Size(max = 150) String adminName,
            @NotBlank @Email @Size(max = 150) String adminEmail,
            @NotBlank @Size(min = 6, max = 72) String adminPassword) {
    }

    public record CompanyUpdateRequest(
            @NotBlank @Size(max = 100) String tradeName,
            @NotBlank @Size(max = 150) String legalName,
            @Pattern(regexp = "(\\d{11})?", message = "El RUC tiene 11 dígitos") String ruc,
            @NotNull TaxRegime taxRegime,
            @Email @Size(max = 150) String email,
            @Size(max = 30) String phone,
            @NotNull Long planId,
            @NotNull CompanyStatus status,
            @NotNull LocalDate expiresAt) {
    }

    public record RenewRequest(@NotNull @Min(1) @Max(36) Integer months) {
    }

    public record CompanyResponse(
            Long id, String slug, String tradeName, String legalName, String ruc, TaxRegime taxRegime, String email,
            String phone, Long planId, String planName, BigDecimal monthlyPrice, CompanyStatus status, LocalDate expiresAt,
            long daysLeft, boolean operational, long users, int maxUsers, long branches, int maxBranches, String adminEmail,
            LocalDateTime createdAt) {
    }

    public record PlatformSummary(long companies, long operational, long expiringSoon, long expiredOrSuspended,
                                  BigDecimal monthlyRevenue) {
    }

    // ---- mi empresa (admin de la empresa)

    public record CompanySettings(
            @NotBlank @Size(max = 100) String tradeName,
            @NotBlank @Size(max = 150) String legalName,
            @Pattern(regexp = "(\\d{11})?", message = "El RUC tiene 11 dígitos") String ruc,
            @NotNull TaxRegime taxRegime,
            @Email @Size(max = 150) String email,
            @Size(max = 30) String phone,
            @Pattern(regexp = "(\\d{9,15})?", message = "WhatsApp: solo números con código de país (ej. 51987654321)") String whatsapp,
            @Size(max = 255) String address,
            @Size(max = 150) String slogan,
            @Size(max = 150) String hours,
            @Size(max = 500) String shipping,
            List<@NotBlank @Size(max = 60) String> paymentMethods,
            @NotNull @Min(1) @Max(240) Integer reservationHours) {
    }

    public record CompanyProfile(
            Long id, String slug, String tradeName, String legalName, String ruc, TaxRegime taxRegime, String taxRegimeLabel,
            String email, String phone, String whatsapp, String address, String slogan, String hours, String shipping,
            List<String> paymentMethods, int reservationHours, String planName, int maxUsers, int maxBranches,
            LocalDate expiresAt, long daysLeft) {
    }

    // ---- sucursales

    public record BranchRequest(@NotBlank @Size(max = 100) String name, @Size(max = 255) String address,
                                @Size(max = 30) String phone, Boolean isMain, Boolean active) {
    }

    public record BranchResponse(Long id, String name, String address, String phone, boolean isMain, boolean active) {
    }
}
