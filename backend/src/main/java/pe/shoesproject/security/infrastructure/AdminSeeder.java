package pe.shoesproject.security.infrastructure;

import io.quarkus.elytron.security.common.BcryptUtil;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;
import pe.shoesproject.security.domain.entities.Role;
import pe.shoesproject.security.domain.entities.Roles;
import pe.shoesproject.security.domain.entities.User;
import pe.shoesproject.security.domain.repositories.RoleRepository;
import pe.shoesproject.security.domain.repositories.UserRepository;

import java.util.HashSet;
import java.util.Set;

/**
 * Usuarios iniciales: el SUPERADMIN de la plataforma (si no existe) y, en una BD vacía, el ADMIN de la empresa
 * de demostración (slug "shoesproject", creada por la migración V8).
 */
@ApplicationScoped
public class AdminSeeder {

    private static final Logger LOG = Logger.getLogger(AdminSeeder.class);

    @Inject
    UserRepository userRepository;

    @Inject
    RoleRepository roleRepository;

    @Inject
    EntityManager em;

    @ConfigProperty(name = "app.admin.email")
    String email;

    @ConfigProperty(name = "app.admin.password")
    String password;

    @ConfigProperty(name = "app.superadmin.email")
    String superEmail;

    @ConfigProperty(name = "app.superadmin.password")
    String superPassword;

    @Transactional
    void onStart(@Observes StartupEvent ev) {
        long superadmins = userRepository.count("select count(u) from User u join u.roles r where r.code = ?1", Roles.SUPERADMIN);
        if (superadmins == 0 && userRepository.findByEmail(superEmail).isEmpty()) {
            create(superEmail, "Superadministrador", superPassword, Roles.SUPERADMIN, null, null);
            LOG.infof("SUPERADMIN creado: %s", superEmail);
        }
        if (userRepository.count("companyId is not null") == 0 && userRepository.findByEmail(email).isEmpty()) {
            Object[] demo = (Object[]) em.createNativeQuery("""
                            SELECT c.id, b.id FROM companies c JOIN branches b ON b.company_id = c.id AND b.is_main = TRUE
                            WHERE c.slug = 'shoesproject'""")
                    .getResultStream().findFirst().orElse(null);
            if (demo != null) {
                create(email, "Administrador", password, Roles.ADMIN, ((Number) demo[0]).longValue(), ((Number) demo[1]).longValue());
                LOG.infof("ADMIN inicial de la empresa demo creado: %s", email);
            }
        }
    }

    private void create(String mail, String name, String pass, String roleCode, Long companyId, Long branchId) {
        Role role = roleRepository.findByCode(roleCode)
                .orElseThrow(() -> new IllegalStateException("Falta el rol " + roleCode));
        User u = new User();
        u.setEmail(mail);
        u.setFullName(name);
        u.setPasswordHash(BcryptUtil.bcryptHash(pass));
        u.setCompanyId(companyId);
        u.setBranchId(branchId);
        u.setRoles(new HashSet<>(Set.of(role)));
        userRepository.persist(u);
    }
}
