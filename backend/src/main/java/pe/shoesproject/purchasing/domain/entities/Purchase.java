package pe.shoesproject.purchasing.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/** Compra a proveedor (al contado o al crédito). */
@Entity
@Table(name = "purchases")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Purchase extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    /** Sucursal donde se hizo la operación. */
    @Column(name = "branch_id", nullable = false)
    private Long branchId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 30)
    private String code;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "supplier_id", nullable = false)
    private Supplier supplier;

    @Enumerated(EnumType.STRING)
    @Column(name = "document_type", nullable = false, length = 20)
    private DocumentType documentType;

    @Column(name = "document_number", length = 40)
    private String documentNumber;

    @Column(name = "issue_date", nullable = false)
    private LocalDate issueDate;

    @Enumerated(EnumType.STRING)
    @Column(name = "payment_condition", nullable = false, length = 10)
    private PaymentCondition paymentCondition;

    @Column(name = "due_date")
    private LocalDate dueDate;

    /** Valor de compra sin IGV (base imponible). */
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal subtotal = BigDecimal.ZERO;

    /** IGV (crédito fiscal): solo facturas. */
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal igv = BigDecimal.ZERO;

    /** Importe a pagar = subtotal + IGV. */
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal total = BigDecimal.ZERO;

    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal paid = BigDecimal.ZERO;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PurchaseStatus status = PurchaseStatus.PENDIENTE;

    @Column(length = 500)
    private String notes;

    @OneToMany(mappedBy = "purchase", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id")
    private List<PurchaseItem> items = new ArrayList<>();

    @OneToMany(mappedBy = "purchase")
    @OrderBy("id")
    private List<SupplierPayment> payments = new ArrayList<>();

    /** Calendario de cuotas (solo crédito), en orden de vencimiento. */
    @OneToMany(mappedBy = "purchase", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("number")
    @org.hibernate.annotations.BatchSize(size = 50)
    private List<PurchaseInstallment> installments = new ArrayList<>();

    public void addInstallment(PurchaseInstallment i) {
        i.setPurchase(this);
        installments.add(i);
    }

    /**
     * Lo pagado de cada cuota: los pagos se aplican a las cuotas en orden (primero la más antigua).
     * Devuelve un arreglo paralelo a {@link #getInstallments()}.
     */
    public BigDecimal[] installmentsPaid() {
        BigDecimal left = paid;
        BigDecimal[] out = new BigDecimal[installments.size()];
        for (int k = 0; k < out.length; k++) {
            BigDecimal amount = installments.get(k).getAmount();
            BigDecimal applied = left.min(amount).max(BigDecimal.ZERO);
            out[k] = applied;
            left = left.subtract(applied);
        }
        return out;
    }

    /** El vencimiento visible es el de la próxima cuota sin pagar (o la última si ya se pagó todo). */
    public void refreshDueDate() {
        if (installments.isEmpty()) {
            return;
        }
        BigDecimal[] p = installmentsPaid();
        for (int k = 0; k < p.length; k++) {
            if (p[k].compareTo(installments.get(k).getAmount()) < 0) {
                dueDate = installments.get(k).getDueDate();
                return;
            }
        }
        dueDate = installments.get(installments.size() - 1).getDueDate();
    }

    public void addItem(PurchaseItem item) {
        item.setPurchase(this);
        items.add(item);
    }

    public BigDecimal balance() {
        return total.subtract(paid);
    }

    /** Recalcula el estado según lo pagado (no toca compras anuladas). */
    public void refreshStatus() {
        if (status == PurchaseStatus.ANULADA) {
            return;
        }
        refreshDueDate();
        if (paid.compareTo(total) >= 0) {
            status = PurchaseStatus.PAGADA;
        } else if (paid.signum() > 0) {
            status = PurchaseStatus.PARCIAL;
        } else {
            status = PurchaseStatus.PENDIENTE;
        }
    }
}
