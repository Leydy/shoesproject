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
                list.stream().map(InventoryService::toLine).toList(),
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
        boolean e = m.isEntry();
        return new KardexLine(m.getId(), m.getMovementDate(), m.getType(), m.getType().label(), m.getDocumentRef(),
                m.getDescription(),
                e ? m.getQuantity() : null, e ? m.getUnitCost() : null, e ? m.getTotal() : null,
                e ? null : m.getQuantity(), e ? null : m.getUnitCost(), e ? null : m.getTotal(),
                m.getBalanceQty(), m.getBalanceUnitCost(), m.getBalanceTotal(), m.getCreatedBy());
    }

    private static BigDecimal money(BigDecimal v) {
        return v.setScale(MONEY_SCALE, RoundingMode.HALF_UP);
    }
}
