-- Image keywords for the dynamic menu (used by app.js + images.js to fetch
-- real photos from Wikimedia Commons). Safe to re-run: plain idempotent UPDATEs.

UPDATE products SET image = 'sourdough'            WHERE sku = 'bread-sourdough';
UPDATE products SET image = 'brioche'              WHERE sku = 'bread-brioche';
UPDATE products SET image = 'croissant'            WHERE sku = 'pastry-croissant';
UPDATE products SET image = 'cinnamon-roll'        WHERE sku = 'pastry-cinnamon';
UPDATE products SET image = 'chocolate-cake'       WHERE sku = 'cake-chocolate';
UPDATE products SET image = 'strawberry-cake'      WHERE sku = 'cake-strawberry';
UPDATE products SET image = 'cookies'              WHERE sku = 'cookies-chocchip';
UPDATE products SET image = 'danish'               WHERE sku = 'pastry-danish';
UPDATE products SET image = 'red-velvet-cupcake'   WHERE sku = 'cake-redvelvet-cupcakes';
UPDATE products SET image = 'banana-bread'         WHERE sku = 'bread-banana';