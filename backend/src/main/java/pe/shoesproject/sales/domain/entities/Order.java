package pe.shoesproject.sales.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/** Pedido / venta de uno o más fardos. */
@Entity(name = "SaleOrder") // "Order" choca con la palabra reservada ORDER en HQL
@Table(name = "orders")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Order extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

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
    @JoinColumn(name = "customer_id", nullable = false)
    private Customer customer;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private OrderStatus status = OrderStatus.PENDIENTE;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal total = BigDecimal.ZERO;

    @Column(length = 500)
    private String notes;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private OrderChannel channel = OrderChannel.TIENDA;

    /** CONTADO (se cobra antes de despachar) o CREDITO (cuenta por cobrar con vencimiento). */
    @Enumerated(EnumType.STRING)
    @Column(name = "payment_condition", nullable = false, length = 10)
    private pe.shoesproject.purchasing.domain.entities.PaymentCondition paymentCondition =
            pe.shoesproject.purchasing.domain.entities.PaymentCondition.CONTADO;

    @Column(name = "due_date")
    private java.time.LocalDate dueDate;

    /** Total cobrado (cobranzas vigentes). */
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal paid = BigDecimal.ZERO;

    /** Comprobante (nulo en pedidos anteriores a las series). */
    @Enumerated(EnumType.STRING)
    @Column(name = "document_type", length = 12)
    private SaleDocumentType documentType;

    @Column(length = 4)
    private String series;

    @Column(name = "doc_number")
    private Integer docNumber;

    @Column(name = "issue_date", nullable = false)
    private java.time.LocalDate issueDate = java.time.LocalDate.now();

    /** Operación gravada (total sin IGV). */
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal taxable = BigDecimal.ZERO;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal igv = BigDecimal.ZERO;

    /** Descuento otorgado respecto al precio de lista (informativo, ya restado del total). */
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal discount = BigDecimal.ZERO;

    /** Serie-número del comprobante (B001-00000012) o el código del pedido si no tiene. */
    public String documentCode() {
        return series != null && docNumber != null ? String.format("%s-%08d", series, docNumber) : code;
    }

    public BigDecimal balance() {
        return total.subtract(paid);
    }

    public boolean isCredit() {
        return paymentCondition == pe.shoesproject.purchasing.domain.entities.PaymentCondition.CREDITO;
    }

    /**
     * Estados a los que puede pasar. Al crédito se despacha sin pasar por PAGADO (el cobro se lleva aparte);
     * al contado hay que cobrar (PAGADO) antes de enviar.
     */
    public java.util.List<OrderStatus> nextStatuses() {
        if (isCredit()) {
            return switch (status) {
                case PENDIENTE -> java.util.List.of(OrderStatus.ENVIADO, OrderStatus.CANCELADO);
                case ENVIADO -> java.util.List.of(OrderStatus.ENTREGADO);
                default -> java.util.List.of();
            };
        }
        return status.next().stream().sorted().toList();
    }

    @OneToMany(mappedBy = "order", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderItem> items = new ArrayList<>();

    public void addItem(OrderItem item) {
        item.setOrder(this);
        items.add(item);
    }
}
