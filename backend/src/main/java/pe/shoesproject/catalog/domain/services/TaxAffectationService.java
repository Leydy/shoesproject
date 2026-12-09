package pe.shoesproject.catalog.domain.services;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.dto.TaxAffectationDtos.TaxAffectationRequest;
import pe.shoesproject.catalog.application.dto.TaxAffectationDtos.TaxAffectationResponse;
import pe.shoesproject.catalog.domain.entities.TaxAffectation;
import pe.shoesproject.catalog.domain.repositories.TaxAffectationRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Catálogo de tipos de afectación del IGV. */
@ApplicationScoped
public class TaxAffectationService {

    @Inject
    TaxAffectationRepository repo;

    public TaxAffectationRepository repo() {
        return repo;
    }

    @Transactional
    public List<TaxAffectationResponse> findAll(boolean onlyActive) {
        List<TaxAffectation> list = onlyActive
                ? repo.list("active", Sort.by("sortOrder").and("code"), true)
                : repo.listAll(Sort.by("sortOrder").and("code"));
        // Fardos de la empresa actual que usan cada afectación (el filtro de empresa aplica a Bale)
        Map<String, Long> usage = new HashMap<>();
        repo.getEntityManager()
                .createQuery("select b.taxAffectationCode, count(b) from Bale b group by b.taxAffectationCode", Object[].class)
                .getResultList().forEach(r -> usage.put((String) r[0], (Long) r[1]));
        return list.stream().map(t -> toDto(t, usage.getOrDefault(t.getCode(), 0L))).toList();
    }

    /** Afectación válida y activa; lanza error de negocio si no. */
    @Transactional
    public TaxAffectation require(String code) {
        TaxAffectation t = repo.findByIdOptional(code == null ? "" : code.trim())
                .orElseThrow(() -> new BusinessException("Tipo de afectación IGV no válido: " + code));
        if (!Boolean.TRUE.equals(t.getActive())) {
            throw new BusinessException("El tipo de afectación " + t.getCode() + " está desactivado");
        }
        return t;
    }

    @Transactional
    public TaxAffectationResponse create(TaxAffectationRequest dto) {
        if (repo.findByIdOptional(dto.code()).isPresent()) {
            throw new BusinessException("Ya existe el código de afectación " + dto.code());
        }
        TaxAffectation t = new TaxAffectation();
        t.setCode(dto.code());
        apply(t, dto);
        repo.persist(t);
        return toDto(t, 0);
    }

    @Transactional
    public TaxAffectationResponse update(String code, TaxAffectationRequest dto) {
        TaxAffectation t = repo.findByIdOptional(code)
                .orElseThrow(() -> new NotFoundException("Afectación no encontrada: " + code));
        if (!code.equals(dto.code())) {
            throw new BusinessException("El código SUNAT no se puede cambiar");
        }
        apply(t, dto);
        return toDto(t, 0);
    }

    private static void apply(TaxAffectation t, TaxAffectationRequest dto) {
        t.setDescription(dto.description().trim());
        t.setIgvType(dto.igvType());
        t.setTributeCode(dto.tributeCode());
        t.setTributeName(dto.tributeName().trim().toUpperCase());
        t.setRate(dto.rate());
        t.setOnerous(dto.onerous());
        t.setSortOrder(dto.sortOrder() == null ? 0 : dto.sortOrder());
        t.setActive(dto.active() == null || dto.active());
    }

    private static TaxAffectationResponse toDto(TaxAffectation t, long products) {
        return new TaxAffectationResponse(t.getCode(), t.getDescription(), t.getIgvType(), t.getTributeCode(),
                t.getTributeName(), t.getRate(), Boolean.TRUE.equals(t.getOnerous()), t.getSortOrder(),
                Boolean.TRUE.equals(t.getActive()), products);
    }
}
