package pe.shoesproject.catalog.domain.entities;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import pe.shoesproject.shared.entities.AuditableEntity;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * Tipo de afectación del IGV (Catálogo N.° 07 de SUNAT). Es un catálogo oficial y común a todas las empresas:
 * solo el superadministrador lo mantiene.
 */
@Entity
@Table(name = "tax_affectations")
@Getter
@Setter
@NoArgsConstructor
public class TaxAffectation extends AuditableEntity {

    /** Código SUNAT de 2 dígitos (10 gravado oneroso, 20 exonerado, 30 inafecto…). */
    @Id
    @Column(length = 2)
    private String code;

    @Column(nullable = false, length = 120)
    private String description;

    @Enumerated(EnumType.STRING)
    @Column(name = "igv_type", nullable = false, length = 15)
    private IgvType igvType;

    /** Catálogo N.° 05: código y nombre del tributo (1000 IGV, 9997 EXO, 9998 INA…). */
    @Column(name = "tribute_code", nullable = false, length = 4)
    private String tributeCode;

    @Column(name = "tribute_name", nullable = false, length = 10)
    private String tributeName;

    /** Tasa en %: 18 para IGV, 4 para IVAP, 0 para el resto. */
    @Column(nullable = false, precision = 5, scale = 2)
    private BigDecimal rate;

    /** false = transferencia gratuita o retiro (no se cobra). */
    @Column(nullable = false)
    private Boolean onerous;

    @Column(name = "sort_order", nullable = false)
    private Integer sortOrder = 0;

    /** IGV de una base imponible: solo las operaciones gravadas onerosas lo cobran. */
    public BigDecimal taxOf(BigDecimal base) {
        if (igvType != IgvType.GRAVADO || !Boolean.TRUE.equals(onerous) || rate.signum() == 0) {
            return BigDecimal.ZERO.setScale(2);
        }
        return base.multiply(rate).divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP);
    }
}
