package pe.shoesproject.inventory.domain.services;

import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.inventory.application.dto.InventoryDtos.*;
import pe.shoesproject.inventory.domain.entities.InventoryMovement;
import pe.shoesproject.inventory.domain.entities.MovementType;
import pe.shoesproject.inventory.domain.repositories.InventoryMovementRepository;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderItem;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.store.domain.entities.ReservationStatus;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Kardex valorizado por el método de <b>costo promedio ponderado</b>.
 * <ul>
 *   <li>Entrada: nuevo costo promedio = (saldo valorizado + entrada) / (cantidad anterior + entrada).</li>
 *   <li>Salida: se valoriza al costo promedio vigente (salvo reingresos/anulaciones, que usan su costo de origen).</li>
 * </ul>
 * Registra stock <b>físico</b>: las reservas apartan stock disponible pero no generan movimiento.
 * Un fardo sin saldo inicial no se valoriza: sus ventas no generan movimiento y no admite compras ni ajustes.
 */
@ApplicationScoped
public class InventoryService {

    public static final String METHOD = "PROMEDIO PONDERADO";
    private static final int COST_SCALE = 4;
    private static final int MONEY_SCALE = 2;

    @Inject
    InventoryMovementRepository movements;

    @Inject
    BaleRepository baleRepository;

    @Inject
    EntityManager em;

    @Inject
    SecurityIdentity identity;

    @Inject
    pe.shoesproject.accounting.domain.services.AccountingService accounting;

    @Inject
    StockService stock;

    @Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    // ================================================================ consultas de estado

    public boolean isOpened(Long baleId) {
        return movements.last(baleId).isPresent();
    }

    public void requireOpened(Bale bale) {
        if (!isOpened(bale.getId())) {
            throw new BusinessException("Registra primero el saldo inicial del fardo " + bale.getCode()
                    + " en Kardex valorizado");
        }
    }

    /** Unidades apartadas por reservas activas (no salieron del almacén). */
    public int reservedQty(Long baleId) {
        Long n = em.createQuery("select coalesce(sum(r.quantity), 0) from Reservation r where r.bale.id = ?1 and r.status = ?2", Long.class)
                .setParameter(1, baleId).setParameter(2, ReservationStatus.ACTIVA).getSingleResult();
        return n.intValue();
    }

    // ================================================================ operaciones

    /** Abre el kardex con el stock físico actual valorizado al costo indicado. */
    @Transactional
    public KardexLine open(OpeningRequest dto) {
        Bale bale = lockBale(dto.baleId());
        if (isOpened(bale.getId())) {
            throw new BusinessException("El kardex de " + bale.getCode() + " ya tiene saldo inicial");
        }
        int physical = bale.getStock() + reservedQty(bale.getId());
        InventoryMovement m = post(bale, MovementType.SALDO_INICIAL, physical, dto.unitCost(), "INV-INICIAL",
                "Saldo inicial (" + physical + " fardos físicos)", null, null);
        return toLine(m);
    }

    /** Ajuste manual (sobrante o merma). Modifica el stock disponible. */
    @Transactional
    public KardexLine adjust(AdjustmentRequest dto) {
        if (dto.type() != MovementType.AJUSTE_ENTRADA && dto.type() != MovementType.AJUSTE_SALIDA) {
            throw new BusinessException("Tipo de ajuste no válido: usa AJUSTE_ENTRADA o AJUSTE_SALIDA");
        }
        Bale bale = lockBale(dto.baleId());
        requireOpened(bale);
        boolean in = dto.type() == MovementType.AJUSTE_ENTRADA;
        Long branchId = branchContext.id();
        if (!in && stock.available(bale.getId(), branchId) < dto.quantity()) {
            throw new BusinessException("En " + branchContext.current().getName() + " solo hay "
                    + stock.available(bale.getId(), branchId) + " fardos disponibles de " + bale.getCode()
                    + " (las reservas activas no se pueden ajustar)");
        }
        BigDecimal cost = in ? Optional.ofNullable(dto.unitCost()).orElseGet(() -> currentCost(bale.getId())) : null;
        InventoryMovement m = post(bale, dto.type(), dto.quantity(), cost, "AJUSTE",
                dto.reason().trim() + " · " + branchContext.current().getName(), null, null);
        if (in) {
            stock.put(bale, branchId, dto.quantity());
        } else {
            stock.link(stock.take(bale, branchId, dto.quantity()), pe.shoesproject.inventory.domain.entities.LotAllocation.ADJUSTMENT, m.getId());
        }
        return toLine(m);
    }

    /**
     * Movimiento de un ajuste de inventario con varias líneas (el stock y los lotes los mueve quien llama).
     * En ingresos {@code unitCost} vacío = costo promedio vigente; en salidas siempre sale al promedio.
     */
    public InventoryMovement registerAdjustment(Bale bale, boolean in, int qty, BigDecimal unitCost, String ref, String description) {
        BigDecimal cost = in ? Optional.ofNullable(unitCost).orElseGet(() -> currentCost(bale.getId())) : null;
        return post(bale, in ? MovementType.AJUSTE_ENTRADA : MovementType.AJUSTE_SALIDA, qty, cost, ref, description, null, null);
    }

    /** Costo promedio vigente del fardo en el kardex (0 si aún no tiene movimientos). */
    public BigDecimal averageCost(Long baleId) {
        return currentCost(baleId);
    }

    /** Salida por venta (llamado al crear el pedido, con el fardo ya bloqueado). */
    public void registerSale(Order order) {
        for (OrderItem i : order.getItems()) {
            if (isOpened(i.getBale().getId())) {
                post(i.getBale(), MovementType.VENTA, i.getQuantity(), null, order.getCode(),
                        "Venta a " + order.getCustomer().getFullName(), order.getId(), null);
            }
        }
    }

    /** Reingreso por cancelación de pedido, al mismo costo con que salió. */
    public void registerSaleReturn(Order order) {
        for (OrderItem i : order.getItems()) {
            Long baleId = i.getBale().getId();
            if (!isOpened(baleId)) {
                continue;
            }
            BigDecimal cost = movements.saleExit(order.getId(), baleId).map(InventoryMovement::getUnitCost)
                    .orElseGet(() -> currentCost(baleId));
            post(i.getBale(), MovementType.DEVOLUCION_VENTA, i.getQuantity(), cost, order.getCode(),
                    "Cancelación del pedido " + order.getCode(), order.getId(), null);
        }
    }

    /** Entrada por compra. El stock disponible lo actualiza quien llama. */
    public void registerPurchase(Bale bale, int qty, BigDecimal unitCost, String ref, String description, Long purchaseId) {
        post(bale, MovementType.COMPRA, qty, unitCost, ref, description, null, purchaseId);
    }

    /** Salida por anulación de compra, al costo de la compra. */
    public void registerPurchaseVoid(Bale bale, int qty, BigDecimal unitCost, String ref, String description, Long purchaseId) {
        post(bale, MovementType.ANULACION_COMPRA, qty, unitCost, ref, description, null, purchaseId);
    }

    // ================================================================ núcleo: promedio ponderado

    /**
     * Registra un movimiento y calcula el saldo. {@code unitCost} es obligatorio en entradas; en salidas,
     * null = costo promedio vigente.
     */
    private InventoryMovement post(Bale bale, MovementType type, int qty, BigDecimal unitCost, String ref,
                                   String description, Long orderId, Long purchaseId) {
        InventoryMovement prev = movements.last(bale.getId()).orElse(null);
        int balQty = prev != null ? prev.getBalanceQty() : 0;
        BigDecimal balTotal = prev != null ? prev.getBalanceTotal() : BigDecimal.ZERO;
        BigDecimal balCost = prev != null ? prev.getBalanceUnitCost() : BigDecimal.ZERO;

        boolean entry = "E".equals(type.direction());
        BigDecimal cost;
        BigDecimal total;
        int newQty;
        BigDecimal newTotal;
        BigDecimal newCost;

        if (entry) {
            if (unitCost == null) {
                throw new BusinessException("Falta el costo unitario de la entrada");
            }
            cost = unitCost.setScale(COST_SCALE, RoundingMode.HALF_UP);
            total = money(cost.multiply(BigDecimal.valueOf(qty)));
            newQty = balQty + qty;
            newTotal = balTotal.add(total);
            newCost = newQty > 0 ? newTotal.divide(BigDecimal.valueOf(newQty), COST_SCALE, RoundingMode.HALF_UP) : cost;
        } else {
            if (balQty < qty) {
                throw new BusinessException("El kardex de " + bale.getCode() + " solo tiene " + balQty
                        + " fardos; no puede salir " + qty);
            }
            cost = (unitCost != null ? unitCost : balCost).setScale(COST_SCALE, RoundingMode.HALF_UP);
            newQty = balQty - qty;
            // Si sale todo al promedio, se toma el saldo exacto para no dejar centavos por redondeo
            total = (newQty == 0 && unitCost == null) ? balTotal : money(cost.multiply(BigDecimal.valueOf(qty)));
            newTotal = newQty == 0 ? BigDecimal.ZERO : balTotal.subtract(total).max(BigDecimal.ZERO);
            newCost = newQty > 0 ? newTotal.divide(BigDecimal.valueOf(newQty), COST_SCALE, RoundingMode.HALF_UP) : balCost;
        }

        InventoryMovement m = new InventoryMovement();
        m.setBale(bale);
        m.setType(type);
        m.setDirection(type.direction());
        m.setDocumentRef(ref);
        m.setDescription(description);
        m.setQuantity(qty);
        m.setUnitCost(cost);
        m.setTotal(total);
        m.setBalanceQty(newQty);
        m.setBalanceUnitCost(newCost);
        m.setBalanceTotal(money(newTotal));
        m.setOrderId(orderId);
        m.setPurchaseId(purchaseId);
        m.setCreatedBy(identity.isAnonymous() ? "tienda-web" : identity.getPrincipal().getName());
        movements.persist(m);
        accounting.postInventory(type, ref, description, total, java.time.LocalDate.now());
        return m;
    }

    private BigDecimal currentCost(Long baleId) {
        return movements.last(baleId).map(InventoryMovement::getBalanceUnitCost).orElse(BigDecimal.ZERO);
    }

    private Bale lockBale(Long id) {
        return baleRepository.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + id));
    }

    // ================================================================ reportes

    @Transactional
    public Kardex kardex(Long baleId, LocalDate from, LocalDate to) {
        Bale bale = baleRepository.findByIdOptional(baleId).orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + baleId));
        LocalDate f = from != null ? from : LocalDate.of(2000, 1, 1);
        LocalDate t = to != null ? to : LocalDate.now();
        Optional<InventoryMovement> before = movements.lastBefore(baleId, f.atStartOfDay());
        List<InventoryMovement> list = movements.between(baleId, f.atStartOfDay(), t.plusDays(1).atStartOfDay());
        Map<Long, String> lotsByMovement = lotsOf(bale, list);

        int inQty = 0, outQty = 0;
        BigDecimal in = BigDecimal.ZERO, out = BigDecimal.ZERO;
        for (InventoryMovement m : list) {
            if (m.isEntry()) {
                inQty += m.getQuantity();
                in = in.add(m.getTotal());
            } else {
                outQty += m.getQuantity();
                out = out.add(m.getTotal());
            }
        }
        InventoryMovement lastM = !list.isEmpty() ? list.get(list.size() - 1) : before.orElse(null);
        return new Kardex(bale.getId(), bale.getCode(), bale.getName(), METHOD, isOpened(baleId), from, t,
                before.map(InventoryMovement::getBalanceQty).orElse(0),
                before.map(InventoryMovement::getBalanceUnitCost).orElse(BigDecimal.ZERO),
                before.map(InventoryMovement::getBalanceTotal).orElse(BigDecimal.ZERO),
                list.stream().map(m -> toLine(m, lotsByMovement.get(m.getId()))).toList(),
                inQty, in, outQty, out,
                lastM != null ? lastM.getBalanceQty() : 0,
                lastM != null ? lastM.getBalanceUnitCost() : BigDecimal.ZERO,
                lastM != null ? lastM.getBalanceTotal() : BigDecimal.ZERO);
    }

    @Transactional
    public Valuation valuation() {
        Map<Long, InventoryMovement> balances = movements.currentBalances();
        Map<Long, Integer> reserved = em.createQuery(
                        "select r.bale.id, sum(r.quantity) from Reservation r where r.status = ?1 group by r.bale.id", Object[].class)
                .setParameter(1, ReservationStatus.ACTIVA).getResultList().stream()
                .collect(Collectors.toMap(r -> (Long) r[0], r -> ((Number) r[1]).intValue()));

        List<ValuationRow> rows = new ArrayList<>();
        BigDecimal totalCost = BigDecimal.ZERO;
        BigDecimal totalSale = BigDecimal.ZERO;
        int opened = 0;
        for (Bale b : baleRepository.list("order by code")) {
            InventoryMovement m = balances.get(b.getId());
            int res = reserved.getOrDefault(b.getId(), 0);
            int physical = m != null ? m.getBalanceQty() : b.getStock() + res;
            if (m == null && physical == 0 && !Boolean.TRUE.equals(b.getActive())) {
                continue; // fardos inactivos sin stock ni kardex no aportan nada
            }
            BigDecimal cost = m != null ? m.getBalanceUnitCost() : null;
            BigDecimal value = m != null ? m.getBalanceTotal() : null;
            BigDecimal saleValue = b.getPrice().multiply(BigDecimal.valueOf(physical));
            if (m != null) {
                opened++;
                totalCost = totalCost.add(value);
                totalSale = totalSale.add(saleValue);
            }
            rows.add(new ValuationRow(b.getId(), b.getCode(), b.getName(), b.getCategory().getName(),
                    Boolean.TRUE.equals(b.getActive()), m != null, physical, res, b.getStock(), cost, value, b.getPrice(),
                    m != null ? money(saleValue.subtract(value)) : null));
        }
        return new Valuation(rows, money(totalCost), money(totalSale), opened, rows.size() - opened);
    }

    /** Utilidad bruta por pedidos del periodo (no cancelados): ventas − costo de ventas según kardex. */
    @Transactional
    public Profit profit(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfMonth(1);
        LocalDate t = to != null ? to : LocalDate.now();
        List<OrderItem> items = em.createQuery("""
                        select i from OrderItem i join fetch i.order o join fetch i.bale
                        where o.createdAt >= ?1 and o.createdAt < ?2 and o.status <> ?3""", OrderItem.class)
                .setParameter(1, f.atStartOfDay()).setParameter(2, t.plusDays(1).atStartOfDay())
                .setParameter(3, OrderStatus.CANCELADO).getResultList();

        Set<Long> orderIds = items.stream().map(i -> i.getOrder().getId()).collect(Collectors.toSet());
        Map<String, BigDecimal> costByOrderBale = orderIds.isEmpty() ? Map.of()
                : movements.list("type = ?1 and orderId in ?2", MovementType.VENTA, orderIds).stream()
                .collect(Collectors.toMap(m -> m.getOrderId() + ":" + m.getBale().getId(), InventoryMovement::getTotal, BigDecimal::add));

        BigDecimal sales = BigDecimal.ZERO, cost = BigDecimal.ZERO, uncosted = BigDecimal.ZERO;
        Map<Long, ProfitByBale> byBale = new LinkedHashMap<>();
        for (OrderItem i : items) {
            BigDecimal c = costByOrderBale.get(i.getOrder().getId() + ":" + i.getBale().getId());
            sales = sales.add(i.getSubtotal());
            if (c == null) {
                uncosted = uncosted.add(i.getSubtotal());
                continue;
            }
            cost = cost.add(c);
            Bale b = i.getBale();
            ProfitByBale prev = byBale.getOrDefault(b.getId(),
                    new ProfitByBale(b.getId(), b.getCode(), b.getName(), 0, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO));
            BigDecimal s = prev.sales().add(i.getSubtotal());
            BigDecimal k = prev.cost().add(c);
            byBale.put(b.getId(), new ProfitByBale(b.getId(), b.getCode(), b.getName(), prev.quantity() + i.getQuantity(),
                    s, k, s.subtract(k)));
        }
        BigDecimal costedSales = sales.subtract(uncosted);
        BigDecimal gross = costedSales.subtract(cost);
        BigDecimal margin = costedSales.signum() > 0
                ? gross.multiply(BigDecimal.valueOf(100)).divide(costedSales, 2, RoundingMode.HALF_UP) : BigDecimal.ZERO;
        List<ProfitByBale> ranking = byBale.values().stream()
                .sorted(Comparator.comparing(ProfitByBale::profit).reversed()).toList();
        return new Profit(f, t, orderIds.size(), money(sales), money(cost), money(gross), margin, money(uncosted), ranking);
    }

    // ================================================================ mapeo

    static KardexLine toLine(InventoryMovement m) {
        return toLine(m, null);
    }

    static KardexLine toLine(InventoryMovement m, String lots) {
        boolean e = m.isEntry();
        return new KardexLine(m.getId(), m.getMovementDate(), m.getType(), m.getType().label(), m.getDocumentRef(),
                m.getDescription(),
                e ? m.getQuantity() : null, e ? m.getUnitCost() : null, e ? m.getTotal() : null,
                e ? null : m.getQuantity(), e ? null : m.getUnitCost(), e ? null : m.getTotal(),
                m.getBalanceQty(), m.getBalanceUnitCost(), m.getBalanceTotal(), m.getCreatedBy(), lots);
    }

    /** Texto de lotes de cada movimiento del kardex: los que entraron con la compra o salieron con la venta. */
    private Map<Long, String> lotsOf(Bale bale, List<InventoryMovement> list) {
        if (!Boolean.TRUE.equals(bale.getLotControl()) || list.isEmpty()) {
            return Map.of();
        }
        Set<Long> orderIds = list.stream().map(InventoryMovement::getOrderId).filter(Objects::nonNull).collect(Collectors.toSet());
        Set<Long> purchaseIds = list.stream().map(InventoryMovement::getPurchaseId).filter(Objects::nonNull).collect(Collectors.toSet());
        Map<Long, String> byOrder = new HashMap<>();
        if (!orderIds.isEmpty()) {
            em.createQuery("""
                            from LotAllocation a join fetch a.lot l
                            where a.sourceType = ?1 and a.sourceId in ?2 and l.bale.id = ?3 order by a.id""",
                            pe.shoesproject.inventory.domain.entities.LotAllocation.class)
                    .setParameter(1, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER)
                    .setParameter(2, orderIds).setParameter(3, bale.getId()).getResultList()
                    .forEach(a -> byOrder.merge(a.getSourceId(), a.getLot().getCode() + " ×" + a.getQuantity(), (x, y) -> x + " · " + y));
        }
        Map<Long, String> byPurchase = new HashMap<>();
        if (!purchaseIds.isEmpty()) {
            em.createQuery("from Lot l where l.purchaseId in ?1 and l.bale.id = ?2 order by l.id",
                            pe.shoesproject.inventory.domain.entities.Lot.class)
                    .setParameter(1, purchaseIds).setParameter(2, bale.getId()).getResultList()
                    .forEach(l -> byPurchase.merge(l.getPurchaseId(), l.getCode() + " ×" + l.getInitialQty(), (x, y) -> x + " · " + y));
        }
        Map<Long, String> out = new HashMap<>();
        for (InventoryMovement m : list) {
            String t = m.getOrderId() != null ? byOrder.get(m.getOrderId())
                    : m.getPurchaseId() != null ? byPurchase.get(m.getPurchaseId()) : null;
            if (t != null) {
                out.put(m.getId(), t);
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- utilidad por producto y por lote

    /**
     * Utilidad del periodo por producto y por lote. Las ventas se toman sin IGV (base imponible de cada venta).
     * Por producto el costo es el del kardex (promedio ponderado); por lote, lo que costó ese lote en su compra
     * (el stock sin lote usa el costo del kardex).
     */
    @Transactional
    public ProfitReport profitReport(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfMonth(1);
        LocalDate t = to != null ? to : LocalDate.now();
        List<OrderItem> items = em.createQuery("""
                        select i from OrderItem i join fetch i.order o join fetch i.bale b left join fetch b.category
                        where o.createdAt >= ?1 and o.createdAt < ?2 and o.status <> ?3""", OrderItem.class)
                .setParameter(1, f.atStartOfDay()).setParameter(2, t.plusDays(1).atStartOfDay())
                .setParameter(3, OrderStatus.CANCELADO).getResultList();
        Set<Long> orderIds = items.stream().map(i -> i.getOrder().getId()).collect(Collectors.toSet());
        Map<String, BigDecimal> costByOrderBale = orderIds.isEmpty() ? Map.of()
                : movements.list("type = ?1 and orderId in ?2", MovementType.VENTA, orderIds).stream()
                .collect(Collectors.toMap(m -> m.getOrderId() + ":" + m.getBale().getId(), InventoryMovement::getTotal, BigDecimal::add));
        Map<String, Integer> qtyByOrderBale = new HashMap<>();
        Map<String, BigDecimal> netByOrderBale = new HashMap<>();

        record Acc(Bale bale, int[] qty, BigDecimal[] money, Set<Long> orders) {
        }
        Map<Long, Acc> byBale = new LinkedHashMap<>();
        BigDecimal sales = BigDecimal.ZERO, cost = BigDecimal.ZERO, uncosted = BigDecimal.ZERO;
        for (OrderItem i : items) {
            Order o = i.getOrder();
            BigDecimal net = o.getTotal() != null && o.getTotal().signum() > 0 && o.getTaxable() != null
                    ? i.getSubtotal().multiply(o.getTaxable()).divide(o.getTotal(), 4, RoundingMode.HALF_UP) : i.getSubtotal();
            String k = o.getId() + ":" + i.getBale().getId();
            qtyByOrderBale.merge(k, i.getQuantity(), Integer::sum);
            netByOrderBale.merge(k, net, BigDecimal::add);
            Acc a = byBale.computeIfAbsent(i.getBale().getId(), x -> new Acc(i.getBale(), new int[1],
                    new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO}, new HashSet<>()));
            a.qty()[0] += i.getQuantity();
            a.orders().add(o.getId());
            a.money()[0] = a.money()[0].add(net);
            sales = sales.add(net);
        }
        // El costo del kardex es por venta y fardo (puede haber varias líneas del mismo fardo)
        for (Map.Entry<String, BigDecimal> e : netByOrderBale.entrySet()) {
            Long baleId = Long.valueOf(e.getKey().split(":")[1]);
            Acc a = byBale.get(baleId);
            BigDecimal c = costByOrderBale.get(e.getKey());
            if (c == null) {
                a.money()[2] = a.money()[2].add(e.getValue());
                uncosted = uncosted.add(e.getValue());
            } else {
                a.money()[1] = a.money()[1].add(c);
                cost = cost.add(c);
            }
        }
        List<ProductProfitRow> byProduct = byBale.values().stream().map(a -> {
            BigDecimal s = a.money()[0], c = a.money()[1], un = a.money()[2];
            BigDecimal costed = s.subtract(un);
            BigDecimal p = costed.subtract(c);
            return new ProductProfitRow(a.bale().getId(), a.bale().getCode(), a.bale().getName(),
                    a.bale().getCategory() == null ? null : a.bale().getCategory().getName(), Boolean.TRUE.equals(a.bale().getLotControl()),
                    a.qty()[0], money(s), money(c), money(p), pct(p, costed), money(un), a.orders().size());
        }).sorted(Comparator.comparing(ProductProfitRow::profit).reversed()).toList();

        // Por lote: lo que salió de cada lote en esas ventas
        List<LotProfitRow> byLot = new ArrayList<>();
        if (!orderIds.isEmpty()) {
            List<pe.shoesproject.inventory.domain.entities.LotAllocation> allocs = em.createQuery("""
                            from LotAllocation a join fetch a.lot l join fetch l.bale
                            where a.sourceType = ?1 and a.sourceId in ?2 and a.returned = false""",
                            pe.shoesproject.inventory.domain.entities.LotAllocation.class)
                    .setParameter(1, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER).setParameter(2, orderIds)
                    .getResultList();
            Map<Long, String> purchaseCodes = purchaseCodes(allocs.stream().map(a -> a.getLot().getPurchaseId()).toList());
            record LotAcc(pe.shoesproject.inventory.domain.entities.Lot lot, int[] qty, BigDecimal[] money, boolean[] kardex) {
            }
            Map<Long, LotAcc> acc = new LinkedHashMap<>();
            for (var a : allocs) {
                var lot = a.getLot();
                String k = a.getSourceId() + ":" + lot.getBale().getId();
                Integer lineQty = qtyByOrderBale.get(k);
                if (lineQty == null || lineQty == 0) continue;
                BigDecimal unitNet = netByOrderBale.get(k).divide(BigDecimal.valueOf(lineQty), 4, RoundingMode.HALF_UP);
                BigDecimal unitCost = lot.getUnitCost();
                boolean fromKardex = false;
                if (unitCost == null && costByOrderBale.get(k) != null) {
                    unitCost = costByOrderBale.get(k).divide(BigDecimal.valueOf(lineQty), 4, RoundingMode.HALF_UP);
                    fromKardex = true;
                }
                LotAcc la = acc.computeIfAbsent(lot.getId(), x -> new LotAcc(lot, new int[1],
                        new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO}, new boolean[]{false, false}));
                la.qty()[0] += a.getQuantity();
                la.money()[0] = la.money()[0].add(unitNet.multiply(BigDecimal.valueOf(a.getQuantity())));
                if (unitCost == null) {
                    la.kardex()[1] = true; // sin costo
                } else {
                    la.money()[1] = la.money()[1].add(unitCost.multiply(BigDecimal.valueOf(a.getQuantity())));
                }
                la.kardex()[0] |= fromKardex;
            }
            for (LotAcc la : acc.values()) {
                var lot = la.lot();
                BigDecimal s = la.money()[0], c = la.money()[1];
                BigDecimal p = la.kardex()[1] ? null : s.subtract(c);
                BigDecimal unit = la.qty()[0] == 0 || la.kardex()[1] ? null : c.divide(BigDecimal.valueOf(la.qty()[0]), 2, RoundingMode.HALF_UP);
                byLot.add(new LotProfitRow(lot.getId(), lot.getCode(), lot.getBale().getId(), lot.getBale().getCode(), lot.getBale().getName(),
                        lot.getSupplierName(), lot.getPurchaseId() == null ? null : purchaseCodes.get(lot.getPurchaseId()), lot.getExpiresAt(),
                        la.qty()[0], unit, money(s), la.kardex()[1] ? null : money(c), p == null ? null : money(p),
                        p == null ? null : pct(p, s), la.kardex()[0]));
            }
            byLot.sort(Comparator.comparing(LotProfitRow::baleCode).thenComparing(LotProfitRow::lotCode));
        }
        BigDecimal costed = sales.subtract(uncosted);
        BigDecimal profit = costed.subtract(cost);
        return new ProfitReport(f, t, orderIds.size(), money(sales), money(cost), money(profit), pct(profit, costed),
                money(uncosted), byProduct, byLot);
    }

    /** Inventario por lote: lo que queda de cada lote (todas las sucursales), su costo y su vencimiento. */
    @Transactional
    public List<LotStockRow> stockByLot(boolean onlyWithStock) {
        List<pe.shoesproject.inventory.domain.entities.Lot> lots = em.createQuery("""
                        from Lot l join fetch l.bale b where b.lotControl = true and l.active = true
                        order by b.code, case when l.expiresAt is null then 1 else 0 end, l.expiresAt, l.receivedDate, l.id""",
                        pe.shoesproject.inventory.domain.entities.Lot.class).getResultList();
        if (lots.isEmpty()) return List.of();
        List<Long> ids = lots.stream().map(pe.shoesproject.inventory.domain.entities.Lot::getId).toList();
        Map<Long, Integer> stock = em.createQuery("select s.lot.id, sum(s.stock) from LotStock s where s.lot.id in ?1 group by s.lot.id", Object[].class)
                .setParameter(1, ids).getResultList().stream()
                .collect(Collectors.toMap(r -> (Long) r[0], r -> ((Number) r[1]).intValue()));
        Map<Long, Integer> sold = em.createQuery("""
                        select a.lot.id, sum(a.quantity) from LotAllocation a
                        where a.lot.id in ?1 and a.sourceType = ?2 and a.returned = false group by a.lot.id""", Object[].class)
                .setParameter(1, ids).setParameter(2, pe.shoesproject.inventory.domain.entities.LotAllocation.ORDER)
                .getResultList().stream().collect(Collectors.toMap(r -> (Long) r[0], r -> ((Number) r[1]).intValue()));
        Map<Long, InventoryMovement> balances = movements.currentBalances();
        Map<Long, String> purchaseCodes = purchaseCodes(lots.stream().map(pe.shoesproject.inventory.domain.entities.Lot::getPurchaseId).toList());
        LocalDate today = LocalDate.now();
        List<LotStockRow> out = new ArrayList<>();
        for (var l : lots) {
            int st = stock.getOrDefault(l.getId(), 0);
            if (onlyWithStock && st <= 0) continue;
            BigDecimal unit = l.getUnitCost();
            boolean kardex = false;
            if (unit == null && balances.get(l.getBale().getId()) != null) {
                unit = balances.get(l.getBale().getId()).getBalanceUnitCost();
                kardex = true;
            }
            Long days = l.getExpiresAt() == null ? null : java.time.temporal.ChronoUnit.DAYS.between(today, l.getExpiresAt());
            String status = st == 0 ? "AGOTADO" : days == null ? "VIGENTE" : days < 0 ? "VENCIDO"
                    : days <= LotService.EXPIRING_DAYS ? "POR_VENCER" : "VIGENTE";
            out.add(new LotStockRow(l.getId(), l.getCode(), l.getBale().getId(), l.getBale().getCode(), l.getBale().getName(),
                    l.getSupplierName(), l.getPurchaseId() == null ? null : purchaseCodes.get(l.getPurchaseId()), l.getReceivedDate(),
                    l.getExpiresAt(), days, status, l.getInitialQty(), sold.getOrDefault(l.getId(), 0), st,
                    unit == null ? null : unit.setScale(2, RoundingMode.HALF_UP),
                    unit == null ? null : money(unit.multiply(BigDecimal.valueOf(st))), kardex));
        }
        return out;
    }

    private Map<Long, String> purchaseCodes(List<Long> ids) {
        List<Long> list = ids.stream().filter(Objects::nonNull).distinct().toList();
        if (list.isEmpty()) return Map.of();
        return em.createQuery("select p.id, p.code from Purchase p where p.id in ?1", Object[].class).setParameter(1, list)
                .getResultList().stream().collect(Collectors.toMap(r -> (Long) r[0], r -> (String) r[1]));
    }

    private static BigDecimal pct(BigDecimal part, BigDecimal base) {
        return base == null || base.signum() == 0 ? BigDecimal.ZERO
                : part.multiply(BigDecimal.valueOf(100)).divide(base, 2, RoundingMode.HALF_UP);
    }

    private static BigDecimal money(BigDecimal v) {
        return v.setScale(MONEY_SCALE, RoundingMode.HALF_UP);
    }
}
