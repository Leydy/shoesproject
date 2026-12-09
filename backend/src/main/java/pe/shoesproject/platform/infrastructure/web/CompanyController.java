package pe.shoesproject.platform.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.platform.application.dto.PlatformDtos.*;
import pe.shoesproject.platform.domain.services.CompanyResetService;
import pe.shoesproject.platform.domain.services.CompanyService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Mi empresa: datos que salen en la tienda y en los comprobantes, y sus sucursales. */
@Path("/api/v1/company")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Mi empresa")
public class CompanyController {

    @Inject
    CompanyService service;

    @Inject
    CompanyResetService reset;

    @Inject
    pe.shoesproject.security.domain.services.AccessGuard access;

    @Inject
    org.eclipse.microprofile.jwt.JsonWebToken jwt;

    @GET
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<CompanyProfile> get() {
        return ApiResponse.success("Empresa", service.profile());
    }

    @PUT
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<CompanyProfile> update(@Valid CompanySettings dto) {
        return ApiResponse.success("Datos guardados", service.update(dto));
    }

    @GET
    @Path("/branches")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<BranchResponse>> branches() {
        return ApiResponse.success("Sucursales", service.branches());
    }

    @POST
    @Path("/branches")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<BranchResponse> createBranch(@Valid BranchRequest dto) {
        return ApiResponse.success("Sucursal creada", service.createBranch(dto));
    }

    @PUT
    @Path("/branches/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<BranchResponse> updateBranch(@PathParam("id") Long id, @Valid BranchRequest dto) {
        return ApiResponse.success("Sucursal actualizada", service.updateBranch(id, dto));
    }

    public record ResetDataRequest(
            @jakarta.validation.constraints.NotNull CompanyResetService.Scope scope,
            @jakarta.validation.constraints.NotBlank String confirmName,
            @jakarta.validation.constraints.NotBlank String password) {
    }

    /**
     * Pase a producción: borra los datos de prueba de esta empresa (ver {@link CompanyResetService}). Solo el rol ADMIN
     * real de la empresa (no un rol propio con nivel de administrador), confirmando nombre de la empresa y contraseña.
     */
    @POST
    @Path("/reset-data")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<CompanyResetService.ResetResult> resetData(@Valid ResetDataRequest dto) {
        if (!access.realRoles().contains(Roles.ADMIN)) {
            throw new io.quarkus.security.ForbiddenException("Solo el Administrador de la empresa puede pasarla a producción");
        }
        var result = reset.reset(jwt.getName(), dto.scope(), dto.confirmName(), dto.password());
        return ApiResponse.success("Datos de prueba borrados: la empresa quedó lista para producción", result);
    }

    public record TaxRegimeRequest(@jakarta.validation.constraints.NotNull pe.shoesproject.platform.domain.entities.TaxRegime taxRegime) {
    }

    @PUT
    @Path("/tax-regime")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<CompanyProfile> taxRegime(@Valid TaxRegimeRequest dto) {
        return ApiResponse.success("Régimen actualizado", service.setTaxRegime(dto.taxRegime()));
    }
}
