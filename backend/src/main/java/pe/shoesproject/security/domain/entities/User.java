package pe.shoesproject.security.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.util.HashSet;
import java.util.Set;

@Entity
@Table(name = "users")
@Getter
@Setter
@NoArgsConstructor
public class User extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 150)
    private String email;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Column(name = "full_name", nullable = false, length = 150)
    private String fullName;

    /** Empresa del usuario; null = superadmin de la plataforma. */
    @Column(name = "company_id")
    private Long companyId;

    /** Sucursal donde trabaja por defecto. */
    @Column(name = "branch_id")
    private Long branchId;

    @ManyToMany(fetch = FetchType.EAGER)
    @JoinTable(name = "user_roles",
            joinColumns = @JoinColumn(name = "user_id"),
            inverseJoinColumns = @JoinColumn(name = "role_id"))
    private Set<Role> roles = new HashSet<>();

    /** Códigos de los roles activos (los que van al JWT). */
    public Set<String> activeRoleCodes() {
        Set<String> codes = new java.util.TreeSet<>();
        roles.stream().filter(r -> Boolean.TRUE.equals(r.getActive())).forEach(r -> codes.add(r.getCode()));
        return codes;
    }
}
