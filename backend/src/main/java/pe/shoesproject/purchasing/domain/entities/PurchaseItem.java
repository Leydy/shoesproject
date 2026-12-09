package pe.shoesproject.purchasing.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.catalog.domain.entities.Bale;

import java.math.BigDecimal;

@Entity
@Table(name = "purchase_items")
@Getter
@Setter
@NoArgsConstructor
public class PurchaseItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "purchase_id", nullable = false)
    private Purchase purchase;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "bale_id", nullable = false)
    private Bale bale;

    @Column(nullable = false)
    private Integer quantity;

    @Column(name = "unit_cost", nullable = false, precision = 14, scale = 4)
    private BigDecimal unitCost;

    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal subtotal;

    /** Afectación IGV con la que se compró (SUNAT Catálogo N.° 07). */
    @Column(name = "tax_affectation_code", nullable = false, length = 2)
    private String taxAffectationCode = "10";

    /** IGV de la línea (solo factura y afectación gravada onerosa). */
    @Column(nullable = false, precision = 14, scale = 2)
    private BigDecimal igv = BigDecimal.ZERO;
}
