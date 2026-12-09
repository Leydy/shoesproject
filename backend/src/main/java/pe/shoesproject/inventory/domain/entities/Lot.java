package pe.shoesproject.inventory.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.time.LocalDate;

/** Lote de un producto con control por lotes: lo que entró junto en una compra (o el stock que ya había). */
@Entity
@Table(name = "lots")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Lot extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Código del lote que guarda el stock que había antes de activar el control por lotes. */
    public static final String NO_LOT = "SIN-LOTE";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "bale_id", nullable = false)
    private Bale bale;

    @Column(nullable = false, length = 40)
    private String code;

    @Column(name = "purchase_id")
    private Long purchaseId;

    @Column(name = "supplier_name", length = 150)
    private String supplierName;

    @Column(name = "received_date", nullable = false)
    private LocalDate receivedDate;

    @Column(name = "expires_at")
    private LocalDate expiresAt;

    @Column(name = "unit_cost", precision = 14, scale = 4)
    private BigDecimal unitCost;

    @Column(name = "initial_qty", nullable = false)
    private Integer initialQty = 0;
}
