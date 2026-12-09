package pe.shoesproject.catalog.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

@Entity
@Table(name = "categories")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.FilterDef(name = pe.shoesproject.shared.tenant.Tenancy.FILTER,
        defaultCondition = pe.shoesproject.shared.tenant.Tenancy.CONDITION,
        parameters = @org.hibernate.annotations.ParamDef(name = pe.shoesproject.shared.tenant.Tenancy.PARAM, type = Long.class,
                resolver = pe.shoesproject.shared.tenant.CompanyIdResolver.class),
        autoEnabled = true, applyToLoadByKey = true)
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Category extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 100)
    private String name;

    @Column(length = 255)
    private String description;
}
