package pe.shoesproject.security.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.util.HashSet;
import java.util.Set;

/** Rol de usuario. Su {@code code} viaja en el JWT (groups) y se usa en {@code @RolesAllowed}. */
@Entity
@Table(name = "roles")
@Getter
@Setter
@NoArgsConstructor
public class Role extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 30)
    private String code;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(length = 255)
    private String description;

    /** Empresa dueña del rol; null = rol del sistema (ADMIN, VENDEDOR, SUPERADMIN) compartido por todas. */
    @Column(name = "company_id")
    private Long companyId;

    /** Opciones de menú a las que tiene acceso este rol. */
    @ManyToMany
    @JoinTable(name = "role_modules",
            joinColumns = @JoinColumn(name = "role_id"),
            inverseJoinColumns = @JoinColumn(name = "module_id"))
    private Set<MenuOption> modules = new HashSet<>();

    /** Prefijo interno de los roles de empresa (el código es único en toda la plataforma). */
    public static String companyPrefix(Long companyId) {
        return "C" + companyId + "_";
    }

    public boolean isSystem() {
        return companyId == null;
    }

    /** Código que ve el usuario: sin el prefijo interno de la empresa. */
    public String displayCode() {
        String p = companyId == null ? "" : companyPrefix(companyId);
        return !p.isEmpty() && code.startsWith(p) ? code.substring(p.length()) : code;
    }
}
