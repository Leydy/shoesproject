package pe.shoesproject.sales.domain.entities;

import java.util.Set;

/** Ciclo de vida de un pedido. */
public enum OrderStatus {
    PENDIENTE,
    PAGADO,
    ENVIADO,
    ENTREGADO,
    CANCELADO;

    /** Transiciones permitidas desde este estado. */
    public Set<OrderStatus> next() {
        return switch (this) {
            case PENDIENTE -> Set.of(PAGADO, CANCELADO);
            case PAGADO -> Set.of(ENVIADO, CANCELADO);
            case ENVIADO -> Set.of(ENTREGADO);
            case ENTREGADO, CANCELADO -> Set.of();
        };
    }
}
