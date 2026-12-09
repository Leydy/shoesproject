package pe.shoesproject.catalog.infrastructure.web;

import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.catalog.application.dto.BaleRequestDto;
import pe.shoesproject.catalog.application.dto.BaleResponseDto;
import pe.shoesproject.catalog.domain.entities.BaleGrade;
import pe.shoesproject.catalog.domain.services.BaleService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

/** Fardos. Las consultas son públicas (vitrina de la tienda); la edición es solo del ADMIN. */
@Path("/api/v1/bales")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Fardos")
public class BaleController {

    @Inject
    BaleService service;

    @GET
    @PermitAll
    public ApiResponse<PageResponse<BaleResponseDto>> search(
            @QueryParam("q") String q,
            @QueryParam("categoryId") Long categoryId,
            @QueryParam("grade") BaleGrade grade,
            @QueryParam("active") @DefaultValue("false") boolean onlyActive,
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("20") int size) {
        return ApiResponse.success("Fardos", service.search(q, categoryId, grade, onlyActive, page, Math.min(size, 100)));
    }

    @GET
    @Path("/{id}")
    @PermitAll
    public ApiResponse<BaleResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Fardo", service.findById(id));
    }

    @POST
    @RolesAllowed(Roles.ADMIN)
    public Response create(@Valid BaleRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Fardo creado", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<BaleResponseDto> update(@PathParam("id") Long id, @Valid BaleRequestDto dto) {
        return ApiResponse.success("Fardo actualizado", service.update(id, dto));
    }

    @DELETE
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Fardo eliminado", null);
    }
}
