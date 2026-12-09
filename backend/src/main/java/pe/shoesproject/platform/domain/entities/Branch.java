package pe.shoesproject.platform.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/** Sucursal / tienda física de una empresa. */
@Entity
@Table(name = "branches")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Branch extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 100)
    private String name;

    @Column(length = 255)
    private String address;

    @Column(length = 30)
    private String phone;

    @Column(name = "is_main", nullable = false)
    private Boolean isMain = false;
}
