package pe.shoesproject.platform.domain.services;

import io.quarkus.elytron.security.common.BcryptUtil;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import pe.shoesproject.platform.application.dto.PlatformDtos.*;
import pe.shoesproject.platform.domain.entities.*;
import pe.shoesproject.platform.domain.repositories.BranchRepository;
import pe.shoesproject.platform.domain.repositories.CompanyRepository;
import pe.shoesproject.platform.domain.repositories.PlanRepository;
import pe.shoesproject.sales.domain.entities.DocumentSeries;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.entities.User;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.security.domain.repositories.UserRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;
import pe.shoesproject.shared.tenant.CompanyDirectory;
import pe.shoesproject.shared.tenant.TenantContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Administración de la plataforma (solo superadmin): planes, alta de empresas, renovación y suspensión. */
@ApplicationScoped
public class PlatformService {

    @jakarta.inject.Inject
    pe.shoesproject.payments.domain.services.PaymentMethodService paymentMethods;

    @Inject
    PlanRepository plans;

    @Inject
    CompanyRepository companies;

    @Inject
    BranchRepository branches;

    @Inject
    UserRepository users;

    @Inject
    RoleRepository roles;

    @Inject
    EntityManager em;

    @Inject
    TenantContext tenant;

    @Inject
    CompanyDirectory directory;

    // ================================================================ planes

    @Transactional
    public List<PlanResponse> plans() {
        return plans.list("order by monthlyPrice").stream().map(this::toDto).toList();
    }

    @Transactional
    public PlanResponse savePlan(Long id, PlanRequest dto) {
        Plan p = id == null ? new Plan() : plans.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Plan no encontrado"));
        String code = dto.code().trim().toUpperCase();
        plans.find("code", code).firstResultOptional().filter(o -> !o.getId().equals(p.getId())).ifPresent(o -> {
            throw new BusinessException("Ya existe el plan " + code);
        });
        p.setCode(code);
        p.setName(dto.name().trim());
        p.setMaxUsers(dto.maxUsers());
        p.setMaxBranches(dto.maxBranches());
        p.setMonthlyPrice(dto.monthlyPrice());
        p.setActive(dto.active() == null || dto.active());
        if (id == null) {
            plans.persist(p);
        }
        return toDto(p);
    }

    // ================================================================ empresas

    @Transactional
    public PlatformSummary summary() {
        List<Company> all = companies.listAll();
        LocalDate soon = LocalDate.now().plusDays(7);
        long operational = all.stream().filter(Company::isOperational).count();
        long expiring = all.stream().filter(c -> c.isOperational() && !c.getExpiresAt().isAfter(soon)).count();
        BigDecimal revenue = all.stream().filter(Company::isOperational).map(c -> c.getPlan().getMonthlyPrice())
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        return new PlatformSummary(all.size(), operational, expiring, all.size() - operational, revenue);
    }

    @Transactional
    public List<CompanyResponse> companies() {
        return companies.list("order by tradeName").stream().map(this::toDto).toList();
    }

    /**
     * Empresas paginadas con filtros (como Proveedores). health: OPERATIVA, AL_DIA, POR_VENCER (vence en 7 días),
     * NO_OPERATIVA, VENCIDA o SUSPENDIDA; sort: tradeName, expiresAt, monthlyPrice o createdAt.
     */
    @Transactional
    public PageResponse<CompanyResponse> companyPage(String q, Long planId, String health, int page, int size, String sort, String dir) {
        String text = q == null ? "" : q.trim().toLowerCase();
        LocalDate today = LocalDate.now();
        LocalDate soon = today.plusDays(7);
        Comparator<Company> order = switch (sort == null ? "" : sort) {
            case "expiresAt" -> Comparator.comparing(Company::getExpiresAt);
            case "monthlyPrice" -> Comparator.comparing((Company c) -> c.getPlan().getMonthlyPrice());
            case "createdAt" -> Comparator.comparing(Company::getCreatedAt, Comparator.nullsLast(Comparator.naturalOrder()));
            default -> Comparator.comparing((Company c) -> c.getTradeName().toLowerCase());
        };
        if ("desc".equalsIgnoreCase(dir)) {
            order = order.reversed();
        }
        List<Company> all = companies.listAll().stream()
                .filter(c -> text.isEmpty() || (c.getTradeName() + " " + c.getLegalName() + " " + c.getSlug() + " "
                        + Objects.toString(c.getRuc(), "") + " " + Objects.toString(c.getEmail(), "")).toLowerCase().contains(text))
                .filter(c -> planId == null || c.getPlan().getId().equals(planId))
                .filter(c -> health == null || health.isBlank() || switch (health.toUpperCase()) {
                    case "OPERATIVA" -> c.isOperational();
                    case "AL_DIA" -> c.isOperational() && c.getExpiresAt().isAfter(soon);
                    case "POR_VENCER" -> c.isOperational() && !c.getExpiresAt().isAfter(soon);
                    case "NO_OPERATIVA" -> !c.isOperational();
                    case "VENCIDA" -> c.getStatus() != CompanyStatus.SUSPENDIDA && c.getExpiresAt().isBefore(today);
                    case "SUSPENDIDA" -> c.getStatus() == CompanyStatus.SUSPENDIDA;
                    default -> true;
                })
                .sorted(order.thenComparing(Company::getId))
                .toList();
        int pageSize = Math.min(Math.max(size, 1), 100);
        int pageIndex = Math.max(page, 0);
        int from = Math.min(pageIndex * pageSize, all.size());
        List<CompanyResponse> content = all.subList(from, Math.min(from + pageSize, all.size())).stream().map(this::toDto).toList();
        return new PageResponse<>(content, pageIndex, pageSize, all.size(), (int) Math.ceil(all.size() / (double) pageSize));
    }

    /**
     * Alta de una empresa lista para trabajar: sucursal principal, series B001/F001/NV01, plan contable y su usuario
     * administrador.
     */
    @Transactional
    public CompanyResponse create(CompanyCreateRequest dto) {
        String slug = dto.slug().trim().toLowerCase();
        if (companies.count("slug", slug) > 0) {
            throw new BusinessException("La dirección /t/" + slug + " ya está en uso; elige otra");
        }
        String adminEmail = dto.adminEmail().trim().toLowerCase();
        if (users.findByEmail(adminEmail).isPresent()) {
            throw new BusinessException("Ya existe un usuario con el correo " + adminEmail);
        }
        Plan plan = plans.findByIdOptional(dto.planId()).orElseThrow(() -> new NotFoundException("Plan no encontrado"));

        Company c = new Company();
        c.setSlug(slug);
        c.setTradeName(dto.tradeName().trim());
        c.setLegalName(dto.legalName() == null || dto.legalName().isBlank() ? dto.tradeName().trim() : dto.legalName().trim());
        c.setRuc(CompanyService.blankToNull(dto.ruc()));
        c.setTaxRegime(dto.taxRegime() != null ? dto.taxRegime() : TaxRegime.MYPE);
        c.setEmail(CompanyService.blankToNull(dto.email()));
        c.setPhone(CompanyService.blankToNull(dto.phone()));
        c.setPaymentMethods("Yape / Plin|Transferencia|Efectivo en tienda");
        c.setPlan(plan);
        c.setExpiresAt(LocalDate.now().plusMonths(dto.months()));
        companies.persistAndFlush(c);

        // A partir de aquí todo lo que se guarde pertenece a la empresa nueva
        tenant.use(c.getId());
        Branch main = new Branch();
        main.setName("Tienda principal");
        main.setIsMain(true);
        branches.persistAndFlush(main);

        for (SaleDocumentType type : SaleDocumentType.values()) {
            DocumentSeries s = new DocumentSeries();
            s.setDocumentType(type);
            s.setSeries(switch (type) {
                case BOLETA -> "B001";
                case FACTURA -> "F001";
                case NOTA_VENTA -> "NV01";
            });
            s.setIsDefault(true);
            s.setBranchId(main.getId());
            em.persist(s);
        }
        paymentMethods.seedDefaults();
        em.createNativeQuery("""
                        INSERT INTO accounts (code, name, account_type, nature, level, parent_code, accepts_entries, active, created_at, company_id)
                        SELECT code, name, account_type, nature, level, parent_code, accepts_entries, TRUE, CURRENT_TIMESTAMP, ?1
                        FROM account_templates""")
                .setParameter(1, c.getId())
                .executeUpdate();

        Role adminRole = roles.findByCode(Roles.ADMIN).orElseThrow(() -> new IllegalStateException("Falta el rol ADMIN"));
        User admin = new User();
        admin.setEmail(adminEmail);
        admin.setFullName(dto.adminName().trim());
        admin.setPasswordHash(BcryptUtil.bcryptHash(dto.adminPassword()));
        admin.setCompanyId(c.getId());
        admin.setBranchId(main.getId());
        admin.setRoles(new HashSet<>(Set.of(adminRole)));
        users.persist(admin);

        directory.invalidate();
        return toDto(c);
    }

    @Transactional
    public CompanyResponse update(Long id, CompanyUpdateRequest dto) {
        Company c = get(id);
        c.setTradeName(dto.tradeName().trim());
        c.setLegalName(dto.legalName().trim());
        c.setRuc(CompanyService.blankToNull(dto.ruc()));
        c.setTaxRegime(dto.taxRegime());
        c.setEmail(CompanyService.blankToNull(dto.email()));
        c.setPhone(CompanyService.blankToNull(dto.phone()));
        c.setPlan(plans.findByIdOptional(dto.planId()).orElseThrow(() -> new NotFoundException("Plan no encontrado")));
        c.setStatus(dto.status());
        c.setExpiresAt(dto.expiresAt());
        directory.invalidate();
        return toDto(c);
    }

    /** Suma meses a la suscripción: desde el vencimiento si aún está vigente, o desde hoy si ya venció. */
    @Transactional
    public CompanyResponse renew(Long id, RenewRequest dto) {
        Company c = get(id);
        LocalDate base = c.getExpiresAt().isBefore(LocalDate.now()) ? LocalDate.now() : c.getExpiresAt();
        c.setExpiresAt(base.plusMonths(dto.months()));
        c.setStatus(CompanyStatus.ACTIVA);
        directory.invalidate();
        return toDto(c);
    }

    @Transactional
    public CompanyResponse setStatus(Long id, CompanyStatus status) {
        Company c = get(id);
        c.setStatus(status);
        directory.invalidate();
        return toDto(c);
    }

    private Company get(Long id) {
        return companies.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Empresa no encontrada"));
    }

    private CompanyResponse toDto(Company c) {
        long userCount = users.count("companyId = ?1 and active = true", c.getId());
        Number branchCount = (Number) em.createNativeQuery("SELECT COUNT(*) FROM branches WHERE company_id = ?1 AND active = TRUE")
                .setParameter(1, c.getId()).getSingleResult();
        String adminEmail = em.createQuery("""
                        select u.email from User u join u.roles r
                        where u.companyId = ?1 and r.code = ?2 and u.active = true order by u.id""", String.class)
                .setParameter(1, c.getId()).setParameter(2, Roles.ADMIN).setMaxResults(1)
                .getResultStream().findFirst().orElse(null);
        return new CompanyResponse(c.getId(), c.getSlug(), c.getTradeName(), c.getLegalName(), c.getRuc(), c.getTaxRegime(),
                c.getEmail(), c.getPhone(), c.getPlan().getId(), c.getPlan().getName(), c.getPlan().getMonthlyPrice(),
                c.getStatus(), c.getExpiresAt(), ChronoUnit.DAYS.between(LocalDate.now(), c.getExpiresAt()),
                c.isOperational(), userCount, c.getPlan().getMaxUsers(), branchCount.longValue(), c.getPlan().getMaxBranches(),
                adminEmail, c.getCreatedAt());
    }

    private PlanResponse toDto(Plan p) {
        return new PlanResponse(p.getId(), p.getCode(), p.getName(), p.getMaxUsers(), p.getMaxBranches(), p.getMonthlyPrice(),
                Boolean.TRUE.equals(p.getActive()), companies.count("plan.id", p.getId()));
    }
}
