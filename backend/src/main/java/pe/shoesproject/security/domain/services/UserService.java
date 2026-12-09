package pe.shoesproject.security.domain.services;

import io.quarkus.elytron.security.common.BcryptUtil;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.security.application.dto.UserRequestDto;
import pe.shoesproject.security.application.dto.UserResponseDto;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.entities.User;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;

@ApplicationScoped
public class UserService {

    private static final int MIN_PASSWORD = 6;

    @Inject
    UserRepository userRepository;

    @Inject
    RoleRepository roleRepository;

    @Inject
    pe.shoesproject.shared.tenant.TenantContext tenant;

    @Inject
    pe.shoesproject.platform.domain.services.CompanyService companies;

    @Inject
    pe.shoesproject.platform.domain.repositories.BranchRepository branches;

    public List<UserResponseDto> findAll(String q) {
        Long cid = tenant.requireCompanyId();
        List<User> users = (q == null || q.isBlank())
                ? userRepository.list("companyId", Sort.by("fullName"), cid)
                : userRepository.list("companyId = ?1 and (lower(fullName) like ?2 or lower(email) like ?2)", Sort.by("fullName"),
                cid, "%" + q.trim().toLowerCase() + "%");
        return users.stream().map(this::toDto).toList();
    }

    public UserResponseDto findById(Long id) {
        return toDto(get(id));
    }

    @Transactional
    public UserResponseDto create(UserRequestDto dto) {
        if (userRepository.findByEmail(dto.email()).isPresent()) {
            throw new BusinessException("Ya existe un usuario con el correo " + dto.email());
        }
        checkPassword(dto.password());
        var company = companies.current();
        long active = userRepository.count("companyId = ?1 and active = true", company.getId());
        if (active >= company.getPlan().getMaxUsers()) {
            throw new BusinessException("Tu plan " + company.getPlan().getName() + " permite " + company.getPlan().getMaxUsers()
                    + " usuarios activos. Desactiva alguno o pide a tu proveedor subir de plan.");
        }
        User user = new User();
        user.setCompanyId(company.getId());
        apply(user, dto);
        user.setPasswordHash(BcryptUtil.bcryptHash(dto.password()));
        userRepository.persist(user);
        return toDto(user);
    }

    @Transactional
    public UserResponseDto update(Long id, UserRequestDto dto, String currentEmail) {
        User user = get(id);
        userRepository.findByEmail(dto.email())
                .filter(other -> !other.getId().equals(id))
                .ifPresent(other -> {
                    throw new BusinessException("Ya existe un usuario con el correo " + dto.email());
                });

        boolean self = user.getEmail().equalsIgnoreCase(currentEmail);
        apply(user, dto);
        if (self && (!Boolean.TRUE.equals(user.getActive()) || !user.activeRoleCodes().contains(Roles.ADMIN))) {
            throw new BusinessException("No puedes desactivarte ni quitarte el rol ADMIN a ti mismo");
        }
        if (dto.password() != null && !dto.password().isBlank()) {
            checkPassword(dto.password());
            user.setPasswordHash(BcryptUtil.bcryptHash(dto.password()));
        }
        return toDto(user);
    }

    @Transactional
    public void delete(Long id, String currentEmail) {
        User user = get(id);
        if (user.getEmail().equalsIgnoreCase(currentEmail)) {
            throw new BusinessException("No puedes eliminar tu propio usuario");
        }
        userRepository.delete(user);
    }

    private static void checkPassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD) {
            throw new BusinessException("La contraseña debe tener al menos " + MIN_PASSWORD + " caracteres");
        }
    }

    private void apply(User user, UserRequestDto dto) {
        user.setEmail(dto.email().trim().toLowerCase());
        user.setFullName(dto.fullName().trim());
        user.setActive(dto.active() == null || dto.active());
        List<Role> roles = roleRepository.list("id in ?1", dto.roleIds());
        if (roles.size() != new HashSet<>(dto.roleIds()).size()) {
            throw new NotFoundException("Algún rol indicado no existe");
        }
        if (roles.stream().anyMatch(r -> Roles.SUPERADMIN.equals(r.getCode()))) {
            throw new BusinessException("El rol SUPERADMIN es solo de la plataforma");
        }
        Long cid = tenant.requireCompanyId();
        if (roles.stream().anyMatch(r -> r.getCompanyId() != null && !r.getCompanyId().equals(cid))) {
            throw new NotFoundException("Algún rol indicado no existe");
        }
        user.setRoles(new HashSet<>(roles));
        // Sucursal donde trabaja (vacío = la principal; el ADMIN puede cambiar de sucursal desde el panel)
        if (dto.branchId() != null) {
            branches.findByIdOptional(dto.branchId()).filter(b -> Boolean.TRUE.equals(b.getActive()))
                    .orElseThrow(() -> new NotFoundException("Sucursal no encontrada: " + dto.branchId()));
        }
        user.setBranchId(dto.branchId());
    }

    private User get(Long id) {
        return userRepository.findByIdOptional(id)
                .filter(u -> u.getCompanyId() != null && u.getCompanyId().equals(tenant.requireCompanyId()))
                .orElseThrow(() -> new NotFoundException("Usuario no encontrado: " + id));
    }

    private UserResponseDto toDto(User u) {
        List<UserResponseDto.RoleRef> roles = u.getRoles().stream()
                .sorted(Comparator.comparing(Role::getCode))
                .map(r -> new UserResponseDto.RoleRef(r.getId(), r.displayCode(), r.getName()))
                .toList();
        return new UserResponseDto(u.getId(), u.getEmail(), u.getFullName(), Boolean.TRUE.equals(u.getActive()),
                roles, u.getCreatedAt(), u.getBranchId(),
                u.getBranchId() == null ? null : branches.findByIdOptional(u.getBranchId()).map(b -> b.getName()).orElse(null));
    }
}
