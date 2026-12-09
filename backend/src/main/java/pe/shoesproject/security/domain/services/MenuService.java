package pe.shoesproject.security.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.security.application.dto.MenuDto;
import pe.shoesproject.security.application.dto.MenuGroupDto;
import pe.shoesproject.security.application.dto.MenuOptionDto;
import pe.shoesproject.security.domain.entities.MenuGroup;
import pe.shoesproject.security.domain.entities.MenuOption;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.repositories.MenuGroupRepository;
import pe.shoesproject.security.domain.repositories.MenuOptionRepository;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Grupos y opciones del menú, y armado del menú según los roles del usuario. */
@ApplicationScoped
public class MenuService {

    @Inject
    MenuGroupRepository groupRepository;

    @Inject
    MenuOptionRepository optionRepository;

    @Inject
    RoleRepository roleRepository;

    // ------------------------------------------------------------ menú del usuario

    public List<MenuDto> menuForRoles(Collection<String> roleCodes) {
        Map<Long, MenuDto> groups = new LinkedHashMap<>();
        for (MenuOption o : optionRepository.findMenuForRoles(roleCodes)) {
            MenuGroup g = o.getGroup();
            groups.computeIfAbsent(g.getId(),
                            k -> new MenuDto(g.getId(), g.getTitle(), g.getSubtitle(), g.getIcon(), new ArrayList<>()))
                    .children().add(new MenuDto.Item(o.getId(), o.getTitle(), o.getIcon(), o.getLink()));
        }
        return List.copyOf(groups.values());
    }

    // ------------------------------------------------------------ grupos

    public List<MenuGroupDto> findGroups() {
        return groupRepository.listAll(Sort.by("sortOrder").and("id")).stream().map(this::toDto).toList();
    }

    @Transactional
    public MenuGroupDto saveGroup(Long id, MenuGroupDto dto) {
        MenuGroup g = id == null ? new MenuGroup() : getGroup(id);
        g.setTitle(dto.title().trim());
        g.setSubtitle(dto.subtitle());
        g.setIcon(dto.icon());
        g.setSortOrder(dto.sortOrder());
        g.setActive(dto.active() == null || dto.active());
        if (id == null) {
            groupRepository.persist(g);
        }
        return toDto(g);
    }

    @Transactional
    public void deleteGroup(Long id) {
        MenuGroup g = getGroup(id);
        if (optionRepository.count("group.id", id) > 0) {
            throw new BusinessException("El grupo tiene opciones; muévelas o elimínalas primero");
        }
        groupRepository.delete(g);
    }

    // ------------------------------------------------------------ opciones

    public List<MenuOptionDto> findOptions() {
        return optionRepository.listAllOrdered().stream().map(MenuService::toDto).toList();
    }

    @Transactional
    public MenuOptionDto saveOption(Long id, MenuOptionDto dto) {
        String link = dto.link().trim();
        if (optionRepository.existsByLink(link, id)) {
            throw new BusinessException("Ya existe una opción con la ruta " + link);
        }
        MenuOption o = id == null ? new MenuOption() : getOption(id);
        if (id != null && !o.getLink().equals(link) && RoleService.isLockedLink(o.getLink())) {
            throw new BusinessException("La ruta de esta opción es necesaria para la administración y no se puede cambiar");
        }
        if (id != null && Boolean.FALSE.equals(dto.active()) && RoleService.isLockedLink(o.getLink())) {
            throw new BusinessException("Esta opción es necesaria para la administración y no se puede desactivar");
        }
        o.setGroup(getGroup(dto.groupId()));
        o.setTitle(dto.title().trim());
        o.setIcon(dto.icon());
        o.setLink(link);
        o.setSortOrder(dto.sortOrder());
        o.setActive(dto.active() == null || dto.active());
        if (id == null) {
            optionRepository.persist(o);
        }
        return toDto(o);
    }

    @Transactional
    public void deleteOption(Long id) {
        MenuOption o = getOption(id);
        if (RoleService.isLockedLink(o.getLink())) {
            throw new BusinessException("Esta opción es necesaria para la administración y no se puede eliminar");
        }
        // Role.modules es el lado dueño de role_modules: quitar la opción de cada rol antes de borrarla
        for (Role r : roleRepository.list("select r from Role r join r.modules m where m.id = ?1", id)) {
            r.getModules().remove(o);
        }
        optionRepository.delete(o);
    }

    // ------------------------------------------------------------ helpers

    private MenuGroup getGroup(Long id) {
        return groupRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Grupo de menú no encontrado: " + id));
    }

    private MenuOption getOption(Long id) {
        return optionRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Opción de menú no encontrada: " + id));
    }

    private MenuGroupDto toDto(MenuGroup g) {
        return new MenuGroupDto(g.getId(), g.getTitle(), g.getSubtitle(), g.getIcon(), g.getSortOrder(),
                g.getActive(), optionRepository.count("group.id", g.getId()));
    }

    private static MenuOptionDto toDto(MenuOption o) {
        return new MenuOptionDto(o.getId(), o.getGroup().getId(), o.getGroup().getTitle(), o.getTitle(), o.getIcon(),
                o.getLink(), o.getSortOrder(), o.getActive());
    }
}
