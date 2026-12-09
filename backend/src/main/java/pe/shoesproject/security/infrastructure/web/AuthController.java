package pe.shoesproject.security.infrastructure.web;

import io.quarkus.security.Authenticated;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.application.dto.AuthResponseDto;
import pe.shoesproject.security.application.dto.ChangePasswordDto;
import pe.shoesproject.security.application.dto.LoginRequestDto;
import pe.shoesproject.security.application.dto.MenuDto;
import pe.shoesproject.security.domain.services.AuthService;
import pe.shoesproject.security.domain.services.MenuService;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

@Path("/api/v1/auth")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Autenticación")
public class AuthController {

    @Inject
    AuthService authService;

    @Inject
    MenuService menuService;

    @Inject
    JsonWebToken jwt;

    @Inject
    pe.shoesproject.security.domain.services.AccessGuard access;

    @POST
    @Path("/login")
    @PermitAll
    public ApiResponse<AuthResponseDto> login(@Valid LoginRequestDto dto) {
        return ApiResponse.success("Sesión iniciada", authService.login(dto));
    }

    @GET
    @Path("/me")
    @Authenticated
    public ApiResponse<AuthResponseDto.UserDto> me() {
        return ApiResponse.success("Usuario actual", authService.me(jwt.getName()));
    }

    /** Menú lateral según los roles asignados al usuario (sin los niveles derivados). */
    @GET
    @Path("/menu")
    @Authenticated
    public ApiResponse<List<MenuDto>> menu() {
        return ApiResponse.success("Menú", menuService.menuForRoles(access.realRoles()));
    }

    @PUT
    @Path("/password")
    @Authenticated
    public ApiResponse<Void> changePassword(@Valid ChangePasswordDto dto) {
        authService.changePassword(jwt.getName(), dto);
        return ApiResponse.success("Contraseña actualizada", null);
    }
}
