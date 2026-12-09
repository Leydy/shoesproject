package pe.shoesproject.sales.domain.services;

import pe.shoesproject.sales.application.dto.OrderRequestDto;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.domain.entities.OrderChannel;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.shared.response.PageResponse;

public interface OrderService {
    PageResponse<OrderResponseDto> search(OrderStatus status, Long customerId, int page, int size);

    OrderResponseDto findById(Long id);

    /** Registra el pedido, valida y descuenta stock, y calcula el total. */
    default OrderResponseDto create(OrderRequestDto dto) {
        return create(dto, OrderChannel.TIENDA);
    }

    /** Igual que {@link #create(OrderRequestDto)} indicando el canal (TIENDA o WEB). */
    OrderResponseDto create(OrderRequestDto dto, OrderChannel channel);

    /** Pedido por código (para el seguimiento público). */
    java.util.Optional<OrderResponseDto> findByCode(String code);

    /** Cambia el estado respetando las transiciones; al cancelar devuelve el stock. */
    OrderResponseDto changeStatus(Long id, pe.shoesproject.sales.application.dto.StatusChangeDto dto);
}
