-- Ficha de tienda de los fardos de ejemplo del catálogo inicial (la tienda lo lee todo del fardo).
UPDATE bales SET brands = 'Nike, Adidas, Puma, New Balance', size_range = '38 – 44', gender = 'UNISEX',
       colors = 'negro, blanco, gris',
       highlights = 'Calidad primera: zapatillas deportivas seleccionadas, sin uso o casi nuevas.' || CHR(10) ||
                    'Marcas que suelen venir: Nike, Adidas, Puma y New Balance.' || CHR(10) ||
                    'Tallas de la 38 a la 44, ideales para running y gimnasio.' || CHR(10) ||
                    'Aprox. 40 pares por fardo (25 kg), clasificados a mano.' || CHR(10) ||
                    'Importación directa desde USA: fardo sellado de origen.'
WHERE code = 'FD-0001' AND highlights IS NULL;

UPDATE bales SET brands = 'Vans, Converse, Fila, Reebok', size_range = '36 – 43', gender = 'UNISEX',
       colors = 'blanco, negro, beige, azul marino',
       highlights = 'Calidad segunda: zapatillas urbanas con uso leve y buen estado general.' || CHR(10) ||
                    'Marcas que suelen venir: Vans, Converse, Fila y Reebok.' || CHR(10) ||
                    'Tallas de la 36 a la 43, estilos casuales y de skate.' || CHR(10) ||
                    'Aprox. 45 pares por fardo (25 kg).' || CHR(10) ||
                    'Importación directa desde Corea.'
WHERE code = 'FD-0002' AND highlights IS NULL;

UPDATE bales SET brands = 'Surtido de marcas', size_range = '24 – 44', gender = 'MIXTO',
       colors = 'multicolor',
       highlights = 'Mixto: surtido de primera y segunda, la opción más económica para empezar.' || CHR(10) ||
                    'Estilos y tallas variados: deportivas, urbanas y de niño.' || CHR(10) ||
                    'Aprox. 55 pares por fardo (30 kg).' || CHR(10) ||
                    'Importación directa desde USA.'
WHERE code = 'FD-0003' AND highlights IS NULL;
