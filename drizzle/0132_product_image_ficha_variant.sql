ALTER TABLE product_image
  ADD COLUMN IF NOT EXISTS ficha_storage_path varchar(512),
  ADD COLUMN IF NOT EXISTS ficha_mime_type varchar(32),
  ADD COLUMN IF NOT EXISTS ficha_bytes integer,
  ADD COLUMN IF NOT EXISTS ficha_width integer,
  ADD COLUMN IF NOT EXISTS ficha_height integer;
