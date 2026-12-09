package pe.shoesproject.security.domain.services;

import io.quarkus.panache.common.Sort;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.security.application.dto.MenuGroupDto;
import pe.shoesproject.security.application.dto.MenuOptionDto;
import pe.shoesproject.security.application.dto.RoleModulesDto;
import pe.shoesproject.security.application.dto.RoleRequestDto;
import pe.shoesproject.security.application.dto.RoleResponseDto;
import pe.shoesproject.security.domain.entities.MenuGroup;
import pe.shoesproject.security.domain.entities.MenuOption;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.repositories.MenuOptionRepository;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.text.Normalizer;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Roles y sus accesos (opciones del menú).
 * <ul>
 *   <li>Roles del sistema (company_id nulo): ADMIN, VENDEDOR y SUPERADMIN; solo los edita el superadministrador.</li>
 *   <li>Roles de empresa: los crea el ADMIN de cada empresa y solo puede darles accesos que el rol ADMIN tiene.</li>
 * </ul>
 * Un rol de empresa otorga en la API el nivel VENDEDOR si todos sus accesos los tiene el rol VENDEDOR, y ADMIN si no;
 * el menú y las pantallas se limitan a sus accesos.
 */
@ApplicationScoped
public class RoleService {

    /** Accesos que cada rol protegido debe conservar para no quedarse fuera del sistema. */
    static final Map<String, Set<String>> LOCKED_LINKS = Map.of(
            Roles.ADMIN, Set.of("/admin/users", "/admin/roles"),
            Roles.SUPERADMIN, Set.of("/admin/roles", "/admin/platform/companies"));

    /** Opciones asignables: grupos, opciones y cuáles alcanzan con el nivel VENDEDOR. */
    public record AssignableModules(List<MenuGroupDto> groups, List<MenuOptionDto> options, List<Long> basicIds) {
    }

    @Inject
    RoleRepository roleRepository;

    @Inject
    UserRepository userRepository;

    @Inject
    MenuOptionRepository optionRepository;

    @Inject
    SecurityIdentity identity;

    @Inject
    pe.shoesproject.shared.tenant.TenantContext tenant;

    // ================================================================ consultas

    /** Superadmin: todos los roles. Empresa: ADMIN y VENDEDOR más sus propios roles. */
    public List<RoleResponseDto> findAll() {
        Set<Long> basic = basicIds();
        List<Role> roles = platform()
                ? roleRepository.listAll(Sort.by("code"))
                : roleRepository.list("(companyId is null and code <> ?1) or companyId = ?2", Sort.by("code"),
                Roles.SUPERADMIN, tenant.requireCompanyId());
        return roles.stream().map(r -> toDto(r, basic)).toList();
    }

    public RoleResponseDto findById(Long id) {
        return toDto(visible(id), basicIds());
    }

    /** Ids de las opciones de menú asignadas al rol (sus accesos). */
    public List<Long> findModuleIds(Long id) {
        return visible(id).getModules().stream().map(MenuOption::getId).sorted().toList();
    }

    /** Lo que se puede asignar: todo (superadmin) o los accesos del rol ADMIN (empresa). */
    public AssignableModules assignable() {
        List<MenuOption> options = platform()
                ? optionRepository.list("select o from MenuOption o join fetch o.group g order by g.sortOrder, o.sortOrder")
                : adminRole().getModules().stream()
                .sorted(Comparator.comparing((MenuOption o) -> o.getGroup().getSortOrder()).thenComparing(MenuOption::getSortOrder))
                .toList();
        Map<Long, MenuGroup> groups = new LinkedHashMap<>();
        options.forEach(o -> groups.putIfAbsent(o.getGroup().getId(), o.getGroup()));
        return new AssignableModules(
                groups.values().stream().sorted(Comparator.comparing(MenuGroup::getSortOrder))
                        .map(g -> new MenuGroupDto(g.getId(), g.getTitle(), g.getSubtitle(), g.getIcon(), g.getSortOrder(),
                                Boolean.TRUE.equals(g.getActive()), null)).toList(),
                options.stream().map(o -> new MenuOptionDto(o.getId(), o.getGroup().getId(), o.getGroup().getTitle(),
                        o.getTitle(), o.getIcon(), o.getLink(), o.getSortOrder(), Boolean.TRUE.equals(o.getActive()))).toList(),
                basicIds().stream().sorted().toList());
    }

    // ================================================================ alta, edición y baja

    @Transactional
    public RoleResponseDto create(RoleRequestDto dto) {
        Role role = new Role();
        if (platform()) {
            if (dto.code() == null || dto.code().isBlank()) {
                throw new BusinessException("Indica el código del rol");
            }
            role.setCode(dto.code().trim().toUpperCase());
        } else {
            Long cid = tenant.requireCompanyId();
            role.setCompanyId(cid);
            String base = slug(dto.code() == null || dto.code().isBlank() ? dto.name() : dto.code());
            if (Set.of(Roles.ADMIN, Roles.VENDEDOR, Roles.SUPERADMIN).contains(base)) {
                throw new BusinessException("El código " + base + " es de un rol del sistema; usa otro");
            }
            role.setCode(Role.companyPrefix(cid) + base);
        }
        if (roleRepository.existsByCode(role.getCode(), null)) {
            throw new BusinessException("Ya existe un rol con el código " + role.displayCode());
        }
        apply(role, dto);
        roleRepository.persist(role);
        return toDto(role, basicIds());
    }

    @Transactional
    public RoleResponseDto update(Long id, RoleRequestDto dto) {
        Role role = editable(id);
        if (platform() && role.isSystem()) {
            String code = dto.code() == null ? role.getCode() : dto.code().trim().toUpperCase();
            if (isProtected(role) && (!role.getCode().equals(code) || Boolean.FALSE.equals(dto.active()))) {
                throw new BusinessException("El rol " + role.getCode() + " no se puede renombrar ni desactivar");
            }
            if (roleRepository.existsByCode(code, id)) {
                throw new BusinessException("Ya existe un rol con el código " + code);
            }
            role.setCode(code);
        }
        apply(role, dto);
        return toDto(role, basicIds());
    }

    @Transactional
    public void delete(Long id) {
        Role role = editable(id);
        if (isProtected(role)) {
            throw new BusinessException("El rol " + role.getCode() + " no se puede eliminar");
        }
        if (countUsers(role) > 0) {
            throw new BusinessException("El rol tiene usuarios asignados; quítaselo o desactívalo");
        }
        roleRepository.delete(role);
    }

    @Transactional
    public List<Long> updateModules(Long id, RoleModulesDto dto) {
        Role role = editable(id);
        Set<Long> ids = new HashSet<>(dto.moduleIds());
        List<MenuOption> options = ids.isEmpty() ? List.of() : optionRepository.list("id in ?1", ids);
        if (options.size() != ids.size()) {
            throw new NotFoundException("Alguna opción de menú indicada no existe");
        }
        if (!platform()) {
            Set<Long> allowed = adminRole().getModules().stream().map(MenuOption::getId).collect(Collectors.toSet());
            if (!allowed.containsAll(ids)) {
                throw new BusinessException("Solo puedes dar accesos que tiene el rol Administrador");
            }
        }
        if (isProtected(role)) {
            Set<String> links = options.stream().map(MenuOption::getLink).collect(Collectors.toSet());
            if (!links.containsAll(LOCKED_LINKS.get(role.getCode()))) {
                throw new BusinessException("El rol " + role.getCode() + " debe conservar el acceso a " + LOCKED_LINKS.get(role.getCode()));
            }
        }
        role.setModules(new HashSet<>(options));
        return options.stream().map(MenuOption::getId).sorted().toList();
    }

    // ================================================================ nivel de acceso en la API

    /**
     * Grupos del JWT: los códigos de rol del usuario más el nivel que otorga cada rol de empresa
     * (VENDEDOR o ADMIN), para que los endpoints protegidos con {@code @RolesAllowed} los reconozcan.
     */
    public Set<String> jwtGroups(Collection<Role> activeRoles) {
        Set<Long> basic = null;
        Set<String> groups = new LinkedHashSet<>();
        for (Role r : activeRoles) {
            groups.add(r.getCode());
            if (!r.isSystem()) {
                if (basic == null) basic = basicIds();
                groups.add(accessLevel(r, basic));
            }
        }
        return groups;
    }

    static String accessLevel(Role r, Set<Long> basic) {
        if (r.isSystem()) {
            return r.getCode();
        }
        return r.getModules().stream().allMatch(o -> basic.contains(o.getId())) ? Roles.VENDEDOR : Roles.ADMIN;
    }

    // ================================================================ utilidades

    static boolean isLockedLink(String link) {
        return LOCKED_LINKS.values().stream().anyMatch(l -> l.contains(link));
    }

    private boolean platform() {
        return identity.hasRole(Roles.SUPERADMIN);
    }

    /** Accesos del rol VENDEDOR: con ellos alcanza el nivel VENDEDOR en la API. */
    private Set<Long> basicIds() {
        return roleRepository.find("code", Roles.VENDEDOR).firstResultOptional()
                .map(r -> r.getModules().stream().map(MenuOption::getId).collect(Collectors.toSet())).orElse(Set.of());
    }

    private Role adminRole() {
        return roleRepository.find("code", Roles.ADMIN).firstResultOptional()
                .orElseThrow(() -> new NotFoundException("Rol ADMIN no encontrado"));
    }

    /** Rol que el usuario puede ver: del sistema (salvo SUPERADMIN para las empresas) o de su empresa. */
    private Role visible(Long id) {
        Role r = roleRepository.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Rol no encontrado: " + id));
        if (platform()) {
            return r;
        }
        boolean ok = r.isSystem() ? !Roles.SUPERADMIN.equals(r.getCode()) : r.getCompanyId().equals(tenant.requireCompanyId());
        if (!ok) {
            throw new NotFoundException("Rol no encontrado: " + id);
        }
        return r;
    }

    /** Rol que el usuario puede modificar: cualquiera (superadmin) o uno de su empresa. */
    private Role editable(Long id) {
        Role r = visible(id);
        if (!platform() && r.isSystem()) {
            throw new BusinessException("El rol " + r.getName() + " es del sistema: no se puede modificar. Crea un rol propio con los accesos que necesites.");
        }
        return r;
    }

    private void apply(Role role, RoleRequestDto dto) {
        role.setName(dto.name().trim());
        role.setDescription(dto.description());
        role.setActive(dto.active() == null || dto.active());
    }

    /** Usuarios con el rol (las empresas solo cuentan los suyos). */
    private long countUsers(Role r) {
        if (r.getId() == null) return 0;
        return platform() || !r.isSystem()
                ? userRepository.count("select count(u) from User u join u.roles r where r.id = ?1", r.getId())
                : userRepository.count("select count(u) from User u join u.roles r where r.id = ?1 and u.companyId = ?2",
                r.getId(), tenant.requireCompanyId());
    }

    private static boolean isProtected(Role role) {
        return role.isSystem() && LOCKED_LINKS.containsKey(role.getCode());
    }

    /** «Cajero de tienda» → CAJERO_DE_TIENDA (máx. 24). */
    private static String slug(String text) {
        String s = Normalizer.normalize(text.trim().toUpperCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").replaceAll("[^A-Z0-9]+", "_").replaceAll("^_+|_+$", "");
        if (s.isEmpty()) {
            throw new BusinessException("El nombre del rol debe tener letras o números");
        }
        return s.length() > 24 ? s.substring(0, 24) : s;
    }

    private RoleResponseDto toDto(Role r, Set<Long> basic) {
        return new RoleResponseDto(r.getId(), r.displayCode(), r.getName(), r.getDescription(),
                Boolean.TRUE.equals(r.getActive()), r.getModules().size(), countUsers(r), r.isSystem(), accessLevel(r, basic));
    }
}
