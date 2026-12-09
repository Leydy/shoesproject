package pe.shoesproject.store.domain.entities;

public enum ReservationStatus {
    /** Stock apartado, esperando al cliente. */
    ACTIVA,
    /** Se convirtió en pedido. */
    CONVERTIDA,
    /** Cancelada por la tienda o el cliente; el stock se devolvió. */
    CANCELADA,
    /** Pasó el plazo sin concretarse; el stock se devolvió. */
    VENCIDA
}
