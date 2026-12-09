package pe.shoesproject.sales.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

/** Serie de comprobantes (B001, F001, NV01…) con su último correlativo emitido. */
@Entity
@Table(name = "document_series")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class DocumentSeries extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    /** Sucursal donde se hizo la operación. */
    @Column(name = "branch_id", nullable = false)
    private Long branchId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(name = "document_type", nullable = false, length = 12)
    private SaleDocumentType documentType;

    @Column(nullable = false, unique = true, length = 4)
    private String series;

    @Column(name = "last_number", nullable = false)
    private Integer lastNumber = 0;

    /** Serie que se propone por defecto para su tipo de comprobante. */
    @Column(name = "is_default", nullable = false)
    private Boolean isDefault = false;

    public int take() {
        lastNumber = lastNumber + 1;
        return lastNumber;
    }
}
