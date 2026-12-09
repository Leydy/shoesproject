package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

/**
 * Los códigos que eran únicos en todo el sistema pasan a ser únicos por empresa (dos tiendas pueden tener el fardo
 * FD-0001 o el mismo cliente). Busca el nombre real de la restricción en information_schema porque PostgreSQL y H2
 * (tests) los nombran distinto.
 */
public class V8_1__Unique_per_company extends BaseJavaMigration {

    private static final String[][] COLUMNS = {
            {"categories", "name"},
            {"bales", "code"},
            {"customers", "document_number"},
            {"suppliers", "document_number"},
            {"accounts", "code"},
            {"document_series", "series"},
    };

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        for (String[] tc : COLUMNS) {
            String table = tc[0], column = tc[1];
            for (String name : singleColumnUniques(c, table, column)) {
                try (Statement st = c.createStatement()) {
                    st.execute("ALTER TABLE " + table + " DROP CONSTRAINT " + quote(name));
                }
            }
            try (Statement st = c.createStatement()) {
                st.execute("ALTER TABLE " + table + " ADD CONSTRAINT uk_" + table + "_company_" + column
                        + " UNIQUE (company_id, " + column + ")");
            }
        }
    }

    /** Restricciones UNIQUE de la tabla cuyo único campo es {@code column}. */
    private static List<String> singleColumnUniques(Connection c, String table, String column) throws Exception {
        String sql = """
                SELECT tc.constraint_name
                FROM information_schema.table_constraints tc
                JOIN information_schema.key_column_usage k
                  ON k.constraint_name = tc.constraint_name AND k.table_name = tc.table_name
                 AND k.table_schema = tc.table_schema
                WHERE tc.constraint_type = 'UNIQUE' AND lower(tc.table_name) = ? AND tc.table_schema = current_schema()
                GROUP BY tc.constraint_name
                HAVING COUNT(*) = 1 AND MAX(lower(k.column_name)) = ?""";
        List<String> names = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, table);
            ps.setString(2, column);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    names.add(rs.getString(1));
                }
            }
        }
        if (names.isEmpty()) {
            throw new IllegalStateException("No se encontró la restricción única de " + table + "." + column);
        }
        return names;
    }

    private static String quote(String name) {
        return "\"" + name.replace("\"", "\"\"") + "\"";
    }
}
