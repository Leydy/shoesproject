package pe.shoesproject.inventory.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.catalog.domain.entities.Bale;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Línea del kardex: un movimiento físico de un fardo y el saldo resultante. Inmutable. */
@Entity
@Table(name = "inventory_movements")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class InventoryMovement implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "bale_id", nullable = false)
    private Bale bale;

    @Column(name = "movement_date", nullable = false)
    private LocalDateTime movementDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private MovementType type;

    /** "E" entrada o "S" salida. */
    @Column(nullable = false, length = 1)
    private String direction;

    @Column(name = "document_ref", length = 40)
    private String documentRef;

    @Column(length = 255)
    private String description;

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "unit_cost", nullable = false, precision = 14, scale = 4)
    private BigDecimal unitCost;

    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal total;

    @Column(name = "balance_qty", nullable = false)
    private Integer balanceQty;

    @Column(name = "balance_unit_cost", nullable = false, precision = 14, scale = 4)
    private BigDecimal balanceUnitCost;

    @Column(name = "balance_total", nullable = false, precision = 14, scale = 2)
    private BigDecimal balanceTotal;

    @Column(name = "order_id")
    private Long orderId;

    @Column(name = "purchase_id")
    private Long purchaseId;

    @Column(name = "created_by", length = 150)
    private String createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private LocalDateTime createdAt;

    @PrePersist
    void onCreate() {
        createdAt = LocalDateTime.now();
        if (movementDate == null) {
            movementDate = createdAt;
        }
    }

    public boolean isEntry() {
        return "E".equals(direction);
    }
}
