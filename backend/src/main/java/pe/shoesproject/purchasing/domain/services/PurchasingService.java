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

    // ================================================================ proveedores

    @Transactional
    public List<SupplierResponse> findSuppliers(String q) {
        List<Supplier> list = (q == null || q.isBlank())
                ? suppliers.listAll(Sort.by("name"))
                : suppliers.list("lower(name) like ?1 or documentNumber like ?1", Sort.by("name"), "%" + q.trim().toLowerCase() + "%");
        return list.stream().map(this::toDto).toList();
    }

    @Transactional
    public SupplierResponse saveSupplier(Long id, SupplierRequest dto) {
        String doc = dto.documentNumber().trim();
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
        if (cash && dto.paymentMethod() == null) {
            throw new BusinessException("Indica el medio de pago de la compra al contado");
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
        List<Bale> locked = new ArrayList<>();
        for (PurchaseItemRequest i : dto.items()) {
            Bale bale = bales.findByIdOptional(i.baleId(), LockModeType.PESSIMISTIC_WRITE)
                    .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + i.baleId()));
            inventory.requireOpened(bale);
            PurchaseItem item = new PurchaseItem();
            item.setBale(bale);
            item.setQuantity(i.quantity());
            item.setUnitCost(i.unitCost().setScale(4, RoundingMode.HALF_UP));
            item.setSubtotal(i.unitCost().multiply(BigDecimal.valueOf(i.quantity())).setScale(2, RoundingMode.HALF_UP));
            p.addItem(item);
            locked.add(bale);
            total = total.add(item.getSubtotal());
        }
        // Los costos se ingresan sin IGV; solo la factura da crédito fiscal (18 %)
        BigDecimal igv = dto.documentType() == DocumentType.FACTURA ? AccountCodes.igvOf(total) : BigDecimal.ZERO;
        p.setSubtotal(total);
        p.setIgv(igv);
        p.setTotal(total.add(igv));
        if (!cash) {
            buildInstallments(p, dto.installments());
        }
        purchases.persistAndFlush(p);
        p.setCode(String.format("COM-%06d", p.getId()));

        String doc = docLabel(p);
        accounting.postPurchase(p.getCode(), p.getIssueDate(), supplier.getName(), doc, p.getSubtotal(), p.getIgv(), p.getTotal());
        for (int k = 0; k < p.getItems().size(); k++) {
            PurchaseItem item = p.getItems().get(k);
            PurchaseItemRequest req = dto.items().get(k);
            inventory.registerPurchase(item.getBale(), item.getQuantity(), item.getUnitCost(), p.getCode(),
                    "Compra a " + supplier.getName() + " · " + doc, p.getId());
            if (Boolean.TRUE.equals(item.getBale().getLotControl())) {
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

        if (cash) {
            addPayment(p, new PaymentRequest(dto.issueDate(), p.getTotal(), dto.paymentMethod(), dto.paymentReference(),
                    "Pago al contado"));
        }
        p.refreshStatus();
        return toDto(p, true);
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
        for (PurchaseItem item : p.getItems()) {
            Bale bale = bales.findById(item.getBale().getId(), LockModeType.PESSIMISTIC_WRITE);
            var lot = stock.lotOfPurchase(p.getId(), bale.getId());
            if (lot.isPresent()) {
                stock.takeFromLot(bale, p.getBranchId(), item.getQuantity(), lot.get(), p.getId());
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

    private void addPayment(Purchase p, PaymentRequest dto) {
        SupplierPayment pay = new SupplierPayment();
        pay.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        pay.setPurchase(p);
        pay.setPaymentDate(dto.paymentDate());
        pay.setAmount(dto.amount().setScale(2, RoundingMode.HALF_UP));
        pay.setMethod(dto.method());
        pay.setReference(blankToNull(dto.reference()));
        pay.setNotes(blankToNull(dto.notes()));
        payments.persistAndFlush(pay);
        pay.setCode(String.format("PAG-%06d", pay.getId()));
        p.getPayments().add(pay);
        p.setPaid(p.getPaid().add(pay.getAmount()));
        cashService.record(CashMovementType.PAGO_PROVEEDOR, false, pay.getMethod(), pay.getAmount(),
                "Pago " + pay.getCode() + " · " + p.getCode() + " · " + p.getSupplier().getName(), pay.getReference(), pay.getCode());
        accounting.postSupplierPayment(pay.getCode(), p.getCode(), pay.getPaymentDate(), pay.getMethod(), pay.getAmount());
    }

    /** Arma el calendario de cuotas; sin cuotas indicadas queda una sola al vencimiento. */
    private void buildInstallments(Purchase p, List<InstallmentRequest> requested) {
        List<InstallmentRequest> list = requested == null || requested.isEmpty()
                ? List.of(new InstallmentRequest(p.getDueDate(), p.getTotal()))
                : requested;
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
            throw new BusinessException("Las cuotas suman S/ " + sum.setScale(2, RoundingMode.HALF_UP)
                    + " pero la compra es de S/ " + p.getTotal());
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
            for (InstallmentResponse i : list) {
                if (i.balance().signum() > 0) {
                    Supplier s = p.getSupplier();
                    rows.add(new ScheduledInstallment(p.getId(), p.getCode(), s.getId(), s.getName(), s.getPhone(),
                            docLabel(p), i.number(), list.size(), i.dueDate(), i.amount(), i.balance(), i.status(), i.daysOverdue()));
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
            for (Purchase p : list) {
                total = total.add(p.balance());
                // Cada cuota cuenta según su propio vencimiento
                for (InstallmentResponse i : installments(p, today)) {
                    BigDecimal bal = i.balance();
                    long late = i.daysOverdue() == null ? 0 : i.daysOverdue();
                    if (bal.signum() <= 0) {
                        continue;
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
                    d30, d60, over, list.stream().map(p -> toDto(p, false)).toList()));
        }
        rows.sort(Comparator.comparing(PayableSupplier::total).reversed());
        return new Payables(totalDue, totalOverdue, next7, rows);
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
                    var lot = stock.lotOfPurchase(p.getId(), i.getBale().getId());
                    return new PurchaseItemResponse(i.getBale().getId(), i.getBale().getCode(), i.getBale().getName(),
                            i.getQuantity(), i.getUnitCost(), i.getSubtotal(),
                            lot.map(l -> l.getCode()).orElse(null), lot.map(l -> l.getExpiresAt()).orElse(null));
                }).toList() : List.of(),
                detail ? p.getPayments().stream().map(PurchasingService::toDto).toList() : List.of(),
                installments(p, LocalDate.now()), p.getBranchId(), branchContext.name(p.getBranchId()));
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
                Boolean.TRUE.equals(pay.getActive()), pay.getCreatedAt());
    }
}
