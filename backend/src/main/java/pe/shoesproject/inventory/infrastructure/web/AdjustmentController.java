package pe.shoesproject.inventory.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.inventory.application.dto.AdjustmentDtos.*;
import pe.shoesproject.inventory.domain.services.AdjustmentService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;
import pe.shoesproject.shared.response.PageResponse;

import java.time.LocalDate;
import java.util.List;

/** Ajustes de inventario: ingresos sin compra y salidas sin venta (sin pagos). */
@Path("/api/v1/stock-adjustments")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "Ajustes de inventario")
public class AdjustmentController {

    @Inject
    AdjustmentService service;

    @GET
    public ApiResponse<PageResponse<AdjustmentResponse>> page(
            @QueryParam("q") String q, @QueryParam("direction") String direction, @QueryParam("reason") String reason,
            @QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to,
            @QueryParam("page") @DefaultValue("0") int page, @QueryParam("size") @DefaultValue("10") int size,
            @QueryParam("sort") @DefaultValue("date") String sort, @QueryParam("dir") @DefaultValue("desc") String dir) {
        return ApiResponse.success("Ajustes", service.page(q, direction, reason, from, to, page, size, sort, dir));
    }

    @GET
    @Path("/stats")
    public ApiResponse<AdjustmentStats> stats(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Indicadores de ajustes", service.stats(from, to));
    }

    @GET
    @Path("/reasons")
    public ApiResponse<List<Reason>> reasons() {
        return ApiResponse.success("Motivos", service.reasons());
    }

    @GET
    @Path("/{id}")
    public ApiResponse<AdjustmentResponse> get(@PathParam("id") Long id) {
        return ApiResponse.success("Ajuste", service.get(id));
    }

    @POST
    public Response create(@Valid AdjustmentRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Ajuste registrado", service.create(dto))).build();
    }
}
