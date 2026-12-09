package pe.shoesproject.inventory.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.inventory.application.dto.StockDtos.*;
import pe.shoesproject.inventory.domain.services.StockService;
import pe.shoesproject.platform.domain.services.BranchContext;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Stock por sucursal y traslados entre sucursales. */
@Path("/api/v1/stock")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Stock por sucursal")
public class StockController {

    @Inject
    StockService service;

    @Inject
    BranchContext branch;

    /** Stock de la sucursal en la que se trabaja. */
    @GET
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<BranchStockRow>> stock() {
        return ApiResponse.success("Stock de la sucursal", service.list(branch.id()));
    }

    @GET
    @Path("/all")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<List<BranchStockRow>> allBranches() {
        return ApiResponse.success("Stock por sucursal", service.list(null));
    }

    @GET
    @Path("/transfers")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<List<TransferResponse>> transfers() {
        return ApiResponse.success("Traslados", service.transfers());
    }

    @POST
    @Path("/transfers")
    @RolesAllowed(Roles.ADMIN)
    public Response transfer(@Valid TransferRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Traslado registrado", service.transfer(dto))).build();
    }
}
