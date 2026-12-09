package pe.shoesproject.catalog.application.mapper;

import org.mapstruct.*;
import pe.shoesproject.catalog.application.dto.BaleRequestDto;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.application.dto.CategoryRequestDto;
import pe.shoesproject.catalog.application.dto.CategoryResponseDto;
import pe.shoesproject.catalog.domain.entities.Bale;
import pe.shoesproject.catalog.domain.entities.Category;

import java.util.List;

@Mapper(componentModel = MappingConstants.ComponentModel.CDI)
public interface CatalogMapper {

    CategoryResponseDto toDto(Category category);

    List<CategoryResponseDto> toCategoryDtos(List<Category> categories);

    @Mapping(target = "id", ignore = true)
    @BeanMapping(nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
    void updateCategory(CategoryRequestDto dto, @MappingTarget Category category);

    @Mapping(target = "categoryId", source = "category.id")
    @Mapping(target = "categoryName", source = "category.name")
    @Mapping(target = "storePrice", ignore = true)
    @Mapping(target = "minPrice", ignore = true)
    BaleResponseDto toDto(Bale bale);

    List<BaleResponseDto> toBaleDtos(List<Bale> bales);

    @Mapping(target = "id", ignore = true)
    @Mapping(target = "category", ignore = true)
    @BeanMapping(nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
    void updateBale(BaleRequestDto dto, @MappingTarget Bale bale);
}
