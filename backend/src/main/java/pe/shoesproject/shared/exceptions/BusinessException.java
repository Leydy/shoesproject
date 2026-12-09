package pe.shoesproject.shared.exceptions;

/** Regla de negocio violada (HTTP 409). */
public class BusinessException extends RuntimeException {
    public BusinessException(String message) {
        super(message);
    }
}
