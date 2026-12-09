package pe.shoesproject.catalog.domain.services;

import pe.shoesproject.catalog.application.dto.BaleRequestDto;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.shared.response.PageResponse;

public interface BaleService {
    PageResponse<BaleResponseDto> search(String q, Long categoryId, BaleGrade grade, boolean onlyActive, int page, int size);

    BaleResponseDto findById(Long id);

    BaleResponseDto create(BaleRequestDto dto);

    BaleResponseDto update(Long id, BaleRequestDto dto);

    void delete(Long id);

    /** Lo encontrado al escanear: el fardo y, si se escaneó un lote, ese lote. */
    record ScanResult(BaleResponseDto bale, Long lotId, String lotCode, String matchedBy) {
    }

    /** Busca por código de barras, código del fardo o código de lote. */
    ScanResult scan(String code);
}
