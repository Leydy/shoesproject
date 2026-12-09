package pe.shoesproject.payments.infrastructure.web;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.validation.Valid;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.payments.application.dto.PaymentMethodDtos.*;
import pe.shoesproject.payments.domain.services.PaymentMethodService;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.List;

/** Formas de pago de la empresa (mantenimiento) y verificación de n.° de operación. */
@Path("/api/v1/payment-methods")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@Tag(name = "Formas de pago")
public class PaymentMethodController {

    @Inject
    PaymentMethodService service;

    @GET
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<List<PaymentMethodResponse>> list(@QueryParam("active") @DefaultValue("false") boolean onlyActive) {
        return ApiResponse.success("Formas de pago", service.findAll(onlyActive));
    }

    @GET
    @Path("/check-reference")
    @RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
    public ApiResponse<ReferenceCheck> checkReference(@QueryParam("methodId") Long methodId,
                                                      @QueryParam("reference") String reference) {
        return ApiResponse.success("Verificación", service.checkReference(methodId, reference));
    }

    @POST
    @RolesAllowed(Roles.ADMIN)
    public Response create(@Valid PaymentMethodRequest dto) {
        return Response.status(Response.Status.CREATED)
                .entity(ApiResponse.success("Forma de pago creada", service.save(null, dto))).build();
    }

    @PUT
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<PaymentMethodResponse> update(@PathParam("id") Long id, @Valid PaymentMethodRequest dto) {
        return ApiResponse.success("Forma de pago actualizada", service.save(id, dto));
    }

    @DELETE
    @Path("/{id}")
    @RolesAllowed(Roles.ADMIN)
    public ApiResponse<Void> delete(@PathParam("id") Long id) {
        service.delete(id);
        return ApiResponse.success("Forma de pago eliminada", null);
    }
}
