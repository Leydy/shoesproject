package pe.shoesproject.inventory.domain.services;

import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.inventory.application.dto.StockDtos.*;
import pe.shoesproject.inventory.domain.entities.BranchStock;
import pe.shoesproject.inventory.domain.entities.Lot;
import pe.shoesproject.inventory.domain.entities.LotAllocation;
import pe.shoesproject.inventory.domain.entities.LotStock;
import pe.shoesproject.inventory.domain.entities.StockTransfer;
import pe.shoesproject.inventory.domain.entities.StockTransferItem;
import pe.shoesproject.platform.domain.entities.Branch;
import pe.shoesproject.platform.domain.repositories.BranchRepository;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Stock repartido por sucursal. Toda entrada o salida de fardos pasa por aquí para que
 * {@code Bale.stock} (total de la empresa) y {@code branch_stock} (cada sucursal) siempre cuadren.
 * Quien llama debe tener el fardo bloqueado (PESSIMISTIC_WRITE).
 */
@ApplicationScoped
public class StockService {

    @Inject
    EntityManager em;

    @Inject
    BranchContext branchContext;

    @Inject
    BranchRepository branches;

    @Inject
    BaleRepository bales;

    @Inject
    SecurityIdentity identity;

    // ================================================================ operaciones

    /**
     * Saca fardos de una sucursal (venta, reserva, merma…). Si el producto tiene control por lotes, salen solos
     * del lote que vence antes (o del más antiguo); lo devuelto dice de qué lotes salió. Vincúlalo con {@link #link}.
     */
    public List<LotAllocation> take(Bale bale, Long branchId, int qty) {
        BranchStock row = row(branchId, bale);
        if (row.getStock() < qty) {
            throw new BusinessException(notEnough(bale, branchId, row.getStock(), qty));
        }
        List<LotAllocation> allocations = lotControl(bale) ? takeLots(bale, branchId, row.getStock(), qty) : List.of();
        row.setStock(row.getStock() - qty);
        bale.setStock(bale.getStock() - qty);
        return allocations;
    }

    /**
     * Venta eligiendo lotes: {@code picks} (lote → cantidad) dice de qué lote sale cada parte; lo que falte para
     * completar {@code qty} sale solo, primero del que vence antes (FEFO) o del más antiguo (FIFO).
     */
    public List<LotAllocation> take(Bale bale, Long branchId, int qty, Map<Long, Integer> picks) {
        if (picks == null || picks.isEmpty()) {
            return take(bale, branchId, qty);
        }
        if (!lotControl(bale)) {
            throw new BusinessException(bale.getCode() + " no lleva control por lotes");
        }
        int picked = picks.values().stream().mapToInt(Integer::intValue).sum();
        if (picked > qty) {
            throw new BusinessException("Los lotes elegidos de " + bale.getCode() + " suman " + picked + " y la línea tiene " + qty);
        }
        BranchStock row = row(branchId, bale);
        if (row.getStock() < qty) {
            throw new BusinessException(notEnough(bale, branchId, row.getStock(), qty));
        }
        reconcile(bale, branchId, row.getStock());
        List<LotAllocation> out = new ArrayList<>();
        for (Map.Entry<Long, Integer> e : picks.entrySet()) {
            Lot lot = em.find(Lot.class, e.getKey());
            if (lot == null || !lot.getBale().getId().equals(bale.getId())) {
                throw new BusinessException("El lote elegido no es de " + bale.getCode());
            }
            LotStock ls = lotRow(lot, branchId);
            if (ls.getStock() < e.getValue()) {
                throw new BusinessException("Del lote " + lot.getCode() + " de " + bale.getCode() + " solo quedan "
                        + ls.getStock() + " en esta tienda");
            }
            ls.setStock(ls.getStock() - e.getValue());
            LotAllocation a = allocation(lot, branchId, e.getValue(), null, null);
            em.persist(a);
            out.add(a);
        }
        out.addAll(takeFefo(bale, branchId, qty - picked));
        row.setStock(row.getStock() - qty);
        bale.setStock(bale.getStock() - qty);
        return out;
    }

    /** Lote que se puede vender en la sucursal, en el orden en que deben salir (vence antes / más antiguo). */
    public record LotForSale(Long lotId, String code, LocalDate receivedDate, LocalDate expiresAt, Long daysToExpire,
                             int stock, String supplierName, Long purchaseId) {
    }

    public List<LotForSale> lotsForSale(Bale bale, Long branchId) {
        if (!lotControl(bale)) {
            return List.of();
        }
        reconcile(bale, branchId, row(branchId, bale).getStock());
        LocalDate today = LocalDate.now();
        return lotRows(bale, branchId).stream().map(ls -> {
            Lot l = ls.getLot();
            return new LotForSale(l.getId(), l.getCode(), l.getReceivedDate(), l.getExpiresAt(),
                    l.getExpiresAt() == null ? null : java.time.temporal.ChronoUnit.DAYS.between(today, l.getExpiresAt()),
                    ls.getStock(), l.getSupplierName(), l.getPurchaseId());
        }).toList();
    }

    /** Ingresa fardos a una sucursal (devolución, sobrante…). Con lotes, van al lote «SIN-LOTE». */
    public void put(Bale bale, Long branchId, int qty) {
        BranchStock row = row(branchId, bale);
        if (lotControl(bale)) {
            reconcile(bale, branchId, row.getStock());
            addLot(noLot(bale), branchId, qty);
        }
        row.setStock(row.getStock() + qty);
        bale.setStock(bale.getStock() + qty);
    }

    /** Fija el stock de una sucursal (al crear o editar el fardo a mano). */
    public void set(Bale bale, Long branchId, int qty) {
        int current = row(branchId, bale).getStock();
        if (qty > current) {
            put(bale, branchId, qty - current);
        } else if (qty < current) {
            link(take(bale, branchId, current - qty), LotAllocation.ADJUSTMENT, null);
        }
    }

    // ================================================================ lotes

    /** Anota para qué salió cada parte (venta 12, reserva 4…), para poder devolverlo al mismo lote. */
    public void link(List<LotAllocation> allocations, String type, Long sourceId) {
        allocations.forEach(a -> {
            a.setSourceType(type);
            a.setSourceId(sourceId);
        });
    }

    /**
     * Devuelve a sus lotes (y a su sucursal) lo que salió para una venta o reserva que se anula.
     *
     * @return unidades devueltas por fardo (lo que no estaba en lotes lo devuelve quien llama con {@link #put})
     */
    public Map<Long, Integer> giveBack(String type, Long sourceId) {
        Map<Long, Integer> restored = new HashMap<>();
        List<LotAllocation> list = em.createQuery("""
                        from LotAllocation a join fetch a.lot l
                        where a.sourceType = ?1 and a.sourceId = ?2 and a.returned = false""", LotAllocation.class)
                .setParameter(1, type).setParameter(2, sourceId).getResultList();
        for (LotAllocation a : list) {
            Bale bale = bales.findById(a.getLot().getBale().getId(), LockModeType.PESSIMISTIC_WRITE);
            addLot(a.getLot(), a.getBranchId(), a.getQuantity());
            BranchStock row = row(a.getBranchId(), bale);
            row.setStock(row.getStock() + a.getQuantity());
            bale.setStock(bale.getStock() + a.getQuantity());
            a.setReturned(true);
            restored.merge(bale.getId(), a.getQuantity(), Integer::sum);
        }
        return restored;
    }

    /** Lote de una compra (si la compra trae el mismo fardo en dos líneas, se suma al mismo lote). */
    public Lot purchaseLot(Bale bale, String code, Long purchaseId, String supplierName, LocalDate received,
                           LocalDate expiresAt, java.math.BigDecimal unitCost) {
        String c = code.trim().toUpperCase();
        Lot lot = em.createQuery("from Lot l where l.bale.id = ?1 and upper(l.code) = ?2", Lot.class)
                .setParameter(1, bale.getId()).setParameter(2, c).getResultStream().findFirst().orElse(null);
        if (lot != null && !Objects.equals(lot.getPurchaseId(), purchaseId)) {
            throw new BusinessException("Ya existe el lote " + c + " de " + bale.getCode() + "; usa otro código");
        }
        if (lot == null) {
            lot = new Lot();
            lot.setBale(bale);
            lot.setCode(c);
            lot.setPurchaseId(purchaseId);
            lot.setSupplierName(supplierName);
            lot.setReceivedDate(received);
            lot.setExpiresAt(expiresAt);
            lot.setUnitCost(unitCost);
            em.persist(lot);
        }
        return lot;
    }

    /** Prefijo de los códigos de lote automáticos: L-000001, L-000002… (correlativo por empresa). */
    public static final String AUTO_PREFIX = "L-";

    /** Los próximos {@code count} códigos de lote automáticos, de uno en uno. */
    public List<String> nextLotCodes(int count) {
        return nextLotCodes(count, List.of());
    }

    /** Igual, saltando también los códigos que ya vienen en la misma operación. */
    public List<String> nextLotCodes(int count, java.util.Collection<String> alsoUsed) {
        long last = java.util.stream.Stream.concat(
                        em.createQuery("select l.code from Lot l where l.code like :p", String.class)
                                .setParameter("p", AUTO_PREFIX + "%").getResultStream(),
                        alsoUsed.stream().map(c -> c.trim().toUpperCase()).filter(c -> c.startsWith(AUTO_PREFIX)))
                .map(c -> c.substring(AUTO_PREFIX.length()))
                .filter(n -> n.matches("\\d{1,12}"))
                .mapToLong(Long::parseLong).max().orElse(0);
        List<String> out = new java.util.ArrayList<>();
        for (int k = 1; k <= Math.max(1, Math.min(count, 200)); k++) {
            out.add(AUTO_PREFIX + String.format("%06d", last + k));
        }
        return out;
    }

    /** ¿El código de lote ya lo usa otra compra de la empresa? (en una misma compra se puede repetir entre fardos) */
    public boolean lotCodeTaken(String code, Long purchaseId) {
        return em.createQuery("select count(l) from Lot l where upper(l.code) = ?1 and (l.purchaseId is null or l.purchaseId <> ?2)", Long.class)
                .setParameter(1, code.trim().toUpperCase()).setParameter(2, purchaseId).getSingleResult() > 0;
    }

    /** Lotes que creó una compra para un fardo. */
    public List<Lot> lotsOfPurchase(Long purchaseId, Long baleId) {
        return em.createQuery("from Lot l where l.purchaseId = ?1 and l.bale.id = ?2 order by l.id", Lot.class)
                .setParameter(1, purchaseId).setParameter(2, baleId).getResultList();
    }

    /** Lote creado por una compra para un fardo (si el fardo tiene control por lotes). */
    public Optional<Lot> lotOfPurchase(Long purchaseId, Long baleId) {
        return em.createQuery("from Lot l where l.purchaseId = ?1 and l.bale.id = ?2", Lot.class)
                .setParameter(1, purchaseId).setParameter(2, baleId).getResultStream().findFirst();
    }

    /** Ingresa fardos a un lote concreto (compra). */
    public void putInLot(Bale bale, Long branchId, int qty, Lot lot) {
        BranchStock row = row(branchId, bale);
        reconcile(bale, branchId, row.getStock());
        addLot(lot, branchId, qty);
        lot.setInitialQty(lot.getInitialQty() + qty);
        row.setStock(row.getStock() + qty);
        bale.setStock(bale.getStock() + qty);
    }

    /** Saca fardos de un lote concreto (anulación de la compra que lo creó). */
    public void takeFromLot(Bale bale, Long branchId, int qty, Lot lot, Long sourceId) {
        BranchStock row = row(branchId, bale);
        LotStock ls = lotRow(lot, branchId);
        if (ls.getStock() < qty || row.getStock() < qty) {
            throw new BusinessException("No se puede anular: del lote " + lot.getCode() + " de " + bale.getCode()
                    + " ya salieron fardos (quedan " + ls.getStock() + " de " + qty + ")");
        }
        ls.setStock(ls.getStock() - qty);
        row.setStock(row.getStock() - qty);
        bale.setStock(bale.getStock() - qty);
        em.persist(allocation(lot, branchId, qty, LotAllocation.PURCHASE_VOID, sourceId));
    }

    /** Al activar el control por lotes: el stock que ya había queda en el lote «SIN-LOTE» de cada sucursal. */
    public void startLots(Bale bale) {
        em.createQuery("from BranchStock s where s.bale.id = ?1", BranchStock.class).setParameter(1, bale.getId())
                .getResultList().forEach(s -> reconcile(bale, s.getBranchId(), s.getStock()));
    }

    private static boolean lotControl(Bale bale) {
        return Boolean.TRUE.equals(bale.getLotControl());
    }

    /** Reparte la salida entre lotes: primero el que vence antes; sin vencimiento, el más antiguo. */
    private List<LotAllocation> takeLots(Bale bale, Long branchId, int branchStock, int qty) {
        reconcile(bale, branchId, branchStock);
        return takeFefo(bale, branchId, qty);
    }

    private List<LotAllocation> takeFefo(Bale bale, Long branchId, int qty) {
        List<LotAllocation> out = new ArrayList<>();
        int left = qty;
        for (LotStock ls : lotRows(bale, branchId)) {
            if (left == 0) {
                break;
            }
            int q = Math.min(left, ls.getStock());
            if (q <= 0) {
                continue;
            }
            ls.setStock(ls.getStock() - q);
            LotAllocation a = allocation(ls.getLot(), branchId, q, null, null);
            em.persist(a);
            out.add(a);
            left -= q;
        }
        return out;
    }

    /** Asegura que los lotes de la sucursal sumen su stock (lo que falte va a «SIN-LOTE»; lo que sobre se quita). */
    private void reconcile(Bale bale, Long branchId, int branchStock) {
        List<LotStock> rows = lotRows(bale, branchId);
        int sum = rows.stream().mapToInt(LotStock::getStock).sum();
        if (branchStock > sum) {
            addLot(noLot(bale), branchId, branchStock - sum);
        } else if (branchStock < sum) {
            int extra = sum - branchStock;
            for (LotStock ls : rows) {
                int q = Math.min(extra, ls.getStock());
                ls.setStock(ls.getStock() - q);
                extra -= q;
                if (extra == 0) {
                    break;
                }
            }
        }
    }

    private List<LotStock> lotRows(Bale bale, Long branchId) {
        return em.createQuery("""
                        select s from LotStock s join fetch s.lot l
                        where l.bale.id = ?1 and s.branchId = ?2 and s.stock > 0
                        order by case when l.expiresAt is null then 1 else 0 end, l.expiresAt, l.receivedDate, l.id""", LotStock.class)
                .setParameter(1, bale.getId()).setParameter(2, branchId)
                .setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultList();
    }

    private void addLot(Lot lot, Long branchId, int qty) {
        LotStock ls = lotRow(lot, branchId);
        ls.setStock(ls.getStock() + qty);
    }

    private LotStock lotRow(Lot lot, Long branchId) {
        if (lot.getId() != null) {
            Optional<LotStock> found = em.createQuery("from LotStock s where s.lot.id = ?1 and s.branchId = ?2", LotStock.class)
                    .setParameter(1, lot.getId()).setParameter(2, branchId)
                    .setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultStream().findFirst();
            if (found.isPresent()) {
                return found.get();
            }
        }
        LotStock ls = new LotStock();
        ls.setLot(lot);
        ls.setBranchId(branchId);
        ls.setStock(0);
        em.persist(ls);
        return ls;
    }

    /** Lote donde queda el stock sin lote conocido (el que había antes, devoluciones sueltas, sobrantes). */
    private Lot noLot(Bale bale) {
        return em.createQuery("from Lot l where l.bale.id = ?1 and l.code = ?2", Lot.class)
                .setParameter(1, bale.getId()).setParameter(2, Lot.NO_LOT).getResultStream().findFirst()
                .orElseGet(() -> {
                    Lot lot = new Lot();
                    lot.setBale(bale);
                    lot.setCode(Lot.NO_LOT);
                    lot.setReceivedDate(LocalDate.of(2000, 1, 1)); // sale primero: es lo más antiguo
                    lot.setInitialQty(0);
                    em.persist(lot);
                    em.flush();
                    return lot;
                });
    }

    private static LotAllocation allocation(Lot lot, Long branchId, int qty, String type, Long sourceId) {
        LotAllocation a = new LotAllocation();
        a.setLot(lot);
        a.setBranchId(branchId);
        a.setQuantity(qty);
        a.setSourceType(type);
        a.setSourceId(sourceId);
        return a;
    }

    public int available(Long baleId, Long branchId) {
        return em.createQuery("select s.stock from BranchStock s where s.branchId = ?1 and s.bale.id = ?2", Integer.class)
                .setParameter(1, branchId).setParameter(2, baleId).getResultStream().findFirst().orElse(0);
    }

    /**
     * Sucursal que atiende un pedido o reserva de la tienda web: la principal si tiene todo,
     * si no la que tenga todo lo pedido. Si ninguna sola lo tiene, la principal (y avisará qué falta).
     */
    public Long branchFor(Map<Long, Integer> quantities) {
        Branch main = branchContext.main();
        List<Long> candidates = new ArrayList<>();
        candidates.add(main.getId());
        branches.list("active = true and id <> ?1 order by id", main.getId()).forEach(b -> candidates.add(b.getId()));
        for (Long branchId : candidates) {
            boolean ok = quantities.entrySet().stream().allMatch(e -> available(e.getKey(), branchId) >= e.getValue());
            if (ok) {
                return branchId;
            }
        }
        return main.getId();
    }

    // ================================================================ consultas

    /** Stock por sucursal; {@code branchId} null = todas las sucursales. */
    @Transactional
    public List<BranchStockRow> list(Long branchId) {
        Map<Long, String> names = branchNames();
        String q = "from BranchStock s" + (branchId != null ? " where s.branchId = ?1" : "") + " order by s.bale.id, s.branchId";
        var query = em.createQuery(q, BranchStock.class);
        if (branchId != null) {
            query.setParameter(1, branchId);
        }
        return query.getResultList().stream()
                .map(s -> new BranchStockRow(s.getBale().getId(), s.getBranchId(), names.getOrDefault(s.getBranchId(), ""), s.getStock()))
                .toList();
    }

    // ================================================================ traslados

    @Transactional
    public TransferResponse transfer(TransferRequest dto) {
        if (dto.fromBranchId().equals(dto.toBranchId())) {
            throw new BusinessException("Elige dos sucursales distintas");
        }
        Branch from = activeBranch(dto.fromBranchId());
        Branch to = activeBranch(dto.toBranchId());

        Map<Long, Integer> quantities = new LinkedHashMap<>();
        dto.items().forEach(i -> quantities.merge(i.baleId(), i.quantity(), Integer::sum));

        List<LotAllocation> transferAllocations = new ArrayList<>();
        StockTransfer t = new StockTransfer();
        t.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        t.setFromBranchId(from.getId());
        t.setToBranchId(to.getId());
        t.setTransferDate(LocalDate.now());
        t.setNotes(dto.notes() == null || dto.notes().isBlank() ? null : dto.notes().trim());
        t.setCreatedBy(identity.isAnonymous() ? null : identity.getPrincipal().getName());
        for (Map.Entry<Long, Integer> e : quantities.entrySet()) {
            Bale bale = bales.findByIdOptional(e.getKey(), LockModeType.PESSIMISTIC_WRITE)
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + e.getKey()));
            List<LotAllocation> moved = take(bale, from.getId(), e.getValue());
            if (moved.isEmpty()) {
                put(bale, to.getId(), e.getValue());
            } else {
                // Cada lote llega igual a la otra sucursal
                BranchStock dest = row(to.getId(), bale);
                reconcile(bale, to.getId(), dest.getStock());
                moved.forEach(a -> addLot(a.getLot(), to.getId(), a.getQuantity()));
                dest.setStock(dest.getStock() + e.getValue());
                bale.setStock(bale.getStock() + e.getValue());
                transferAllocations.addAll(moved);
            }
            StockTransferItem item = new StockTransferItem();
            item.setBale(bale);
            item.setQuantity(e.getValue());
            t.addItem(item);
        }
        em.persist(t);
        em.flush();
        t.setCode(String.format("TRA-%06d", t.getId()));
        link(transferAllocations, LotAllocation.TRANSFER, t.getId());
        return toDto(t, branchNames());
    }

    @Transactional
    public List<TransferResponse> transfers() {
        Map<Long, String> names = branchNames();
        return em.createQuery("from StockTransfer t order by t.id desc", StockTransfer.class).setMaxResults(100)
                .getResultList().stream().map(t -> toDto(t, names)).toList();
    }

    // ================================================================ helpers

    private BranchStock row(Long branchId, Bale bale) {
        Optional<BranchStock> found = em.createQuery("from BranchStock s where s.branchId = ?1 and s.bale.id = ?2", BranchStock.class)
                .setParameter(1, branchId).setParameter(2, bale.getId())
                .setLockMode(LockModeType.PESSIMISTIC_WRITE).getResultStream().findFirst();
        if (found.isPresent()) {
            return found.get();
        }
        BranchStock s = new BranchStock();
        s.setBranchId(branchId);
        s.setBale(bale);
        s.setStock(0);
        em.persist(s);
        return s;
    }

    private String notEnough(Bale bale, Long branchId, int have, int want) {
        String where = branchContext.name(branchId);
        String elsewhere = em.createQuery("""
                        select s.branchId, s.stock from BranchStock s
                        where s.bale.id = ?1 and s.branchId <> ?2 and s.stock > 0 order by s.stock desc""", Object[].class)
                .setParameter(1, bale.getId()).setParameter(2, branchId).getResultList().stream()
                .map(r -> branchContext.name((Long) r[0]) + " tiene " + r[1])
                .collect(Collectors.joining(", "));
        return "En " + where + " solo hay " + have + " de " + bale.getCode() + " (pediste " + want + ")"
                + (elsewhere.isEmpty() ? "" : ". " + elsewhere + ": pásalos con «Pasar a otra sucursal»");
    }

    private Branch activeBranch(Long id) {
        return branches.findByIdOptional(id).filter(b -> Boolean.TRUE.equals(b.getActive()))
                .orElseThrow(() -> new NotFoundException("Sucursal no encontrada o inactiva: " + id));
    }

    private Map<Long, String> branchNames() {
        return branches.listAll().stream().collect(Collectors.toMap(Branch::getId, Branch::getName));
    }

    private static TransferResponse toDto(StockTransfer t, Map<Long, String> names) {
        List<TransferItemResponse> items = t.getItems().stream()
                .map(i -> new TransferItemResponse(i.getBale().getId(), i.getBale().getCode(), i.getBale().getName(), i.getQuantity()))
                .toList();
        return new TransferResponse(t.getId(), t.getCode(), t.getFromBranchId(), names.getOrDefault(t.getFromBranchId(), ""),
                t.getToBranchId(), names.getOrDefault(t.getToBranchId(), ""), t.getTransferDate(), t.getNotes(),
                t.getCreatedBy(), t.getCreatedAt(), items.stream().mapToInt(TransferItemResponse::quantity).sum(), items);
    }
}
