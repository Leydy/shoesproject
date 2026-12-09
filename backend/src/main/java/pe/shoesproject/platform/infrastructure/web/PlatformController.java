package pe.shoesproject.platform.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.platform.application.dto.PlatformDtos.*;
import pe.shoesproject.platform.domain.entities.CompanyStatus;
import pe.shoesproject.platform.domain.services.PlatformService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

import java.util.List;

@Path("/api/v1/platform")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.SUPERADMIN)
@Tag(name = "Plataforma (superadmin)")
public class PlatformController {

    @Inject
    PlatformService service;

    @GET
    @Path("/summary")
    public ApiResponse<PlatformSummary> summary() {
        return ApiResponse.success("Resumen", service.summary());
    }

    @GET
    @Path("/plans")
    public ApiResponse<List<PlanResponse>> plans() {
        return ApiResponse.success("Planes", service.plans());
    }

    @POST
    @Path("/plans")
    public ApiResponse<PlanResponse> createPlan(@Valid PlanRequest dto) {
        return ApiResponse.success("Plan creado", service.savePlan(null, dto));
    }

    @PUT
    @Path("/plans/{id}")
    public ApiResponse<PlanResponse> updatePlan(@PathParam("id") Long id, @Valid PlanRequest dto) {
        return ApiResponse.success("Plan actualizado", service.savePlan(id, dto));
    }

    @GET
    @Path("/companies")
    public ApiResponse<List<CompanyResponse>> companies() {
        return ApiResponse.success("Empresas", service.companies());
    }

    /** Empresas paginadas: q, planId, health (OPERATIVA|AL_DIA|POR_VENCER|NO_OPERATIVA|VENCIDA|SUSPENDIDA); sort (tradeName|expiresAt|monthlyPrice|createdAt). */
    @GET
    @Path("/companies/page")
    public ApiResponse<PageResponse<CompanyResponse>> companyPage(
            @QueryParam("q") String q, @QueryParam("planId") Long planId, @QueryParam("health") String health,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("tradeName") String sort, @QueryParam("dir") @DefaultValue("asc") String dir) {
        return ApiResponse.success("Empresas", service.companyPage(q, planId, health, page, size, sort, dir));
    }

    @POST
    @Path("/companies")
    public ApiResponse<CompanyResponse> create(@Valid CompanyCreateRequest dto) {
        return ApiResponse.success("Empresa creada", service.create(dto));
    }

    @PUT
    @Path("/companies/{id}")
    public ApiResponse<CompanyResponse> update(@PathParam("id") Long id, @Valid CompanyUpdateRequest dto) {
        return ApiResponse.success("Empresa actualizada", service.update(id, dto));
    }

    @POST
    @Path("/companies/{id}/renew")
    public ApiResponse<CompanyResponse> renew(@PathParam("id") Long id, @Valid RenewRequest dto) {
        return ApiResponse.success("Suscripción renovada", service.renew(id, dto));
    }

    @POST
    @Path("/companies/{id}/suspend")
    public ApiResponse<CompanyResponse> suspend(@PathParam("id") Long id) {
        return ApiResponse.success("Empresa suspendida", service.setStatus(id, CompanyStatus.SUSPENDIDA));
    }

    @POST
    @Path("/companies/{id}/activate")
    public ApiResponse<CompanyResponse> activate(@PathParam("id") Long id) {
        return ApiResponse.success("Empresa activada", service.setStatus(id, CompanyStatus.ACTIVA));
    }
}
