package pe.shoesproject.shared.tenant;

/**
 * Entidad que pertenece a una empresa. Lleva {@code @Filter(name = Tenancy.FILTER)} (Hibernate añade
 * {@code company_id = :empresa} a todas sus consultas) y {@code @EntityListeners(TenantListener.class)}
 * (rellena la empresa al guardar).
 */
public interface TenantScoped {

    Long getCompanyId();

    void setCompanyId(Long companyId);
}
