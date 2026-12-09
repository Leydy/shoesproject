package pe.shoesproject.accounting.domain.services;

import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import pe.shoesproject.accounting.domain.entities.*;
import pe.shoesproject.accounting.domain.repositories.AccountRepository;
import pe.shoesproject.accounting.domain.repositories.JournalEntryRepository;
import pe.shoesproject.inventory.domain.entities.MovementType;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.shared.exceptions.BusinessException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

import static pe.shoesproject.accounting.domain.services.AccountCodes.*;

/**
 * Motor de asientos por partida doble y asientos automáticos de cada operación.
 * Se llama dentro de la transacción de la operación: si el asiento falla, la operación tampoco se registra.
 */
@ApplicationScoped
public class AccountingService {

    private static final DateTimeFormatter PERIOD = DateTimeFormatter.ofPattern("yyyyMM");

    @Inject
    AccountRepository accounts;

    @Inject
    JournalEntryRepository entries;

    @Inject
    SecurityIdentity identity;

    /** Línea a registrar: cuenta + debe/haber. */
    public record Line(String accountCode, BigDecimal debit, BigDecimal credit, String description) {
        public static Line debit(String code, BigDecimal amount) {
            return new Line(code, amount, BigDecimal.ZERO, null);
        }

        public static Line credit(String code, BigDecimal amount) {
            return new Line(code, BigDecimal.ZERO, amount, null);
        }
    }

    // ================================================================ núcleo

    /** Registra un asiento validando partida doble. Ignora líneas en cero; si todo es cero no registra nada. */
    public JournalEntry post(LocalDate date, EntryOrigin origin, String sourceRef, String description, List<Line> lines) {
        List<Line> effective = lines.stream()
                .filter(l -> nz(l.debit()).signum() != 0 || nz(l.credit()).signum() != 0)
                .toList();
        if (effective.isEmpty()) {
            return null;
        }
        JournalEntry e = new JournalEntry();
        e.setEntryDate(date);
        e.setPeriod(date.format(PERIOD));
        e.setDescription(truncate(description, 255));
        e.setOrigin(origin);
        e.setSourceRef(sourceRef);
        e.setCreatedBy(identity.isAnonymous() ? "tienda-web" : identity.getPrincipal().getName());

        BigDecimal debit = BigDecimal.ZERO;
        BigDecimal credit = BigDecimal.ZERO;
        for (Line l : effective) {
            Account account = accounts.findByCode(l.accountCode())
                    .orElseThrow(() -> new BusinessException("La cuenta " + l.accountCode() + " no existe en el plan contable"));
            if (!Boolean.TRUE.equals(account.getAcceptsEntries()) || !Boolean.TRUE.equals(account.getActive())) {
                throw new BusinessException("La cuenta " + account.getCode() + " no admite movimientos");
            }
            BigDecimal d = money(nz(l.debit()));
            BigDecimal c = money(nz(l.credit()));
            if (d.signum() < 0 || c.signum() < 0 || (d.signum() > 0 && c.signum() > 0)) {
                throw new BusinessException("Cada línea va al debe o al haber, con importes positivos");
            }
            JournalLine line = new JournalLine();
            line.setAccount(account);
            line.setDebit(d);
            line.setCredit(c);
            line.setDescription(truncate(l.description(), 255));
            e.addLine(line);
            debit = debit.add(d);
            credit = credit.add(c);
        }
        if (debit.compareTo(credit) != 0) {
            throw new BusinessException("Asiento descuadrado: debe " + debit + " ≠ haber " + credit);
        }
        e.setTotalDebit(debit);
        e.setTotalCredit(credit);
        entries.persist(e);
        return e;
    }

    /** Extorna (asiento inverso) todos los asientos vigentes de un documento. */
    public void reverseSource(EntryOrigin origin, String sourceRef, LocalDate date, String reason) {
        for (JournalEntry e : entries.findActiveBySource(origin, sourceRef)) {
            reverse(e, date, reason);
        }
    }

    public JournalEntry reverse(JournalEntry e, LocalDate date, String reason) {
        if (e.getStatus() == EntryStatus.EXTORNADO) {
            throw new BusinessException("El asiento " + e.number() + " ya fue extornado");
        }
        if (e.getReversalOf() != null) {
            throw new BusinessException("No se puede extornar un asiento de extorno");
        }
        List<Line> inverse = e.getLines().stream()
                .map(l -> new Line(l.getAccount().getCode(), l.getCredit(), l.getDebit(), l.getDescription()))
                .toList();
        JournalEntry r = post(date, EntryOrigin.EXTORNO, e.getSourceRef(),
                "Extorno de " + e.number() + (reason != null ? " · " + reason : ""), inverse);
        r.setReversalOf(e);
        e.setStatus(EntryStatus.EXTORNADO);
        return r;
    }

    // ================================================================ asientos automáticos

    /** Venta (precio con IGV): 12 al debe / 40111 y 70 al haber. */
    public void postSale(String orderCode, LocalDate date, String customer, BigDecimal total) {
        postSale(orderCode, date, customer, total, total.subtract(baseFromGross(total)));
    }

    /** Venta con el IGV ya calculado por línea (exonerado / inafecto no llevan IGV). */
    public void postSale(String orderCode, LocalDate date, String customer, BigDecimal total, BigDecimal igv) {
        BigDecimal base = total.subtract(igv);
        post(date, EntryOrigin.VENTA, orderCode, "Venta " + orderCode + " a " + customer, List.of(
                Line.debit(RECEIVABLE, total),
                Line.credit(IGV, igv),
                Line.credit(SALES, base)));
    }

    /** Movimientos del kardex que afectan resultados o patrimonio (las compras se contabilizan aparte). */
    public void postInventory(MovementType type, String ref, String description, BigDecimal amount, LocalDate date) {
        if (amount == null || amount.signum() == 0) {
            return;
        }
        switch (type) {
            case VENTA -> post(date, EntryOrigin.COSTO_VENTA, ref, "Costo de venta " + ref, List.of(
                    Line.debit(COST_OF_SALES, amount), Line.credit(MERCHANDISE, amount)));
            case DEVOLUCION_VENTA -> post(date, EntryOrigin.COSTO_VENTA, ref, "Reingreso al almacén por cancelación " + ref, List.of(
                    Line.debit(MERCHANDISE, amount), Line.credit(COST_OF_SALES, amount)));
            case AJUSTE_SALIDA -> post(date, EntryOrigin.INVENTARIO, ref, "Merma / faltante: " + description, List.of(
                    Line.debit(INVENTORY_SHRINKAGE, amount), Line.credit(MERCHANDISE, amount)));
            case AJUSTE_ENTRADA -> post(date, EntryOrigin.INVENTARIO, ref, "Sobrante de inventario: " + description, List.of(
                    Line.debit(MERCHANDISE, amount), Line.credit(INVENTORY_SURPLUS, amount)));
            case SALDO_INICIAL -> post(date, EntryOrigin.APERTURA, ref, "Asiento de apertura: " + description, List.of(
                    Line.debit(MERCHANDISE, amount), Line.credit(CAPITAL, amount)));
            default -> {
                // COMPRA y ANULACION_COMPRA se contabilizan con la compra (60/40/42 + destino 20/61)
            }
        }
    }

    /** Cobro a cliente: 10 al debe / 12 al haber. */
    public void postReceipt(String receiptCode, String orderCode, LocalDate date, PaymentMethod method, BigDecimal amount) {
        post(date, EntryOrigin.COBRO, receiptCode, "Cobro " + receiptCode + " del pedido " + orderCode, List.of(
                Line.debit(forMethod(method), amount), Line.credit(RECEIVABLE, amount)));
    }

    /** Compra: 60 + 40111 al debe / 42 al haber, y destino 20 al debe / 61 al haber. */
    public void postPurchase(String code, LocalDate date, String supplier, String doc, BigDecimal subtotal, BigDecimal igv, BigDecimal total) {
        post(date, EntryOrigin.COMPRA, code, "Compra " + code + " a " + supplier + " · " + doc, List.of(
                Line.debit(PURCHASES, subtotal),
                Line.debit(IGV, igv),
                Line.credit(PAYABLE, total),
                new Line(MERCHANDISE, subtotal, BigDecimal.ZERO, "Destino: ingreso al almacén"),
                new Line(INVENTORY_CHANGE, BigDecimal.ZERO, subtotal, "Destino: ingreso al almacén")));
    }

    /** Pago a proveedor: 42 al debe / 10 al haber. */
    public void postSupplierPayment(String paymentCode, String purchaseCode, LocalDate date, PaymentMethod method, BigDecimal amount) {
        post(date, EntryOrigin.PAGO, paymentCode, "Pago " + paymentCode + " de la compra " + purchaseCode, List.of(
                Line.debit(PAYABLE, amount), Line.credit(forMethod(method), amount)));
    }

    /** Gasto pagado desde caja/banco: 6x al debe / 10 al haber, y destino 94/95 al debe / 79 al haber. */
    public void postExpense(String ref, LocalDate date, String expenseAccount, String destination, PaymentMethod method,
                            BigDecimal amount, String description) {
        Account acc = accounts.findByCode(expenseAccount)
                .orElseThrow(() -> new BusinessException("La cuenta " + expenseAccount + " no existe"));
        if (!expenseAccount.startsWith("6")) {
            throw new BusinessException("Un gasto debe ir a una cuenta de la clase 6 (gastos)");
        }
        List<Line> lines = new ArrayList<>(List.of(
                Line.debit(expenseAccount, amount),
                Line.credit(forMethod(method), amount)));
        // Destino solo para gastos por naturaleza 62–68
        if (acc.getCode().compareTo("62") >= 0 && acc.getCode().compareTo("69") < 0) {
            lines.add(new Line(destination, amount, BigDecimal.ZERO, "Destino del gasto"));
            lines.add(new Line(CHARGES_ALLOCATED, BigDecimal.ZERO, amount, "Destino del gasto"));
        }
        post(date, EntryOrigin.CAJA, ref, description, lines);
    }

    /** Ingreso de caja que no es venta: 10 al debe / 7x (u otra cuenta) al haber. */
    public void postOtherIncome(String ref, LocalDate date, String incomeAccount, PaymentMethod method, BigDecimal amount,
                                String description) {
        post(date, EntryOrigin.CAJA, ref, description, List.of(
                Line.debit(forMethod(method), amount), Line.credit(incomeAccount, amount)));
    }

    /** Diferencia del arqueo: faltante 6592 / 10, sobrante 10 / 7592. */
    public void postCashDifference(String sessionCode, LocalDate date, BigDecimal difference) {
        if (difference.signum() < 0) {
            BigDecimal a = difference.abs();
            post(date, EntryOrigin.CAJA, sessionCode, "Faltante de caja en el arqueo " + sessionCode, List.of(
                    Line.debit(CASH_SHORTAGE, a), Line.credit(CASH, a)));
        } else if (difference.signum() > 0) {
            post(date, EntryOrigin.CAJA, sessionCode, "Sobrante de caja en el arqueo " + sessionCode, List.of(
                    Line.debit(CASH, difference), Line.credit(CASH_SURPLUS, difference)));
        }
    }

    // ================================================================ helpers

    static BigDecimal nz(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    static BigDecimal money(BigDecimal v) {
        return v.setScale(2, RoundingMode.HALF_UP);
    }

    private static String truncate(String s, int max) {
        return s == null || s.length() <= max ? s : s.substring(0, max);
    }
}
