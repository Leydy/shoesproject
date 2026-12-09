package pe.shoesproject.customers.domain.services;

import pe.shoesproject.customers.application.dto.CustomerRequestDto;
import pe.shoesproject.customers.application.dto.CustomerResponseDto;
import pe.shoesproject.shared.response.PageResponse;

public interface CustomerService {
    PageResponse<CustomerResponseDto> search(String q, int page, int size);

    CustomerResponseDto findById(Long id);

    CustomerResponseDto create(CustomerRequestDto dto);

    CustomerResponseDto update(Long id, CustomerRequestDto dto);

    /** Cliente con ese DNI/RUC en la empresa actual, o null. */
    CustomerResponseDto findByDocument(String documentNumber);
}
