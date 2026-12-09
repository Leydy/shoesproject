package pe.shoesproject.catalog.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;

/** Fardo (paca) de zapatillas: la unidad de venta de la tienda. */
@Entity
@Table(name = "bales")
@Getter
@Setter
@NoArgsConstructor
@org.hibernate.annotations.Filter(name = pe.shoesproject.shared.tenant.Tenancy.FILTER)
@EntityListeners(pe.shoesproject.shared.tenant.TenantListener.class)
public class Bale extends AuditableEntity implements pe.shoesproject.shared.tenant.TenantScoped {

    /** Empresa dueña del registro (la asigna TenantListener). */
    @Column(name = "company_id", nullable = false, updatable = false)
    private Long companyId;


    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 30)
    private String code;

    @Column(nullable = false, length = 150)
    private String name;

    @Column(length = 1000)
    private String description;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "category_id", nullable = false)
    private Category category;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private BaleGrade grade;

    @Column(length = 60)
    private String origin;

    @Column(name = "weight_kg", precision = 8, scale = 2)
    private BigDecimal weightKg;

    @Column(name = "pairs_approx")
    private Integer pairsApprox;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal price;

    @Column(nullable = false)
    private Integer stock = 0;

    @Column(name = "image_url", length = 1000)
    private String imageUrl;

    /** Control por lotes: cada compra entra como un lote y las ventas salen del que vence antes / del más antiguo. */
    @Column(name = "lot_control", nullable = false)
    private Boolean lotControl = false;

    /** Tipo de afectación del IGV (SUNAT Catálogo N.° 07): 10 gravado, 20 exonerado, 30 inafecto… */
    @Column(name = "tax_affectation_code", nullable = false, length = 2)
    private String taxAffectationCode = "10";

    /** Código de barras (EAN-13, UPC o interno) para comprar y vender escaneando. */
    @Column(length = 50)
    private String barcode;

    /** Marcas que trae el fardo (texto libre: «Nike, Adidas, Puma»). */
    @Column(length = 200)
    private String brands;

    /** Rango de tallas: «35 – 43». */
    @Column(name = "size_range", length = 60)
    private String sizeRange;

    /** Para quién es: HOMBRE, MUJER, NINOS, UNISEX o MIXTO. */
    @Column(length = 20)
    private String gender;

    /** Colores que predominan. */
    @Column(length = 200)
    private String colors;

    /** «Acerca de este fardo» de la tienda: un punto por línea. */
    @Column(length = 2000)
    private String highlights;
}
