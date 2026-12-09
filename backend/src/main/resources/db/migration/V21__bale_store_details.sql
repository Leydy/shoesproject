-- Ficha del producto en la tienda: todo sale del fardo (marcas, tallas, género, colores y puntos destacados).
ALTER TABLE bales ADD COLUMN brands     VARCHAR(200);
ALTER TABLE bales ADD COLUMN size_range VARCHAR(60);
ALTER TABLE bales ADD COLUMN gender     VARCHAR(20);
ALTER TABLE bales ADD COLUMN colors     VARCHAR(200);
-- «Acerca de este fardo»: un punto por línea
ALTER TABLE bales ADD COLUMN highlights VARCHAR(2000);
