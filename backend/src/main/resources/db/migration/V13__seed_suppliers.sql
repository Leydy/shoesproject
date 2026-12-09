-- Proveedores de ejemplo para la empresa demo (slug 'shoesproject')
INSERT INTO suppliers (company_id, document_number, name, contact_name, phone, email, address, credit_days, active, created_at)
SELECT c.id, v.document_number, v.name, v.contact_name, v.phone, v.email, v.address, v.credit_days, TRUE, CURRENT_TIMESTAMP
FROM companies c
CROSS JOIN (VALUES
    ('20601234565', 'Importadora Pacífico Calzado SAC', 'Luis Ramírez',    '987654321', 'ventas@pacificocalzado.pe',   'Av. Argentina 1450, Cercado de Lima',        30),
    ('20602345671', 'Fardos USA Import EIRL',          'María Quispe',    '986543210', 'pedidos@fardosusa.pe',        'Jr. Andahuaylas 820, Lima',                  15),
    ('20603456786', 'Corea Shoes Trading SAC',         'Kevin Park',      '985432109', 'contacto@coreashoes.pe',      'Av. Grau 640, La Victoria',                  30),
    ('20604567891', 'Distribuidora Gamarra Sport SRL', 'Rosa Huamán',     '984321098', 'gamarrasport@gmail.com',      'Jr. Gamarra 1120, La Victoria',               0),
    ('20605678905', 'Tacna Import Zapatillas SAC',     'Jorge Mamani',    '983210987', 'ventas@tacnaimport.pe',       'Av. Bolognesi 455, Tacna',                   45),
    ('20606789018', 'Zofra Calzado Mayorista EIRL',    'Carmen Flores',   '982109876', 'zofracalzado@hotmail.com',    'Zona Franca Mz. B Lt. 12, Tacna',            30),
    ('20607890120', 'Mesa Redonda Fardos SAC',         'Pedro Chávez',    '981098765', 'mesaredonda.fardos@gmail.com','Jr. Cusco 780, Cercado de Lima',              0),
    ('20608901231', 'Global Sneakers Perú SAC',        'Andrea Torres',   '980987654', 'compras@globalsneakers.pe',   'Av. Javier Prado Este 2650, San Borja',      60),
    ('20609012341', 'Callao Port Imports SAC',         'Ricardo Salazar', '979876543', 'imports@callaoport.pe',       'Av. Néstor Gambetta 3420, Callao',           30),
    ('20610123458', 'Arequipa Calzado Andino EIRL',    'Lucía Condori',   '978765432', 'ventas@calzadoandino.pe',     'Av. Ejército 910, Cayma, Arequipa',          15),
    ('20611234563', 'Trujillo Shoes Distribuciones SAC','Miguel Paredes', '977654321', 'pedidos@trujilloshoes.pe',    'Av. España 1780, Trujillo',                  30),
    ('10456789019', 'Juan Carlos Vega Ríos',           'Juan Carlos Vega','976543210', 'jcvega.fardos@gmail.com',     'Puesto 214, Galería Las Malvinas, Lima',      0)
) AS v(document_number, name, contact_name, phone, email, address, credit_days)
WHERE c.slug = 'shoesproject';
