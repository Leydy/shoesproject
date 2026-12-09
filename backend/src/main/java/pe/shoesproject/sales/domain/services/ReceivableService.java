package pe.shoesproject.sales.domain.services;

import io.quarkus.hibernate.orm.panache.Panache;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.accounting.domain.entities.EntryOrigin;
import pe.shoesproject.accounting.domain.services.AccountingService;
import pe.shoesproject.cash.domain.entities.CashMovementType;
import pe.shoesproject.cash.domain.services.CashService;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.application.dto.ReceivableDtos.*;
import pe.shoesproject.sales.application.mapper.OrderMapper;
import pe.shoesproject.sales.domain.entities.CustomerReceipt;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.repositories.OrderRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Cobranzas de pedidos (contado y crédito) y cuentas por cobrar. */
@ApplicationScoped
public class ReceivableService {

    @Inject
    OrderRepository orders;

    @Inject
    OrderMapper mapper;

    @Inject
    CashService cash;

    @Inject
    AccountingService accounting;

    @Inject
    pe.shoesproject.payments.domain.services.PaymentMethodService paymentMethods;

    @Transactional
    public OrderResponseDto collect(Long orderId, ReceiptRequest dto) {
        Order o = orders.findByIdOptional(orderId, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado: " + orderId));
        var method = paymentMethods.resolve(dto.paymentMethodId(), dto.method());
        String ref = blankToNull(dto.reference());
        if (Boolean.TRUE.equals(method.getRequiresReference())) {
            if (ref == null && dto.paymentMethodId() != null) {
                throw new BusinessException(method.getName() + ": ingresa el n.° de operación");
            }
            if (ref != null) paymentMethods.requireUnusedReference(method, ref);
        }
        collect(o, dto.amount(), method, ref, dto.notes(), dto.receiptDate());
        return mapper.toDto(o);
    }

    /** Registra el cobro: caja, asiento 10/12 y saldo del pedido. Al contado, si queda saldado pasa a PAGADO. */
    public CustomerReceipt collect(Order o, BigDecimal amount, PaymentMethod method, String reference, String notes, LocalDate date) {
        return collect(o, amount, paymentMethods.resolve(null, method), reference, notes, date);
    }

    /** Cobro con la forma de pago configurada (Yape, Transferencia BCP…). */
    public CustomerReceipt collect(Order o, BigDecimal amount, pe.shoesproject.payments.domain.entities.PaymentMethodConfig config,
                                   String reference, String notes, LocalDate date) {
        PaymentMethod method = config.getKind();
        if (o.getStatus() == OrderStatus.CANCELADO) {
            throw new BusinessException("El pedido " + o.getCode() + " está cancelado");
        }
        BigDecimal amt = amount.setScale(2, RoundingMode.HALF_UP);
        if (amt.compareTo(o.balance()) > 0) {
            throw new BusinessException("El cobro (S/ " + amt + ") supera el saldo del pedido (S/ " + o.balance() + ")");
        }
        CustomerReceipt r = new CustomerReceipt();
        r.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        r.setOrder(o);
        r.setReceiptDate(date != null ? date : LocalDate.now());
        r.setAmount(amt);
        r.setMethod(method);
        r.setPaymentMethod(config);
        r.setReference(blankToNull(reference));
        r.setNotes(blankToNull(notes));
        Panache.getEntityManager().persist(r);
        Panache.getEntityManager().flush();
        r.setCode(String.format("COB-%06d", r.getId()));

        o.setPaid(o.getPaid().add(amt));
        cash.record(CashMovementType.COBRO, true, method, amt,
                "Cobro " + r.getCode() + " · " + o.getCode() + " · " + o.getCustomer().getFullName(), r.getReference(), r.getCode());
        accounting.postReceipt(r.getCode(), o.getCode(), r.getReceiptDate(), method, amt);
        if (!o.isCredit() && o.balance().signum() == 0 && o.getStatus() == OrderStatus.PENDIENTE) {
            o.setStatus(OrderStatus.PAGADO);
        }
        o.refreshDueDate();
        return r;
    }

    @Transactional
    public OrderResponseDto voidReceipt(Long receiptId) {
        CustomerReceipt r = Panache.getEntityManager().find(CustomerReceipt.class, receiptId);
        if (r == null || !Boolean.TRUE.equals(r.getActive())) {
            throw new NotFoundException("Cobro no encontrado o ya anulado");
        }
        Order o = orders.findById(r.getOrder().getId(), LockModeType.PESSIMISTIC_WRITE);
        r.setActive(false);
        o.setPaid(o.getPaid().subtract(r.getAmount()));
        cash.reverse(r.getCode(), "cobro anulado");
        accounting.reverseSource(EntryOrigin.COBRO, r.getCode(), LocalDate.now(), "Cobro anulado");
        if (!o.isCredit() && o.getStatus() == OrderStatus.PAGADO && o.balance().signum() > 0) {
            o.setStatus(OrderStatus.PENDIENTE); // aún no despachado: vuelve a esperar el pago
        }
        o.refreshDueDate();
        return mapper.toDto(o);
    }

    @Transactional
    public List<ReceiptResponse> receiptsOf(Long orderId) {
        return Panache.getEntityManager().createQuery(
                        "from CustomerReceipt r join fetch r.order o join fetch o.customer where o.id = ?1 order by r.id", CustomerReceipt.class)
                .setParameter(1, orderId).getResultList().stream().map(ReceivableService::toDto).toList();
    }

    @Transactional
    public List<ReceiptResponse> receipts(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().minusMonths(1);
        LocalDate t = to != null ? to : LocalDate.now();
        return Panache.getEntityManager().createQuery(
                        "from CustomerReceipt r join fetch r.order o join fetch o.customer where r.receiptDate >= ?1 and r.receiptDate <= ?2 order by r.receiptDate desc, r.id desc",
                        CustomerReceipt.class)
                .setParameter(1, f).setParameter(2, t).getResultList().stream().map(ReceivableService::toDto).toList();
    }

    // ================================================================ cuotas

    /** Cuota (o venta sin calendario) en el orden en que se cobra. */
    private static final class Slot {
        final Order order;
        final int number;
        final int of;
        final boolean advance;
        final LocalDate due;
        final BigDecimal amount;
        BigDecimal paid = BigDecimal.ZERO;
        LocalDate paidOn;
        final List<CustomerLedgerPart> parts = new ArrayList<>();

        Slot(Order order, int number, int of, boolean advance, LocalDate due, BigDecimal amount) {
            this.order = order;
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
            return advance ? "Pago inicial" : of > 1 ? "Cuota " + number : "Saldo";
        }
    }

    /** Cuotas de una venta; sin calendario (al contado o antigua) es una sola deuda al vencimiento. */
    private static List<Slot> slots(Order o) {
        var list = o.getInstallments();
        if (list.isEmpty()) {
            return new ArrayList<>(List.of(new Slot(o, 1, 1, false, dueDate(o), o.getTotal())));
        }
        boolean advance = o.isCredit() && list.size() > 1 && list.get(0).getDueDate().equals(o.getIssueDate());
        int of = list.size() - (advance ? 1 : 0);
        List<Slot> out = new ArrayList<>();
        for (int k = 0; k < list.size(); k++) {
            var i = list.get(k);
            out.add(new Slot(o, i.getNumber() - (advance ? 1 : 0), of, advance && k == 0, i.getDueDate(), i.getAmount()));
        }
        return out;
    }

    /** Cuotas con lo cobrado aplicado en cascada. */
    private static List<Slot> applied(Order o) {
        List<Slot> list = slots(o);
        BigDecimal left = o.getPaid();
        for (Slot x : list) {
            x.paid = left.min(x.amount).max(BigDecimal.ZERO);
            left = left.subtract(x.paid);
        }
        return list;
    }

    private static String status(Slot x, long late) {
        return x.left().signum() <= 0 ? "PAGADA" : late > 0 ? "VENCIDA" : x.paid.signum() > 0 ? "PARCIAL" : "PENDIENTE";
    }

    private List<Order> openOrders(Long customerId) {
        return customerId == null
                ? orders.list("from SaleOrder o join fetch o.customer where o.status <> ?1 and o.total > o.paid order by o.id", OrderStatus.CANCELADO)
                : orders.list("from SaleOrder o join fetch o.customer where o.status <> ?1 and o.total > o.paid and o.customer.id = ?2 order by o.id",
                        OrderStatus.CANCELADO, customerId);
    }

    /** Cuentas por cobrar por cliente; cada cuota cuenta según su propio vencimiento. */
    @Transactional
    public Receivables receivables() {
        LocalDate today = LocalDate.now();
        Map<Long, List<Order>> byCustomer = new LinkedHashMap<>();
        openOrders(null).forEach(o -> byCustomer.computeIfAbsent(o.getCustomer().getId(), k -> new ArrayList<>()).add(o));

        BigDecimal totalDue = BigDecimal.ZERO, totalOverdue = BigDecimal.ZERO, next7 = BigDecimal.ZERO;
        List<ReceivableCustomer> rows = new ArrayList<>();
        for (List<Order> list : byCustomer.values()) {
            Customer c = list.get(0).getCustomer();
            BigDecimal total = BigDecimal.ZERO, current = BigDecimal.ZERO, d30 = BigDecimal.ZERO, d60 = BigDecimal.ZERO, over = BigDecimal.ZERO;
            int pending = 0;
            LocalDate nextDue = null;
            long maxLate = 0;
            List<ReceivableOrder> items = new ArrayList<>();
            for (Order o : list) {
                total = total.add(o.balance());
                long orderLate = 0;
                for (Slot x : applied(o)) {
                    BigDecimal bal = x.left();
                    if (bal.signum() <= 0) continue;
                    long late = Math.max(0, ChronoUnit.DAYS.between(x.due, today));
                    orderLate = Math.max(orderLate, late);
                    pending++;
                    maxLate = Math.max(maxLate, late);
                    if (late == 0) {
                        current = current.add(bal);
                        if (nextDue == null || x.due.isBefore(nextDue)) nextDue = x.due;
                        if (!x.due.isAfter(today.plusDays(7))) next7 = next7.add(bal);
                    } else if (late <= 30) d30 = d30.add(bal);
                    else if (late <= 60) d60 = d60.add(bal);
                    else over = over.add(bal);
                }
                items.add(new ReceivableOrder(o.getId(), o.getCode(), o.documentCode(), o.getIssueDate(), o.getPaymentCondition(),
                        dueDate(o), o.getStatus(), o.getTotal(), o.getPaid(), o.balance(), orderLate, List.of()));
            }
            BigDecimal overdue = d30.add(d60).add(over);
            totalDue = totalDue.add(total);
            totalOverdue = totalOverdue.add(overdue);
            rows.add(new ReceivableCustomer(c.getId(), c.getFullName(), c.getDocumentNumber(), c.getPhone(), total, current,
                    d30, d60, over, items, pending, nextDue, maxLate, overdue));
        }
        rows.sort(Comparator.comparing(ReceivableCustomer::total).reversed());
        return new Receivables(totalDue, totalOverdue, next7, rows);
    }

    /** Todas las cuotas por cobrar, de la más próxima a la más lejana (las vencidas primero). */
    @Transactional
    public List<ScheduledReceivable> schedule() {
        LocalDate today = LocalDate.now();
        List<ScheduledReceivable> rows = new ArrayList<>();
        for (Order o : openOrders(null)) {
            Customer c = o.getCustomer();
            for (Slot x : applied(o)) {
                if (x.left().signum() <= 0) continue;
                long late = Math.max(0, ChronoUnit.DAYS.between(x.due, today));
                rows.add(new ScheduledReceivable(o.getId(), o.getCode(), o.documentCode(), c.getId(), c.getFullName(), c.getPhone(),
                        x.advance ? 0 : x.number, x.of, x.due, x.amount, x.left(), status(x, late), late));
            }
        }
        rows.sort(Comparator.comparing(ScheduledReceivable::dueDate).thenComparing(ScheduledReceivable::orderId));
        return rows;
    }

    /**
     * Cobra a un cliente con una o varias formas de pago (Yape, Plin, efectivo…) y lo aplica a sus cuotas de la
     * que vence antes a la última. Si una forma de pago cubre cuotas de varias ventas, se registra un cobro por venta
     * con el mismo n.° de operación.
     */
    @Transactional
    public CustomerCollectResult collectCustomer(Long customerId, CustomerCollectRequest dto) {
        Customer customer = Panache.getEntityManager().find(Customer.class, customerId);
        List<Order> open = openOrders(customerId);
        if (customer == null || open.isEmpty()) {
            throw new BusinessException("El cliente no tiene deudas pendientes");
        }
        List<Slot> pending = new ArrayList<>();
        for (Order o : open) {
            orders.getEntityManager().lock(o, LockModeType.PESSIMISTIC_WRITE);
            applied(o).stream().filter(x -> x.left().signum() > 0).forEach(pending::add);
        }
        pending.sort(Comparator.comparing((Slot x) -> x.due).thenComparing(x -> x.order.getId()).thenComparing(x -> x.number));
        BigDecimal debt = pending.stream().map(Slot::left).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal total = dto.payments().stream().map(CollectLine::amount).reduce(BigDecimal.ZERO, BigDecimal::add);
        if (total.compareTo(debt) > 0) {
            throw new BusinessException("El cobro (S/ " + total.setScale(2, RoundingMode.HALF_UP) + ") supera la deuda de "
                    + customer.getFullName() + " (S/ " + debt.setScale(2, RoundingMode.HALF_UP) + ")");
        }
        Set<String> seen = new HashSet<>();
        List<pe.shoesproject.payments.domain.entities.PaymentMethodConfig> methods = new ArrayList<>();
        for (CollectLine line : dto.payments()) {
            var m = paymentMethods.resolve(line.paymentMethodId(), null);
            String ref = blankToNull(line.reference());
            if (Boolean.TRUE.equals(m.getRequiresReference())) {
                if (ref == null) throw new BusinessException(m.getName() + ": ingresa el n.° de operación");
                if (!seen.add(m.getId() + "|" + ref.toUpperCase())) {
                    throw new BusinessException("El n.° de operación " + ref + " está repetido en los pagos");
                }
                paymentMethods.requireUnusedReference(m, ref);
            }
            methods.add(m);
        }
        List<ReceiptResponse> created = new ArrayList<>();
        int idx = 0;
        for (int k = 0; k < dto.payments().size(); k++) {
            CollectLine line = dto.payments().get(k);
            BigDecimal left = line.amount();
            Map<Order, BigDecimal> portions = new LinkedHashMap<>();
            while (left.signum() > 0 && idx < pending.size()) {
                Slot x = pending.get(idx);
                BigDecimal take = left.min(x.left());
                x.paid = x.paid.add(take);
                left = left.subtract(take);
                portions.merge(x.order, take, BigDecimal::add);
                if (x.left().signum() <= 0) idx++;
            }
            for (var e : portions.entrySet()) {
                Order o = e.getKey();
                if (dto.receiptDate().isBefore(o.getIssueDate())) {
                    throw new BusinessException("La fecha del cobro no puede ser anterior a la venta " + o.documentCode());
                }
                created.add(toDto(collect(o, e.getValue(), methods.get(k), line.reference(), dto.notes(), dto.receiptDate())));
            }
        }
        BigDecimal balance = debt.subtract(total).setScale(2, RoundingMode.HALF_UP);
        return new CustomerCollectResult(customer.getId(), customer.getFullName(), total.setScale(2, RoundingMode.HALF_UP), balance, created);
    }

    /**
     * Estado de cuenta en dos columnas: las deudas (cuotas de cada venta, al debe de la cuenta 12) y los cobros
     * (al haber). Saldo final = saldo inicial + deudas − cobros, y se compara con el saldo por cobrar del sistema.
     */
    @Transactional
    public CustomerLedger ledger(Long customerId, LocalDate from, LocalDate to) {
        LocalDate today = LocalDate.now();
        String q = "select o from SaleOrder o join fetch o.customer where o.status <> ?1"
                + (customerId != null ? " and o.customer.id = ?2" : "") + " order by o.issueDate, o.id";
        List<Order> list = customerId != null
                ? orders.list(q, OrderStatus.CANCELADO, customerId)
                : orders.list(q, OrderStatus.CANCELADO);
        Map<Long, List<CustomerReceipt>> receiptsByOrder = new HashMap<>();
        if (!list.isEmpty()) {
            Panache.getEntityManager().createQuery("from CustomerReceipt r left join fetch r.paymentMethod where r.order.id in ?1", CustomerReceipt.class)
                    .setParameter(1, list.stream().map(Order::getId).toList()).getResultList()
                    .forEach(r -> receiptsByOrder.computeIfAbsent(r.getOrder().getId(), k -> new ArrayList<>()).add(r));
        }

        List<CustomerLedgerDebt> debts = new ArrayList<>();
        List<CustomerLedgerReceipt> recs = new ArrayList<>();
        BigDecimal opening = BigDecimal.ZERO, totalDebts = BigDecimal.ZERO, totalRecs = BigDecimal.ZERO;
        BigDecimal system = BigDecimal.ZERO, overdue = BigDecimal.ZERO;
        long maxLate = 0;
        for (Order o : list) {
            system = system.add(o.balance());
            List<Slot> sl = slots(o);
            List<CustomerReceipt> rs = receiptsByOrder.getOrDefault(o.getId(), List.of()).stream()
                    .sorted(Comparator.comparing(CustomerReceipt::getReceiptDate).thenComparing(CustomerReceipt::getId)).toList();
            Customer c = o.getCustomer();
            int idx = 0;
            for (CustomerReceipt r : rs) {
                long late = 0;
                List<String> appliedTo = new ArrayList<>();
                String method = r.getPaymentMethod() != null ? r.getPaymentMethod().getName() : r.getMethod().name();
                boolean active = Boolean.TRUE.equals(r.getActive());
                if (active) {
                    BigDecimal left = r.getAmount();
                    while (left.signum() > 0 && idx < sl.size()) {
                        Slot x = sl.get(idx);
                        BigDecimal take = left.min(x.left());
                        x.paid = x.paid.add(take);
                        left = left.subtract(take);
                        x.parts.add(new CustomerLedgerPart(r.getCode(), r.getReceiptDate(), method, r.getReference(), take.setScale(2, RoundingMode.HALF_UP)));
                        late = Math.max(late, ChronoUnit.DAYS.between(x.due, r.getReceiptDate()));
                        if (!appliedTo.contains(x.label())) appliedTo.add(x.label());
                        if (x.left().signum() <= 0) {
                            x.paidOn = r.getReceiptDate();
                            idx++;
                        }
                    }
                }
                boolean before = from != null && r.getReceiptDate().isBefore(from);
                boolean after = to != null && r.getReceiptDate().isAfter(to);
                if (active && before) opening = opening.subtract(r.getAmount());
                if (!before && !after) {
                    if (active) totalRecs = totalRecs.add(r.getAmount());
                    recs.add(new CustomerLedgerReceipt(r.getId(), r.getCode(), r.getReceiptDate(), o.getId(), o.getCode(), c.getId(),
                            c.getFullName(), method, r.getReference(), r.getAmount(), String.join(", ", appliedTo), Math.max(0, late), active));
                }
            }
            boolean before = from != null && o.getIssueDate().isBefore(from);
            boolean after = to != null && o.getIssueDate().isAfter(to);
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
                    debts.add(new CustomerLedgerDebt(o.getId(), o.getCode(), c.getId(), c.getFullName(), o.documentCode(), o.getIssueDate(),
                            x.due, x.number, x.of, x.advance, x.amount, x.paid, bal, x.paidOn, late, status(x, late), List.copyOf(x.parts)));
                }
            }
        }
        debts.sort(Comparator.comparing(CustomerLedgerDebt::dueDate).thenComparing(CustomerLedgerDebt::orderId).thenComparing(CustomerLedgerDebt::number));
        recs.sort(Comparator.comparing(CustomerLedgerReceipt::receiptDate).thenComparing(CustomerLedgerReceipt::id));
        BigDecimal closing = opening.add(totalDebts).subtract(totalRecs);
        boolean balanced = to != null && to.isBefore(today) || closing.subtract(system).abs().compareTo(new BigDecimal("0.01")) <= 0;
        return new CustomerLedger(from, to, opening.setScale(2, RoundingMode.HALF_UP), debts, recs,
                totalDebts.setScale(2, RoundingMode.HALF_UP), totalRecs.setScale(2, RoundingMode.HALF_UP),
                closing.setScale(2, RoundingMode.HALF_UP), system.setScale(2, RoundingMode.HALF_UP), balanced,
                overdue.setScale(2, RoundingMode.HALF_UP), maxLate);
    }

    private static LocalDate dueDate(Order o) {
        return o.getDueDate() != null ? o.getDueDate() : o.getIssueDate();
    }

    static ReceiptResponse toDto(CustomerReceipt r) {
        Order o = r.getOrder();
        return new ReceiptResponse(r.getId(), r.getCode(), o.getId(), o.getCode(), o.getCustomer().getFullName(),
                r.getReceiptDate(), r.getAmount(), r.getMethod(), r.getReference(), r.getNotes(),
                Boolean.TRUE.equals(r.getActive()), r.getCreatedAt());
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
