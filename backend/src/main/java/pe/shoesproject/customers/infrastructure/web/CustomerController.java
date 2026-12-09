package pe.shoesproject.customers.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.customers.application.dto.CustomerRequestDto;
import pe.shoesproject.customers.application.dto.CustomerResponseDto;
import pe.shoesproject.customers.domain.services.CustomerService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

@Path("/api/v1/customers")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Clientes")
public class CustomerController {

    @Inject
    CustomerService service;

    @GET
    public ApiResponse<PageResponse<CustomerResponseDto>> search(
            @QueryParam("q") String q,
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        return ApiResponse.success("Clientes", service.search(q, page, Math.min(size, 100)));
    }

    @GET
    @Path("/{id}")
    public ApiResponse<CustomerResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Cliente", service.findById(id));
    }

    @POST
    public Response create(@Valid CustomerRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Cliente creado", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    public ApiResponse<CustomerResponseDto> update(@PathParam("id") Long id, @Valid CustomerRequestDto dto) {
        return ApiResponse.success("Cliente actualizado", service.update(id, dto));
    }
}
