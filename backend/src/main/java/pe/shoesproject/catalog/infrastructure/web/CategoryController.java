package pe.shoesproject.catalog.infrastructure.web;

import jakarta.annotation.security.PermitAll;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.catalog.application.dto.CategoryRequestDto;
import pe.shoesproject.catalog.application.dto.CategoryResponseDto;
import pe.shoesproject.catalog.domain.services.CategoryService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

@Path("/api/v1/categories")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Categorías")
public class CategoryController {

    @Inject
    CategoryService service;

    @GET
    @PermitAll
    public ApiResponse<List<CategoryResponseDto>> list(@QueryParam("active") @DefaultValue("false") boolean onlyActive) {
        return ApiResponse.success("Categorías", service.findAll(onlyActive));
    }

    @GET
    @Path("/{id}")
    @PermitAll
    public ApiResponse<CategoryResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Categoría", service.findById(id));
    }

    @POST
    @RolesAllowed(Roles.ADMIN)
    public Response create(@Valid CategoryRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Categoría creada", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<CategoryResponseDto> update(@PathParam("id") Long id, @Valid CategoryRequestDto dto) {
        return ApiResponse.success("Categoría actualizada", service.update(id, dto));
    }

    @DELETE
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Categoría eliminada", null);
    }
}
