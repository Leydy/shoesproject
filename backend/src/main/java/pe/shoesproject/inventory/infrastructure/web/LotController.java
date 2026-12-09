package pe.shoesproject.inventory.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.inventory.domain.services.LotService;
import pe.shoesproject.inventory.domain.services.LotService.LotRow;
import pe.shoesproject.inventory.domain.services.LotService.LotTrace;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Lotes: stock por lote y sucursal, vencimientos y a quién se vendió (solo ADMIN). */
@Path("/api/v1/lots")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Lotes")
public class LotController {

    @Inject
    LotService service;

    @GET
    public ApiResponse<List<LotRow>> list(@QueryParam("baleId") Long baleId, @QueryParam("onlyWithStock") boolean onlyWithStock) {
        return ApiResponse.success("Lotes", service.list(baleId, onlyWithStock));
    }

    @GET
    @Path("/{id}/trace")
    public ApiResponse<List<LotTrace>> trace(@PathParam("id") Long id) {
        return ApiResponse.success("Salidas del lote", service.trace(id));
    }
}
