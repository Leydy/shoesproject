package pe.shoesproject.catalog.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.catalog.application.dto.TaxAffectationDtos.TaxAffectationRequest;
import pe.shoesproject.catalog.application.dto.TaxAffectationDtos.TaxAffectationResponse;
import pe.shoesproject.catalog.domain.services.TaxAffectationService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Tipos de afectación del IGV (SUNAT Catálogo N.° 07): todos lo leen, solo el superadministrador lo cambia. */
@Path("/api/v1/tax-affectations")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Afectación IGV (SUNAT)")
public class TaxAffectationController {

    @Inject
    TaxAffectationService service;

    @GET
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR, Roles.SUPERADMIN})
    public ApiResponse<List<TaxAffectationResponse>> list(@QueryParam("active") @DefaultValue("false") boolean onlyActive) {
        return ApiResponse.success("Tipos de afectación IGV", service.findAll(onlyActive));
    }

    @POST
    @RolesAllowed(Roles.SUPERADMIN)
    public Response create(@Valid TaxAffectationRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Afectación creada", service.create(dto))).build();
    }

    @PUT
    @Path("/{code}")
    @RolesAllowed(Roles.SUPERADMIN)
    public ApiResponse<TaxAffectationResponse> update(@PathParam("code") String code, @Valid TaxAffectationRequest dto) {
        return ApiResponse.success("Afectación actualizada", service.update(code, dto));
    }
}
