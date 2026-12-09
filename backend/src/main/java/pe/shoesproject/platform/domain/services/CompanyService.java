package pe.shoesproject.platform.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.platform.application.dto.PlatformDtos.*;
import pe.shoesproject.platform.domain.entities.Branch;
import pe.shoesproject.platform.domain.entities.Company;
import pe.shoesproject.platform.domain.repositories.BranchRepository;
import pe.shoesproject.platform.domain.repositories.CompanyRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.tenant.CompanyDirectory;
import pe.shoesproject.shared.tenant.TenantContext;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;

/** Datos de la empresa actual (la del usuario o la de la tienda pública) y sus sucursales. */
@ApplicationScoped
public class CompanyService {

    @Inject
    pe.shoesproject.sales.domain.services.DocumentSeriesService documentSeries;

    @Inject
    TenantContext tenant;

    @Inject
    CompanyRepository companies;

    @Inject
    BranchRepository branches;

    @Inject
    CompanyDirectory directory;

    /** Empresa actual (entidad). */
    @Transactional
    public Company current() {
        return companies.findByIdOptional(tenant.requireCompanyId())
                .orElseThrow(() -> new NotFoundException("Empresa no encontrada"));
    }

    @Transactional
    public CompanyProfile profile() {
        return toProfile(current());
    }

    /** Cambia solo el régimen tributario (desde «SUNAT del mes»). */
    @Transactional
    public CompanyProfile setTaxRegime(pe.shoesproject.platform.domain.entities.TaxRegime regime) {
        Company c = current();
        c.setTaxRegime(regime);
        return toProfile(c);
    }

    @Transactional
    public CompanyProfile update(CompanySettings dto) {
        Company c = current();
        c.setTradeName(dto.tradeName().trim());
        c.setLegalName(dto.legalName().trim());
        c.setRuc(blankToNull(dto.ruc()));
        c.setTaxRegime(dto.taxRegime());
        c.setEmail(blankToNull(dto.email()));
        c.setPhone(blankToNull(dto.phone()));
        c.setWhatsapp(blankToNull(dto.whatsapp()));
        c.setAddress(blankToNull(dto.address()));
        c.setSlogan(blankToNull(dto.slogan()));
        c.setHours(blankToNull(dto.hours()));
        c.setShipping(blankToNull(dto.shipping()));
        c.setPaymentMethods(dto.paymentMethods() == null ? null
                : String.join("|", dto.paymentMethods().stream().map(String::trim).filter(s -> !s.isEmpty()).toList()));
        c.setReservationHours(dto.reservationHours());
        directory.invalidate();
        return toProfile(c);
    }

    // ---- sucursales

    @Transactional
    public List<BranchResponse> branches() {
        return branches.list("order by isMain desc, name").stream().map(CompanyService::toDto).toList();
    }

    @Transactional
    public BranchResponse createBranch(BranchRequest dto) {
        Company c = current();
        long count = branches.count("active", true);
        if (count >= c.getPlan().getMaxBranches()) {
            throw new BusinessException("Tu plan " + c.getPlan().getName() + " permite " + c.getPlan().getMaxBranches()
                    + " sucursal(es). Pide a tu proveedor subir de plan.");
        }
        Branch b = new Branch();
        apply(b, dto);
        branches.persistAndFlush(b);
        // Cada sucursal emite con sus propias series (B002, F002, NV02…)
        documentSeries.createDefaultsFor(b.getId());
        if (Boolean.TRUE.equals(dto.isMain())) {
            makeMain(b);
        }
        return toDto(b);
    }

    @Transactional
    public BranchResponse updateBranch(Long id, BranchRequest dto) {
        Branch b = branches.findByIdOptional(id).orElseThrow(() -> new NotFoundException("Sucursal no encontrada"));
        if (Boolean.TRUE.equals(b.getIsMain()) && Boolean.FALSE.equals(dto.active())) {
            throw new BusinessException("No puedes desactivar la sucursal principal; marca otra como principal primero");
        }
        apply(b, dto);
        if (Boolean.TRUE.equals(dto.isMain())) {
            makeMain(b);
        }
        return toDto(b);
    }

    private void makeMain(Branch b) {
        branches.list("isMain = true and id <> ?1", b.getId()).forEach(o -> o.setIsMain(false));
        b.setIsMain(true);
    }

    private static void apply(Branch b, BranchRequest dto) {
        b.setName(dto.name().trim());
        b.setAddress(blankToNull(dto.address()));
        b.setPhone(blankToNull(dto.phone()));
        b.setActive(dto.active() == null || dto.active());
    }

    static BranchResponse toDto(Branch b) {
        return new BranchResponse(b.getId(), b.getName(), b.getAddress(), b.getPhone(), Boolean.TRUE.equals(b.getIsMain()),
                Boolean.TRUE.equals(b.getActive()));
    }

    public static CompanyProfile toProfile(Company c) {
        return new CompanyProfile(c.getId(), c.getSlug(), c.getTradeName(), c.getLegalName(), c.getRuc(), c.getTaxRegime(),
                c.getTaxRegime().label(), c.getEmail(), c.getPhone(), c.getWhatsapp(), c.getAddress(), c.getSlogan(),
                c.getHours(), c.getShipping(), c.paymentMethodList(), c.getReservationHours(), c.getPlan().getName(),
                c.getPlan().getMaxUsers(), c.getPlan().getMaxBranches(), c.getExpiresAt(),
                ChronoUnit.DAYS.between(LocalDate.now(), c.getExpiresAt()));
    }

    static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
