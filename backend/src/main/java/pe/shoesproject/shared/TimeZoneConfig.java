package pe.shoesproject.shared;

import io.quarkus.runtime.StartupEvent;
import jakarta.annotation.Priority;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jboss.logging.Logger;

import java.util.TimeZone;

/**
 * Fija la zona horaria del sistema (por defecto America/Lima) para que LocalDate.now() y LocalDateTime.now()
 * den la fecha de Perú aunque el servidor esté en UTC (lo normal en la nube). Si no, desde las 7 pm las ventas,
 * la caja y las cuotas vencidas tomarían la fecha del día siguiente.
 */
@ApplicationScoped
public class TimeZoneConfig {

    private static final Logger LOG = Logger.getLogger(TimeZoneConfig.class);

    @ConfigProperty(name = "app.timezone", defaultValue = "America/Lima")
    String timezone;

    void onStart(@Observes @Priority(1) StartupEvent ev) {
        TimeZone.setDefault(TimeZone.getTimeZone(timezone));
        LOG.infof("Zona horaria: %s", timezone);
    }
}
