-- Datos de ejemplo del catálogo
INSERT INTO categories (name, description, active, created_at) VALUES
    ('DEPORTIVAS', 'Running, training y básquet', TRUE, CURRENT_TIMESTAMP),
    ('URBANAS', 'Casual / lifestyle', TRUE, CURRENT_TIMESTAMP),
    ('MIXTO', 'Fardos surtidos de varios estilos', TRUE, CURRENT_TIMESTAMP);

INSERT INTO bales (code, name, description, category_id, grade, origin, weight_kg, pairs_approx, price, stock, active, created_at) VALUES
    ('FD-0001', 'Fardo deportivo primera', 'Zapatillas deportivas seleccionadas, tallas surtidas', 1, 'PRIMERA', 'USA', 25.00, 40, 1850.00, 5, TRUE, CURRENT_TIMESTAMP),
    ('FD-0002', 'Fardo urbano segunda', 'Zapatillas urbanas con uso leve', 2, 'SEGUNDA', 'Corea', 25.00, 45, 1200.00, 8, TRUE, CURRENT_TIMESTAMP),
    ('FD-0003', 'Fardo mixto económico', 'Surtido de estilos y tallas', 3, 'MIXTO', 'USA', 30.00, 55, 950.00, 12, TRUE, CURRENT_TIMESTAMP);
