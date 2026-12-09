package pe.shoesproject.accounting.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/** Cuenta del plan contable (PCGE). Solo las de movimiento ({@code acceptsEntries}) reciben asientos. */
@Entity
@Table(name = "accounts")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Account extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 10)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(name = "account_type", nullable = false, length = 12)
    private AccountType type;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private AccountNature nature;

    @Column(nullable = false)
    private Integer level;

    @Column(name = "parent_code", length = 10)
    private String parentCode;

    @Column(name = "accepts_entries", nullable = false)
    private Boolean acceptsEntries = false;
}
