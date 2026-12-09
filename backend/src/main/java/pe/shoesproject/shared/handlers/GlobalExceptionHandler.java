package pe.shoesproject.shared.handlers;

import io.quarkus.security.AuthenticationFailedException;
import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import jakarta.validation.ConstraintViolationException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;
import org.jboss.logging.Logger;
import org.jboss.resteasy.reactive.server.ServerExceptionMapper;
import pe.shoesproject.shared.exceptions.BusinessException;
import pe.shoesproject.shared.exceptions.NotFoundException;
import pe.shoesproject.shared.response.ApiResponse;

import java.util.stream.Collectors;

public class GlobalExceptionHandler {

    private static final Logger LOG = Logger.getLogger(GlobalExceptionHandler.class);

    @ServerExceptionMapper
    public Response notFound(NotFoundException e) {
        return build(Response.Status.NOT_FOUND, e.getMessage(), "NOT_FOUND");
    }

    @ServerExceptionMapper
    public Response business(BusinessException e) {
        return build(Response.Status.CONFLICT, e.getMessage(), "BUSINESS_RULE");
    }

    @ServerExceptionMapper
    public Response validation(ConstraintViolationException e) {
        String detail = e.getConstraintViolations().stream()
                .map(v -> lastNode(v.getPropertyPath().toString()) + ": " + v.getMessage())
                .collect(Collectors.joining("; "));
        return build(Response.Status.BAD_REQUEST, detail, "VALIDATION");
    }

    @ServerExceptionMapper({UnauthorizedException.class, AuthenticationFailedException.class})
    public Response unauthorized(RuntimeException e) {
        String msg = e.getMessage() != null ? e.getMessage() : "No autenticado";
        return build(Response.Status.UNAUTHORIZED, msg, "UNAUTHORIZED");
    }

    @ServerExceptionMapper
    public Response forbidden(ForbiddenException e) {
        return build(Response.Status.FORBIDDEN, "No tienes permiso para esta acción", "FORBIDDEN");
    }

    @ServerExceptionMapper
    public Response webApplication(WebApplicationException e) {
        return build(Response.Status.fromStatusCode(e.getResponse().getStatus()), e.getMessage(), "HTTP");
    }

    @ServerExceptionMapper
    public Response unexpected(Exception e) {
        LOG.error("Error no controlado", e);
        return build(Response.Status.INTERNAL_SERVER_ERROR, "Error interno del servidor", "INTERNAL");
    }

    private static Response build(Response.Status status, String message, String error) {
        return Response.status(status).entity(ApiResponse.error(message, error)).build();
    }

    private static String lastNode(String path) {
        int i = path.lastIndexOf('.');
        return i >= 0 ? path.substring(i + 1) : path;
    }
}
