package pe.shoesproject.catalog.domain.services.impl;

import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.catalog.application.dto.CategoryRequestDto;
import pe.shoesproject.catalog.application.dto.CategoryResponseDto;
import pe.shoesproject.catalog.application.mapper.CatalogMapper;
import pe.shoesproject.catalog.domain.entities.Category;
import pe.shoesproject.catalog.domain.repositories.BaleRepository;
import pe.shoesproject.catalog.domain.repositories.CategoryRepository;
import pe.shoesproject.catalog.domain.services.CategoryService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;

import java.util.List;

@ApplicationScoped
public class CategoryServiceImpl implements CategoryService {

    @Inject
    CategoryRepository categoryRepository;

    @Inject
    BaleRepository baleRepository;

    @Inject
    CatalogMapper mapper;

    @Override
    public List<CategoryResponseDto> findAll(boolean onlyActive) {
        List<Category> list = onlyActive
                ? categoryRepository.list("active", Sort.by("name"), true)
                : categoryRepository.listAll(Sort.by("name"));
        return mapper.toCategoryDtos(list);
    }

    @Override
    public CategoryResponseDto findById(Long id) {
        return mapper.toDto(get(id));
    }

    @Override
    @Transactional
    public CategoryResponseDto create(CategoryRequestDto dto) {
        if (categoryRepository.existsByName(dto.name(), null)) {
            throw new BusinessException("Ya existe una categoría con el nombre '" + dto.name() + "'");
        }
        Category category = new Category();
        mapper.updateCategory(dto, category);
        category.setName(dto.name().trim().toUpperCase());
        categoryRepository.persist(category);
        return mapper.toDto(category);
    }

    @Override
    @Transactional
    public CategoryResponseDto update(Long id, CategoryRequestDto dto) {
        Category category = get(id);
        if (categoryRepository.existsByName(dto.name(), id)) {
            throw new BusinessException("Ya existe una categoría con el nombre '" + dto.name() + "'");
        }
        mapper.updateCategory(dto, category);
        category.setName(dto.name().trim().toUpperCase());
        return mapper.toDto(category);
    }

    @Override
    @Transactional
    public void delete(Long id) {
        Category category = get(id);
        if (baleRepository.count("category.id", id) > 0) {
            throw new BusinessException("La categoría tiene fardos asociados; desactívala en lugar de eliminarla");
        }
        categoryRepository.delete(category);
    }

    private Category get(Long id) {
        return categoryRepository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Categoría no encontrada: " + id));
    }
}
