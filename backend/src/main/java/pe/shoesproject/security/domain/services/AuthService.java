package pe.shoesproject.security.domain.services;

import io.quarkus.elytron.security.common.BcryptUtil;
import io.quarkus.security.UnauthorizedException;
import io.smallrye.jwt.build.Jwt;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import pe.shoesproject.security.application.dto.AuthResponseDto;
import pe.shoesproject.security.application.dto.ChangePasswordDto;
import pe.shoesproject.security.application.dto.LoginRequestDto;
import pe.shoesproject.security.domain.entities.User;

import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.time.Duration;
import java.util.List;
import java.util.Set;

@ApplicationScoped
public class AuthService {

    @Inject
    RoleService roleService;

    @Inject
    UserRepository userRepository;

    @Inject
    pe.shoesproject.platform.domain.repositories.CompanyRepository companies;

    @ConfigProperty(name = "app.jwt.duration-minutes", defaultValue = "480")
    long durationMinutes;

    @Transactional
    public AuthResponseDto login(LoginRequestDto dto) {
        User user = userRepository.findByEmail(dto.email())
                .filter(u -> Boolean.TRUE.equals(u.getActive()))
                .filter(u -> BcryptUtil.matches(dto.password(), u.getPasswordHash()))
                .orElseThrow(() -> new UnauthorizedException("Credenciales inválidas"));

        Set<String> roles = user.activeRoleCodes();
        if (roles.isEmpty()) {
            throw new UnauthorizedException("Tu usuario no tiene roles activos; contacta al administrador");
        }

        if (user.getCompanyId() != null) {
            var company = companies.findById(user.getCompanyId());
            if (company.getStatus() == pe.shoesproject.platform.domain.entities.CompanyStatus.SUSPENDIDA || !Boolean.TRUE.equals(company.getActive())) {
                throw new UnauthorizedException("El acceso de " + company.getTradeName() + " está suspendido. Comunícate con tu proveedor del sistema.");
            }
            if (company.getExpiresAt().isBefore(java.time.LocalDate.now())) {
                throw new UnauthorizedException("La suscripción de " + company.getTradeName() + " venció el "
                        + company.getExpiresAt().format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                        + ". Renueva tu plan para seguir usando el sistema.");
            }
        } else if (!roles.contains(pe.shoesproject.security.domain.entities.Roles.SUPERADMIN)) {
            throw new UnauthorizedException("Tu usuario no pertenece a ninguna empresa");
        }
        long seconds = Duration.ofMinutes(durationMinutes).toSeconds();
        var jwt = Jwt.upn(user.getEmail())
                .subject(String.valueOf(user.getId()))
                // Roles de empresa: se agrega el nivel (VENDEDOR/ADMIN) que reconocen los endpoints
                .groups(roleService.jwtGroups(user.getRoles().stream().filter(r -> Boolean.TRUE.equals(r.getActive())).toList()))
                .claim(AccessGuard.CLAIM_ROLES, new java.util.ArrayList<>(roles))
                .claim("name", user.getFullName());
        if (user.getCompanyId() != null) {
            jwt.claim(pe.shoesproject.shared.tenant.TenantContext.CLAIM_COMPANY, user.getCompanyId());
        }
        if (user.getBranchId() != null) {
            jwt.claim(pe.shoesproject.shared.tenant.TenantContext.CLAIM_BRANCH, user.getBranchId());
        }
        String token = jwt.expiresIn(seconds).sign();
        return new AuthResponseDto(token, seconds, toDto(user));
    }

    public AuthResponseDto.UserDto me(String email) {
        return toDto(get(email));
    }

    @Transactional
    public void changePassword(String email, ChangePasswordDto dto) {
        User user = get(email);
        if (!BcryptUtil.matches(dto.currentPassword(), user.getPasswordHash())) {
            throw new BusinessException("La contraseña actual no es correcta");
        }
        user.setPasswordHash(BcryptUtil.bcryptHash(dto.newPassword()));
    }

    private User get(String email) {
        return userRepository.findByEmail(email)
                .orElseThrow(() -> new NotFoundException("Usuario no encontrado"));
    }

    private AuthResponseDto.UserDto toDto(User u) {
        var c = u.getCompanyId() != null ? companies.findById(u.getCompanyId()) : null;
        return new AuthResponseDto.UserDto(u.getId(), u.getEmail(), u.getFullName(), List.copyOf(u.activeRoleCodes()),
                u.getCompanyId(), c != null ? c.getTradeName() : null, c != null ? c.getSlug() : null, u.getBranchId(),
                c != null ? java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.now(), c.getExpiresAt()) : null);
    }
}
