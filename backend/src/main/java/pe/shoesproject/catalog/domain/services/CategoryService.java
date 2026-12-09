package pe.shoesproject.catalog.domain.services;

import pe.shoesproject.catalog.application.dto.CategoryRequestDto;
import pe.shoesproject.catalog.application.dto.CategoryResponseDto;

import java.util.List;

public interface CategoryService {
    List<CategoryResponseDto> findAll(boolean onlyActive);

    CategoryResponseDto findById(Long id);

    CategoryResponseDto create(CategoryRequestDto dto);

    CategoryResponseDto update(Long id, CategoryRequestDto dto);

    void delete(Long id);
}
