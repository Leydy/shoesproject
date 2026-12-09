package pe.shoesproject.payments.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.shared.entities.AuditableEntity;

/**
 * Forma de pago que la empresa acepta o usa (Efectivo, Yape, Plin, Transferencia BCP…). Mantenimiento por empresa.
 * {@code kind} es el tipo base: decide si mueve la caja (EFECTIVO) y la cuenta contable (1011 caja / 1041 bancos).
 */
@Entity
@Table(name = "payment_methods")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class PaymentMethodConfig extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 60)
    private String name;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PaymentMethod kind;

    /** Pide el n.° de operación y no deja repetirlo. */
    @Column(name = "requires_reference", nullable = false)
    private Boolean requiresReference = false;

    @Column(name = "sort_order", nullable = false)
    private Integer sortOrder = 0;
}
