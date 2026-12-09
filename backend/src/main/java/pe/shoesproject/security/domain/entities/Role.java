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

    /** Opciones de menú a las que tiene acceso este rol. */
    @ManyToMany
    @JoinTable(name = "role_modules",
            joinColumns = @JoinColumn(name = "role_id"),
            inverseJoinColumns = @JoinColumn(name = "module_id"))
    private Set<MenuOption> modules = new HashSet<>();
}
