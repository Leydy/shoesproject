package pe.shoesproject.inventory.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * Traslado de fardos de una sucursal a otra. No toca el kardex ni la contabilidad
 * (el costo y el total de la empresa no cambian): solo reparte el stock.
 */
@Entity
@Table(name = "stock_transfers")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class StockTransfer extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Column(nullable = false, length = 30)
    private String code;

    @Column(name = "from_branch_id", nullable = false)
    private Long fromBranchId;

    @Column(name = "to_branch_id", nullable = false)
    private Long toBranchId;

    @Column(name = "transfer_date", nullable = false)
    private LocalDate transferDate;

    @Column(length = 255)
    private String notes;

    @Column(name = "created_by", length = 150)
    private String createdBy;

    @OneToMany(mappedBy = "transfer", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id")
    private List<StockTransferItem> items = new ArrayList<>();

    public void addItem(StockTransferItem item) {
        item.setTransfer(this);
        items.add(item);
    }
}
