package pe.shoesproject.inventory.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Ajuste de inventario: ingreso de fardos sin compra (sobrante, donación, devolución…) o salida sin venta
 * (merma, robo, consumo interno…). No lleva pagos: mueve el stock, el kardex y el asiento de inventario.
 */
@Entity
@Table(name = "inventory_adjustments")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class InventoryAdjustment extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** E = ingreso, S = salida. */
    public static final String IN = "E";
    public static final String OUT = "S";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Column(name = "branch_id", nullable = false)
    private Long branchId;

    @Column(length = 30)
    private String code;

    @Column(nullable = false, length = 1)
    private String direction;

    @Column(nullable = false, length = 30)
    private String reason;

    @Column(name = "adjustment_date", nullable = false)
    private LocalDate adjustmentDate;

    @Column(length = 500)
    private String notes;

    @Column(name = "total_units", nullable = false)
    private Integer totalUnits = 0;

    @Column(name = "total_cost", nullable = false, precision = 14, scale = 2)
    private BigDecimal totalCost = BigDecimal.ZERO;

    @Column(name = "created_by", length = 150)
    private String createdBy;

    @OneToMany(mappedBy = "adjustment", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id")
    private List<InventoryAdjustmentItem> items = new ArrayList<>();

    public void addItem(InventoryAdjustmentItem item) {
        item.setAdjustment(this);
        items.add(item);
    }
}
