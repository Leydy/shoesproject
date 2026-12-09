package pe.shoesproject.inventory.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.inventory.domain.entities.Lot;
import pe.shoesproject.inventory.domain.entities.LotAllocation;
import pe.shoesproject.inventory.domain.entities.LotStock;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.store.domain.entities.Reservation;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/** Consulta de lotes: cuánto queda de cada uno, en qué sucursal, cuándo vence y a quién se vendió. */
@ApplicationScoped
public class LotService {

    /** Días antes del vencimiento en que un lote se marca «por vencer». */
    public static final int EXPIRING_DAYS = 30;

    @Inject
    EntityManager em;

    @Inject
    BranchContext branchContext;

    @Inject
    StockService stock;

    @Inject
    pe.shoesproject.pricing.domain.services.PriceListService priceLists;

    /** Lote que se puede vender ahora en la sucursal, con su precio que rige y si es el que debe salir primero. */
    public record SaleLot(Long lotId, String code, LocalDate receivedDate, LocalDate expiresAt, Long daysToExpire,
                          int stock, String supplierName, String purchaseCode, java.math.BigDecimal price, String priceSource,
                          boolean first) {
    }

    /** Lotes con stock en la sucursal actual, en el orden en que deben salir (vence antes; si no vencen, el más antiguo). */
    @Transactional
    public List<SaleLot> forSale(Long baleId) {
        pe.shoesproject.catalog.domain.entities.Bale bale = em.find(pe.shoesproject.catalog.domain.entities.Bale.class, baleId);
        if (bale == null) {
            throw new NotFoundException("Fardo no encontrado: " + baleId);
        }
        List<StockService.LotForSale> lots = stock.lotsForSale(bale, branchContext.id());
        List<Long> purchaseIds = lots.stream().map(StockService.LotForSale::purchaseId).filter(Objects::nonNull).toList();
        Map<Long, String> purchaseCodes = purchaseIds.isEmpty() ? Map.of() : em.createQuery(
                        "select p.id, p.code from Purchase p where p.id in ?1", Object[].class)
                .setParameter(1, purchaseIds).getResultList().stream()
                .collect(Collectors.toMap(r -> (Long) r[0], r -> (String) r[1]));
        List<SaleLot> out = new ArrayList<>();
        for (int i = 0; i < lots.size(); i++) {
            StockService.LotForSale l = lots.get(i);
            var price = priceLists.effective(baleId, l.lotId(), null);
            out.add(new SaleLot(l.lotId(), l.code(), l.receivedDate(), l.expiresAt(), l.daysToExpire(), l.stock(),
                    l.supplierName(), l.purchaseId() == null ? null : purchaseCodes.get(l.purchaseId()), price.price(),
                    price.source(), i == 0));
        }
        return out;
    }

    public enum LotStatus { VENCIDO, POR_VENCER, VIGENTE, AGOTADO }

    public record LotBranch(Long branchId, String branchName, int stock) {
    }

    public record LotRow(Long id, Long baleId, String baleCode, String baleName, String code, boolean noLot,
                         String supplierName, Long purchaseId, String purchaseCode, LocalDate receivedDate,
                         LocalDate expiresAt, Long daysToExpire, LotStatus status, int initialQty, int stock,
                         List<LotBranch> branches) {
    }

    /** Una salida (o devolución) del lote. */
    public record LotTrace(LocalDateTime date, String type, String reference, String who, int quantity,
                           String branchName, boolean returned) {
    }

    @Transactional
    public List<LotRow> list(Long baleId, boolean onlyWithStock) {
        String q = "from Lot l join fetch l.bale" + (baleId != null ? " where l.bale.id = :b" : "")
                + " order by l.bale.code, case when l.expiresAt is null then 1 else 0 end, l.expiresAt, l.receivedDate, l.id";
        var query = em.createQuery(q, Lot.class);
        if (baleId != null) {
            query.setParameter("b", baleId);
        }
        List<Lot> lots = query.getResultList();
        Map<Long, List<LotStock>> stock = lots.isEmpty() ? Map.of() : em.createQuery(
                        "from LotStock s where s.lot.id in ?1", LotStock.class)
                .setParameter(1, lots.stream().map(Lot::getId).toList()).getResultList().stream()
                .collect(Collectors.groupingBy(s -> s.getLot().getId()));
        LocalDate today = LocalDate.now();
        List<LotRow> rows = new ArrayList<>();
        for (Lot l : lots) {
            List<LotBranch> branches = stock.getOrDefault(l.getId(), List.of()).stream()
                    .filter(s -> s.getStock() > 0)
                    .map(s -> new LotBranch(s.getBranchId(), branchContext.name(s.getBranchId()), s.getStock()))
                    .toList();
            int total = branches.stream().mapToInt(LotBranch::stock).sum();
            if (onlyWithStock && total == 0) {
                continue;
            }
            Long days = l.getExpiresAt() == null ? null : ChronoUnit.DAYS.between(today, l.getExpiresAt());
            LotStatus status = total == 0 ? LotStatus.AGOTADO
                    : days == null ? LotStatus.VIGENTE
                    : days < 0 ? LotStatus.VENCIDO
                    : days <= EXPIRING_DAYS ? LotStatus.POR_VENCER : LotStatus.VIGENTE;
            rows.add(new LotRow(l.getId(), l.getBale().getId(), l.getBale().getCode(), l.getBale().getName(), l.getCode(),
                    Lot.NO_LOT.equals(l.getCode()), l.getSupplierName(), l.getPurchaseId(),
                    l.getPurchaseId() == null ? null : String.format("COM-%06d", l.getPurchaseId()),
                    l.getReceivedDate(), l.getExpiresAt(), days, status, l.getInitialQty(), total, branches));
        }
        return rows;
    }

    /** Historial de salidas del lote: a qué cliente se vendió, qué reserva lo apartó, a qué sucursal se pasó. */
    @Transactional
    public List<LotTrace> trace(Long lotId) {
        Lot lot = em.find(Lot.class, lotId);
        if (lot == null) {
            throw new NotFoundException("Lote no encontrado: " + lotId);
        }
        List<LotAllocation> list = em.createQuery("from LotAllocation a where a.lot.id = ?1 order by a.id desc", LotAllocation.class)
                .setParameter(1, lotId).getResultList();
        List<LotTrace> out = new ArrayList<>();
        for (LotAllocation a : list) {
            String type = a.getSourceType() == null ? LotAllocation.ADJUSTMENT : a.getSourceType();
            String ref = "";
            String who = "";
            if (LotAllocation.ORDER.equals(type) && a.getSourceId() != null) {
                Order o = em.find(Order.class, a.getSourceId());
                if (o != null) {
                    ref = o.getDocumentType() != null ? o.documentCode() : o.getCode();
                    who = o.getCustomer().getFullName();
                }
            } else if (LotAllocation.RESERVATION.equals(type) && a.getSourceId() != null) {
                Reservation r = em.find(Reservation.class, a.getSourceId());
                if (r != null) {
                    ref = r.getCode();
                    who = r.getCustomerName();
                }
            } else if (LotAllocation.TRANSFER.equals(type) && a.getSourceId() != null) {
                ref = String.format("TRA-%06d", a.getSourceId());
                who = "Pasó a otra sucursal";
            } else if (LotAllocation.PURCHASE_VOID.equals(type)) {
                ref = a.getSourceId() == null ? "" : String.format("COM-%06d", a.getSourceId());
                who = "Compra anulada";
            } else {
                who = "Ajuste de inventario";
            }
            out.add(new LotTrace(a.getCreatedAt(), type, ref, who, a.getQuantity(), branchContext.name(a.getBranchId()),
                    Boolean.TRUE.equals(a.getReturned())));
        }
        return out;
    }
}
