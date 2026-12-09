package pe.shoesproject.accounting.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.accounting.application.dto.AccountingDtos.*;
import pe.shoesproject.accounting.domain.entities.*;
import pe.shoesproject.accounting.domain.repositories.AccountRepository;
import pe.shoesproject.accounting.domain.repositories.JournalEntryRepository;
import pe.shoesproject.purchasing.domain.entities.Purchase;
import pe.shoesproject.purchasing.domain.entities.PurchaseStatus;
import pe.shoesproject.sales.domain.entities.Order;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.*;

/** Plan contable, asientos manuales, libros (diario, mayor) y estados financieros. */
@ApplicationScoped
public class AccountingReportService {

    @Inject
    AccountRepository accounts;

    @Inject
    JournalEntryRepository entries;

    @Inject
    AccountingService accounting;

    @Inject
    EntityManager em;

    // ================================================================ plan contable

    @Transactional
    public List<AccountResponse> accounts() {
        Set<Long> withMovements = new HashSet<>(em.createQuery("select distinct l.account.id from JournalLine l", Long.class).getResultList());
        return accounts.list("order by code").stream()
                .map(a -> toDto(a, withMovements.contains(a.getId()))).toList();
    }

    @Transactional
    public AccountResponse saveAccount(Long id, AccountRequest dto) {
        String code = dto.code().trim();
        if (accounts.count("code = ?1 and id <> ?2", code, id == null ? -1L : id) > 0) {
            throw new BusinessException("Ya existe la cuenta " + code);
        }
        Account a = id == null ? new Account() : accounts.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Cuenta no encontrada: " + id));
        boolean used = id != null && hasMovements(a);
        if (used && !a.getCode().equals(code)) {
            throw new BusinessException("La cuenta tiene movimientos; no se puede cambiar su código");
        }
        // Padre = la cuenta existente con el prefijo más largo
        String parent = null;
        for (int len = code.length() - 1; len >= 2 && parent == null; len--) {
            String p = code.substring(0, len);
            if (accounts.findByCode(p).isPresent()) parent = p;
        }
        if (code.length() > 2 && parent == null) {
            throw new BusinessException("Crea primero la cuenta padre (" + code.substring(0, 2) + ")");
        }
        a.setCode(code);
        a.setName(dto.name().trim());
        a.setType(dto.type());
        a.setNature(dto.nature());
        a.setLevel(code.length() <= 2 ? 2 : code.length());
        a.setParentCode(parent);
        a.setAcceptsEntries(dto.acceptsEntries());
        a.setActive(dto.active() == null || dto.active());
        if (id == null) accounts.persist(a);
        return toDto(a, used);
    }

    @Transactional
    public void deleteAccount(Long id) {
        Account a = accounts.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Cuenta no encontrada: " + id));
        if (hasMovements(a)) throw new BusinessException("La cuenta tiene movimientos; desactívala en lugar de eliminarla");
        if (accounts.count("parentCode", a.getCode()) > 0) throw new BusinessException("La cuenta tiene subcuentas");
        accounts.delete(a);
    }

    private boolean hasMovements(Account a) {
        return em.createQuery("select count(l) from JournalLine l where l.account.id = ?1", Long.class)
                .setParameter(1, a.getId()).getSingleResult() > 0;
    }

    // ================================================================ asientos

    @Transactional
    public List<EntryResponse> journal(LocalDate from, LocalDate to, EntryOrigin origin) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfMonth(1);
        LocalDate t = to != null ? to : LocalDate.now();
        return entries.between(f, t).stream()
                .filter(e -> origin == null || e.getOrigin() == origin)
                .map(AccountingReportService::toDto).toList();
    }

    @Transactional
    public EntryResponse entry(Long id) {
        return toDto(entries.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Asiento no encontrado: " + id)));
    }

    @Transactional
    public EntryResponse manual(ManualEntryRequest dto) {
        List<AccountingService.Line> lines = dto.lines().stream()
                .map(l -> new AccountingService.Line(l.accountCode().trim(), l.debit(), l.credit(), l.description()))
                .toList();
        JournalEntry e = accounting.post(dto.date(), EntryOrigin.MANUAL, null, dto.description(), lines);
        if (e == null) throw new BusinessException("El asiento no tiene importes");
        em.flush();
        e.setSourceRef(e.number());
        return toDto(e);
    }

    /** Extorna un asiento manual. Los automáticos se extornan anulando su documento (pedido, compra, cobro…). */
    @Transactional
    public EntryResponse reverse(Long id, String reason) {
        JournalEntry e = entries.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Asiento no encontrado: " + id));
        if (e.getOrigin() != EntryOrigin.MANUAL) {
            throw new BusinessException("Este asiento es automático (" + e.getOrigin() + "); anula el documento "
                    + e.getSourceRef() + " para extornarlo");
        }
        return toDto(accounting.reverse(e, LocalDate.now(), reason));
    }

    // ================================================================ libro mayor

    @Transactional
    public Ledger ledger(String code, LocalDate from, LocalDate to) {
        Account acc = accounts.findByCode(code).orElseThrow(() -> new NotFoundException("Cuenta no encontrada: " + code));
        LocalDate f = from != null ? from : LocalDate.now().withDayOfYear(1);
        LocalDate t = to != null ? to : LocalDate.now();
        boolean debitNature = acc.getNature() == AccountNature.DEUDORA;
        String prefix = code + "%";

        Object[] open = (Object[]) em.createQuery("""
                        select coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0) from JournalLine l
                        where l.account.code like ?1 and l.entry.entryDate < ?2""")
                .setParameter(1, prefix).setParameter(2, f).getSingleResult();
        BigDecimal balance = signed((BigDecimal) open[0], (BigDecimal) open[1], debitNature);
        BigDecimal opening = balance;

        List<JournalLine> lines = em.createQuery("""
                        select l from JournalLine l join fetch l.entry e join fetch l.account a
                        where a.code like ?1 and e.entryDate >= ?2 and e.entryDate <= ?3 order by e.entryDate, e.id, l.lineNo""",
                        JournalLine.class)
                .setParameter(1, prefix).setParameter(2, f).setParameter(3, t).getResultList();
        List<LedgerLine> out = new ArrayList<>();
        BigDecimal td = BigDecimal.ZERO, tc = BigDecimal.ZERO;
        for (JournalLine l : lines) {
            balance = balance.add(signed(l.getDebit(), l.getCredit(), debitNature));
            td = td.add(l.getDebit());
            tc = tc.add(l.getCredit());
            JournalEntry e = l.getEntry();
            out.add(new LedgerLine(e.getEntryDate(), e.number(), e.getId(),
                    l.getDescription() != null ? e.getDescription() + " · " + l.getDescription() : e.getDescription(),
                    l.getAccount().getCode(), l.getDebit(), l.getCredit(), balance));
        }
        return new Ledger(acc.getCode(), acc.getName(), acc.getNature(), f, t, opening, out, td, tc, balance);
    }

    // ================================================================ balance de comprobación

    @Transactional
    public TrialBalance trialBalance(LocalDate from, LocalDate to, int level) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfYear(1);
        LocalDate t = to != null ? to : LocalDate.now();
        int lvl = Math.max(2, Math.min(level, 5));
        Map<String, BigDecimal[]> sums = new TreeMap<>();
        for (Object[] r : sumsByAccount(f, t)) {
            String code = (String) r[0];
            String key = code.length() > lvl ? code.substring(0, lvl) : code;
            BigDecimal[] acc = sums.computeIfAbsent(key, k -> new BigDecimal[]{BigDecimal.ZERO, BigDecimal.ZERO});
            acc[0] = acc[0].add((BigDecimal) r[1]);
            acc[1] = acc[1].add((BigDecimal) r[2]);
        }
        Map<String, String> names = names();
        List<TrialRow> rows = new ArrayList<>();
        BigDecimal td = BigDecimal.ZERO, tc = BigDecimal.ZERO, tdb = BigDecimal.ZERO, tcb = BigDecimal.ZERO;
        for (Map.Entry<String, BigDecimal[]> e : sums.entrySet()) {
            BigDecimal d = e.getValue()[0], c = e.getValue()[1];
            BigDecimal net = d.subtract(c);
            BigDecimal db = net.signum() > 0 ? net : BigDecimal.ZERO;
            BigDecimal cb = net.signum() < 0 ? net.negate() : BigDecimal.ZERO;
            rows.add(new TrialRow(e.getKey(), names.getOrDefault(e.getKey(), ""), d, c, db, cb));
            td = td.add(d);
            tc = tc.add(c);
            tdb = tdb.add(db);
            tcb = tcb.add(cb);
        }
        return new TrialBalance(f, t, lvl, rows, td, tc, tdb, tcb, td.compareTo(tc) == 0 && tdb.compareTo(tcb) == 0);
    }

    // ================================================================ estados financieros

    @Transactional
    public IncomeStatement incomeStatement(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfYear(1);
        LocalDate t = to != null ? to : LocalDate.now();
        Map<String, BigDecimal> net2 = netByPrefix(sumsByAccount(f, t), 2); // debe − haber por cuenta de 2 dígitos
        Map<String, String> names = names();

        BigDecimal sales = net2.getOrDefault("70", BigDecimal.ZERO).negate();
        BigDecimal cost = net2.getOrDefault("69", BigDecimal.ZERO);
        BigDecimal gross = sales.subtract(cost);
        List<StatementRow> expenses = new ArrayList<>();
        List<StatementRow> other = new ArrayList<>();
        BigDecimal te = BigDecimal.ZERO, to2 = BigDecimal.ZERO;
        for (Map.Entry<String, BigDecimal> e : net2.entrySet()) {
            String k = e.getKey();
            if (k.startsWith("6") && !k.equals("60") && !k.equals("61") && !k.equals("69") && e.getValue().signum() != 0) {
                expenses.add(new StatementRow(k, names.getOrDefault(k, ""), e.getValue()));
                te = te.add(e.getValue());
            } else if (k.startsWith("7") && !k.equals("70") && !k.equals("79") && e.getValue().signum() != 0) {
                other.add(new StatementRow(k, names.getOrDefault(k, ""), e.getValue().negate()));
                to2 = to2.add(e.getValue().negate());
            }
        }
        // 60 y 61 se compensan con el destino (20/61); si no cuadran, el neto es costo
        BigDecimal purchasesNet = net2.getOrDefault("60", BigDecimal.ZERO).add(net2.getOrDefault("61", BigDecimal.ZERO));
        if (purchasesNet.signum() != 0) {
            expenses.add(new StatementRow("60/61", "Compras netas de variación de existencias", purchasesNet));
            te = te.add(purchasesNet);
        }
        BigDecimal margin = sales.signum() > 0 ? gross.multiply(BigDecimal.valueOf(100)).divide(sales, 2, RoundingMode.HALF_UP) : BigDecimal.ZERO;
        return new IncomeStatement(f, t, sales, cost, gross, expenses, te, other, to2, gross.subtract(te).add(to2), margin);
    }

    @Transactional
    public BalanceSheet balanceSheet(LocalDate to) {
        LocalDate t = to != null ? to : LocalDate.now();
        Map<String, BigDecimal> net2 = netByPrefix(sumsByAccount(LocalDate.of(1900, 1, 1), t), 2);
        Map<String, String> names = names();
        List<StatementRow> assets = new ArrayList<>(), liabilities = new ArrayList<>(), equity = new ArrayList<>();
        BigDecimal ta = BigDecimal.ZERO, tl = BigDecimal.ZERO, teq = BigDecimal.ZERO, result = BigDecimal.ZERO;
        for (Map.Entry<String, BigDecimal> e : net2.entrySet()) {
            String k = e.getKey();
            BigDecimal net = e.getValue();
            if (net.signum() == 0) continue;
            char cls = k.charAt(0);
            String name = names.getOrDefault(k, "");
            if (cls >= '1' && cls <= '3') {
                assets.add(new StatementRow(k, name, net));
                ta = ta.add(net);
            } else if (cls == '4') {
                if (net.signum() > 0) { // saldo deudor (p. ej. IGV a favor): activo
                    assets.add(new StatementRow(k, name + " (saldo a favor)", net));
                    ta = ta.add(net);
                } else {
                    liabilities.add(new StatementRow(k, name, net.negate()));
                    tl = tl.add(net.negate());
                }
            } else if (cls == '5') {
                equity.add(new StatementRow(k, name, net.negate()));
                teq = teq.add(net.negate());
            } else if ((cls == '6' || cls == '7') && !k.equals("79")) {
                result = result.subtract(net); // ingresos (haber) − gastos (debe)
            }
        }
        BigDecimal totalEquity = teq.add(result);
        BigDecimal right = tl.add(totalEquity);
        return new BalanceSheet(t, assets, ta, liabilities, tl, equity, result, totalEquity, right, ta.compareTo(right) == 0);
    }

    // ================================================================ registros de ventas y compras

    @Transactional
    public TaxBooks taxBooks(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().withDayOfMonth(1);
        LocalDate t = to != null ? to : LocalDate.now();
        List<Order> orders = em.createQuery("select o from SaleOrder o join fetch o.customer where o.issueDate >= ?1 and o.issueDate <= ?2 order by o.issueDate, o.series, o.docNumber, o.id", Order.class)
                .setParameter(1, f).setParameter(2, t).getResultList();
        List<SalesRegisterRow> sales = new ArrayList<>();
        BigDecimal sb = BigDecimal.ZERO, si = BigDecimal.ZERO, st = BigDecimal.ZERO;
        for (Order o : orders) {
            boolean voided = o.getStatus() == OrderStatus.CANCELADO;
            BigDecimal total = voided ? BigDecimal.ZERO : o.getTotal();
            BigDecimal base = voided ? BigDecimal.ZERO : o.getTaxable();
            sales.add(new SalesRegisterRow(o.getIssueDate(), o.documentCode(), o.getCustomer().getDocumentNumber(),
                    o.getCustomer().getFullName(), base, total.subtract(base), total, voided ? "ANULADO" : o.getStatus().name(),
                    o.getPaymentCondition().name(), o.getDocumentType() != null ? o.getDocumentType().label() : "Pedido"));
            sb = sb.add(base);
            si = si.add(total.subtract(base));
            st = st.add(total);
        }
        List<Purchase> purchases = em.createQuery("select p from Purchase p join fetch p.supplier where p.issueDate >= ?1 and p.issueDate <= ?2 order by p.issueDate, p.id", Purchase.class)
                .setParameter(1, f).setParameter(2, t).getResultList();
        List<PurchaseRegisterRow> prows = new ArrayList<>();
        BigDecimal pb = BigDecimal.ZERO, pi = BigDecimal.ZERO, pt = BigDecimal.ZERO;
        for (Purchase p : purchases) {
            boolean voided = p.getStatus() == PurchaseStatus.ANULADA;
            BigDecimal base = voided ? BigDecimal.ZERO : p.getSubtotal();
            BigDecimal igv = voided ? BigDecimal.ZERO : p.getIgv();
            BigDecimal total = voided ? BigDecimal.ZERO : p.getTotal();
            prows.add(new PurchaseRegisterRow(p.getIssueDate(), p.getCode(), p.getDocumentType().name(), p.getDocumentNumber(),
                    p.getSupplier().getDocumentNumber(), p.getSupplier().getName(), base, igv, total, voided ? "ANULADA" : p.getStatus().name()));
            pb = pb.add(base);
            pi = pi.add(igv);
            pt = pt.add(total);
        }
        return new TaxBooks(f, t, sales, sb, si, st, prows, pb, pi, pt, si.subtract(pi));
    }

    // ================================================================ helpers

    private List<Object[]> sumsByAccount(LocalDate from, LocalDate to) {
        return em.createQuery("""
                        select l.account.code, coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0) from JournalLine l
                        where l.entry.entryDate >= ?1 and l.entry.entryDate <= ?2 group by l.account.code""", Object[].class)
                .setParameter(1, from).setParameter(2, to).getResultList();
    }

    private static Map<String, BigDecimal> netByPrefix(List<Object[]> sums, int len) {
        Map<String, BigDecimal> out = new TreeMap<>();
        for (Object[] r : sums) {
            String code = (String) r[0];
            String key = code.length() > len ? code.substring(0, len) : code;
            out.merge(key, ((BigDecimal) r[1]).subtract((BigDecimal) r[2]), BigDecimal::add);
        }
        return out;
    }

    private Map<String, String> names() {
        Map<String, String> m = new HashMap<>();
        accounts.listAll().forEach(a -> m.put(a.getCode(), a.getName()));
        return m;
    }

    private static BigDecimal signed(BigDecimal debit, BigDecimal credit, boolean debitNature) {
        return debitNature ? debit.subtract(credit) : credit.subtract(debit);
    }

    static AccountResponse toDto(Account a, boolean used) {
        return new AccountResponse(a.getId(), a.getCode(), a.getName(), a.getType(), a.getNature(), a.getLevel(),
                a.getParentCode(), Boolean.TRUE.equals(a.getAcceptsEntries()), Boolean.TRUE.equals(a.getActive()), used);
    }

    static EntryResponse toDto(JournalEntry e) {
        return new EntryResponse(e.getId(), e.number(), e.getEntryDate(), e.getPeriod(), e.getDescription(), e.getOrigin(),
                e.getSourceRef(), e.getStatus(), e.getTotalDebit(), e.getTotalCredit(),
                e.getReversalOf() != null ? e.getReversalOf().number() : null, e.getCreatedBy(), e.getCreatedAt(),
                e.getLines().stream().map(l -> new EntryLineResponse(l.getLineNo(), l.getAccount().getCode(),
                        l.getAccount().getName(), l.getDebit(), l.getCredit(), l.getDescription())).toList());
    }
}
