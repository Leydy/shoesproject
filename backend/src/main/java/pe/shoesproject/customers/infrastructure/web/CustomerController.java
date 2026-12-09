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

    @Inject
    pe.shoesproject.customers.domain.services.CustomerListService list;

    @Inject
    pe.shoesproject.shared.lookup.DocumentLookupService lookup;

    /** Busca un cliente por DNI/RUC: en la base local y, si no está, en SUNAT (y lo registra). */
    @POST
    @Path("/lookup/{document}")
    @Consumes(MediaType.WILDCARD)
    public ApiResponse<pe.shoesproject.shared.lookup.LookupResult<CustomerResponseDto>> lookup(@PathParam("document") String document) {
        var r = lookup.customer(document);
        return ApiResponse.success(r.message(), r);
    }

    @GET
    public ApiResponse<PageResponse<CustomerResponseDto>> search(
            @QueryParam("q") String q,
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        return ApiResponse.success("Clientes", service.search(q, page, Math.min(size, 100)));
    }

    /** Lista paginada con filtros: q, type (RUC|DNI), active, balance y orders (WITH|WITHOUT); sort (fullName|documentNumber|createdAt). */
    @GET
    @Path("/page")
    public ApiResponse<PageResponse<pe.shoesproject.customers.domain.services.CustomerListService.CustomerRow>> page(
            @QueryParam("q") String q, @QueryParam("type") String type, @QueryParam("active") Boolean active,
            @QueryParam("balance") String balance, @QueryParam("orders") String orders,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("fullName") String sort, @QueryParam("dir") @DefaultValue("asc") String dir) {
        var f = new pe.shoesproject.customers.domain.services.CustomerListService.CustomerFilter(q, type, active, balance, orders);
        return ApiResponse.success("Clientes", list.page(f, page, size, sort, dir));
    }

    @GET
    @Path("/stats")
    public ApiResponse<pe.shoesproject.customers.domain.services.CustomerListService.CustomerStats> stats() {
        return ApiResponse.success("Indicadores de clientes", list.stats());
    }

    @DELETE
    @Path("/{id}")
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        list.delete(id);
        return ApiResponse.success("Cliente eliminado", null);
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
