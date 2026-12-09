package pe.shoesproject.catalog.domain.services.impl;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.dto.BaleRequestDto;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.application.mapper.CatalogMapper;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.catalog.domain.entities.Category;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.catalog.domain.repositories.CategoryRepository;
import pe.shoesproject.catalog.domain.services.BaleService;
import pe.shoesproject.sales.domain.repositories.OrderItemRepository;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;

@ApplicationScoped
public class BaleServiceImpl implements BaleService {

    @jakarta.inject.Inject
    pe.shoesproject.inventory.domain.services.StockService stock;

    @jakarta.inject.Inject
    pe.shoesproject.platform.domain.services.BranchContext branchContext;

    @Inject
    BaleRepository baleRepository;

    @Inject
    CategoryRepository categoryRepository;

    @Inject
    OrderItemRepository orderItemRepository;

    @Inject
    CatalogMapper mapper;

    @Override
    public PageResponse<BaleResponseDto> search(String q, Long categoryId, BaleGrade grade, boolean onlyActive, int page, int size) {
        PanacheQuery<Bale> query = baleRepository.search(q, categoryId, grade, onlyActive, page, size);
        return new PageResponse<>(mapper.toBaleDtos(query.list()), page, size, query.count(), query.pageCount());
    }

    @Override
    public BaleResponseDto findById(Long id) {
        return mapper.toDto(get(id));
    }

    @Override
    @Transactional
    public BaleResponseDto create(BaleRequestDto dto) {
        if (baleRepository.existsByCode(dto.code(), null)) {
            throw new BusinessException("Ya existe un fardo con el código '" + dto.code() + "'");
        }
        Bale bale = new Bale();
        apply(dto, bale);
        bale.setStock(0);
        baleRepository.persistAndFlush(bale);
        // El stock inicial queda en la sucursal en la que se trabaja
        stock.set(bale, branchContext.id(), dto.stock());
        return mapper.toDto(bale);
    }

    @Override
    @Transactional
    public BaleResponseDto update(Long id, BaleRequestDto dto) {
        Bale bale = baleRepository.findByIdOptional(id, jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
                .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + id));
        if (baleRepository.existsByCode(dto.code(), id)) {
            throw new BusinessException("Ya existe un fardo con el código '" + dto.code() + "'");
        }
        int total = bale.getStock();
        boolean hadLots = Boolean.TRUE.equals(bale.getLotControl());
        apply(dto, bale);
        // El stock del formulario es el de la sucursal en la que se trabaja; el total se recalcula
        bale.setStock(total);
        if (!hadLots && Boolean.TRUE.equals(bale.getLotControl())) {
            stock.startLots(bale); // lo que ya había queda en el lote «SIN-LOTE»
        }
        stock.set(bale, branchContext.id(), dto.stock());
        return mapper.toDto(bale);
    }

    @Override
    @Transactional
    public void delete(Long id) {
        Bale bale = get(id);
        if (orderItemRepository.count("bale.id", id) > 0) {
            throw new BusinessException("El fardo ya figura en pedidos; desactívalo en lugar de eliminarlo");
        }
        baleRepository.delete(bale);
    }

    private void apply(BaleRequestDto dto, Bale bale) {
        Category category = categoryRepository.findByIdOptional(dto.categoryId())
                .orElseThrow(() -> new NotFoundException("Categoría no encontrada: " + dto.categoryId()));
        mapper.updateBale(dto, bale);
        bale.setCode(dto.code().trim().toUpperCase());
        bale.setCategory(category);
    }

    private Bale get(Long id) {
        return baleRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Fardo no encontrado: " + id));
    }
}
