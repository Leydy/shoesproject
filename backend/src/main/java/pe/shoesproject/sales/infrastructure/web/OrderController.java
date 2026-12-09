package pe.shoesproject.sales.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.sales.application.dto.OrderRequestDto;
import pe.shoesproject.sales.application.dto.OrderResponseDto;
import pe.shoesproject.sales.application.dto.StatusChangeDto;
import pe.shoesproject.sales.domain.entities.OrderStatus;
import pe.shoesproject.sales.domain.services.OrderService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

@Path("/api/v1/orders")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Pedidos")
public class OrderController {

    @Inject
    OrderService service;

    @GET
    public ApiResponse<PageResponse<OrderResponseDto>> search(
            @QueryParam("status") OrderStatus status,
            @QueryParam("customerId") Long customerId,
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        return ApiResponse.success("Pedidos", service.search(status, customerId, page, Math.min(size, 100)));
    }

    @GET
    @Path("/{id}")
    public ApiResponse<OrderResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Pedido", service.findById(id));
    }

    @POST
    public Response create(@Valid OrderRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Pedido registrado", service.create(dto)))
                .build();
    }

    @PATCH
    @Path("/{id}/status")
    public ApiResponse<OrderResponseDto> changeStatus(@PathParam("id") Long id, @Valid StatusChangeDto dto) {
        return ApiResponse.success("Estado actualizado", service.changeStatus(id, dto));
    }
}
