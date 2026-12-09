package pe.shoesproject.sales.domain.services;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.LockModeType;
import jakarta.transaction.Transactional;
import pe.shoesproject.sales.application.dto.DocumentSeriesDtos.SeriesRequest;
import pe.shoesproject.sales.application.dto.DocumentSeriesDtos.SeriesResponse;
import pe.shoesproject.sales.domain.entities.DocumentSeries;
import pe.shoesproject.sales.domain.entities.SaleDocumentType;
import pe.shoesproject.sales.domain.repositories.DocumentSeriesRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.List;

/** Series de comprobantes y asignación del correlativo (bloqueando la serie para no repetir números). */
@ApplicationScoped
public class DocumentSeriesService {

    @Inject
    DocumentSeriesRepository repository;

    @Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    @Inject
    pe.shoesproject.platform.domain.repositories.BranchRepository branches;

    @Transactional
    public List<SeriesResponse> list() {
        return repository.list("order by branchId, documentType, series").stream().map(this::toDto).toList();
    }

    @Transactional
    public SeriesResponse create(SeriesRequest dto) {
        String series = normalize(dto);
        if (repository.findBySeries(series).isPresent()) {
            throw new BusinessException("La serie " + series + " ya existe");
        }
        DocumentSeries s = new DocumentSeries();
        s.setDocumentType(dto.documentType());
        s.setSeries(series);
        s.setBranchId(branchOf(dto));
        s.setActive(dto.active() == null || dto.active());
        repository.persistAndFlush(s);
        applyDefault(s, Boolean.TRUE.equals(dto.isDefault()));
        return toDto(s);
    }

    /** El código y el tipo solo se cambian mientras la serie no haya emitido comprobantes. */
    @Transactional
    public SeriesResponse update(Long id, SeriesRequest dto) {
        DocumentSeries s = repository.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Serie no encontrada: " + id));
        String series = normalize(dto);
        if (s.getLastNumber() > 0 && (!series.equals(s.getSeries()) || dto.documentType() != s.getDocumentType())) {
            throw new BusinessException("La serie " + s.getSeries() + " ya emitió comprobantes; solo puedes activarla, desactivarla o marcarla por defecto");
        }
        repository.findBySeries(series).filter(o -> !o.getId().equals(id)).ifPresent(o -> {
            throw new BusinessException("La serie " + series + " ya existe");
        });
        s.setDocumentType(dto.documentType());
        s.setSeries(series);
        s.setBranchId(dto.branchId() != null ? branchOf(dto) : s.getBranchId());
        s.setActive(dto.active() == null || dto.active());
        applyDefault(s, Boolean.TRUE.equals(dto.isDefault()));
        return toDto(s);
    }

    /** Series B, F y NV propias para una sucursal nueva (con el siguiente número libre: B002, F002, NV02…). */
    public void createDefaultsFor(Long branchId) {
        for (SaleDocumentType type : SaleDocumentType.values()) {
            if (repository.findDefault(type, branchId).isPresent()) {
                continue;
            }
            String prefix = switch (type) {
                case BOLETA -> "B";
                case FACTURA -> "F";
                case NOTA_VENTA -> "NV";
            };
            String series = null;
            for (int n = 1; n < 1000 && series == null; n++) {
                String candidate = prefix + String.format("%0" + (4 - prefix.length()) + "d", n);
                if (candidate.length() == 4 && type.acceptsSeries(candidate) && repository.findBySeries(candidate).isEmpty()) {
                    series = candidate;
                }
            }
            if (series == null) {
                continue;
            }
            DocumentSeries s = new DocumentSeries();
            s.setDocumentType(type);
            s.setSeries(series);
            s.setBranchId(branchId);
            s.setIsDefault(true);
            repository.persist(s);
        }
    }

    /** Toma el siguiente número de la serie indicada (o de la serie por defecto del tipo). */
    public DocumentSeries reserve(SaleDocumentType type, Long seriesId, Long branchId) {
        Long id = seriesId != null ? seriesId : repository.findDefault(type, branchId)
                .orElseThrow(() -> new BusinessException(branchContext.name(branchId) + " no tiene serie de " + type.label()
                        + "; créala en Configuración → Series de boletas y facturas"))
                .getId();
        DocumentSeries s = repository.findByIdOptional(id, LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Serie no encontrada: " + id));
        if (!Boolean.TRUE.equals(s.getActive())) {
            throw new BusinessException("La serie " + s.getSeries() + " está inactiva");
        }
        if (s.getDocumentType() != type) {
            throw new BusinessException("La serie " + s.getSeries() + " es de " + s.getDocumentType().label()
                    + ", no de " + type.label());
        }
        if (!s.getBranchId().equals(branchId)) {
            throw new BusinessException("La serie " + s.getSeries() + " es de " + branchContext.name(s.getBranchId())
                    + ", no de " + branchContext.name(branchId));
        }
        s.take();
        return s;
    }

    private static String normalize(SeriesRequest dto) {
        String series = dto.series().trim().toUpperCase();
        if (!dto.documentType().acceptsSeries(series)) {
            throw new BusinessException(switch (dto.documentType()) {
                case FACTURA -> "La serie de factura empieza con F (ej. F001)";
                case BOLETA -> "La serie de boleta empieza con B (ej. B001)";
                case NOTA_VENTA -> "Serie inválida";
            });
        }
        return series;
    }

    private void applyDefault(DocumentSeries s, boolean makeDefault) {
        if (makeDefault) {
            repository.update("isDefault = false where documentType = ?1 and id <> ?2 and companyId = ?3 and branchId = ?4",
                    s.getDocumentType(), s.getId(), s.getCompanyId(), s.getBranchId());
        }
        s.setIsDefault(makeDefault);
    }

    private Long branchOf(SeriesRequest dto) {
        if (dto.branchId() == null) {
            return branchContext.id();
        }
        return branches.findByIdOptional(dto.branchId()).map(b -> b.getId())
                .orElseThrow(() -> new NotFoundException("Sucursal no encontrada: " + dto.branchId()));
    }

    SeriesResponse toDto(DocumentSeries s) {
        return new SeriesResponse(s.getId(), s.getDocumentType(), s.getDocumentType().label(), s.getSeries(),
                s.getLastNumber(), String.format("%s-%08d", s.getSeries(), s.getLastNumber() + 1),
                Boolean.TRUE.equals(s.getIsDefault()), Boolean.TRUE.equals(s.getActive()),
                s.getBranchId(), branchContext.name(s.getBranchId()));
    }
}
