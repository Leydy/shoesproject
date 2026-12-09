package pe.shoesproject.cash.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.cash.application.dto.CashDtos.*;
import pe.shoesproject.cash.domain.services.CashService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;
import java.util.List;

/** Caja: apertura, gastos/ingresos, arqueo y cierre. */
@Path("/api/v1/cash")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Caja")
public class CashController {

    @Inject
    CashService service;

    /** Turno abierto (data = null si la caja está cerrada). */
    @GET
    @Path("/current")
    public ApiResponse<SessionResponse> current() {
        return ApiResponse.success("Caja actual", service.current());
    }

    @POST
    @Path("/open")
    public ApiResponse<SessionResponse> open(@Valid OpenRequest dto) {
        return ApiResponse.success("Caja abierta", service.open(dto));
    }

    @POST
    @Path("/close")
    public ApiResponse<SessionResponse> close(@Valid CloseRequest dto) {
        return ApiResponse.success("Caja cerrada", service.close(dto));
    }

    @POST
    @Path("/movements")
    public ApiResponse<MovementResponse> movement(@Valid MovementRequest dto) {
        return ApiResponse.success("Movimiento registrado", service.manual(dto));
    }

    @POST
    @Path("/movements/{id}/void")
    public ApiResponse<SessionResponse> voidMovement(@PathParam("id") Long id) {
        return ApiResponse.success("Movimiento anulado", service.voidManual(id));
    }

    @GET
    @Path("/sessions")
    public ApiResponse<List<SessionResponse>> history(@QueryParam("from") LocalDate from, @QueryParam("to") LocalDate to) {
        return ApiResponse.success("Historial de caja", service.history(from, to));
    }

    @GET
    @Path("/sessions/{id}")
    public ApiResponse<SessionResponse> session(@PathParam("id") Long id) {
        return ApiResponse.success("Turno de caja", service.session(id));
    }

    /** Reporte de cajas de un día (todas las sucursales si no se indica una) y resumen del mes. */
    @GET
    @Path("/report")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<DayReport> report(@QueryParam("date") LocalDate date, @QueryParam("branchId") Long branchId) {
        return ApiResponse.success("Reporte de cajas", service.dayReport(date, branchId));
    }
}
