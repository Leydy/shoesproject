package pe.shoesproject.shared.tenant;

/** Nombres del filtro de Hibernate que aísla los datos de cada empresa (definido en {@code Category}). */
public final class Tenancy {

    public static final String FILTER = "tenant";
    public static final String PARAM = "cid";
    public static final String CONDITION = "company_id = :" + PARAM;
    public static final long NO_COMPANY = -1L;
    /** Cabecera que manda la tienda pública con el slug de la empresa. */
    public static final String STORE_HEADER = "X-Store";

    /** Sucursal elegida en el panel (el admin puede cambiarla; el vendedor queda en la suya). */
    public static final String BRANCH_HEADER = "X-Branch";

    private Tenancy() {
    }
}
