package pe.shoesproject.inventory.domain.services;

import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.inventory.application.dto.AdjustmentDtos.*;
import pe.shoesproject.inventory.application.dto.InventoryDtos.OpeningRequest;
import pe.shoesproject.inventory.domain.entities.*;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/**
 * Ajustes de inventario: ingresos sin compra (como una compra, con lotes y costo) y salidas sin venta (como una
 * venta, eligiendo lotes o saliendo solos del que vence antes). No llevan pagos: mueven stock, lotes y kardex,
 * y el asiento de sobrante o merma.
 */
@ApplicationScoped
public class AdjustmentService {

    /** Motivos de ajuste (código → etiqueta) por tipo. */
    public static final List<Reason> REASONS = List.of(
            new Reason("SOBRANTE", "E", "Sobrante de inventario"),
            new Reason("DEVOLUCION_CLIENTE", "E", "Devolución de cliente"),
            new Reason("DONACION_RECIBIDA", "E", "Donación o regalo recibido"),
            new Reason("INGRESO_SIN_COMPRA", "E", "Ingreso sin comprobante de compra"),
            new Reason("REGULARIZACION_E", "E", "Regularización (conteo físico)"),
            new Reason("OTRO_INGRESO", "E", "Otro ingreso"),
            new Reason("MERMA", "S", "Merma / deterioro"),
            new Reason("ROBO", "S", "Robo o pérdida"),
            new Reason("CONSUMO_INTERNO", "S", "Consumo interno"),
            new Reason("MUESTRA", "S", "Muestra o regalo a cliente"),
            new Reason("DONACION_ENTREGADA", "S", "Donación entregada"),
            new Reason("DEVOLUCION_PROVEEDOR", "S", "Devolución a proveedor"),
            new Reason("REGULARIZACION_S", "S", "Regularización (conteo físico)"),
            new Reason("OTRA_SALIDA", "S", "Otra salida"));

    @Inject
    EntityManager em;

    @Inject
    BaleRepository bales;

    @Inject
    InventoryService inventory;

    @Inject
    StockService stock;

    @Inject
    BranchContext branchContext;

    @Inject
    SecurityIdentity identity;

    public List<Reason> reasons() {
        return REASONS;
    }

    private static Reason reason(String code) {
        return REASONS.stream().filter(r -> r.code().equals(code)).findFirst().orElse(null);
    }

    @Transactional
    public AdjustmentResponse create(AdjustmentRequest dto) {
        boolean in = InventoryAdjustment.IN.equals(dto.direction());
        Reason reason = reason(dto.reason());
        if (reason == null || !reason.direction().equals(dto.direction())) {
            throw new BusinessException("Elige un motivo de " + (in ? "ingreso" : "salida") + " válido");
        }
        Long branchId = branchContext.id();
        String branchName = branchContext.current().getName();

        InventoryAdjustment a = new InventoryAdjustment();
        a.setBranchId(branchId);
        a.setDirection(dto.direction());
        a.setReason(reason.code());
        a.setAdjustmentDate(LocalDate.now());
        a.setNotes(blankToNull(dto.notes()));
        a.setCreatedBy(identity.isAnonymous() ? null : identity.getPrincipal().getName());
        em.persist(a);
        em.flush();
        a.setCode(String.format("AJU-%06d", a.getId()));

        // Lo que sale de un mismo fardo en varias líneas se suma para validar el stock disponible
        Map<Long, Integer> wanted = new HashMap<>();
        dto.items().forEach(i -> wanted.merge(i.baleId(), i.quantity(), Integer::sum));

        // Códigos automáticos para los lotes de ingreso que vienen sin código (L-000001…)
        List<String> typed = dto.items().stream().filter(i -> i.lots() != null).flatMap(i -> i.lots().stream())
                .map(InLot::code).filter(c -> c != null && !c.isBlank()).toList();
        long blanks = dto.items().stream().filter(i -> i.lots() != null).flatMap(i -> i.lots().stream())
                .filter(l -> l.code() == null || l.code().isBlank()).count();
        Deque<String> autoCodes = new ArrayDeque<>(blanks > 0 ? stock.nextLotCodes((int) blanks, typed) : List.of());
        Set<String> usedCodes = new HashSet<>();

        String what = (in ? "Ingreso" : "Salida") + " por ajuste · " + reason.label() + " · " + branchName
                + (a.getNotes() != null ? " · " + a.getNotes() : "");
        int units = 0;
        BigDecimal cost = BigDecimal.ZERO;
        for (ItemRequest req : dto.items()) {
            Bale bale = bales.findByIdOptional(req.baleId(), LockModeType.PESSIMISTIC_WRITE)
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + req.baleId()));
            InventoryAdjustmentItem item = new InventoryAdjustmentItem();
            item.setBale(bale);
            item.setQuantity(req.quantity());
            a.addItem(item);
            InventoryMovement m;
            if (in) {
                BigDecimal unitCost = req.unitCost() != null && req.unitCost().signum() > 0 ? req.unitCost() : null;
                if (!inventory.isOpened(bale.getId())) {
                    // Primer movimiento del fardo: se abre el kardex con su stock físico al costo indicado
                    inventory.open(new OpeningRequest(bale.getId(), unitCost != null ? unitCost : BigDecimal.ZERO));
                }
                if (unitCost == null && inventory.averageCost(bale.getId()).signum() <= 0) {
                    throw new BusinessException("Indica el costo unitario de " + bale.getCode() + " (aún no tiene costo en el kardex)");
                }
                m = inventory.registerAdjustment(bale, true, req.quantity(), unitCost, a.getCode(), what);
                item.setLots(receive(a, bale, branchId, req, m.getUnitCost(), autoCodes, usedCodes));
            } else {
                inventory.requireOpened(bale);
                int available = stock.available(bale.getId(), branchId);
                if (available < wanted.get(bale.getId())) {
                    throw new BusinessException("En " + branchName + " solo hay " + available + " unidad(es) disponibles de "
                            + bale.getCode() + " (las reservas activas no se pueden sacar)");
                }
                m = inventory.registerAdjustment(bale, false, req.quantity(), null, a.getCode(), what);
                Map<Long, Integer> picks = new LinkedHashMap<>();
                if (req.picks() != null) req.picks().forEach(p -> picks.merge(p.lotId(), p.quantity(), Integer::sum));
                List<LotAllocation> taken = stock.take(bale, branchId, req.quantity(), picks);
                stock.link(taken, LotAllocation.ADJUSTMENT, m.getId());
                item.setLots(summary(taken));
            }
            item.setUnitCost(m.getUnitCost());
            item.setTotal(m.getTotal());
            units += req.quantity();
            cost = cost.add(m.getTotal());
        }
        a.setTotalUnits(units);
        a.setTotalCost(cost.setScale(2, RoundingMode.HALF_UP));
        return toDto(a, branchName);
    }

    /** Ingresa una línea: en lotes (como en compras) o, sin lotes, al stock (o al «SIN-LOTE» si lleva lotes). */
    private String receive(InventoryAdjustment a, Bale bale, Long branchId, ItemRequest req, BigDecimal unitCost,
                           Deque<String> autoCodes, Set<String> usedCodes) {
        List<InLot> lots = req.lots();
        if (lots == null || lots.isEmpty()) {
            stock.put(bale, branchId, req.quantity());
            return Boolean.TRUE.equals(bale.getLotControl()) ? Lot.NO_LOT + " ×" + req.quantity() : null;
        }
        int sum = lots.stream().mapToInt(InLot::quantity).sum();
        if (sum != req.quantity()) {
            throw new BusinessException("Los lotes de " + bale.getCode() + " suman " + sum + " y la línea tiene " + req.quantity() + " unidad(es)");
        }
        List<String> codes = new ArrayList<>();
        for (InLot l : lots) {
            String code = l.code() == null || l.code().isBlank() ? autoCodes.pop() : l.code().trim().toUpperCase();
            if (Lot.NO_LOT.equalsIgnoreCase(code)) {
                throw new BusinessException("«" + Lot.NO_LOT + "» está reservado; usa otro código de lote");
            }
            if (!usedCodes.add(code)) {
                throw new BusinessException("El lote " + code + " está repetido en el ajuste");
            }
            if (stock.lotCodeTaken(code, -1L)) {
                throw new BusinessException("El lote " + code + " ya existe; usa otro código");
            }
            if (l.expiresAt() != null && l.expiresAt().isBefore(LocalDate.now())) {
                throw new BusinessException("El lote " + code + " de " + bale.getCode() + " no puede estar vencido");
            }
            codes.add(code);
        }
        if (!Boolean.TRUE.equals(bale.getLotControl())) {
            bale.setLotControl(true);
            stock.startLots(bale);
        }
        List<String> out = new ArrayList<>();
        for (int k = 0; k < lots.size(); k++) {
            InLot l = lots.get(k);
            Lot lot = stock.purchaseLot(bale, codes.get(k), null, "Ajuste " + a.getCode(), LocalDate.now(), l.expiresAt(), unitCost);
            stock.putInLot(bale, branchId, l.quantity(), lot);
            out.add(codes.get(k) + " ×" + l.quantity() + (l.expiresAt() != null ? " (vence " + l.expiresAt() + ")" : ""));
        }
        return String.join(", ", out);
    }

    private static String summary(List<LotAllocation> taken) {
        if (taken.isEmpty()) return null;
        Map<String, Integer> byLot = new LinkedHashMap<>();
        taken.forEach(t -> byLot.merge(t.getLot().getCode(), t.getQuantity(), Integer::sum));
        StringJoiner j = new StringJoiner(", ");
        byLot.forEach((c, q) -> j.add(c + " ×" + q));
        return j.toString();
    }

    // ================================================================ consultas

    private static final Map<String, String> SORT = Map.of("date", "a.id", "code", "a.code", "units", "a.totalUnits", "cost", "a.totalCost");

    @Transactional
    public PageResponse<AdjustmentResponse> page(String q, String direction, String reason, LocalDate from, LocalDate to,
                                                 int page, int size, String sort, String dir) {
        StringBuilder where = new StringBuilder("from InventoryAdjustment a where a.branchId = :branch");
        Map<String, Object> params = new HashMap<>();
        params.put("branch", branchContext.id());
        if (q != null && !q.isBlank()) {
            where.append(" and (lower(a.code) like :q or lower(coalesce(a.notes, '')) like :q or exists (select 1 from InventoryAdjustmentItem i"
                    + " where i.adjustment = a and (lower(i.bale.code) like :q or lower(i.bale.name) like :q or lower(coalesce(i.lots, '')) like :q)))");
            params.put("q", "%" + q.trim().toLowerCase() + "%");
        }
        if (direction != null && !direction.isBlank()) { where.append(" and a.direction = :dir"); params.put("dir", direction); }
        if (reason != null && !reason.isBlank()) { where.append(" and a.reason = :reason"); params.put("reason", reason); }
        if (from != null) { where.append(" and a.adjustmentDate >= :from"); params.put("from", from); }
        if (to != null) { where.append(" and a.adjustmentDate <= :to"); params.put("to", to); }
        String column = SORT.getOrDefault(sort == null ? "" : sort, "a.id");
        String direction2 = "asc".equalsIgnoreCase(dir) ? "asc" : "desc";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        var count = em.createQuery("select count(a) " + where, Long.class);
        params.forEach(count::setParameter);
        long total = count.getSingleResult();
        var query = em.createQuery("select a " + where + " order by " + column + " " + direction2 + ", a.id desc", InventoryAdjustment.class);
        params.forEach(query::setParameter);
        String branchName = branchContext.current().getName();
        List<AdjustmentResponse> rows = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize).getResultList()
                .stream().map(a -> toDto(a, branchName)).toList();
        return new PageResponse<>(rows, pageIndex, pageSize, total, (int) Math.ceil(total / (double) pageSize));
    }

    @Transactional
    public AdjustmentStats stats(LocalDate from, LocalDate to) {
        String where = " from InventoryAdjustment a where a.branchId = :branch"
                + (from != null ? " and a.adjustmentDate >= :from" : "") + (to != null ? " and a.adjustmentDate <= :to" : "");
        var query = em.createQuery("select a.direction, count(a), coalesce(sum(a.totalUnits), 0), coalesce(sum(a.totalCost), 0)" + where
                + " group by a.direction", Object[].class).setParameter("branch", branchContext.id());
        if (from != null) query.setParameter("from", from);
        if (to != null) query.setParameter("to", to);
        long ins = 0, outs = 0, uIn = 0, uOut = 0;
        BigDecimal cIn = BigDecimal.ZERO, cOut = BigDecimal.ZERO;
        for (Object[] r : query.getResultList()) {
            if (InventoryAdjustment.IN.equals(r[0])) {
                ins = (Long) r[1]; uIn = ((Number) r[2]).longValue(); cIn = (BigDecimal) r[3];
            } else {
                outs = (Long) r[1]; uOut = ((Number) r[2]).longValue(); cOut = (BigDecimal) r[3];
            }
        }
        return new AdjustmentStats(ins + outs, ins, outs, uIn, uOut, cIn.setScale(2, RoundingMode.HALF_UP), cOut.setScale(2, RoundingMode.HALF_UP));
    }

    @Transactional
    public AdjustmentResponse get(Long id) {
        InventoryAdjustment a = em.find(InventoryAdjustment.class, id);
        if (a == null) throw new NotFoundException("Ajuste no encontrado: " + id);
        return toDto(a, branchContext.name(a.getBranchId()));
    }

    private AdjustmentResponse toDto(InventoryAdjustment a, String branchName) {
        Reason r = reason(a.getReason());
        return new AdjustmentResponse(a.getId(), a.getCode(), a.getDirection(), a.getReason(), r != null ? r.label() : a.getReason(),
                a.getAdjustmentDate(), a.getNotes(), a.getBranchId(), branchName, a.getTotalUnits(), a.getTotalCost(),
                a.getCreatedBy(), a.getCreatedAt(),
                a.getItems().stream().map(i -> new ItemResponse(i.getBale().getId(), i.getBale().getCode(), i.getBale().getName(),
                        i.getQuantity(), i.getUnitCost(), i.getTotal(), i.getLots())).toList());
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
