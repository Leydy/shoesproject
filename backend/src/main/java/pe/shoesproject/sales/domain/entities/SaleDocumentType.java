package pe.shoesproject.sales.domain.entities;

import java.util.regex.Pattern;

/** Comprobante que respalda la venta (código SUNAT del catálogo 01; la nota de venta es un documento interno). */
public enum SaleDocumentType {
    FACTURA("01", "Factura", "^F[A-Z0-9]{3}$"),
    BOLETA("03", "Boleta de venta", "^B[A-Z0-9]{3}$"),
    NOTA_VENTA("NV", "Nota de venta", "^[A-Z0-9]{4}$");

    private final String sunatCode;
    private final String label;
    private final Pattern seriesPattern;

    SaleDocumentType(String sunatCode, String label, String seriesPattern) {
        this.sunatCode = sunatCode;
        this.label = label;
        this.seriesPattern = Pattern.compile(seriesPattern);
    }

    public String sunatCode() {
        return sunatCode;
    }

    public String label() {
        return label;
    }

    /** Factura: serie F###; boleta: B###; nota de venta: 4 caracteres libres. */
    public boolean acceptsSeries(String series) {
        return series != null && seriesPattern.matcher(series).matches();
    }
}
