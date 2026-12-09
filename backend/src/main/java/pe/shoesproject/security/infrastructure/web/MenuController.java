package pe.shoesproject.security.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.application.dto.MenuGroupDto;
import pe.shoesproject.security.application.dto.MenuOptionDto;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.services.MenuService;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Mantenimiento de grupos ({@code parent_modules}) y opciones ({@code modules}) del menú. */
@Path("/api/v1/menu")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.SUPERADMIN)
@Tag(name = "Menú")
public class MenuController {

    @Inject
    MenuService service;

    // ---- grupos
    @GET
    @Path("/groups")
    public ApiResponse<List<MenuGroupDto>> groups() {
        return ApiResponse.success("Grupos del menú", service.findGroups());
    }

    @POST
    @Path("/groups")
    public Response createGroup(@Valid MenuGroupDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Grupo creado", service.saveGroup(null, dto)))
                .build();
    }

    @PUT
    @Path("/groups/{id}")
    public ApiResponse<MenuGroupDto> updateGroup(@PathParam("id") Long id, @Valid MenuGroupDto dto) {
        return ApiResponse.success("Grupo actualizado", service.saveGroup(id, dto));
    }

    @DELETE
    @Path("/groups/{id}")
    public ApiResponse<Void> deleteGroup(@PathParam("id") Long id) {
        service.deleteGroup(id);
        return ApiResponse.success("Grupo eliminado", null);
    }

    // ---- opciones
    @GET
    @Path("/options")
    public ApiResponse<List<MenuOptionDto>> options() {
        return ApiResponse.success("Opciones del menú", service.findOptions());
    }

    @POST
    @Path("/options")
    public Response createOption(@Valid MenuOptionDto dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Opción creada", service.saveOption(null, dto)))
                .build();
    }

    @PUT
    @Path("/options/{id}")
    public ApiResponse<MenuOptionDto> updateOption(@PathParam("id") Long id, @Valid MenuOptionDto dto) {
        return ApiResponse.success("Opción actualizada", service.saveOption(id, dto));
    }

    @DELETE
    @Path("/options/{id}")
    public ApiResponse<Void> deleteOption(@PathParam("id") Long id) {
        service.deleteOption(id);
        return ApiResponse.success("Opción eliminada", null);
    }
}
