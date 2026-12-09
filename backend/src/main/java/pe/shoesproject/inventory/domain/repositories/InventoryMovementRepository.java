package pe.shoesproject.inventory.domain.repositories;

import io.quarkus.hibernate.orm.panache.PanacheRepository;
import jakarta.enterprise.context.ApplicationScoped;
import pe.shoesproject.inventory.domain.entities.InventoryMovement;
import pe.shoesproject.inventory.domain.entities.MovementType;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

@ApplicationScoped
public class InventoryMovementRepository implements PanacheRepository<InventoryMovement> {

    /** Último movimiento = saldo actual del fardo. */
    public Optional<InventoryMovement> last(Long baleId) {
        return find("bale.id = ?1 order by id desc", baleId).firstResultOptional();
    }

    public Optional<InventoryMovement> lastBefore(Long baleId, LocalDateTime before) {
        return find("bale.id = ?1 and movementDate < ?2 order by id desc", baleId, before).firstResultOptional();
    }

    public List<InventoryMovement> between(Long baleId, LocalDateTime from, LocalDateTime to) {
        return list("bale.id = ?1 and movementDate >= ?2 and movementDate < ?3 order by id", baleId, from, to);
    }

    /** Costo unitario con que salió un fardo en una venta (para reingresarlo igual si se cancela). */
    public Optional<InventoryMovement> saleExit(Long orderId, Long baleId) {
        return find("orderId = ?1 and bale.id = ?2 and type = ?3 order by id desc", orderId, baleId, MovementType.VENTA)
                .firstResultOptional();
    }

    /** Saldo actual de todos los fardos con kardex abierto: baleId → último movimiento. */
    public Map<Long, InventoryMovement> currentBalances() {
        return list("id in (select max(m.id) from InventoryMovement m group by m.bale.id)").stream()
                .collect(Collectors.toMap(m -> m.getBale().getId(), m -> m));
    }

    public List<InventoryMovement> byTypeBetween(List<MovementType> types, LocalDateTime from, LocalDateTime to) {
        return list("type in ?1 and movementDate >= ?2 and movementDate < ?3", types, from, to);
    }
}
