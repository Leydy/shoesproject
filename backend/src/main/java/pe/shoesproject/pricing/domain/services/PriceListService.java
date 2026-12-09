package pe.shoesproject.pricing.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.inventory.domain.entities.Lot;
import pe.shoesproject.inventory.domain.entities.LotStock;
import pe.shoesproject.pricing.application.dto.PricingDtos.*;
import pe.shoesproject.pricing.domain.entities.PriceList;
import pe.shoesproject.pricing.domain.entities.PriceListItem;
import pe.shoesproject.purchasing.domain.entities.PurchaseItem;
import pe.shoesproject.purchasing.domain.entities.PurchaseStatus;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.tenant.TenantContext;
import pe.shoesproject.shared.tenant.TenantScoped;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Listas de precios de venta por rango de fechas. La grilla trae, por producto y por lote, lo que costó en las
 * compras (último costo, costo promedio y costo del lote) para ver la ganancia de cada precio.
 */
@ApplicationScoped
public class PriceListService {

    @Inject
    EntityManager em;

    @Inject
    TenantContext tenant;

    // ---------------------------------------------------------------- cabeceras

    @Transactional
    public List<PriceListRow> list() {
        List<PriceList> lists = em.createQuery("from PriceList p order by p.startDate desc, p.id desc", PriceList.class)
                .getResultList();
        Map<Long, long[]> counts = new HashMap<>();
        for (Object[] r : em.createQuery("""
                        select i.priceList.id, sum(case when i.lot is null then 1 else 0 end), sum(case when i.lot is null then 0 else 1 end)
                        from PriceListItem i group by i.priceList.id""", Object[].class).getResultList()) {
            counts.put((Long) r[0], new long[]{((Number) r[1]).longValue(), ((Number) r[2]).longValue()});
        }
        return lists.stream().map(p -> row(p, counts.getOrDefault(p.getId(), new long[2]), lists)).toList();
    }

    @Transactional
    public PriceListRow get(Long id) {
        PriceList p = find(id);
        return row(p, count(p.getId()), em.createQuery("from PriceList", PriceList.class).getResultList());
    }

    @Transactional
    public PriceListRow create(PriceListRequest dto) {
        validate(dto);
        PriceList p = new PriceList();
        p.setCode(nextCode());
        apply(p, dto);
        em.persist(p);
        if (dto.copyFromId() != null) {
            PriceList src = find(dto.copyFromId());
            for (PriceListItem i : items(src.getId())) {
                PriceListItem c = new PriceListItem();
                c.setPriceList(p);
                c.setBale(i.getBale());
                c.setLot(i.getLot());
                c.setPrice(i.getPrice());
                em.persist(c);
            }
        }
        em.flush();
        return get(p.getId());
    }

    @Transactional
    public PriceListRow update(Long id, PriceListRequest dto) {
        validate(dto);
        PriceList p = find(id);
        apply(p, dto);
        return get(p.getId());
    }

    @Transactional
    public void delete(Long id) {
        PriceList p = find(id);
        em.createQuery("delete from PriceListItem i where i.priceList.id = ?1").setParameter(1, p.getId()).executeUpdate();
        em.remove(p);
    }

    private void validate(PriceListRequest dto) {
        if (dto.endDate() != null && dto.endDate().isBefore(dto.startDate())) {
            throw new BusinessException("La fecha «hasta» no puede ser anterior a «desde»");
        }
    }

    private void apply(PriceList p, PriceListRequest dto) {
        p.setName(dto.name().trim());
        p.setStartDate(dto.startDate());
        p.setEndDate(dto.endDate());
        p.setNotes(dto.notes() == null || dto.notes().isBlank() ? null : dto.notes().trim());
        p.setActive(dto.active() == null || dto.active());
    }

    private String nextCode() {
        long n = em.createQuery("select count(p) from PriceList p", Long.class).getSingleResult() + 1;
        while (true) {
            String code = String.format("LP-%04d", n);
            if (em.createQuery("select count(p) from PriceList p where p.code = ?1", Long.class).setParameter(1, code)
                    .getSingleResult() == 0) {
                return code;
            }
            n++;
        }
    }

    /** em.find no pasa por el filtro de empresa: se comprueba a mano. */
    private <T extends TenantScoped> T owned(Class<T> type, Long id) {
        T e = id == null ? null : em.find(type, id);
        Long company = tenant.companyId();
        return e == null || (company != null && !company.equals(e.getCompanyId())) ? null : e;
    }

    private PriceList find(Long id) {
        PriceList p = owned(PriceList.class, id);
        if (p == null) {
            throw new NotFoundException("Lista de precios no encontrada: " + id);
        }
        return p;
    }

    private List<PriceListItem> items(Long listId) {
        return em.createQuery("from PriceListItem i join fetch i.bale left join fetch i.lot where i.priceList.id = ?1",
                PriceListItem.class).setParameter(1, listId).getResultList();
    }

    private long[] count(Long listId) {
        List<PriceListItem> it = items(listId);
        long products = it.stream().filter(i -> i.getLot() == null).count();
        return new long[]{products, it.size() - products};
    }

    static PriceListStatus status(PriceList p, LocalDate today) {
        if (!Boolean.TRUE.equals(p.getActive())) return PriceListStatus.INACTIVA;
        if (p.getStartDate().isAfter(today)) return PriceListStatus.PROGRAMADA;
        if (p.getEndDate() != null && p.getEndDate().isBefore(today)) return PriceListStatus.VENCIDA;
        return PriceListStatus.VIGENTE;
    }

    static boolean overlaps(PriceList a, PriceList b) {
        LocalDate aEnd = a.getEndDate() == null ? LocalDate.MAX : a.getEndDate();
        LocalDate bEnd = b.getEndDate() == null ? LocalDate.MAX : b.getEndDate();
        return !a.getStartDate().isAfter(bEnd) && !b.getStartDate().isAfter(aEnd);
    }

    private PriceListRow row(PriceList p, long[] counts, List<PriceList> all) {
        List<String> overlap = !Boolean.TRUE.equals(p.getActive()) ? List.of() : all.stream()
                .filter(o -> !o.getId().equals(p.getId()) && Boolean.TRUE.equals(o.getActive()) && overlaps(p, o))
                .map(PriceList::getCode).sorted().toList();
        return new PriceListRow(p.getId(), p.getCode(), p.getName(), p.getStartDate(), p.getEndDate(), p.getNotes(),
                Boolean.TRUE.equals(p.getActive()), status(p, LocalDate.now()), counts[0], counts[1], overlap);
    }

    // ---------------------------------------------------------------- grilla (tipo Excel)

    @Transactional
    public PriceGrid grid(Long id) {
        PriceList list = find(id);
        Map<String, BigDecimal> prices = new HashMap<>();
        for (PriceListItem i : items(id)) {
            prices.put(key(i.getBale().getId(), i.getLot() == null ? null : i.getLot().getId()), i.getPrice());
        }

        List<Bale> bales = em.createQuery("from Bale b left join fetch b.category where b.active = true order by b.code", Bale.class)
                .getResultList();
        // Compras vigentes (no anuladas), de la más reciente a la más antigua
        List<PurchaseItem> bought = em.createQuery("""
                        select i from PurchaseItem i join fetch i.purchase p left join fetch p.supplier
                        where p.status <> ?1 order by p.issueDate desc, p.id desc, i.id desc""", PurchaseItem.class)
                .setParameter(1, PurchaseStatus.ANULADA).getResultList();
        Map<Long, List<PurchaseItem>> byBale = bought.stream().collect(Collectors.groupingBy(i -> i.getBale().getId(),
                LinkedHashMap::new, Collectors.toList()));
        // IGV por unidad de cada línea de compra (para mostrar el costo con IGV del lote)
        Map<String, BigDecimal> igvUnit = new HashMap<>();
        for (PurchaseItem i : bought) {
            igvUnit.putIfAbsent(i.getPurchase().getId() + ":" + i.getBale().getId(), perUnit(i.getIgv(), i.getQuantity()));
        }
        Map<Long, String> purchaseCodes = bought.stream().collect(Collectors.toMap(i -> i.getPurchase().getId(),
                i -> i.getPurchase().getCode(), (a, b) -> a));

        List<Lot> lots = em.createQuery("from Lot l where l.active = true order by l.receivedDate desc, l.id desc", Lot.class)
                .getResultList();
        Map<Long, Integer> lotStock = lots.isEmpty() ? Map.of() : em.createQuery(
                        "from LotStock s where s.lot.id in ?1", LotStock.class)
                .setParameter(1, lots.stream().map(Lot::getId).toList()).getResultList().stream()
                .collect(Collectors.groupingBy(s -> s.getLot().getId(), Collectors.summingInt(LotStock::getStock)));
        Map<Long, List<Lot>> lotsByBale = lots.stream().collect(Collectors.groupingBy(l -> l.getBale().getId()));

        List<GridRow> rows = new ArrayList<>();
        for (Bale b : bales) {
            List<PurchaseItem> hist = byBale.getOrDefault(b.getId(), List.of());
            PurchaseItem last = hist.isEmpty() ? null : hist.get(0);
            int qty = hist.stream().mapToInt(PurchaseItem::getQuantity).sum();
            BigDecimal spent = hist.stream().map(PurchaseItem::getSubtotal).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal avg = qty == 0 ? null : spent.divide(BigDecimal.valueOf(qty), 2, RoundingMode.HALF_UP);

            List<GridLot> gl = new ArrayList<>();
            if (Boolean.TRUE.equals(b.getLotControl())) {
                for (Lot l : lotsByBale.getOrDefault(b.getId(), List.of())) {
                    int st = lotStock.getOrDefault(l.getId(), 0);
                    BigDecimal lp = prices.get(key(b.getId(), l.getId()));
                    if (st <= 0 && lp == null) continue; // agotados sin precio no se muestran
                    BigDecimal cost = l.getUnitCost() == null ? null : l.getUnitCost().setScale(2, RoundingMode.HALF_UP);
                    BigDecimal withIgv = cost == null ? null
                            : cost.add(igvUnit.getOrDefault(l.getPurchaseId() + ":" + b.getId(), BigDecimal.ZERO));
                    gl.add(new GridLot(l.getId(), l.getCode(), l.getPurchaseId(),
                            l.getPurchaseId() == null ? null : purchaseCodes.get(l.getPurchaseId()), l.getSupplierName(),
                            l.getReceivedDate(), l.getExpiresAt(), cost, withIgv, l.getInitialQty(), st, lp));
                }
            }
            BigDecimal lastCost = last == null ? null : last.getUnitCost().setScale(2, RoundingMode.HALF_UP);
            rows.add(new GridRow(b.getId(), b.getCode(), b.getName(),
                    b.getCategory() == null ? null : b.getCategory().getName(), b.getGrade() == null ? null : b.getGrade().name(),
                    b.getTaxAffectationCode(), Boolean.TRUE.equals(b.getLotControl()), b.getPrice(), b.getStock() == null ? 0 : b.getStock(),
                    lastCost, lastCost == null ? null : lastCost.add(perUnit(last.getIgv(), last.getQuantity())),
                    last == null ? null : last.getPurchase().getIssueDate(), last == null ? null : last.getPurchase().getCode(),
                    last == null || last.getPurchase().getSupplier() == null ? null : last.getPurchase().getSupplier().getName(),
                    avg, qty, prices.get(key(b.getId(), null)), gl));
        }
        return new PriceGrid(get(id), rows);
    }

    /** Guarda las celdas cambiadas: precio con valor = crear/actualizar; precio vacío = quitar. */
    @Transactional
    public SavePricesResult save(Long id, SavePricesRequest dto) {
        PriceList list = find(id);
        Map<String, PriceListItem> current = new HashMap<>();
        for (PriceListItem i : items(id)) {
            current.put(key(i.getBale().getId(), i.getLot() == null ? null : i.getLot().getId()), i);
        }
        Set<String> seen = new HashSet<>();
        int saved = 0, removed = 0;
        for (CellPrice c : dto.prices()) {
            String k = key(c.baleId(), c.lotId());
            if (!seen.add(k)) {
                throw new BusinessException("Hay un precio repetido en la lista para el mismo producto/lote");
            }
            PriceListItem it = current.get(k);
            if (c.price() == null) {
                if (it != null) {
                    em.remove(it);
                    removed++;
                }
                continue;
            }
            if (it == null) {
                Bale bale = owned(Bale.class, c.baleId());
                if (bale == null) {
                    throw new NotFoundException("Producto no encontrado: " + c.baleId());
                }
                Lot lot = null;
                if (c.lotId() != null) {
                    lot = owned(Lot.class, c.lotId());
                    if (lot == null || !lot.getBale().getId().equals(bale.getId())) {
                        throw new BusinessException("El lote no pertenece a " + bale.getCode());
                    }
                }
                it = new PriceListItem();
                it.setPriceList(list);
                it.setBale(bale);
                it.setLot(lot);
                it.setPrice(c.price().setScale(2, RoundingMode.HALF_UP));
                em.persist(it);
            } else {
                it.setPrice(c.price().setScale(2, RoundingMode.HALF_UP));
            }
            saved++;
        }
        em.flush();
        return new SavePricesResult(saved, removed, grid(id));
    }

    // ---------------------------------------------------------------- precio vigente

    /**
     * Precio que rige en una fecha: el del lote si tiene, si no el del producto, en la lista vigente que empezó
     * más tarde; si ninguna lista lo tiene, el precio base del producto.
     */
    @Transactional
    public EffectivePrice effective(Long baleId, Long lotId, LocalDate date) {
        LocalDate d = date == null ? LocalDate.now() : date;
        Bale bale = owned(Bale.class, baleId);
        if (bale == null) {
            throw new NotFoundException("Producto no encontrado: " + baleId);
        }
        List<PriceListItem> found = em.createQuery("""
                        from PriceListItem i join fetch i.priceList p left join fetch i.lot
                        where i.bale.id = ?1 and p.active = true and p.startDate <= ?2 and (p.endDate is null or p.endDate >= ?2)
                        order by p.startDate desc, p.id desc""", PriceListItem.class)
                .setParameter(1, baleId).setParameter(2, d).getResultList();
        Map<PriceList, List<PriceListItem>> byList = found.stream()
                .collect(Collectors.groupingBy(PriceListItem::getPriceList, LinkedHashMap::new, Collectors.toList()));
        for (var e : byList.entrySet()) {
            PriceList p = e.getKey();
            Optional<PriceListItem> lot = lotId == null ? Optional.empty() : e.getValue().stream()
                    .filter(i -> i.getLot() != null && i.getLot().getId().equals(lotId)).findFirst();
            Optional<PriceListItem> hit = lot.isPresent() ? lot
                    : e.getValue().stream().filter(i -> i.getLot() == null).findFirst();
            if (hit.isPresent()) {
                return new EffectivePrice(baleId, lotId, d, hit.get().getPrice(), lot.isPresent() ? "LOTE" : "PRODUCTO",
                        p.getId(), p.getCode(), p.getName());
            }
        }
        return new EffectivePrice(baleId, lotId, d, bale.getPrice(), "BASE", null, null, null);
    }

    /** Todos los precios asignados al producto hoy (listas vigentes, por producto y por lote, y el base), del más caro al más barato. */
    @Transactional
    public List<PriceOption> options(Long baleId, LocalDate date) {
        LocalDate d = date == null ? LocalDate.now() : date;
        Bale bale = owned(Bale.class, baleId);
        if (bale == null) {
            throw new NotFoundException("Producto no encontrado: " + baleId);
        }
        List<PriceOption> out = new java.util.ArrayList<>(em.createQuery("""
                        from PriceListItem i join fetch i.priceList p left join fetch i.lot
                        where i.bale.id = ?1 and p.active = true and p.startDate <= ?2 and (p.endDate is null or p.endDate >= ?2)
                        order by p.startDate desc, p.id desc""", PriceListItem.class)
                .setParameter(1, baleId).setParameter(2, d).getResultList().stream()
                .map(i -> new PriceOption(i.getPrice(), i.getLot() != null ? "LOTE" : "PRODUCTO", i.getPriceList().getId(),
                        i.getPriceList().getCode(), i.getPriceList().getName(),
                        i.getLot() != null ? i.getLot().getId() : null, i.getLot() != null ? i.getLot().getCode() : null))
                .toList());
        out.add(new PriceOption(bale.getPrice(), "BASE", null, null, null, null, null));
        out.sort(java.util.Comparator.comparing(PriceOption::price).reversed());
        return out;
    }

    /**
     * Precios de la tienda para varios productos: [más caro, más barato] del detalle de las listas de precios
     * vigentes hoy (por producto o por lote). Si el producto no está en ninguna lista vigente, su precio base.
     */
    @Transactional
    public Map<Long, BigDecimal[]> storePrices(java.util.Collection<Bale> bales) {
        Map<Long, BigDecimal[]> out = new java.util.HashMap<>();
        if (bales.isEmpty()) return out;
        bales.forEach(b -> out.put(b.getId(), new BigDecimal[]{b.getPrice(), b.getPrice()}));
        em.createQuery("""
                        select i.bale.id, max(i.price), min(i.price) from PriceListItem i join i.priceList p
                        where i.bale.id in ?1 and p.active = true and p.startDate <= ?2 and (p.endDate is null or p.endDate >= ?2)
                        group by i.bale.id""", Object[].class)
                .setParameter(1, out.keySet()).setParameter(2, LocalDate.now()).getResultList()
                .forEach(r -> out.put((Long) r[0], new BigDecimal[]{(BigDecimal) r[1], (BigDecimal) r[2]}));
        return out;
    }

    /** Precio de la tienda web: el más caro de los asignados hoy (el que se propone por defecto). */
    @Transactional
    public BigDecimal storePrice(Bale bale) {
        return storePrices(List.of(bale)).get(bale.getId())[0];
    }

    private static String key(Long baleId, Long lotId) {
        return baleId + ":" + (lotId == null ? "-" : lotId);
    }

    private static BigDecimal perUnit(BigDecimal amount, Integer qty) {
        if (amount == null || qty == null || qty == 0) return BigDecimal.ZERO;
        return amount.divide(BigDecimal.valueOf(qty), 2, RoundingMode.HALF_UP);
    }
}
