package pe.shoesproject.sales.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.sales.application.dto.DocumentSeriesDtos.SeriesRequest;
import pe.shoesproject.sales.application.dto.DocumentSeriesDtos.SeriesResponse;
import pe.shoesproject.sales.domain.services.DocumentSeriesService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

@Path("/api/v1/document-series")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Series de comprobantes")
public class DocumentSeriesController {

    @Inject
    DocumentSeriesService service;

    @GET
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<SeriesResponse>> list() {
        return ApiResponse.success("Series", service.list());
    }

    @POST
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<SeriesResponse> create(@Valid SeriesRequest dto) {
        return ApiResponse.success("Serie creada", service.create(dto));
    }

    @PUT
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<SeriesResponse> update(@PathParam("id") Long id, @Valid SeriesRequest dto) {
        return ApiResponse.success("Serie actualizada", service.update(id, dto));
    }
}
