package pe.shoesproject.sales.domain.entities;

/** Por dónde entró el pedido. */
public enum OrderChannel {
    /** Registrado por un vendedor en el panel. */
    TIENDA,
    /** Carrito de la tienda en línea. */
    WEB
}
