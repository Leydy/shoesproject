package pe.shoesproject.security.domain.entities;

/** Nombres de rol para usar en {@code @RolesAllowed} (deben coincidir con {@link Role}). */
public final class Roles {
    public static final String ADMIN = "ADMIN";
    public static final String VENDEDOR = "VENDEDOR";
    /** Dueño de la plataforma (no pertenece a ninguna empresa). */
    public static final String SUPERADMIN = "SUPERADMIN";

    private Roles() {
    }
}
