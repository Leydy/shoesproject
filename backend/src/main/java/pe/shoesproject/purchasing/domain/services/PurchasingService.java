package pe.shoesproject.purchasing.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.inventory.domain.services.InventoryService;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.services.AccountCodes;
import pe.shoesproject.accounting.domain.services.AccountingService;
import pe.shoesproject.cash.domain.entities.CashMovementType;
import pe.shoesproject.cash.domain.services.CashService;
import pe.shoesproject.purchasing.application.dto.PurchasingDtos.*;
import pe.shoesproject.purchasing.domain.entities.*;
import pe.shoesproject.purchasing.domain.repositories.PurchaseRepository;
import pe.shoesproject.purchasing.domain.repositories.SupplierPaymentRepository;
import pe.shoesproject.purchasing.domain.repositories.SupplierRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import pe.shoesproject.inventory.domain.entities.Lot;

/** Proveedores, compras al contado o crédito, pagos y cuentas por pagar. */
@ApplicationScoped
public class PurchasingService {

    @Inject
    SupplierRepository suppliers;

    @Inject
    PurchaseRepository purchases;

    @Inject
    SupplierPaymentRepository payments;

    @Inject
    BaleRepository bales;

    @Inject
    InventoryService inventory;

    @Inject
    AccountingService accounting;

    @Inject
    CashService cashService;

    @Inject
    pe.shoesproject.inventory.domain.services.StockService stock;

    @Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    @Inject
    pe.shoesproject.catalog.domain.services.TaxAffectationService taxAffectations;

    @Inject
    pe.shoesproject.payments.domain.services.PaymentMethodService paymentMethods;

    // ================================================================ proveedores

    @Transactional
    public List<SupplierResponse> findSuppliers(String q) {
        List<Supplier> list = (q == null || q.isBlank())
                ? suppliers.listAll(Sort.by("name"))
                : suppliers.list("lower(name) like ?1 or documentNumber like ?1", Sort.by("name"), "%" + q.trim().toLowerCase() + "%");
        Map<Long, Object[]> agg = supplierAggregates(list.stream().map(Supplier::getId).toList());
        return list.stream().map(s -> toDto(s, agg.get(s.getId()))).toList();
    }

    /** Campos por los que se puede ordenar la lista paginada. */
    private static final Map<String, String> SUPPLIER_SORT = Map.of(
            "name", "s.name", "documentNumber", "s.documentNumber", "creditDays", "s.creditDays", "createdAt", "s.createdAt");

    /** Filtros de la lista paginada de proveedores (todos opcionales). */
    public record SupplierFilter(String q, String type, Boolean active, String condition, Integer minCreditDays,
                                 Integer maxCreditDays, String balance, String purchases) {
    }

    @Transactional
    public pe.shoesproject.shared.response.PageResponse<SupplierResponse> pageSuppliers(
            SupplierFilter f, int page, int size, String sort, String dir) {
        StringBuilder where = new StringBuilder("from Supplier s where 1 = 1");
        Map<String, Object> params = new HashMap<>();
        if (f.q() != null && !f.q().isBlank()) {
            where.append(" and (lower(s.name) like :q or s.documentNumber like :q or lower(coalesce(s.contactName, '')) like :q"
                    + " or lower(coalesce(s.email, '')) like :q or coalesce(s.phone, '') like :q)");
            params.put("q", "%" + f.q().trim().toLowerCase() + "%");
        }
        if ("RUC".equalsIgnoreCase(f.type())) where.append(" and length(s.documentNumber) = 11");
        if ("DNI".equalsIgnoreCase(f.type())) where.append(" and length(s.documentNumber) = 8");
        if (f.active() != null) { where.append(" and s.active = :active"); params.put("active", f.active()); }
        if ("CONTADO".equalsIgnoreCase(f.condition())) where.append(" and s.creditDays = 0");
        if ("CREDITO".equalsIgnoreCase(f.condition())) where.append(" and s.creditDays > 0");
        if (f.minCreditDays() != null) { where.append(" and s.creditDays >= :minDays"); params.put("minDays", f.minCreditDays()); }
        if (f.maxCreditDays() != null) { where.append(" and s.creditDays <= :maxDays"); params.put("maxDays", f.maxCreditDays()); }
        String open = "exists (select 1 from Purchase p where p.supplier = s and p.status <> :anulada and p.total > p.paid)";
        String any = "exists (select 1 from Purchase p where p.supplier = s and p.status <> :anulada)";
        boolean needsAnulada = false;
        if ("WITH".equalsIgnoreCase(f.balance())) { where.append(" and ").append(open); needsAnulada = true; }
        if ("WITHOUT".equalsIgnoreCase(f.balance())) { where.append(" and not ").append(open); needsAnulada = true; }
        if ("WITH".equalsIgnoreCase(f.purchases())) { where.append(" and ").append(any); needsAnulada = true; }
        if ("WITHOUT".equalsIgnoreCase(f.purchases())) { where.append(" and not ").append(any); needsAnulada = true; }
        if (needsAnulada) params.put("anulada", PurchaseStatus.ANULADA);

        String column = SUPPLIER_SORT.getOrDefault(sort == null ? "" : sort, "s.name");
        String direction = "desc".equalsIgnoreCase(dir) ? "desc" : "asc";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);

        var countQuery = suppliers.getEntityManager().createQuery("select count(s) " + where, Long.class);
        params.forEach(countQuery::setParameter);
        long total = countQuery.getSingleResult();
        var query = suppliers.getEntityManager()
                .createQuery("select s " + where + " order by " + column + " " + direction + ", s.id", Supplier.class);
        params.forEach(query::setParameter);
        List<Supplier> rows = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize).getResultList();

        Map<Long, Object[]> agg = supplierAggregates(rows.stream().map(Supplier::getId).toList());
        List<SupplierResponse> content = rows.stream().map(s -> toDto(s, agg.get(s.getId()))).toList();
        int totalPages = (int) Math.ceil(total / (double) pageSize);
        return new pe.shoesproject.shared.response.PageResponse<>(content, pageIndex, pageSize, total, totalPages);
    }

    @Transactional
    public SupplierStats supplierStats() {
        long total = suppliers.count();
        long active = suppliers.count("active", true);
        var em = suppliers.getEntityManager();
        Object[] debt = (Object[]) em.createQuery("""
                        select count(distinct p.supplier.id), coalesce(sum(p.total - p.paid), 0) from Purchase p
                        where p.status <> :anulada and p.total > p.paid""")
                .setParameter("anulada", PurchaseStatus.ANULADA).getSingleResult();
        return new SupplierStats(total, active, total - active, (Long) debt[0],
                ((BigDecimal) debt[1]).setScale(2, RoundingMode.HALF_UP));
    }

    /** Proveedor con ese RUC/DNI en la empresa actual, o null. */
    @Transactional
    public SupplierResponse supplierByDocument(String documentNumber) {
        Supplier s = suppliers.find("documentNumber", documentNumber).firstResult();
        return s == null ? null : toDto(s);
    }

    /** Verifica un RUC/DNI: formato, dígito verificador y si ya está registrado (sin contar al proveedor excludeId). */
    @Transactional
    public DocumentCheck checkSupplierDocument(String documentNumber, Long excludeId) {
        String doc = documentNumber == null ? "" : documentNumber.trim();
        String error = pe.shoesproject.shared.validation.PeruDocuments.validate(doc);
        String type = pe.shoesproject.shared.validation.PeruDocuments.typeOf(doc);
        Supplier existing = error != null ? null : suppliers
                .find("documentNumber = ?1 and id <> ?2", doc, excludeId == null ? -1L : excludeId).firstResult();
        String message = error != null ? error
                : existing != null ? "Ya está registrado como «" + existing.getName() + "»"
                : type + " válido y disponible";
        return new DocumentCheck(doc, type, error == null, message, existing != null,
                existing == null ? null : existing.getId(), existing == null ? null : existing.getName());
    }

    @Transactional
    public SupplierResponse saveSupplier(Long id, SupplierRequest dto) {
        String doc = dto.documentNumber().trim();
        String docError = pe.shoesproject.shared.validation.PeruDocuments.validate(doc);
        if (docError != null) {
            throw new BusinessException(docError);
        }
        if (suppliers.count("documentNumber = ?1 and id <> ?2", doc, id == null ? -1L : id) > 0) {
            throw new BusinessException("Ya existe un proveedor con el documento " + doc);
        }
        Supplier s = id == null ? new Supplier() : supplier(id);
        s.setDocumentNumber(doc);
        s.setName(dto.name().trim());
        s.setContactName(dto.contactName());
        s.setPhone(dto.phone());
        s.setEmail(dto.email());
        s.setAddress(dto.address());
        s.setCreditDays(dto.creditDays());
        s.setActive(dto.active() == null || dto.active());
        if (id == null) {
            suppliers.persist(s);
        }
        return toDto(s);
    }

    @Transactional
    public void deleteSupplier(Long id) {
        Supplier s = supplier(id);
        if (purchases.count("supplier.id", id) > 0) {
            throw new BusinessException("El proveedor tiene compras registradas; desactívalo en lugar de eliminarlo");
        }
        suppliers.delete(s);
    }

    // ================================================================ compras

    @Transactional
    public List<PurchaseResponse> findPurchases(Long supplierId, PurchaseStatus status, PaymentCondition condition,
                                                LocalDate from, LocalDate to) {
        StringBuilder q = new StringBuilder("from Purchase p join fetch p.supplier where 1 = 1");
        Map<String, Object> params = new HashMap<>();
        if (supplierId != null) { q.append(" and p.supplier.id = :s"); params.put("s", supplierId); }
        if (status != null) { q.append(" and p.status = :st"); params.put("st", status); }
        if (condition != null) { q.append(" and p.paymentCondition = :c"); params.put("c", condition); }
        if (from != null) { q.append(" and p.issueDate >= :f"); params.put("f", from); }
        if (to != null) { q.append(" and p.issueDate <= :t"); params.put("t", to); }
        q.append(" order by p.issueDate desc, p.id desc");
        return purchases.list(q.toString(), params).stream().map(p -> toDto(p, false)).toList();
    }

    private static final Map<String, String> PURCHASE_SORT = Map.of(
            "issueDate", "p.issueDate", "code", "p.id", "supplier", "s.name", "total", "p.total",
            "balance", "(p.total - p.paid)", "dueDate", "p.dueDate");

    /** Filtros de la lista paginada de compras (todos opcionales). */
    public record PurchaseFilter(String q, Long supplierId, PurchaseStatus status, PaymentCondition condition,
                                 DocumentType documentType, LocalDate from, LocalDate to, String due,
                                 BigDecimal minTotal, BigDecimal maxTotal, String balance, Long baleId,
                                 Long paymentMethodId, String lot) {
    }

    /** Lista paginada de compras con filtros, orden y totales de lo filtrado. */
    @Transactional
    public PurchasePage pagePurchases(PurchaseFilter f, int page, int size, String sort, String dir) {
        StringBuilder where = new StringBuilder(" from Purchase p join p.supplier s where 1 = 1");
        Map<String, Object> params = new HashMap<>();
        LocalDate today = LocalDate.now();
        if (f.q() != null && !f.q().isBlank()) {
            // Código, comprobante, proveedor, notas, n.° de operación de un pago o código de lote
            where.append(" and (lower(p.code) like :q or lower(coalesce(p.documentNumber, '')) like :q"
                    + " or lower(s.name) like :q or s.documentNumber like :q or lower(coalesce(p.notes, '')) like :q"
                    + " or exists (select 1 from SupplierPayment sp where sp.purchase = p and lower(coalesce(sp.reference, '')) like :q)"
                    + " or exists (select 1 from Lot l where l.purchaseId = p.id and lower(l.code) like :q))");
            params.put("q", "%" + f.q().trim().toLowerCase() + "%");
        }
        if (f.supplierId() != null) { where.append(" and s.id = :sid"); params.put("sid", f.supplierId()); }
        if (f.status() != null) { where.append(" and p.status = :st"); params.put("st", f.status()); }
        if (f.condition() != null) { where.append(" and p.paymentCondition = :cond"); params.put("cond", f.condition()); }
        if (f.documentType() != null) { where.append(" and p.documentType = :dt"); params.put("dt", f.documentType()); }
        if (f.from() != null) { where.append(" and p.issueDate >= :from"); params.put("from", f.from()); }
        if (f.to() != null) { where.append(" and p.issueDate <= :to"); params.put("to", f.to()); }
        if (f.minTotal() != null) { where.append(" and p.total >= :minT"); params.put("minT", f.minTotal()); }
        if (f.maxTotal() != null) { where.append(" and p.total <= :maxT"); params.put("maxT", f.maxTotal()); }
        String open = " and p.status in (:openSt)";
        if ("WITH".equalsIgnoreCase(f.balance())) { where.append(open).append(" and p.total > p.paid"); params.put("openSt", OPEN_STATUSES); }
        if ("WITHOUT".equalsIgnoreCase(f.balance())) where.append(" and (p.status = :paidSt)");
        if ("WITHOUT".equalsIgnoreCase(f.balance())) params.put("paidSt", PurchaseStatus.PAGADA);
        if (f.due() != null && !f.due().isBlank()) {
            switch (f.due().toUpperCase()) {
                case "OVERDUE" -> where.append(" and p.status in (:dueSt) and p.dueDate < :today");
                case "SOON" -> where.append(" and p.status in (:dueSt) and p.dueDate >= :today and p.dueDate <= :soon");
                case "LATER" -> where.append(" and p.status in (:dueSt) and p.dueDate > :soon");
                default -> throw new BusinessException("Filtro de vencimiento no válido: " + f.due());
            }
            params.put("dueSt", OPEN_STATUSES);
            if (!"LATER".equalsIgnoreCase(f.due())) params.put("today", today);
            if (!"OVERDUE".equalsIgnoreCase(f.due())) params.put("soon", today.plusDays(7));
        }
        if (f.baleId() != null) {
            where.append(" and exists (select 1 from PurchaseItem i where i.purchase = p and i.bale.id = :bale)");
            params.put("bale", f.baleId());
        }
        if (f.paymentMethodId() != null) {
            where.append(" and exists (select 1 from SupplierPayment sp2 where sp2.purchase = p and sp2.active = true and sp2.paymentMethod.id = :pm)");
            params.put("pm", f.paymentMethodId());
        }
        if (f.lot() != null && !f.lot().isBlank()) {
            where.append(" and exists (select 1 from Lot l2 where l2.purchaseId = p.id and upper(l2.code) like :lot)");
            params.put("lot", "%" + f.lot().trim().toUpperCase() + "%");
        }

        var em = purchases.getEntityManager();
        var count = em.createQuery("select count(p), coalesce(sum(case when p.status <> :anu then p.total else 0 end), 0),"
                + " coalesce(sum(case when p.status <> :anu then p.total - p.paid else 0 end), 0)" + where, Object[].class);
        params.forEach(count::setParameter);
        count.setParameter("anu", PurchaseStatus.ANULADA);
        Object[] agg = count.getSingleResult();
        long total = ((Number) agg[0]).longValue();

        String column = PURCHASE_SORT.getOrDefault(sort == null ? "" : sort, "p.issueDate");
        String direction = "asc".equalsIgnoreCase(dir) ? "asc" : "desc";
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        var query = em.createQuery("select p" + where + " order by " + column + " " + direction
                + (column.equals("p.dueDate") ? " nulls last" : "") + ", p.id desc", Purchase.class);
        params.forEach(query::setParameter);
        List<PurchaseResponse> content = query.setFirstResult(pageIndex * pageSize).setMaxResults(pageSize)
                .getResultList().stream().map(p -> toDto(p, false)).toList();
        return new PurchasePage(content, pageIndex, pageSize, total, (int) Math.ceil(total / (double) pageSize),
                money(agg[1]), money(agg[2]));
    }

    private static final List<PurchaseStatus> OPEN_STATUSES = List.of(PurchaseStatus.PENDIENTE, PurchaseStatus.PARCIAL);

    private static BigDecimal money(Object o) {
        return (o instanceof BigDecimal b ? b : new BigDecimal(String.valueOf(o))).setScale(2, RoundingMode.HALF_UP);
    }

    /** Indicadores de compras: del mes, por pagar, vencido y por vencer en 7 días. */
    @Transactional
    public PurchaseStats purchaseStats() {
        var em = purchases.getEntityManager();
        LocalDate today = LocalDate.now();
        Object[] month = em.createQuery("select count(p), coalesce(sum(p.total), 0) from Purchase p"
                        + " where p.status <> :anu and p.issueDate >= :first", Object[].class)
                .setParameter("anu", PurchaseStatus.ANULADA).setParameter("first", today.withDayOfMonth(1)).getSingleResult();
        Object[] open = em.createQuery("select count(p), coalesce(sum(p.total - p.paid), 0) from Purchase p"
                        + " where p.status in (:st)", Object[].class)
                .setParameter("st", OPEN_STATUSES).getSingleResult();
        Object[] overdue = em.createQuery("select count(p), coalesce(sum(p.total - p.paid), 0) from Purchase p"
                        + " where p.status in (:st) and p.dueDate < :today", Object[].class)
                .setParameter("st", OPEN_STATUSES).setParameter("today", today).getSingleResult();
        Object[] soon = em.createQuery("select count(p), coalesce(sum(p.total - p.paid), 0) from Purchase p"
                        + " where p.status in (:st) and p.dueDate >= :today and p.dueDate <= :soon", Object[].class)
                .setParameter("st", OPEN_STATUSES).setParameter("today", today).setParameter("soon", today.plusDays(7))
                .getSingleResult();
        return new PurchaseStats(((Number) month[0]).longValue(), money(month[1]), ((Number) open[0]).longValue(), money(open[1]),
                ((Number) overdue[0]).longValue(), money(overdue[1]), ((Number) soon[0]).longValue(), money(soon[1]));
    }

    @Transactional
    public PurchaseResponse findPurchase(Long id) {
        return toDto(purchase(id), true);
    }

    /** Registra la compra: entra al kardex y al stock; si es al contado queda pagada. */
    @Transactional
    public PurchaseResponse create(PurchaseRequest dto) {
        Supplier supplier = supplier(dto.supplierId());
        if (!Boolean.TRUE.equals(supplier.getActive())) {
            throw new BusinessException("El proveedor " + supplier.getName() + " está inactivo");
        }
        boolean cash = dto.paymentCondition() == PaymentCondition.CONTADO;
        boolean hasPayments = dto.payments() != null && !dto.payments().isEmpty();
        if (cash && !hasPayments && dto.paymentMethod() == null) {
            throw new BusinessException("Indica cómo pagaste la compra al contado");
        }
        if (dto.documentNumber() != null && !dto.documentNumber().isBlank() && purchases.count(
                "supplier.id = ?1 and documentType = ?2 and upper(documentNumber) = upper(?3) and status <> ?4",
                supplier.getId(), dto.documentType(), dto.documentNumber().trim(), PurchaseStatus.ANULADA) > 0) {
            throw new BusinessException("Ya registraste " + dto.documentType() + " " + dto.documentNumber()
                    + " de este proveedor");
        }

        Purchase p = new Purchase();
        p.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        p.setSupplier(supplier);
        p.setBranchId(branchContext.id()); // lo comprado llega a la sucursal en la que se trabaja
        p.setDocumentType(dto.documentType());
        p.setDocumentNumber(blankToNull(dto.documentNumber()));
        p.setIssueDate(dto.issueDate());
        p.setPaymentCondition(dto.paymentCondition());
        p.setNotes(dto.notes());
        if (!cash) {
            LocalDate due = dto.dueDate() != null ? dto.dueDate() : dto.issueDate().plusDays(supplier.getCreditDays());
            if (due.isBefore(dto.issueDate())) {
                throw new BusinessException("El vencimiento no puede ser anterior a la emisión");
            }
            p.setDueDate(due);
        }

        BigDecimal total = BigDecimal.ZERO;
        BigDecimal igv = BigDecimal.ZERO;
        boolean invoice = dto.documentType() == DocumentType.FACTURA;
        for (PurchaseItemRequest i : dto.items()) {
            Bale bale = bales.findByIdOptional(i.baleId(), LockModeType.PESSIMISTIC_WRITE)
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + i.baleId()));
            inventory.requireOpened(bale);
            String affCode = i.taxAffectationCode() == null || i.taxAffectationCode().isBlank()
                    ? bale.getTaxAffectationCode() : i.taxAffectationCode();
            var affectation = taxAffectations.require(affCode);
            if (!Boolean.TRUE.equals(affectation.getOnerous())) {
                throw new BusinessException(bale.getCode() + ": una compra solo admite afectaciones onerosas (no "
                        + affectation.getCode() + " " + affectation.getDescription() + ")");
            }
            PurchaseItem item = new PurchaseItem();
            item.setBale(bale);
            item.setQuantity(i.quantity());
            item.setUnitCost(i.unitCost().setScale(4, RoundingMode.HALF_UP));
            item.setSubtotal(i.unitCost().multiply(BigDecimal.valueOf(i.quantity())).setScale(2, RoundingMode.HALF_UP));
            item.setTaxAffectationCode(affectation.getCode());
            // Los costos se ingresan sin IGV; solo la factura da crédito fiscal y solo en líneas gravadas
            item.setIgv(invoice ? affectation.taxOf(item.getSubtotal()) : BigDecimal.ZERO.setScale(2));
            p.addItem(item);
            total = total.add(item.getSubtotal());
            igv = igv.add(item.getIgv());
        }
        p.setSubtotal(total);
        p.setIgv(igv);
        p.setTotal(total.add(igv));
        BigDecimal advance = !cash && hasPayments
                ? dto.payments().stream().map(PurchasePaymentRequest::amount).reduce(BigDecimal.ZERO, BigDecimal::add)
                : BigDecimal.ZERO;
        if (!cash) {
            if (advance.compareTo(p.getTotal()) >= 0) {
                throw new BusinessException("El adelanto de una compra al crédito debe ser menor al total (S/ " + p.getTotal() + ")");
            }
            buildInstallments(p, dto.installments(), advance);
        }
        purchases.persistAndFlush(p);
        p.setCode(String.format("COM-%06d", p.getId()));

        String doc = docLabel(p);
        // Códigos automáticos para los lotes que llegan sin código (L-000001, L-000002…)
        long blanks = dto.items().stream().filter(i -> i.lots() != null).flatMap(i -> i.lots().stream())
                .filter(l -> l.code() == null || l.code().isBlank()).count();
        List<String> typed = dto.items().stream().filter(i -> i.lots() != null).flatMap(i -> i.lots().stream())
                .map(PurchaseLotRequest::code).filter(c -> c != null && !c.isBlank()).toList();
        Deque<String> autoCodes = new ArrayDeque<>(blanks > 0 ? stock.nextLotCodes((int) blanks, typed) : List.of());
        accounting.postPurchase(p.getCode(), p.getIssueDate(), supplier.getName(), doc, p.getSubtotal(), p.getIgv(), p.getTotal());
        for (int k = 0; k < p.getItems().size(); k++) {
            PurchaseItem item = p.getItems().get(k);
            PurchaseItemRequest req = dto.items().get(k);
            inventory.registerPurchase(item.getBale(), item.getQuantity(), item.getUnitCost(), p.getCode(),
                    "Compra a " + supplier.getName() + " · " + doc, p.getId());
            if (req.lots() != null && !req.lots().isEmpty()) {
                receiveLots(p, item, req.lots(), supplier.getName(), autoCodes);
            } else if (Boolean.TRUE.equals(item.getBale().getLotControl())) {
                String code = req.lotCode() == null || req.lotCode().isBlank() ? p.getCode() : req.lotCode();
                if (req.expiresAt() != null && req.expiresAt().isBefore(p.getIssueDate())) {
                    throw new BusinessException("El lote de " + item.getBale().getCode() + " no puede vencer antes de la compra");
                }
                var lot = stock.purchaseLot(item.getBale(), code, p.getId(), supplier.getName(), p.getIssueDate(),
                        req.expiresAt(), item.getUnitCost());
                stock.putInLot(item.getBale(), p.getBranchId(), item.getQuantity(), lot);
            } else {
                stock.put(item.getBale(), p.getBranchId(), item.getQuantity());
            }
        }

        if (hasPayments) {
            BigDecimal paid = dto.payments().stream().map(PurchasePaymentRequest::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
            BigDecimal diff = p.getTotal().subtract(paid);
            if (cash && diff.abs().compareTo(new BigDecimal("0.01")) > 0) {
                throw new BusinessException("Los pagos suman S/ " + paid.setScale(2, RoundingMode.HALF_UP)
                        + " y la compra al contado es de S/ " + p.getTotal());
            }
            requireDistinctReferences(dto.payments());
            for (int k = 0; k < dto.payments().size(); k++) {
                PurchasePaymentRequest pr = dto.payments().get(k);
                // El último pago al contado absorbe la diferencia de céntimos
                BigDecimal amount = cash && k == dto.payments().size() - 1 ? pr.amount().add(diff) : pr.amount();
                addPayment(p, new PaymentRequest(dto.issueDate(), amount, null, pr.reference(),
                        cash ? "Pago al contado" : "Adelanto", pr.paymentMethodId()));
            }
        } else if (cash) {
            addPayment(p, new PaymentRequest(dto.issueDate(), p.getTotal(), dto.paymentMethod(), dto.paymentReference(),
                    "Pago al contado", null));
        }
        p.refreshStatus();
        return toDto(p, true);
    }

    /**
     * Ingresa una línea de compra repartida en lotes. Los lotes deben sumar la cantidad de la línea; un fardo
     * que aún no se controlaba por lotes pasa a hacerlo (lo que ya tenía queda en «SIN LOTE»).
     */
    private void receiveLots(Purchase p, PurchaseItem item, List<PurchaseLotRequest> lots, String supplierName,
                             Deque<String> autoCodes) {
        Bale bale = item.getBale();
        int sum = lots.stream().mapToInt(PurchaseLotRequest::quantity).sum();
        if (sum != item.getQuantity()) {
            throw new BusinessException("Los lotes de " + bale.getCode() + " suman " + sum + " y la línea tiene "
                    + item.getQuantity() + " unidad(es)");
        }
        Set<String> seen = new LinkedHashSet<>();
        for (PurchaseLotRequest l : lots) {
            String code = l.code() == null || l.code().isBlank() ? autoCodes.pop() : l.code().trim().toUpperCase();
            if (Lot.NO_LOT.equalsIgnoreCase(code)) {
                throw new BusinessException("«" + Lot.NO_LOT + "» está reservado; usa otro código de lote");
            }
            if (!seen.add(code)) {
                throw new BusinessException("El lote " + code + " está repetido en " + bale.getCode());
            }
            if (stock.lotCodeTaken(code, p.getId())) {
                throw new BusinessException("El lote " + code + " ya existe en otra compra; usa otro código");
            }
            if (l.expiresAt() != null && l.expiresAt().isBefore(p.getIssueDate())) {
                throw new BusinessException("El lote " + code + " de " + bale.getCode() + " no puede vencer antes de la compra");
            }
        }
        if (!Boolean.TRUE.equals(bale.getLotControl())) {
            bale.setLotControl(true);
            stock.startLots(bale);
        }
        Iterator<String> codes = seen.iterator();
        for (PurchaseLotRequest l : lots) {
            Lot lot = stock.purchaseLot(bale, codes.next(), p.getId(), supplierName, p.getIssueDate(), l.expiresAt(),
                    item.getUnitCost());
            stock.putInLot(bale, p.getBranchId(), l.quantity(), lot);
        }
    }

    /** Anula la compra: saca del kardex y del stock lo comprado. Requiere que no tenga pagos vigentes. */
    @Transactional
    public PurchaseResponse voidPurchase(Long id) {
        Purchase p = purchase(id);
        if (p.getStatus() == PurchaseStatus.ANULADA) {
            throw new BusinessException("La compra " + p.getCode() + " ya está anulada");
        }
        if (p.getPaid().signum() > 0) {
            throw new BusinessException("La compra tiene pagos registrados; anúlalos primero");
        }
        Set<Long> lotsDone = new HashSet<>();
        for (PurchaseItem item : p.getItems()) {
            Bale bale = bales.findById(item.getBale().getId(), LockModeType.PESSIMISTIC_WRITE);
            List<Lot> lots = stock.lotsOfPurchase(p.getId(), bale.getId());
            if (!lots.isEmpty()) {
                // Cada lote guarda lo que entró por esta compra (aunque vinieran varias líneas del mismo fardo)
                if (lotsDone.add(bale.getId())) {
                    for (Lot lot : lots) {
                        stock.takeFromLot(bale, p.getBranchId(), lot.getInitialQty(), lot, p.getId());
                    }
                }
            } else {
                stock.take(bale, p.getBranchId(), item.getQuantity());
            }
            inventory.registerPurchaseVoid(bale, item.getQuantity(), item.getUnitCost(), p.getCode(),
                    "Anulación de compra " + p.getCode(), p.getId());
        }
        p.setStatus(PurchaseStatus.ANULADA);
        accounting.reverseSource(EntryOrigin.COMPRA, p.getCode(), LocalDate.now(), "Compra anulada");
        return toDto(p, true);
    }

    // ================================================================ pagos

    @Transactional
    public PurchaseResponse pay(Long purchaseId, PaymentRequest dto) {
        Purchase p = purchases.findByIdOptional(purchaseId, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Compra no encontrada: " + purchaseId));
        if (p.getStatus() == PurchaseStatus.ANULADA) {
            throw new BusinessException("La compra está anulada");
        }
        if (dto.amount().compareTo(p.balance()) > 0) {
            throw new BusinessException("El pago (S/ " + dto.amount() + ") supera el saldo pendiente (S/ " + p.balance() + ")");
        }
        if (dto.paymentDate().isBefore(p.getIssueDate())) {
            throw new BusinessException("La fecha de pago no puede ser anterior a la compra");
        }
        addPayment(p, dto);
        p.refreshStatus();
        return toDto(p, true);
    }

    /** Pago de una compra con varias formas de pago a la vez (Yape + Plin + efectivo…), todo o nada. */
    @Transactional
    public PurchaseResponse payMany(Long purchaseId, SupplierPayRequest dto) {
        Purchase p = purchases.findByIdOptional(purchaseId, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Compra no encontrada: " + purchaseId));
        if (p.getStatus() == PurchaseStatus.ANULADA) {
            throw new BusinessException("La compra está anulada");
        }
        BigDecimal total = dto.payments().stream().map(PurchasePaymentRequest::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(p.balance()) > 0) {
            throw new BusinessException("El pago (S/ " + total.setScale(2, RoundingMode.HALF_UP) + ") supera el saldo pendiente (S/ "
                    + p.balance() + ")");
        }
        if (dto.paymentDate().isBefore(p.getIssueDate())) {
            throw new BusinessException("La fecha de pago no puede ser anterior a la compra");
        }
        requireDistinctReferences(dto.payments());
        for (PurchasePaymentRequest line : dto.payments()) {
            addPayment(p, new PaymentRequest(dto.paymentDate(), line.amount(), null, line.reference(), dto.notes(),
                    line.paymentMethodId()));
        }
        p.refreshStatus();
        return toDto(p, true);
    }

    @Transactional
    public PurchaseResponse voidPayment(Long paymentId) {
        SupplierPayment pay = payments.findByIdOptional(paymentId)
                .orElseThrow(() -> new NotFoundException("Pago no encontrado: " + paymentId));
        if (!Boolean.TRUE.equals(pay.getActive())) {
            throw new BusinessException("El pago " + pay.getCode() + " ya está anulado");
        }
        Purchase p = purchases.findById(pay.getPurchase().getId(), LockModeType.PESSIMISTIC_WRITE);
        pay.setActive(false);
        p.setPaid(p.getPaid().subtract(pay.getAmount()));
        cashService.reverse(pay.getCode(), "pago anulado");
        accounting.reverseSource(EntryOrigin.PAGO, pay.getCode(), LocalDate.now(), "Pago anulado");
        p.refreshStatus();
        return toDto(p, true);
    }

    @Transactional
    public List<PaymentResponse> findPayments(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().minusMonths(1);
        LocalDate t = to != null ? to : LocalDate.now();
        return payments.list("from SupplierPayment sp join fetch sp.purchase p join fetch p.supplier "
                        + "where sp.paymentDate >= ?1 and sp.paymentDate <= ?2 order by sp.paymentDate desc, sp.id desc", f, t)
                .stream().map(PurchasingService::toDto).toList();
    }

    /** Dos pagos de la misma compra no pueden repetir forma de pago y n.° de operación. */
    private static void requireDistinctReferences(List<PurchasePaymentRequest> list) {
        Set<String> seen = new HashSet<>();
        for (PurchasePaymentRequest pr : list) {
            if (pr.reference() == null || pr.reference().isBlank()) continue;
            if (!seen.add(pr.paymentMethodId() + "|" + pr.reference().trim().toUpperCase())) {
                throw new BusinessException("El n.° de operación " + pr.reference().trim() + " está repetido en los pagos");
            }
        }
    }

    private SupplierPayment addPayment(Purchase p, PaymentRequest dto) {
        return addPayment(p, dto, true);
    }

    /** @param checkReference falso cuando el n.° de operación ya se validó (un pago repartido entre varias compras). */
    private SupplierPayment addPayment(Purchase p, PaymentRequest dto, boolean checkReference) {
        var method = paymentMethods.resolve(dto.paymentMethodId(), dto.method());
        String ref = blankToNull(dto.reference());
        // Con la forma de pago elegida explícitamente se exige el n.° de operación si la forma lo pide
        if (ref == null && dto.paymentMethodId() != null && Boolean.TRUE.equals(method.getRequiresReference())) {
            throw new BusinessException(method.getName() + ": ingresa el n.° de operación");
        }
        if (checkReference && ref != null && Boolean.TRUE.equals(method.getRequiresReference())) {
            paymentMethods.requireUnusedReference(method, ref);
        }
        SupplierPayment pay = new SupplierPayment();
        pay.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        pay.setPurchase(p);
        pay.setPaymentDate(dto.paymentDate());
        pay.setAmount(dto.amount().setScale(2, RoundingMode.HALF_UP));
        pay.setMethod(method.getKind());
        pay.setPaymentMethod(method);
        pay.setReference(ref);
        pay.setNotes(blankToNull(dto.notes()));
        payments.persistAndFlush(pay);
        pay.setCode(String.format("PAG-%06d", pay.getId()));
        p.getPayments().add(pay);
        p.setPaid(p.getPaid().add(pay.getAmount()));
        cashService.record(CashMovementType.PAGO_PROVEEDOR, false, pay.getMethod(), pay.getAmount(),
                "Pago " + pay.getCode() + " · " + p.getCode() + " · " + p.getSupplier().getName(), pay.getReference(), pay.getCode());
        accounting.postSupplierPayment(pay.getCode(), p.getCode(), pay.getPaymentDate(), pay.getMethod(), pay.getAmount());
        return pay;
    }

    /**
     * Arma el calendario de cuotas; sin cuotas indicadas el saldo queda en una sola al vencimiento.
     * Un adelanto entra como la primera cuota, con fecha de la compra: los pagos se aplican en cascada,
     * así el adelanto la cancela y las demás cuotas cubren exactamente el saldo.
     */
    private void buildInstallments(Purchase p, List<InstallmentRequest> requested, BigDecimal advance) {
        BigDecimal balance = p.getTotal().subtract(advance);
        List<InstallmentRequest> list = new ArrayList<>();
        if (advance.signum() > 0) {
            list.add(new InstallmentRequest(p.getIssueDate(), advance));
        }
        list.addAll(requested == null || requested.isEmpty()
                ? List.of(new InstallmentRequest(p.getDueDate(), balance))
                : requested);
        BigDecimal sum = BigDecimal.ZERO;
        LocalDate previous = p.getIssueDate();
        for (InstallmentRequest r : list) {
            if (r.dueDate().isBefore(previous)) {
                throw new BusinessException(r.dueDate().isBefore(p.getIssueDate())
                        ? "Una cuota no puede vencer antes de la fecha de la compra"
                        : "Ordena las cuotas de la más próxima a la más lejana");
            }
            previous = r.dueDate();
            sum = sum.add(r.amount());
        }
        BigDecimal diff = p.getTotal().subtract(sum);
        // Diferencias de céntimos por redondeo se ajustan en la última cuota
        if (diff.abs().compareTo(new BigDecimal("0.05")) > 0) {
            throw new BusinessException(advance.signum() > 0
                    ? "Las cuotas suman S/ " + sum.subtract(advance).setScale(2, RoundingMode.HALF_UP)
                            + " pero el saldo después del adelanto es S/ " + balance.setScale(2, RoundingMode.HALF_UP)
                    : "Las cuotas suman S/ " + sum.setScale(2, RoundingMode.HALF_UP) + " pero la compra es de S/ " + p.getTotal());
        }
        for (int k = 0; k < list.size(); k++) {
            PurchaseInstallment i = new PurchaseInstallment();
            i.setNumber(k + 1);
            i.setDueDate(list.get(k).dueDate());
            BigDecimal amount = list.get(k).amount().setScale(2, RoundingMode.HALF_UP);
            i.setAmount(k == list.size() - 1 ? amount.add(diff) : amount);
            if (i.getAmount().signum() <= 0) {
                throw new BusinessException("Cada cuota debe ser mayor a cero");
            }
            p.addInstallment(i);
        }
        p.setDueDate(p.getInstallments().get(0).getDueDate());
    }

    // ================================================================ cuentas por pagar

    /** Todas las cuotas sin pagar de compras vigentes, de la más próxima a la más lejana (las vencidas primero). */
    @Transactional
    public List<ScheduledInstallment> schedule() {
        LocalDate today = LocalDate.now();
        List<Purchase> open = purchases.list("select distinct p from Purchase p join fetch p.supplier where p.status in ?1",
                List.of(PurchaseStatus.PENDIENTE, PurchaseStatus.PARCIAL));
        List<ScheduledInstallment> rows = new ArrayList<>();
        for (Purchase p : open) {
            List<InstallmentResponse> list = installments(p, today);
            // Un adelanto es la primera cuota con la fecha de la compra: no cuenta en «cuota n de m»
            int adv = p.getPaymentCondition() == PaymentCondition.CREDITO && list.size() > 1
                    && list.get(0).dueDate().equals(p.getIssueDate()) ? 1 : 0;
            for (InstallmentResponse i : list) {
                if (i.balance().signum() > 0) {
                    Supplier s = p.getSupplier();
                    rows.add(new ScheduledInstallment(p.getId(), p.getCode(), s.getId(), s.getName(), s.getPhone(),
                            docLabel(p), i.number() - adv, list.size() - adv, i.dueDate(), i.amount(), i.balance(), i.status(), i.daysOverdue()));
                }
            }
        }
        rows.sort(Comparator.comparing(ScheduledInstallment::dueDate).thenComparing(ScheduledInstallment::purchaseId));
        return rows;
    }

    @Transactional
    public Payables payables() {
        LocalDate today = LocalDate.now();
        List<Purchase> open = purchases.list("from Purchase p join fetch p.supplier where p.status in ?1 order by p.dueDate, p.id",
                List.of(PurchaseStatus.PENDIENTE, PurchaseStatus.PARCIAL));
        Map<Long, List<Purchase>> bySupplier = new LinkedHashMap<>();
        open.forEach(p -> bySupplier.computeIfAbsent(p.getSupplier().getId(), k -> new ArrayList<>()).add(p));

        BigDecimal totalDue = BigDecimal.ZERO, totalOverdue = BigDecimal.ZERO, next7 = BigDecimal.ZERO;
        List<PayableSupplier> rows = new ArrayList<>();
        for (List<Purchase> list : bySupplier.values()) {
            Supplier s = list.get(0).getSupplier();
            BigDecimal total = BigDecimal.ZERO, current = BigDecimal.ZERO, d30 = BigDecimal.ZERO, d60 = BigDecimal.ZERO, over = BigDecimal.ZERO;
            int pending = 0;
            LocalDate nextDue = null;
            long maxLate = 0;
            for (Purchase p : list) {
                total = total.add(p.balance());
                // Cada cuota cuenta según su propio vencimiento
                for (InstallmentResponse i : installments(p, today)) {
                    BigDecimal bal = i.balance();
                    long late = i.daysOverdue() == null ? 0 : i.daysOverdue();
                    if (bal.signum() <= 0) {
                        continue;
                    }
                    pending++;
                    maxLate = Math.max(maxLate, late);
                    if (late <= 0 && (nextDue == null || i.dueDate().isBefore(nextDue))) {
                        nextDue = i.dueDate();
                    }
                    if (late <= 0) {
                        current = current.add(bal);
                        if (!i.dueDate().isAfter(today.plusDays(7))) {
                            next7 = next7.add(bal);
                        }
                    } else if (late <= 30) {
                        d30 = d30.add(bal);
                    } else if (late <= 60) {
                        d60 = d60.add(bal);
                    } else {
                        over = over.add(bal);
                    }
                }
            }
            totalDue = totalDue.add(total);
            totalOverdue = totalOverdue.add(d30).add(d60).add(over);
            rows.add(new PayableSupplier(s.getId(), s.getName(), s.getDocumentNumber(), s.getPhone(), total, current,
                    d30, d60, over, list.stream().map(p -> toDto(p, false)).toList(),
                    pending, nextDue, maxLate, d30.add(d60).add(over)));
        }
        rows.sort(Comparator.comparing(PayableSupplier::total).reversed());
        return new Payables(totalDue, totalOverdue, next7, rows);
    }

    // ================================================================ pago a un proveedor y estado de cuenta

    /** Cuota (o compra sin calendario) en el orden en que se paga. */
    private static final class Slot {
        final Purchase purchase;
        final int number;
        final int of;
        final boolean advance;
        final LocalDate due;
        final BigDecimal amount;
        BigDecimal paid = BigDecimal.ZERO;
        LocalDate paidOn;
        /** Pagos que cubrieron esta cuota (forma de pago, monto aplicado, n.° de operación). */
        final List<LedgerDebtPayment> parts = new ArrayList<>();

        Slot(Purchase purchase, int number, int of, boolean advance, LocalDate due, BigDecimal amount) {
            this.purchase = purchase;
            this.number = number;
            this.of = of;
            this.advance = advance;
            this.due = due;
            this.amount = amount;
        }

        BigDecimal left() {
            return amount.subtract(paid);
        }

        String label() {
            return advance ? "Adelanto" : of > 1 ? "Cuota " + number : "Saldo";
        }
    }

    /** Cuotas de una compra; una compra sin calendario (al contado o antigua) es una sola deuda. */
    private static List<Slot> slots(Purchase p) {
        List<PurchaseInstallment> list = p.getInstallments();
        if (list.isEmpty()) {
            return new ArrayList<>(List.of(new Slot(p, 1, 1, false, p.getDueDate() != null ? p.getDueDate() : p.getIssueDate(), p.getTotal())));
        }
        boolean advance = p.getPaymentCondition() == PaymentCondition.CREDITO && list.size() > 1
                && list.get(0).getDueDate().equals(p.getIssueDate());
        int of = list.size() - (advance ? 1 : 0);
        List<Slot> out = new ArrayList<>();
        for (int k = 0; k < list.size(); k++) {
            PurchaseInstallment i = list.get(k);
            // Número visible: el adelanto es el 0 y las cuotas se cuentan desde 1
            out.add(new Slot(p, i.getNumber() - (advance ? 1 : 0), of, advance && k == 0, i.getDueDate(), i.getAmount()));
        }
        return out;
    }

    /**
     * Registra un pago a un proveedor con una o varias formas de pago (Yape, Plin, transferencia…) y lo aplica
     * a sus cuotas pendientes de la que vence primero a la última. Si una forma de pago cubre cuotas de varias
     * compras, se registra un pago por compra con el mismo n.° de operación.
     */
    @Transactional
    public SupplierPayResult paySupplier(Long supplierId, SupplierPayRequest dto) {
        Supplier s = supplier(supplierId);
        List<Purchase> open = purchases.list("from Purchase p where p.supplier.id = ?1 and p.status in ?2 order by p.id",
                supplierId, OPEN_STATUSES);
        List<Slot> pending = new ArrayList<>();
        for (Purchase p : open) {
            purchases.getEntityManager().lock(p, LockModeType.PESSIMISTIC_WRITE);
            List<Slot> list = slots(p);
            BigDecimal left = p.getPaid();
            for (Slot sl : list) {
                BigDecimal applied = left.min(sl.amount).max(BigDecimal.ZERO);
                sl.paid = applied;
                left = left.subtract(applied);
                if (sl.left().signum() > 0) {
                    pending.add(sl);
                }
            }
        }
        pending.sort(Comparator.comparing((Slot x) -> x.due).thenComparing(x -> x.purchase.getId()).thenComparing(x -> x.number));
        BigDecimal debt = pending.stream().map(Slot::left).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal total = dto.payments().stream().map(PurchasePaymentRequest::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (debt.signum() <= 0) {
            throw new BusinessException("No le debes nada a " + s.getName());
        }
        if (total.compareTo(debt) > 0) {
            throw new BusinessException("El pago (S/ " + total.setScale(2, RoundingMode.HALF_UP) + ") supera la deuda con "
                    + s.getName() + " (S/ " + debt.setScale(2, RoundingMode.HALF_UP) + ")");
        }
        requireDistinctReferences(dto.payments());
        for (PurchasePaymentRequest line : dto.payments()) {
            var method = paymentMethods.resolve(line.paymentMethodId(), null);
            String ref = blankToNull(line.reference());
            if (Boolean.TRUE.equals(method.getRequiresReference())) {
                if (ref == null) {
                    throw new BusinessException(method.getName() + ": ingresa el n.° de operación");
                }
                paymentMethods.requireUnusedReference(method, ref);
            }
        }

        List<PaymentResponse> created = new ArrayList<>();
        Set<Purchase> touched = new LinkedHashSet<>();
        int idx = 0;
        for (PurchasePaymentRequest line : dto.payments()) {
            BigDecimal left = line.amount();
            Map<Purchase, BigDecimal> portions = new LinkedHashMap<>();
            while (left.signum() > 0 && idx < pending.size()) {
                Slot sl = pending.get(idx);
                BigDecimal take = left.min(sl.left());
                sl.paid = sl.paid.add(take);
                left = left.subtract(take);
                portions.merge(sl.purchase, take, BigDecimal::add);
                if (sl.left().signum() <= 0) {
                    idx++;
                }
            }
            for (var e : portions.entrySet()) {
                Purchase p = e.getKey();
                if (dto.paymentDate().isBefore(p.getIssueDate())) {
                    throw new BusinessException("La fecha de pago no puede ser anterior a la compra " + p.getCode());
                }
                SupplierPayment pay = addPayment(p, new PaymentRequest(dto.paymentDate(), e.getValue(), null, line.reference(),
                        dto.notes(), line.paymentMethodId()), false);
                touched.add(p);
                created.add(toDto(pay));
            }
        }
        touched.forEach(Purchase::refreshStatus);
        BigDecimal balance = debt.subtract(total).setScale(2, RoundingMode.HALF_UP);
        return new SupplierPayResult(s.getId(), s.getName(), total.setScale(2, RoundingMode.HALF_UP), balance, created);
    }

    /**
     * Estado de cuenta en dos columnas: las deudas (cuotas de cada compra, al haber de la cuenta 42) y los pagos
     * (al debe). Saldo final = saldo inicial + deudas − pagos, y se compara con el saldo por pagar del sistema.
     * Los días de atraso de una cuota se cuentan hasta que se terminó de pagar (o hasta hoy si sigue pendiente);
     * los de un pago, contra el vencimiento de las cuotas que cubrió.
     */
    @Transactional
    public Ledger ledger(Long supplierId, LocalDate from, LocalDate to) {
        LocalDate today = LocalDate.now();
        String q = "select p from Purchase p join fetch p.supplier where p.status <> ?1"
                + (supplierId != null ? " and p.supplier.id = ?2" : "") + " order by p.issueDate, p.id";
        List<Purchase> list = supplierId != null
                ? purchases.list(q, PurchaseStatus.ANULADA, supplierId)
                : purchases.list(q, PurchaseStatus.ANULADA);

        List<LedgerDebt> debts = new ArrayList<>();
        List<LedgerPayment> pays = new ArrayList<>();
        BigDecimal opening = BigDecimal.ZERO, totalDebts = BigDecimal.ZERO, totalPays = BigDecimal.ZERO;
        BigDecimal system = BigDecimal.ZERO, overdue = BigDecimal.ZERO;
        long maxLate = 0;
        for (Purchase p : list) {
            system = system.add(p.balance());
            List<Slot> sl = slots(p);
            List<SupplierPayment> ps = p.getPayments().stream()
                    .sorted(Comparator.comparing(SupplierPayment::getPaymentDate).thenComparing(SupplierPayment::getId)).toList();
            int idx = 0;
            String doc = docLabel(p);
            Supplier sup = p.getSupplier();
            for (SupplierPayment pay : ps) {
                long late = 0;
                List<String> applied = new ArrayList<>();
                if (Boolean.TRUE.equals(pay.getActive())) {
                    BigDecimal left = pay.getAmount();
                    while (left.signum() > 0 && idx < sl.size()) {
                        Slot x = sl.get(idx);
                        BigDecimal take = left.min(x.left());
                        x.paid = x.paid.add(take);
                        left = left.subtract(take);
                        x.parts.add(new LedgerDebtPayment(pay.getCode(), pay.getPaymentDate(),
                                pay.getPaymentMethod() != null ? pay.getPaymentMethod().getName() : pay.getMethod().name(),
                                pay.getReference(), take.setScale(2, RoundingMode.HALF_UP)));
                        late = Math.max(late, ChronoUnit.DAYS.between(x.due, pay.getPaymentDate()));
                        if (!applied.contains(x.label())) applied.add(x.label());
                        if (x.left().signum() <= 0) {
                            x.paidOn = pay.getPaymentDate();
                            idx++;
                        }
                    }
                }
                boolean before = from != null && pay.getPaymentDate().isBefore(from);
                boolean after = to != null && pay.getPaymentDate().isAfter(to);
                if (Boolean.TRUE.equals(pay.getActive()) && before) {
                    opening = opening.subtract(pay.getAmount());
                }
                if (!before && !after) {
                    if (Boolean.TRUE.equals(pay.getActive())) totalPays = totalPays.add(pay.getAmount());
                    pays.add(new LedgerPayment(pay.getId(), pay.getCode(), pay.getPaymentDate(), p.getId(), p.getCode(),
                            sup.getId(), sup.getName(),
                            pay.getPaymentMethod() != null ? pay.getPaymentMethod().getName() : pay.getMethod().name(),
                            pay.getReference(), pay.getAmount(), String.join(", ", applied), Math.max(0, late),
                            Boolean.TRUE.equals(pay.getActive())));
                }
            }
            boolean before = from != null && p.getIssueDate().isBefore(from);
            boolean after = to != null && p.getIssueDate().isAfter(to);
            for (Slot x : sl) {
                BigDecimal bal = x.left().max(BigDecimal.ZERO);
                long late = bal.signum() > 0
                        ? Math.max(0, ChronoUnit.DAYS.between(x.due, today))
                        : x.paidOn == null ? 0 : Math.max(0, ChronoUnit.DAYS.between(x.due, x.paidOn));
                if (bal.signum() > 0 && late > 0) {
                    overdue = overdue.add(bal);
                    maxLate = Math.max(maxLate, late);
                }
                if (before) {
                    opening = opening.add(x.amount);
                } else if (!after) {
                    totalDebts = totalDebts.add(x.amount);
                    String status = bal.signum() <= 0 ? "PAGADA" : late > 0 ? "VENCIDA" : x.paid.signum() > 0 ? "PARCIAL" : "PENDIENTE";
                    debts.add(new LedgerDebt(p.getId(), p.getCode(), sup.getId(), sup.getName(), doc, p.getIssueDate(), x.due,
                            x.number, x.of, x.advance, x.amount, x.paid, bal, x.paidOn, late, status, List.copyOf(x.parts)));
                }
            }
        }
        debts.sort(Comparator.comparing(LedgerDebt::dueDate).thenComparing(LedgerDebt::purchaseId).thenComparing(LedgerDebt::number));
        pays.sort(Comparator.comparing(LedgerPayment::paymentDate).thenComparing(LedgerPayment::id));
        BigDecimal closing = opening.add(totalDebts).subtract(totalPays);
        // Solo se puede comparar con el saldo del sistema si el periodo llega hasta hoy
        boolean balanced = to != null && to.isBefore(today) || closing.subtract(system).abs().compareTo(new BigDecimal("0.01")) <= 0;
        return new Ledger(from, to, opening.setScale(2, RoundingMode.HALF_UP), debts, pays,
                totalDebts.setScale(2, RoundingMode.HALF_UP), totalPays.setScale(2, RoundingMode.HALF_UP),
                closing.setScale(2, RoundingMode.HALF_UP), system.setScale(2, RoundingMode.HALF_UP), balanced,
                overdue.setScale(2, RoundingMode.HALF_UP), maxLate);
    }

    // ================================================================ helpers

    private Supplier supplier(Long id) {
        return suppliers.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Proveedor no encontrado: " + id));
    }

    private Purchase purchase(Long id) {
        return purchases.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Compra no encontrada: " + id));
    }

    private static long overdueDays(Purchase p, LocalDate today) {
        if (p.getDueDate() == null || p.getStatus() == PurchaseStatus.PAGADA || p.getStatus() == PurchaseStatus.ANULADA) {
            return 0;
        }
        return Math.max(0, ChronoUnit.DAYS.between(p.getDueDate(), today));
    }

    private static String docLabel(Purchase p) {
        return p.getDocumentType().name().replace('_', ' ') + (p.getDocumentNumber() != null ? " " + p.getDocumentNumber() : "");
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    /** Saldo por pagar y n.º de compras de varios proveedores en una sola consulta: id → [saldo, compras]. */
    private Map<Long, Object[]> supplierAggregates(List<Long> ids) {
        Map<Long, Object[]> out = new HashMap<>();
        if (ids.isEmpty()) return out;
        List<Object[]> rows = purchases.getEntityManager().createQuery("""
                        select p.supplier.id, coalesce(sum(p.total - p.paid), 0), count(p) from Purchase p
                        where p.supplier.id in :ids and p.status <> :anulada group by p.supplier.id""", Object[].class)
                .setParameter("ids", ids).setParameter("anulada", PurchaseStatus.ANULADA).getResultList();
        rows.forEach(r -> out.put((Long) r[0], new Object[]{r[1], r[2]}));
        return out;
    }

    private SupplierResponse toDto(Supplier s, Object[] agg) {
        if (agg == null) agg = new Object[]{BigDecimal.ZERO, 0L};
        return new SupplierResponse(s.getId(), s.getDocumentNumber(), s.getName(), s.getContactName(), s.getPhone(),
                s.getEmail(), s.getAddress(), s.getCreditDays(), Boolean.TRUE.equals(s.getActive()),
                ((BigDecimal) agg[0]).setScale(2, RoundingMode.HALF_UP), (Long) agg[1]);
    }

    private SupplierResponse toDto(Supplier s) {
        Object[] agg = (Object[]) purchases.getEntityManager().createQuery(
                        "select coalesce(sum(p.total - p.paid), 0), count(p) from Purchase p where p.supplier.id = ?1 and p.status <> ?2")
                .setParameter(1, s.getId()).setParameter(2, PurchaseStatus.ANULADA).getSingleResult();
        return new SupplierResponse(s.getId(), s.getDocumentNumber(), s.getName(), s.getContactName(), s.getPhone(),
                s.getEmail(), s.getAddress(), s.getCreditDays(), Boolean.TRUE.equals(s.getActive()),
                ((BigDecimal) agg[0]).setScale(2, RoundingMode.HALF_UP), (Long) agg[1]);
    }

    private PurchaseResponse toDto(Purchase p, boolean detail) {
        Supplier s = p.getSupplier();
        long late = overdueDays(p, LocalDate.now());
        return new PurchaseResponse(p.getId(), p.getCode(), s.getId(), s.getName(), s.getDocumentNumber(),
                p.getDocumentType(), p.getDocumentNumber(), p.getIssueDate(), p.getPaymentCondition(), p.getDueDate(),
                p.getSubtotal(), p.getIgv(), p.getTotal(), p.getPaid(), p.balance(), p.getStatus(), late > 0 ? late : null, p.getNotes(), p.getCreatedAt(),
                detail ? p.getItems().stream().map(i -> {
                    List<Lot> lots = stock.lotsOfPurchase(p.getId(), i.getBale().getId());
                    Lot first = lots.isEmpty() ? null : lots.get(0);
                    return new PurchaseItemResponse(i.getBale().getId(), i.getBale().getCode(), i.getBale().getName(),
                            i.getQuantity(), i.getUnitCost(), i.getSubtotal(),
                            first == null ? null : first.getCode(), first == null ? null : first.getExpiresAt(),
                            i.getTaxAffectationCode(), i.getIgv(),
                            lots.stream().map(l -> new PurchaseLotResponse(l.getId(), l.getCode(), l.getInitialQty(), l.getExpiresAt())).toList());
                }).toList() : List.of(),
                detail ? p.getPayments().stream().map(PurchasingService::toDto).toList() : List.of(),
                installments(p, LocalDate.now()), p.getBranchId(), branchContext.name(p.getBranchId()),
                detail ? taxSummary(p) : null);
    }

    /** Base imponible por grupo de afectación (gravadas, exoneradas, inafectas, exportación) e IGV. */
    private TaxSummary taxSummary(Purchase p) {
        Map<String, pe.shoesproject.catalog.domain.entities.IgvType> types = new HashMap<>();
        BigDecimal taxed = BigDecimal.ZERO, exempt = BigDecimal.ZERO, unaffected = BigDecimal.ZERO, export = BigDecimal.ZERO;
        for (PurchaseItem i : p.getItems()) {
            var type = types.computeIfAbsent(i.getTaxAffectationCode(),
                    c -> taxAffectations.repo().findByIdOptional(c).map(t -> t.getIgvType())
                            .orElse(pe.shoesproject.catalog.domain.entities.IgvType.GRAVADO));
            switch (type) {
                case GRAVADO -> taxed = taxed.add(i.getSubtotal());
                case EXONERADO -> exempt = exempt.add(i.getSubtotal());
                case INAFECTO -> unaffected = unaffected.add(i.getSubtotal());
                case EXPORTACION -> export = export.add(i.getSubtotal());
            }
        }
        return new TaxSummary(taxed, exempt, unaffected, export, p.getIgv());
    }

    /** Cuotas con lo pagado de cada una. Una compra a crédito antigua sin calendario se ve como una sola cuota. */
    private static List<InstallmentResponse> installments(Purchase p, LocalDate today) {
        List<PurchaseInstallment> list = p.getInstallments();
        if (list.isEmpty()) {
            return List.of();
        }
        BigDecimal[] paid = p.installmentsPaid();
        List<InstallmentResponse> out = new ArrayList<>();
        for (int k = 0; k < list.size(); k++) {
            PurchaseInstallment i = list.get(k);
            BigDecimal balance = i.getAmount().subtract(paid[k]);
            long late = balance.signum() > 0 && p.getStatus() != PurchaseStatus.ANULADA
                    ? Math.max(0, ChronoUnit.DAYS.between(i.getDueDate(), today)) : 0;
            InstallmentStatus st = balance.signum() <= 0 ? InstallmentStatus.PAGADA
                    : late > 0 ? InstallmentStatus.VENCIDA
                    : paid[k].signum() > 0 ? InstallmentStatus.PARCIAL : InstallmentStatus.PENDIENTE;
            out.add(new InstallmentResponse(i.getNumber(), i.getDueDate(), i.getAmount(), paid[k], balance, st,
                    late > 0 ? late : null));
        }
        return out;
    }

    private static PaymentResponse toDto(SupplierPayment pay) {
        Purchase p = pay.getPurchase();
        return new PaymentResponse(pay.getId(), pay.getCode(), p.getId(), p.getCode(), p.getSupplier().getName(),
                pay.getPaymentDate(), pay.getAmount(), pay.getMethod(), pay.getReference(), pay.getNotes(),
                Boolean.TRUE.equals(pay.getActive()), pay.getCreatedAt(),
                pay.getPaymentMethod() == null ? null : pay.getPaymentMethod().getId(),
                pay.getPaymentMethod() == null ? pay.getMethod().name() : pay.getPaymentMethod().getName());
    }
}
