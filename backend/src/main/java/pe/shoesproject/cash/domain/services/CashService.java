package pe.shoesproject.cash.domain.services;

import io.quarkus.hibernate.orm.panache.Panache;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.accounting.domain.services.AccountCodes;
import pe.shoesproject.accounting.domain.services.AccountingService;
import pe.shoesproject.cash.application.dto.CashDtos.*;
import pe.shoesproject.cash.domain.entities.CashMovement;
import pe.shoesproject.cash.domain.entities.CashMovementType;
import pe.shoesproject.cash.domain.entities.CashSession;
import pe.shoesproject.cash.domain.entities.CashSessionStatus;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

/**
 * Caja: un solo turno abierto a la vez. Todo cobro o pago en EFECTIVO exige caja abierta; los demás medios
 * (transferencia, Yape…) se asocian al turno abierto si lo hay, para el cuadre por medio de pago.
 */
@ApplicationScoped
public class CashService {

    @Inject
    AccountingService accounting;

    @Inject
    SecurityIdentity identity;

    @Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    // ================================================================ turnos

    public Optional<CashSession> openSession() {
        return CashSessionQueries.open(branchContext.id());
    }

    @Transactional
    public SessionResponse current() {
        return openSession().map(this::toDto).orElse(null);
    }

    @Transactional
    public SessionResponse open(OpenRequest dto) {
        if (openSession().isPresent()) {
            throw new BusinessException("Ya hay una caja abierta en " + branchContext.current().getName() + "; ciérrala antes de abrir otra");
        }
        CashSession s = new CashSession();
        s.setCode("TMP-" + UUID.randomUUID().toString().substring(0, 8));
        s.setBranchId(branchContext.id());
        s.setOpenedAt(LocalDateTime.now());
        s.setOpenedBy(user());
        s.setOpeningAmount(dto.openingAmount());
        s.setNotes(dto.notes());
        Panache.getEntityManager().persist(s);
        Panache.getEntityManager().flush();
        s.setCode(String.format("CAJ-%06d", s.getId()));
        return toDto(s);
    }

    /** Arqueo y cierre: compara el efectivo esperado con lo contado y contabiliza la diferencia. */
    @Transactional
    public SessionResponse close(CloseRequest dto) {
        CashSession s = openSession().orElseThrow(() -> new BusinessException("No hay caja abierta"));
        Panache.getEntityManager().lock(s, LockModeType.PESSIMISTIC_WRITE);
        BigDecimal expected = expectedCash(s);
        BigDecimal diff = dto.countedCash().subtract(expected);
        s.setExpectedCash(expected);
        s.setCountedCash(dto.countedCash());
        s.setDifference(diff);
        s.setCountDetail(dto.countDetail());
        if (dto.notes() != null && !dto.notes().isBlank()) {
            s.setNotes((s.getNotes() != null ? s.getNotes() + " · " : "") + dto.notes());
        }
        s.setClosedAt(LocalDateTime.now());
        s.setClosedBy(user());
        s.setStatus(CashSessionStatus.CERRADA);
        accounting.postCashDifference(s.getCode(), LocalDate.now(), diff);
        return toDto(s);
    }

    @Transactional
    public SessionResponse session(Long id) {
        CashSession s = Panache.getEntityManager().find(CashSession.class, id);
        if (s == null) {
            throw new NotFoundException("Turno de caja no encontrado: " + id);
        }
        return toDto(s);
    }

    @Transactional
    public List<SessionResponse> history(LocalDate from, LocalDate to) {
        LocalDate f = from != null ? from : LocalDate.now().minusDays(30);
        LocalDate t = to != null ? to : LocalDate.now();
        return Panache.getEntityManager().createQuery(
                        "from CashSession s where s.openedAt >= ?1 and s.openedAt < ?2 and s.branchId = ?3 order by s.id desc", CashSession.class)
                .setParameter(1, f.atStartOfDay()).setParameter(2, t.plusDays(1).atStartOfDay()).setParameter(3, branchContext.id())
                .getResultList().stream().map(this::toSummary).toList();
    }

    // ================================================================ reporte por día

    /**
     * Reporte de cajas de un día: turnos abiertos ese día (de la sucursal indicada o de todas), con su arqueo,
     * totales por medio de pago y tipo, y el resumen de cada día de ese mes.
     */
    @Transactional
    public DayReport dayReport(LocalDate date, Long branchId) {
        LocalDate day = date != null ? date : LocalDate.now();
        List<SessionResponse> sessions = sessionsBetween(day, day, branchId).stream().map(this::toDto).toList();

        BigDecimal opening = BigDecimal.ZERO, in = BigDecimal.ZERO, out = BigDecimal.ZERO, expected = BigDecimal.ZERO,
                counted = BigDecimal.ZERO, diff = BigDecimal.ZERO, income = BigDecimal.ZERO, outcome = BigDecimal.ZERO;
        Map<PaymentMethod, BigDecimal> byMethod = new EnumMap<>(PaymentMethod.class);
        Map<CashMovementType, BigDecimal> byType = new EnumMap<>(CashMovementType.class);
        int closed = 0;
        for (SessionResponse s : sessions) {
            opening = opening.add(s.openingAmount());
            in = in.add(s.cashIn());
            out = out.add(s.cashOut());
            if (s.status() == CashSessionStatus.CERRADA) {
                closed++;
                expected = expected.add(nz(s.expectedCash()));
                counted = counted.add(nz(s.countedCash()));
                diff = diff.add(nz(s.difference()));
            } else {
                expected = expected.add(s.currentCash());
            }
            s.netByMethod().forEach((k, v) -> byMethod.merge(k, v, BigDecimal::add));
            s.totalsByType().forEach((k, v) -> byType.merge(k, v, BigDecimal::add));
            for (MovementResponse m : s.movements()) {
                if (!m.active() || m.type() == CashMovementType.ANULACION) continue; // anulado y su contrapartida no cuentan
                if ("I".equals(m.direction())) income = income.add(m.amount());
                else outcome = outcome.add(m.amount());
            }
        }
        return new DayReport(day, branchId, sessions.size(), closed, sessions.size() - closed, opening, in, out,
                expected, counted, diff, income, outcome, byMethod, byType, sessions, month(day, branchId));
    }

    private List<DaySummary> month(LocalDate day, Long branchId) {
        LocalDate first = day.withDayOfMonth(1);
        LocalDate last = day.withDayOfMonth(day.lengthOfMonth());
        Map<LocalDate, List<CashSession>> byDay = new TreeMap<>();
        sessionsBetween(first, last, branchId).forEach(s -> byDay.computeIfAbsent(s.getOpenedAt().toLocalDate(), k -> new ArrayList<>()).add(s));
        List<DaySummary> out = new ArrayList<>();
        for (LocalDate d = first; !d.isAfter(last); d = d.plusDays(1)) {
            List<CashSession> list = byDay.getOrDefault(d, List.of());
            BigDecimal income = BigDecimal.ZERO, outcome = BigDecimal.ZERO, diff = BigDecimal.ZERO;
            int open = 0;
            for (CashSession s : list) {
                for (CashMovement m : movements(s)) {
                    if (!Boolean.TRUE.equals(m.getActive()) || m.getType() == CashMovementType.ANULACION) continue;
                    if (m.isIncome()) income = income.add(m.getAmount());
                    else outcome = outcome.add(m.getAmount());
                }
                if (s.getStatus() == CashSessionStatus.ABIERTA) open++;
                diff = diff.add(nz(s.getDifference()));
            }
            out.add(new DaySummary(d, list.size(), open, income, outcome, diff));
        }
        return out;
    }

    private List<CashSession> sessionsBetween(LocalDate from, LocalDate to, Long branchId) {
        return Panache.getEntityManager().createQuery(
                        "from CashSession s where s.openedAt >= ?1 and s.openedAt < ?2 and (?3 is null or s.branchId = ?3)"
                                + " order by s.branchId, s.openedAt", CashSession.class)
                .setParameter(1, from.atStartOfDay()).setParameter(2, to.plusDays(1).atStartOfDay())
                .setParameter(3, branchId).getResultList();
    }

    private static BigDecimal nz(BigDecimal v) {
        return v == null ? BigDecimal.ZERO : v;
    }

    // ================================================================ movimientos

    /**
     * Registra el dinero de un cobro o pago. EFECTIVO exige caja abierta.
     *
     * @param income true = entra dinero
     */
    public CashMovement record(CashMovementType type, boolean income, PaymentMethod method, BigDecimal amount,
                               String description, String reference, String sourceRef) {
        Optional<CashSession> session = openSession();
        if (method == PaymentMethod.EFECTIVO && session.isEmpty()) {
            throw new BusinessException("Abre la caja para registrar " + (income ? "cobros" : "pagos") + " en efectivo");
        }
        if (method == PaymentMethod.EFECTIVO && !income) {
            BigDecimal available = expectedCash(session.get());
            if (available.compareTo(amount) < 0) {
                throw new BusinessException("En caja solo hay S/ " + available + " en efectivo");
            }
        }
        CashMovement m = new CashMovement();
        m.setSession(session.orElse(null));
        m.setMovementDate(LocalDateTime.now());
        m.setType(type);
        m.setDirection(income ? "I" : "E");
        m.setMethod(method);
        m.setAmount(amount);
        m.setDescription(description);
        m.setReference(reference);
        m.setSourceRef(sourceRef);
        m.setCreatedBy(user());
        Panache.getEntityManager().persist(m);
        return m;
    }

    /** Revierte el dinero de un documento anulado (cobro/pago) con un movimiento inverso. */
    public void reverse(String sourceRef, String reason) {
        List<CashMovement> list = Panache.getEntityManager().createQuery(
                        "from CashMovement m where m.sourceRef = ?1 and m.active = true and m.type <> ?2", CashMovement.class)
                .setParameter(1, sourceRef).setParameter(2, CashMovementType.ANULACION).getResultList();
        for (CashMovement original : list) {
            record(CashMovementType.ANULACION, !original.isIncome(), original.getMethod(), original.getAmount(),
                    "Anulación de " + sourceRef + (reason != null ? " · " + reason : ""), original.getReference(), sourceRef);
            original.setActive(false);
        }
    }

    /** Gasto (clase 6) o ingreso vario (clase 7) desde la caja, con su asiento. */
    @Transactional
    public MovementResponse manual(MovementRequest dto) {
        boolean expense = dto.type() == CashMovementType.GASTO;
        if (!expense && dto.type() != CashMovementType.INGRESO) {
            throw new BusinessException("Desde aquí solo se registran gastos o ingresos varios");
        }
        String account = dto.accountCode() != null && !dto.accountCode().isBlank() ? dto.accountCode().trim()
                : (expense ? "6599" : AccountCodes.OTHER_INCOME);
        if (expense && !account.startsWith("6")) {
            throw new BusinessException("El gasto debe ir a una cuenta de la clase 6");
        }
        if (!expense && !account.startsWith("7")) {
            throw new BusinessException("El ingreso debe ir a una cuenta de la clase 7");
        }
        CashMovement m = record(dto.type(), !expense, dto.method(), dto.amount(), dto.description().trim(), dto.reference(), null);
        m.setAccountCode(account);
        Panache.getEntityManager().flush();
        String ref = String.format("MOV-%06d", m.getId());
        m.setSourceRef(ref);
        if (expense) {
            accounting.postExpense(ref, LocalDate.now(), account,
                    dto.destination() != null ? dto.destination() : AccountCodes.ADMIN_EXPENSES, dto.method(), dto.amount(),
                    "Gasto: " + dto.description().trim());
        } else {
            accounting.postOtherIncome(ref, LocalDate.now(), account, dto.method(), dto.amount(), "Ingreso: " + dto.description().trim());
        }
        return toDto(m);
    }

    /** Anula un gasto/ingreso manual: movimiento inverso + extorno contable. */
    @Transactional
    public SessionResponse voidManual(Long movementId) {
        CashMovement m = Panache.getEntityManager().find(CashMovement.class, movementId);
        if (m == null || !Boolean.TRUE.equals(m.getActive())) {
            throw new NotFoundException("Movimiento no encontrado o ya anulado");
        }
        if (m.getType() != CashMovementType.GASTO && m.getType() != CashMovementType.INGRESO) {
            throw new BusinessException("Los cobros y pagos se anulan desde su documento (pedido o compra)");
        }
        reverse(m.getSourceRef(), "anulado en caja");
        accounting.reverseSource(pe.shoesproject.accounting.domain.entities.EntryOrigin.CAJA, m.getSourceRef(),
                LocalDate.now(), "Anulación en caja");
        return current();
    }

    // ================================================================ cálculo y mapeo

    private List<CashMovement> movements(CashSession s) {
        return Panache.getEntityManager().createQuery(
                        "from CashMovement m where m.session.id = ?1 order by m.id", CashMovement.class)
                .setParameter(1, s.getId()).getResultList();
    }

    /** Fondo inicial + ingresos en efectivo − egresos en efectivo (los anulados se compensan con su inverso). */
    BigDecimal expectedCash(CashSession s) {
        BigDecimal cash = s.getOpeningAmount();
        for (CashMovement m : movements(s)) {
            if (m.getMethod() == PaymentMethod.EFECTIVO) {
                cash = m.isIncome() ? cash.add(m.getAmount()) : cash.subtract(m.getAmount());
            }
        }
        return cash;
    }

    private SessionResponse toSummary(CashSession s) {
        return build(s, false);
    }

    private SessionResponse toDto(CashSession s) {
        return build(s, true);
    }

    private SessionResponse build(CashSession s, boolean withMovements) {
        List<CashMovement> list = movements(s);
        BigDecimal in = BigDecimal.ZERO, out = BigDecimal.ZERO;
        Map<PaymentMethod, BigDecimal> byMethod = new EnumMap<>(PaymentMethod.class);
        Map<CashMovementType, BigDecimal> byType = new EnumMap<>(CashMovementType.class);
        for (CashMovement m : list) {
            BigDecimal signed = m.isIncome() ? m.getAmount() : m.getAmount().negate();
            byMethod.merge(m.getMethod(), signed, BigDecimal::add);
            byType.merge(m.getType(), signed, BigDecimal::add);
            if (m.getMethod() == PaymentMethod.EFECTIVO) {
                if (m.isIncome()) in = in.add(m.getAmount());
                else out = out.add(m.getAmount());
            }
        }
        BigDecimal current = s.getOpeningAmount().add(in).subtract(out);
        return new SessionResponse(s.getId(), s.getCode(), s.getStatus(), s.getOpenedAt(), s.getOpenedBy(),
                s.getOpeningAmount(), s.getClosedAt(), s.getClosedBy(), s.getExpectedCash(), s.getCountedCash(),
                s.getDifference(), s.getCountDetail(), s.getNotes(), in, out, current, byMethod, byType,
                withMovements ? list.stream().map(CashService::toDto).toList() : List.of(),
                s.getBranchId(), branchContext.name(s.getBranchId()));
    }

    static MovementResponse toDto(CashMovement m) {
        return new MovementResponse(m.getId(), m.getMovementDate(), m.getType(), m.getDirection(), m.getMethod(),
                m.getAmount(), m.getDescription(), m.getReference(), m.getSourceRef(), m.getAccountCode(), m.getCreatedBy(),
                Boolean.TRUE.equals(m.getActive()));
    }

    private String user() {
        return identity.isAnonymous() ? "tienda-web" : identity.getPrincipal().getName();
    }

    /** Consultas estáticas de sesión (evita inyectar un repositorio solo para esto). */
    static final class CashSessionQueries {
        static Optional<CashSession> open(Long branchId) {
            return Panache.getEntityManager().createQuery("from CashSession s where s.status = ?1 and s.branchId = ?2", CashSession.class)
                    .setParameter(1, CashSessionStatus.ABIERTA).setParameter(2, branchId).setMaxResults(1).getResultStream().findFirst();
        }
    }
}
