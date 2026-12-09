package pe.shoesproject.security.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.application.dto.UserRequestDto;
import pe.shoesproject.security.application.dto.UserResponseDto;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.services.UserService;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

@Path("/api/v1/users")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Usuarios")
public class UserController {

    @Inject
    UserService service;

    @Inject
    JsonWebToken jwt;

    @Inject
    pe.shoesproject.security.domain.services.AccessGuard access;

    @GET
    public ApiResponse<List<UserResponseDto>> list(@QueryParam("q") String q) {
        access.require("/admin/users");
        return ApiResponse.success("Usuarios", service.findAll(q));
    }

    @GET
    @Path("/{id}")
    public ApiResponse<UserResponseDto> get(@PathParam("id") Long id) {
        access.require("/admin/users");
        return ApiResponse.success("Usuario", service.findById(id));
    }

    @POST
    public Response create(@Valid UserRequestDto dto) {
        access.require("/admin/users");
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Usuario creado", service.create(dto)))
                .build();
    }

    @PUT
    @Path("/{id}")
    public ApiResponse<UserResponseDto> update(@PathParam("id") Long id, @Valid UserRequestDto dto) {
        access.require("/admin/users");
        return ApiResponse.success("Usuario actualizado", service.update(id, dto, jwt.getName()));
    }

    @DELETE
    @Path("/{id}")
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        access.require("/admin/users");
        service.delete(id, jwt.getName());
        return ApiResponse.success("Usuario eliminado", null);
    }
}
