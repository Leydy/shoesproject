package pe.shoesproject.security.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.security.application.dto.RoleModulesDto;
import pe.shoesproject.security.application.dto.RoleRequestDto;
import pe.shoesproject.security.application.dto.RoleResponseDto;
import pe.shoesproject.security.domain.entities.MenuOption;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.repositories.MenuOptionRepository;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@ApplicationScoped
public class RoleService {

    /** Pantallas que el rol ADMIN nunca puede perder (evita quedarse sin acceso a la administración). */
    /** Accesos que cada rol protegido debe conservar para no quedarse fuera del sistema. */
    static final java.util.Map<String, Set<String>> LOCKED_LINKS = java.util.Map.of(
            Roles.ADMIN, Set.of("/admin/users"),
            Roles.SUPERADMIN, Set.of("/admin/roles", "/admin/platform/companies"));

    @Inject
    RoleRepository roleRepository;

    @Inject
    UserRepository userRepository;

    @Inject
    MenuOptionRepository optionRepository;

    public List<RoleResponseDto> findAll() {
        return roleRepository.listAll(Sort.by("code")).stream().map(this::toDto).toList();
    }

    public RoleResponseDto findById(Long id) {
        return toDto(get(id));
    }

    @Transactional
    public RoleResponseDto create(RoleRequestDto dto) {
        if (roleRepository.existsByCode(dto.code(), null)) {
            throw new BusinessException("Ya existe un rol con el código " + dto.code().toUpperCase());
        }
        Role role = new Role();
        apply(role, dto);
        roleRepository.persist(role);
        return toDto(role);
    }

    @Transactional
    public RoleResponseDto update(Long id, RoleRequestDto dto) {
        Role role = get(id);
        if (roleRepository.existsByCode(dto.code(), id)) {
            throw new BusinessException("Ya existe un rol con el código " + dto.code().toUpperCase());
        }
        if (isAdmin(role) && (!role.getCode().equalsIgnoreCase(dto.code().trim()) || Boolean.FALSE.equals(dto.active()))) {
            throw new BusinessException("El rol " + role.getCode() + " no se puede renombrar ni desactivar");
        }
        apply(role, dto);
        return toDto(role);
    }

    @Transactional
    public void delete(Long id) {
        Role role = get(id);
        if (isAdmin(role)) {
            throw new BusinessException("El rol " + role.getCode() + " no se puede eliminar");
        }
        if (countUsers(id) > 0) {
            throw new BusinessException("El rol tiene usuarios asignados; quítaselo o desactívalo");
        }
        roleRepository.delete(role);
    }

    /** Ids de las opciones de menú asignadas al rol (sus accesos). */
    public List<Long> findModuleIds(Long id) {
        return get(id).getModules().stream().map(MenuOption::getId).sorted().toList();
    }

    @Transactional
    public List<Long> updateModules(Long id, RoleModulesDto dto) {
        Role role = get(id);
        Set<Long> ids = new HashSet<>(dto.moduleIds());
        List<MenuOption> options = ids.isEmpty() ? List.of() : optionRepository.list("id in ?1", ids);
        if (options.size() != ids.size()) {
            throw new NotFoundException("Alguna opción de menú indicada no existe");
        }
        if (isAdmin(role)) {
            Set<String> links = options.stream().map(MenuOption::getLink).collect(Collectors.toSet());
            if (!links.containsAll(LOCKED_LINKS.get(role.getCode()))) {
                throw new BusinessException("El rol " + role.getCode() + " debe conservar el acceso a " + LOCKED_LINKS.get(role.getCode()));
            }
        }
        role.setModules(new HashSet<>(options));
        return options.stream().map(MenuOption::getId).sorted().toList();
    }

    private void apply(Role role, RoleRequestDto dto) {
        role.setCode(dto.code().trim().toUpperCase());
        role.setName(dto.name().trim());
        role.setDescription(dto.description());
        role.setActive(dto.active() == null || dto.active());
    }

    private long countUsers(Long roleId) {
        return userRepository.count("select count(u) from User u join u.roles r where r.id = ?1", roleId);
    }

    static boolean isLockedLink(String link) {
        return LOCKED_LINKS.values().stream().anyMatch(l -> l.contains(link));
    }

    private static boolean isAdmin(Role role) {
        return LOCKED_LINKS.containsKey(role.getCode());
    }

    private Role get(Long id) {
        return roleRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Rol no encontrado: " + id));
    }

    private RoleResponseDto toDto(Role r) {
        return new RoleResponseDto(r.getId(), r.getCode(), r.getName(), r.getDescription(),
                Boolean.TRUE.equals(r.getActive()), r.getModules().size(), r.getId() == null ? 0 : countUsers(r.getId()));
    }
}
