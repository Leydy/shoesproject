-- Código de barras del producto (EAN-13, UPC o uno interno): para comprar y vender escaneando.
ALTER TABLE bales ADD COLUMN barcode VARCHAR(50);
CREATE UNIQUE INDEX uk_bales_barcode ON bales (company_id, barcode);

-- Reporte de utilidad e inventario por producto y por lote (reemplaza el título de la opción)
UPDATE modules SET title = 'Utilidad e inventario' WHERE link = '/admin/inventory';
