package pe.shoesproject.payments.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.payments.application.dto.PaymentMethodDtos.*;
import pe.shoesproject.payments.domain.entities.PaymentMethodConfig;
import pe.shoesproject.payments.domain.repositories.PaymentMethodConfigRepository;
import pe.shoesproject.purchasing.domain.entities.PaymentMethod;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Formas de pago de la empresa y validación de números de operación. */
@ApplicationScoped
public class PaymentMethodService {

    private static final DateTimeFormatter DMY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    /** Formas de pago con las que nace cada empresa. */
    public static final List<Object[]> DEFAULTS = List.of(
            new Object[]{"Efectivo", PaymentMethod.EFECTIVO, false},
            new Object[]{"Transferencia", PaymentMethod.TRANSFERENCIA, true},
            new Object[]{"Depósito en cuenta", PaymentMethod.DEPOSITO, true},
            new Object[]{"Yape", PaymentMethod.YAPE_PLIN, true},
            new Object[]{"Plin", PaymentMethod.YAPE_PLIN, true},
            new Object[]{"Tarjeta", PaymentMethod.TARJETA, true},
            new Object[]{"Cheque", PaymentMethod.CHEQUE, true});

    @Inject
    PaymentMethodConfigRepository repo;

    @Inject
    EntityManager em;

    @Transactional
    public List<PaymentMethodResponse> findAll(boolean onlyActive) {
        List<PaymentMethodConfig> list = onlyActive
                ? repo.list("active", Sort.by("sortOrder").and("name"), true)
                : repo.listAll(Sort.by("sortOrder").and("name"));
        Map<Long, Long> uses = new HashMap<>();
        em.createQuery("select sp.paymentMethod.id, count(sp) from SupplierPayment sp where sp.paymentMethod is not null "
                        + "group by sp.paymentMethod.id", Object[].class)
                .getResultList().forEach(r -> uses.put((Long) r[0], (Long) r[1]));
        return list.stream().map(m -> toDto(m, uses.getOrDefault(m.getId(), 0L))).toList();
    }

    @Transactional
    public PaymentMethodResponse save(Long id, PaymentMethodRequest dto) {
        String name = dto.name().trim();
        if (repo.count("lower(name) = ?1 and id <> ?2", name.toLowerCase(), id == null ? -1L : id) > 0) {
            throw new BusinessException("Ya existe la forma de pago «" + name + "»");
        }
        PaymentMethodConfig m = id == null ? new PaymentMethodConfig() : get(id);
        m.setName(name);
        m.setKind(dto.kind());
        m.setRequiresReference(dto.kind() != PaymentMethod.EFECTIVO && Boolean.TRUE.equals(dto.requiresReference()));
        m.setSortOrder(dto.sortOrder() == null ? 0 : dto.sortOrder());
        m.setActive(dto.active() == null || dto.active());
        if (id == null) {
            repo.persist(m);
        }
        return toDto(m, 0);
    }

    /** Elimina si nunca se usó; si ya tiene pagos, pide desactivarla. */
    @Transactional
    public void delete(Long id) {
        PaymentMethodConfig m = get(id);
        long used = em.createQuery("select count(sp) from SupplierPayment sp where sp.paymentMethod.id = ?1", Long.class)
                .setParameter(1, id).getSingleResult();
        if (used > 0) {
            throw new BusinessException("«" + m.getName() + "» ya se usó en " + used + " pago(s); desactívala en lugar de eliminarla");
        }
        repo.delete(m);
    }

    /** Forma de pago activa de la empresa. */
    @Transactional
    public PaymentMethodConfig require(Long id) {
        PaymentMethodConfig m = repo.findByIdOptional(id)
                .orElseThrow(() -> new BusinessException("Forma de pago no encontrada: " + id));
        if (!Boolean.TRUE.equals(m.getActive())) {
            throw new BusinessException("La forma de pago «" + m.getName() + "» está desactivada");
        }
        return m;
    }

    /** Por id o, si solo llega el tipo antiguo (EFECTIVO, TRANSFERENCIA…), la primera forma activa de ese tipo. */
    @Transactional
    public PaymentMethodConfig resolve(Long id, PaymentMethod kind) {
        if (id != null) return require(id);
        if (kind == null) throw new BusinessException("Indica la forma de pago");
        return repo.find("kind = ?1 and active = true", Sort.by("sortOrder").and("id"), kind).firstResultOptional()
                .orElseThrow(() -> new BusinessException("No hay una forma de pago activa del tipo " + kind));
    }

    /**
     * Verifica que el n.° de operación no se haya usado antes con la misma forma de pago (pagos vigentes).
     * Hoy revisa los pagos a proveedores; las ventas usarán el mismo método.
     */
    @Transactional
    public ReferenceCheck checkReference(Long methodId, String reference) {
        String ref = reference == null ? "" : reference.trim();
        if (ref.isEmpty() || methodId == null) {
            return new ReferenceCheck(ref, false, null, null);
        }
        List<Object[]> hit = em.createQuery("""
                        select sp.code, p.code, s.name, sp.paymentDate from SupplierPayment sp join sp.purchase p join p.supplier s
                        where sp.paymentMethod.id = ?1 and upper(sp.reference) = upper(?2) and sp.active = true""", Object[].class)
                .setParameter(1, methodId).setParameter(2, ref).setMaxResults(1).getResultList();
        if (hit.isEmpty()) {
            List<Object[]> sale = em.createQuery("""
                            select r.code, o.code, c.fullName, r.receiptDate from CustomerReceipt r join r.order o join o.customer c
                            where r.paymentMethod.id = ?1 and upper(r.reference) = upper(?2) and r.active = true""", Object[].class)
                    .setParameter(1, methodId).setParameter(2, ref).setMaxResults(1).getResultList();
            if (sale.isEmpty()) {
                return new ReferenceCheck(ref, false, null, "N.° de operación disponible");
            }
            Object[] r = sale.get(0);
            String where = "cobro " + r[0] + " de la venta " + r[1] + " (" + r[2] + ") del "
                    + ((java.time.LocalDate) r[3]).format(DMY);
            return new ReferenceCheck(ref, true, where, "Ese n.° de operación ya se registró en el " + where);
        }
        Object[] r = hit.get(0);
        String where = "pago " + r[0] + " de la compra " + r[1] + " (" + r[2] + ") del "
                + ((java.time.LocalDate) r[3]).format(DMY);
        return new ReferenceCheck(ref, true, where, "Ese n.° de operación ya se registró en el " + where);
    }

    /** Lanza error si el n.° de operación ya existe. */
    public void requireUnusedReference(PaymentMethodConfig m, String reference) {
        ReferenceCheck c = checkReference(m.getId(), reference);
        if (c.exists()) {
            throw new BusinessException(m.getName() + ": " + c.message());
        }
    }

    /** Crea las formas de pago por defecto en la empresa actual (al crear una empresa). */
    @Transactional
    public void seedDefaults() {
        int order = 1;
        for (Object[] d : DEFAULTS) {
            PaymentMethodConfig m = new PaymentMethodConfig();
            m.setName((String) d[0]);
            m.setKind((PaymentMethod) d[1]);
            m.setRequiresReference((Boolean) d[2]);
            m.setSortOrder(order++);
            repo.persist(m);
        }
    }

    private PaymentMethodConfig get(Long id) {
        return repo.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Forma de pago no encontrada: " + id));
    }

    private static PaymentMethodResponse toDto(PaymentMethodConfig m, long uses) {
        return new PaymentMethodResponse(m.getId(), m.getName(), m.getKind(), Boolean.TRUE.equals(m.getRequiresReference()),
                m.getSortOrder(), Boolean.TRUE.equals(m.getActive()), uses);
    }
}
