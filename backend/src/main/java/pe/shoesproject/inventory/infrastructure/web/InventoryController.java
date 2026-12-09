package pe.shoesproject.inventory.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.inventory.application.dto.InventoryDtos.*;
import pe.shoesproject.inventory.domain.services.InventoryService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Kardex valorizado, saldo inicial, ajustes, inventario valorizado y utilidad (solo ADMIN). */
@Path("/api/v1/inventory")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Inventario y kardex")
public class InventoryController {

    @Inject
    InventoryService service;

    @GET
    @Path("/kardex/{baleId}")
    public ApiResponse<Kardex> kardex(@PathParam("baleId") Long baleId,
                                      @QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Kardex valorizado", service.kardex(baleId, from, to));
    }

    @POST
    @Path("/opening")
    public ApiResponse<KardexLine> opening(@Valid OpeningRequest dto) {
        return ApiResponse.success("Saldo inicial registrado", service.open(dto));
    }

    @POST
    @Path("/adjustments")
    public ApiResponse<KardexLine> adjust(@Valid AdjustmentRequest dto) {
        return ApiResponse.success("Ajuste registrado", service.adjust(dto));
    }

    @GET
    @Path("/valuation")
    public ApiResponse<Valuation> valuation() {
        return ApiResponse.success("Inventario valorizado", service.valuation());
    }

    @GET
    @Path("/profit")
    public ApiResponse<Profit> profit(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Utilidad bruta", service.profit(from, to));
    }

    /** Utilidad por producto y por lote en un periodo (ventas sin IGV). */
    @GET
    @Path("/profit-report")
    public ApiResponse<ProfitReport> profitReport(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Utilidad", service.profitReport(from, to));
    }

    /** Inventario por lote (con costo y vencimiento). */
    @GET
    @Path("/lots")
    public ApiResponse<List<LotStockRow>> stockByLot(@QueryParam("all") @DefaultValue("false") boolean all) {
        return ApiResponse.success("Inventario por lote", service.stockByLot(!all));
    }
}
