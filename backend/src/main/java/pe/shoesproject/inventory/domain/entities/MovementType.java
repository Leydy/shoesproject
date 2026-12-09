package pe.shoesproject.inventory.domain.entities;

/** Tipo de operación del kardex (tabla 12 SUNAT simplificada). */
public enum MovementType {
    SALDO_INICIAL("E", "Saldo inicial"),
    COMPRA("E", "Compra"),
    VENTA("S", "Venta"),
    DEVOLUCION_VENTA("E", "Devolución de venta"),
    ANULACION_COMPRA("S", "Anulación de compra"),
    AJUSTE_ENTRADA("E", "Ajuste (sobrante)"),
    AJUSTE_SALIDA("S", "Ajuste (merma / faltante)");

    private final String direction;
    private final String label;

    MovementType(String direction, String label) {
        this.direction = direction;
        this.label = label;
    }

    public String direction() {
        return direction;
    }

    public String label() {
        return label;
    }
}
