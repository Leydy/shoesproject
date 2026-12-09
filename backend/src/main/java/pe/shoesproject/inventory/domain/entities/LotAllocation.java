package pe.shoesproject.inventory.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.LocalDateTime;

/** Unidades que salieron de un lote y para qué (venta, reserva, traslado…). Permite devolverlas al mismo lote. */
@Entity
@Table(name = "lot_allocations")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class LotAllocation implements pe.shoesproject.shared.tenant.TenantScoped {

    public static final String ORDER = "VENTA";
    public static final String RESERVATION = "RESERVA";
    public static final String TRANSFER = "TRASLADO";
    public static final String ADJUSTMENT = "AJUSTE";
    public static final String PURCHASE_VOID = "ANULA_COMPRA";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "lot_id", nullable = false)
    private Lot lot;

    @Column(name = "branch_id", nullable = false)
    private Long branchId;

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "source_type", length = 20)
    private String sourceType;

    @Column(name = "source_id")
    private Long sourceId;

    @Column(nullable = false)
    private Boolean returned = false;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt = LocalDateTime.now();
}
