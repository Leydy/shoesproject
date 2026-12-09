package pe.shoesproject.customers.domain.services.impl;

import io.quarkus.hibernate.orm.panache.PanacheQuery;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import pe.shoesproject.customers.application.dto.CustomerRequestDto;
import pe.shoesproject.customers.application.dto.CustomerResponseDto;
import pe.shoesproject.customers.application.mapper.CustomerMapper;
import pe.shoesproject.customers.domain.entities.Customer;
import pe.shoesproject.customers.domain.repositories.CustomerRepository;
import pe.shoesproject.customers.domain.services.CustomerService;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.PageResponse;

@ApplicationScoped
public class CustomerServiceImpl implements CustomerService {

    @Inject
    CustomerRepository repository;

    @Inject
    CustomerMapper mapper;

    @Override
    public PageResponse<CustomerResponseDto> search(String q, int page, int size) {
        PanacheQuery<Customer> query = repository.search(q, page, size);
        return new PageResponse<>(mapper.toDtos(query.list()), page, size, query.count(), query.pageCount());
    }

    @Override
    public CustomerResponseDto findById(Long id) {
        return mapper.toDto(get(id));
    }

    @Override
    public CustomerResponseDto findByDocument(String documentNumber) {
        Customer c = repository.find("documentNumber", documentNumber).firstResult();
        return c == null ? null : mapper.toDto(c);
    }

    @Override
    @Transactional
    public CustomerResponseDto create(CustomerRequestDto dto) {
        if (repository.existsByDocument(dto.documentNumber(), null)) {
            throw new BusinessException("Ya existe un cliente con el documento " + dto.documentNumber());
        }
        Customer customer = new Customer();
        mapper.update(dto, customer);
        repository.persist(customer);
        return mapper.toDto(customer);
    }

    @Override
    @Transactional
    public CustomerResponseDto update(Long id, CustomerRequestDto dto) {
        Customer customer = get(id);
        if (repository.existsByDocument(dto.documentNumber(), id)) {
            throw new BusinessException("Ya existe un cliente con el documento " + dto.documentNumber());
        }
        mapper.update(dto, customer);
        return mapper.toDto(customer);
    }

    private Customer get(Long id) {
        return repository.findByIdOptional(id)
                .orElseThrow(() -> new NotFoundException("Cliente no encontrado: " + id));
    }
}
