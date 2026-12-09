package pe.shoesproject.security.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.application.dto.RoleModulesDto;
import pe.shoesproject.security.application.dto.RoleRequestDto;
import pe.shoesproject.security.application.dto.RoleResponseDto;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.services.RoleService;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

@Path("/api/v1/roles")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.SUPERADMIN)
@Tag(name = "Roles y accesos")
public class RoleController {

    @Inject
    RoleService service;

    @Inject
    io.quarkus.security.identity.SecurityIdentity identity;

    /** El admin de una empresa también lo usa para asignar roles a sus usuarios (sin ver SUPERADMIN). */
    @GET
    @RolesAllowed({Roles.SUPERADMIN, Roles.ADMIN})
    public ApiResponse<List<RoleResponseDto>> list() {
        List<RoleResponseDto> roles = service.findAll();
        if (!identity.hasRole(Roles.SUPERADMIN)) {
            roles = roles.stream().filter(r -> !Roles.SUPERADMIN.equals(r.code())).toList();
        }
        return ApiResponse.success("Roles", roles);
    }

    @GET
    @Path("/{id}")
    public ApiResponse<RoleResponseDto> get(@PathParam("id") Long id) {
        return ApiResponse.success("Rol", service.findById(id));
    }

    @POST
    public Response create(@Valid RoleRequestDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Rol creado", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    public ApiResponse<RoleResponseDto> update(@PathParam("id") Long id, @Valid RoleRequestDto dto) {
        return ApiResponse.success("Rol actualizado", service.update(id, dto));
    }

    @DELETE
    @Path("/{id}")
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Rol eliminado", null);
    }

    /** Accesos del rol: ids de las opciones de menú asignadas. */
    @GET
    @Path("/{id}/modules")
    public ApiResponse<List<Long>> modules(@PathParam("id") Long id) {
        return ApiResponse.success("Accesos del rol", service.findModuleIds(id));
    }

    @PUT
    @Path("/{id}/modules")
    public ApiResponse<List<Long>> updateModules(@PathParam("id") Long id, @Valid RoleModulesDto dto) {
        return ApiResponse.success("Accesos actualizados", service.updateModules(id, dto));
    }
}
