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

    @Transactional
    public OrderResponseDto collect(Long orderId, ReceiptRequest dto) {
        Order o = orders.findByIdOptional(orderId, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado: " + orderId));
        collect(o, dto.amount(), dto.method(), dto.reference(), dto.notes(), dto.receiptDate());
        return mapper.toDto(o);
    }

    /** Registra el cobro: caja, asiento 10/12 y saldo del pedido. Al contado, si queda saldado pasa a PAGADO. */
    public CustomerReceipt collect(Order o, BigDecimal amount, PaymentMethod method, String reference, String notes, LocalDate date) {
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

    /** Cuentas por cobrar con antigüedad de saldos (al contado vence el mismo día del pedido). */
    @Transactional
    public Receivables receivables() {
        LocalDate today = LocalDate.now();
        List<Order> open = orders.list("from SaleOrder o join fetch o.customer where o.status <> ?1 and o.total > o.paid order by o.id",
                OrderStatus.CANCELADO);
        Map<Long, List<Order>> byCustomer = new LinkedHashMap<>();
        open.forEach(o -> byCustomer.computeIfAbsent(o.getCustomer().getId(), k -> new ArrayList<>()).add(o));

        BigDecimal totalDue = BigDecimal.ZERO, totalOverdue = BigDecimal.ZERO, next7 = BigDecimal.ZERO;
        List<ReceivableCustomer> rows = new ArrayList<>();
        for (List<Order> list : byCustomer.values()) {
            Customer c = list.get(0).getCustomer();
            BigDecimal total = BigDecimal.ZERO, current = BigDecimal.ZERO, d30 = BigDecimal.ZERO, d60 = BigDecimal.ZERO, over = BigDecimal.ZERO;
            List<ReceivableOrder> items = new ArrayList<>();
            for (Order o : list) {
                BigDecimal bal = o.balance();
                LocalDate due = dueDate(o);
                long late = Math.max(0, ChronoUnit.DAYS.between(due, today));
                total = total.add(bal);
                if (late == 0) {
                    current = current.add(bal);
                    if (!due.isAfter(today.plusDays(7))) next7 = next7.add(bal);
                } else if (late <= 30) d30 = d30.add(bal);
                else if (late <= 60) d60 = d60.add(bal);
                else over = over.add(bal);
                items.add(new ReceivableOrder(o.getId(), o.getCode(), o.getCreatedAt().toLocalDate(), o.getPaymentCondition(),
                        due, o.getStatus(), o.getTotal(), o.getPaid(), bal, late, List.of()));
            }
            totalDue = totalDue.add(total);
            totalOverdue = totalOverdue.add(d30).add(d60).add(over);
            rows.add(new ReceivableCustomer(c.getId(), c.getFullName(), c.getDocumentNumber(), c.getPhone(), total, current,
                    d30, d60, over, items));
        }
        rows.sort(Comparator.comparing(ReceivableCustomer::total).reversed());
        return new Receivables(totalDue, totalOverdue, next7, rows);
    }

    private static LocalDate dueDate(Order o) {
        return o.getDueDate() != null ? o.getDueDate() : o.getCreatedAt().toLocalDate();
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
