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

    @Inject
    pe.shoesproject.inventory.domain.services.StockService stock;

    /** Próximos códigos de lote automáticos (L-000001…), para proponerlos al registrar una compra. */
    @GET
    @Path("/next-codes")
    public ApiResponse<List<String>> nextCodes(@QueryParam("count") @DefaultValue("1") int count) {
        return ApiResponse.success("Códigos de lote", stock.nextLotCodes(count));
    }

    @GET
    public ApiResponse<List<LotRow>> list(@QueryParam("baleId") Long baleId, @QueryParam("onlyWithStock") boolean onlyWithStock) {
        return ApiResponse.success("Lotes", service.list(baleId, onlyWithStock));
    }

    /** ¿Ya existe un lote con ese código? (para validarlo mientras se escribe) */
    @GET
    @Path("/check-code")
    public ApiResponse<Boolean> checkCode(@QueryParam("code") String code) {
        boolean taken = code != null && !code.isBlank() && stock.lotCodeTaken(code, -1L);
        return ApiResponse.success(taken ? "El lote ya existe" : "Disponible", taken);
    }

    /** Lotes que se pueden vender del fardo en esta tienda (el primero es el que debe salir antes). */
    @GET
    @Path("/for-sale")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<LotService.SaleLot>> forSale(@QueryParam("baleId") Long baleId) {
        return ApiResponse.success("Lotes", service.forSale(baleId));
    }

    @GET
    @Path("/{id}/trace")
    public ApiResponse<List<LotTrace>> trace(@PathParam("id") Long id) {
        return ApiResponse.success("Salidas del lote", service.trace(id));
    }
}
