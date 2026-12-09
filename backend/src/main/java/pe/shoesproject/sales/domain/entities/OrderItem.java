package pe.shoesproject.sales.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.catalog.domain.entities.Bale;

import java.math.BigDecimal;

@Entity
@Table(name = "order_items")
@Getter
@Setter
@NoArgsConstructor
public class OrderItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_id", nullable = false)
    private Order order;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "bale_id", nullable = false)
    private Bale bale;

    @Column(nullable = false)
    private Integer quantity;

    /** Precio del fardo congelado al momento de la venta. */
    @Column(name = "unit_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal unitPrice;

    /** Precio de lista del fardo al momento de la venta (unitPrice puede ser menor si se dio descuento). */
    @Column(name = "list_price", nullable = false, precision = 12, scale = 2)
    private BigDecimal listPrice;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotal;

    /** Tipo de afectación del IGV (SUNAT Catálogo N.° 07) de esta línea; por defecto la del fardo. */
    @Column(name = "tax_affectation_code", nullable = false, length = 2)
    private String taxAffectationCode = "10";

    /** IGV incluido en el subtotal (0 si es exonerado, inafecto o Nuevo RUS). */
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal igv = BigDecimal.ZERO;
}
