package pe.shoesproject.platform.domain.entities;

import java.math.BigDecimal;

/**
 * Régimen tributario de la empresa (Perú). Define qué se declara cada mes:
 * <ul>
 *   <li><b>NRUS</b>: cuota fija mensual (S/ 20 o S/ 50 según categoría); no paga IGV ni renta aparte; solo boletas.</li>
 *   <li><b>RER</b>: IGV + renta 1.5 % de los ingresos netos (pago definitivo).</li>
 *   <li><b>MYPE</b> (RMT): IGV + pago a cuenta de renta 1 % mientras los ingresos del año no pasen 300 UIT; luego 1.5 %.</li>
 *   <li><b>GENERAL</b>: IGV + pago a cuenta de renta 1.5 %.</li>
 * </ul>
 */
public enum TaxRegime {
    NRUS("Nuevo RUS", BigDecimal.ZERO, false, new BigDecimal("96000")),
    RER("Régimen Especial (RER)", new BigDecimal("0.015"), true, new BigDecimal("525000")),
    MYPE("Régimen MYPE Tributario", new BigDecimal("0.01"), true, null),
    GENERAL("Régimen General", new BigDecimal("0.015"), true, null);

    private final String label;
    private final BigDecimal incomeTaxRate;
    private final boolean paysIgv;
    /** Tope de ingresos anuales del régimen (null = se controla en UIT o no tiene tope). */
    private final BigDecimal annualLimit;

    TaxRegime(String label, BigDecimal incomeTaxRate, boolean paysIgv, BigDecimal annualLimit) {
        this.label = label;
        this.incomeTaxRate = incomeTaxRate;
        this.paysIgv = paysIgv;
        this.annualLimit = annualLimit;
    }

    public String label() {
        return label;
    }

    public BigDecimal incomeTaxRate() {
        return incomeTaxRate;
    }

    public boolean paysIgv() {
        return paysIgv;
    }

    public BigDecimal annualLimit() {
        return annualLimit;
    }
}
