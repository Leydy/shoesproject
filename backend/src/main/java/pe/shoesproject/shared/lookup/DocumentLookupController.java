package pe.shoesproject.shared.lookup;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.openapi.annotations.tags.Tag;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.shared.response.ApiResponse;

/** Consulta un RUC o DNI en SUNAT para completar un formulario (no registra nada). */
@Path("/api/v1/document-lookup")
@Produces(MediaType.APPLICATION_JSON)
@RolesAllowed({Roles.ADMIN, Roles.VENDEDOR})
@Tag(name = "Consulta RUC/DNI")
public class DocumentLookupController {

    @Inject
    DocumentLookupService service;

    @GET
    @Path("/{document}")
    public ApiResponse<LookupResult<Void>> consult(@PathParam("document") String document) {
        var r = service.consult(document);
        return ApiResponse.success(r.message(), r);
    }
}
