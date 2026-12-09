package pe.shoesproject.pricing.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.pricing.application.dto.PricingDtos.*;
import pe.shoesproject.pricing.domain.services.PriceListService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Listas de precios de venta con vigencia por fechas y grilla de precios por producto y lote. */
@Path("/api/v1/price-lists")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Listas de precios")
public class PriceListController {

    @Inject
    PriceListService service;

    @GET
    public ApiResponse<List<PriceListRow>> list() {
        return ApiResponse.success(null, service.list());
    }

    @POST
    public ApiResponse<PriceListRow> create(@Valid PriceListRequest dto) {
        return ApiResponse.success("Lista de precios creada", service.create(dto));
    }

    @PUT
    @Path("/{id}")
    public ApiResponse<PriceListRow> update(@PathParam("id") Long id, @Valid PriceListRequest dto) {
        return ApiResponse.success("Lista de precios actualizada", service.update(id, dto));
    }

    @DELETE
    @Path("/{id}")
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Lista de precios eliminada", null);
    }

    /** Productos y lotes con sus costos de compra y el precio de esta lista. */
    @GET
    @Path("/{id}/grid")
    public ApiResponse<PriceGrid> grid(@PathParam("id") Long id) {
        return ApiResponse.success(null, service.grid(id));
    }

    @PUT
    @Path("/{id}/prices")
    public ApiResponse<SavePricesResult> save(@PathParam("id") Long id, @Valid SavePricesRequest dto) {
        return ApiResponse.success("Precios guardados", service.save(id, dto));
    }

    /** Precio que rige para un producto (y lote) en una fecha. */
    @GET
    @Path("/effective")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<EffectivePrice> effective(@QueryParam("baleId") Long baleId, @QueryParam("lotId") Long lotId,
                                                 @QueryParam("date") LocalDate date) {
        return ApiResponse.success(null, service.effective(baleId, lotId, date));
    }

    /** Todos los precios asignados al producto hoy, del más caro al más barato (para elegir al vender). */
    @GET
    @Path("/options")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<PriceOption>> options(@QueryParam("baleId") Long baleId, @QueryParam("date") LocalDate date) {
        return ApiResponse.success(null, service.options(baleId, date));
    }
}
