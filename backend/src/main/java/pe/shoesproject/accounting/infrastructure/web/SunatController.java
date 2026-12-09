package pe.shoesproject.accounting.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.accounting.domain.services.SunatService;
import pe.shoesproject.accounting.domain.services.SunatService.MonthlyTax;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.response.ApiResponse;

import java.time.LocalDate;

@Path("/api/v1/sunat")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed(Roles.ADMIN)
@Tag(name = "SUNAT")
public class SunatController {

    @Inject
    SunatService service;

    /** Resumen del mes para el Formulario 621 (por defecto, el mes anterior: el que se declara ahora). */
    @GET
    @Path("/monthly")
    public ApiResponse<MonthlyTax> monthly(@QueryParam("year") Integer year, @QueryParam("month") Integer month) {
        LocalDate previous = LocalDate.now().minusMonths(1);
        int y = year != null ? year : previous.getYear();
        int m = month != null ? month : previous.getMonthValue();
        if (m < 1 || m > 12 || y < 2000 || y > 2100) {
            throw new BusinessException("Periodo inválido");
        }
        return ApiResponse.success("Resumen SUNAT", service.monthly(y, m));
    }
}
