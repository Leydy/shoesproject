package pe.shoesproject.platform.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;

/** Plan de suscripción que el superadmin vende a cada empresa. */
@Entity
@Table(name = "plans")
@Getter
@Setter
@NoArgsConstructor
public class Plan extends AuditableEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 20)
    private String code;

    @Column(nullable = false, length = 60)
    private String name;

    @Column(name = "max_users", nullable = false)
    private Integer maxUsers;

    @Column(name = "max_branches", nullable = false)
    private Integer maxBranches;

    @Column(name = "monthly_price", nullable = false, precision = 10, scale = 2)
    private BigDecimal monthlyPrice;
}
