package pe.shoesproject.store.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.time.LocalDateTime;

/** Reserva hecha desde la tienda o el chatbot: aparta el stock de sus productos hasta {@code expiresAt}. */
@Entity
@Table(name = "reservations")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Reservation extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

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
    @JoinColumn(name = "bale_id", nullable = false)
    private Bale bale;

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "customer_name", nullable = false, length = 150)
    private String customerName;

    @Column(name = "document_number", nullable = false, length = 20)
    private String documentNumber;

    @Column(nullable = false, length = 30)
    private String phone;

    @Column(length = 150)
    private String email;

    @Column(length = 500)
    private String notes;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private ReservationStatus status = ReservationStatus.ACTIVA;

    @Column(name = "expires_at", nullable = false)
    private LocalDateTime expiresAt;

    /** Productos reservados (la cabecera conserva el primero en bale/quantity). */
    @OneToMany(mappedBy = "reservation", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("id")
    private java.util.List<ReservationItem> items = new java.util.ArrayList<>();

    /** Pedido generado al convertir la reserva. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "order_id")
    private Order order;
}
