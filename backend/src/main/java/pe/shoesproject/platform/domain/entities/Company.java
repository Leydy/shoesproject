package pe.shoesproject.platform.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.time.LocalDate;
import java.util.Arrays;
import java.util.List;

/** Empresa cliente de la plataforma (una tienda/negocio con sus propios datos). */
@Entity
@Table(name = "companies")
@Getter
@Setter
@NoArgsConstructor
public class Company extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Identificador en la URL de su tienda: /t/{slug}. */
    @Column(nullable = false, unique = true, length = 40)
    private String slug;

    @Column(name = "trade_name", nullable = false, length = 100)
    private String tradeName;

    @Column(name = "legal_name", nullable = false, length = 150)
    private String legalName;

    @Column(length = 11)
    private String ruc;

    @Enumerated(EnumType.STRING)
    @Column(name = "tax_regime", nullable = false, length = 10)
    private TaxRegime taxRegime = TaxRegime.MYPE;

    @Column(length = 150)
    private String email;

    @Column(length = 30)
    private String phone;

    @Column(length = 20)
    private String whatsapp;

    @Column(length = 255)
    private String address;

    @Column(length = 150)
    private String slogan;

    @Column(length = 150)
    private String hours;

    @Column(length = 500)
    private String shipping;

    /** Medios de pago que muestra la tienda, separados por "|". */
    @Column(name = "payment_methods", length = 500)
    private String paymentMethods;

    @Column(name = "reservation_hours", nullable = false)
    private Integer reservationHours = 48;

    @ManyToOne(fetch = FetchType.EAGER, optional = false)
    @JoinColumn(name = "plan_id", nullable = false)
    private Plan plan;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private CompanyStatus status = CompanyStatus.ACTIVA;

    /** Último día pagado de la suscripción. */
    @Column(name = "expires_at", nullable = false)
    private LocalDate expiresAt;

    public List<String> paymentMethodList() {
        return paymentMethods == null || paymentMethods.isBlank() ? List.of()
                : Arrays.stream(paymentMethods.split("\\|")).map(String::trim).filter(s -> !s.isEmpty()).toList();
    }

    /** Puede trabajar: activa y con la suscripción al día. */
    public boolean isOperational() {
        return Boolean.TRUE.equals(getActive()) && status == CompanyStatus.ACTIVA && !expiresAt.isBefore(LocalDate.now());
    }
}
