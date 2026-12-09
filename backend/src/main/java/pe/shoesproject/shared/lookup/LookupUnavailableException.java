package pe.shoesproject.shared.lookup;

/** El servicio de consulta de RUC/DNI no está configurado o no respondió. */
public class LookupUnavailableException extends RuntimeException {
    public LookupUnavailableException(String message) {
        super(message);
    }
}
