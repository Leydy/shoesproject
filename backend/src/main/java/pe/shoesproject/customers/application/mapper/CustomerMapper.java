package pe.shoesproject.customers.application.mapper;

import org.mapstruct.*;
import pe.shoesproject.customers.application.dto.CustomerRequestDto;
import pe.shoesproject.customers.application.dto.CustomerResponseDto;
import pe.shoesproject.customers.domain.entities.Customer;

import java.util.List;

@Mapper(componentModel = MappingConstants.ComponentModel.CDI)
public interface CustomerMapper {

    CustomerResponseDto toDto(Customer customer);

    List<CustomerResponseDto> toDtos(List<Customer> customers);

    @Mapping(target = "id", ignore = true)
    @BeanMapping(nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
    void update(CustomerRequestDto dto, @MappingTarget Customer customer);
}
