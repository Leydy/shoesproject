-- Afectación del IGV por línea de venta (como en compras) y totales por tipo de operación
ALTER TABLE order_items ADD COLUMN tax_affectation_code VARCHAR(2) DEFAULT '10' NOT NULL;
ALTER TABLE order_items ADD COLUMN igv NUMERIC(12, 2) DEFAULT 0 NOT NULL;
ALTER TABLE orders ADD COLUMN exempt NUMERIC(12, 2) DEFAULT 0 NOT NULL;
ALTER TABLE orders ADD COLUMN unaffected NUMERIC(12, 2) DEFAULT 0 NOT NULL;

-- Ventas anteriores: todo gravado (si la venta llevó IGV)
UPDATE order_items SET igv = ROUND(subtotal - subtotal / 1.18, 2)
WHERE EXISTS (SELECT 1 FROM orders o WHERE o.id = order_items.order_id AND o.igv > 0);
