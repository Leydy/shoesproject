-- Quita los datos de ejemplo que sembraban V2 (categorías y fardos con stock), V13 (proveedores) y V22 (fichas de esos fardos),
-- para que una base nueva arranque limpia: todo el stock debe venir de compras o ajustes, con su kardex.
-- Solo borra lo que nunca se usó (sin ventas, compras, movimientos, reservas...), así que en una base con datos reales no cambia nada.
-- Esta carpeta (db/cleanup) no se carga en el perfil de pruebas: las pruebas siguen usando esos fardos de ejemplo.
-- Al borrar el fardo se van en cascada sus imágenes, stock por sucursal, lotes y precios en listas.

DELETE FROM bales
WHERE code IN ('FD-0001', 'FD-0002', 'FD-0003')
  AND NOT EXISTS (SELECT 1 FROM inventory_movements x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM order_items x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM purchase_items x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM reservation_items x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM reservations x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM inquiries x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM stock_transfer_items x WHERE x.bale_id = bales.id)
  AND NOT EXISTS (SELECT 1 FROM inventory_adjustment_items x WHERE x.bale_id = bales.id);

DELETE FROM categories
WHERE name IN ('DEPORTIVAS', 'URBANAS', 'MIXTO')
  AND NOT EXISTS (SELECT 1 FROM bales b WHERE b.category_id = categories.id);

DELETE FROM suppliers
WHERE document_number IN ('20601234565', '20602345671', '20603456786', '20604567891', '20605678905', '20606789018',
                          '20607890120', '20608901231', '20609012341', '20610123458', '20611234563', '10456789019')
  AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.supplier_id = suppliers.id);
