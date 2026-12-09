package pe.shoesproject.cash.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/** Ingreso ("I") o egreso ("E") de dinero. Solo el efectivo cuenta para el arqueo. */
@Entity
@Table(name = "cash_movements")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class CashMovement extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "session_id")
    private CashSession session;

    @Column(name = "movement_date", nullable = false)
    private LocalDateTime movementDate;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private CashMovementType type;

    /** "I" ingreso, "E" egreso. */
    @Column(nullable = false, length = 1)
    private String direction;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PaymentMethod method;

    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal amount;

    @Column(nullable = false, length = 255)
    private String description;

    @Column(length = 60)
    private String reference;

    /** Documento relacionado (COB-, PAG-, CAJ-…). */
    @Column(name = "source_ref", length = 40)
    private String sourceRef;

    /** Cuenta contable del gasto/ingreso (solo GASTO / INGRESO). */
    @Column(name = "account_code", length = 10)
    private String accountCode;

    @Column(name = "journal_entry_id")
    private Long journalEntryId;

    @Column(name = "created_by", length = 150)
    private String createdBy;

    public boolean isIncome() {
        return "I".equals(direction);
    }
}
