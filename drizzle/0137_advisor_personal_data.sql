-- Datos personales/publicables del asesor en su catálogo.

ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS display_name varchar(120);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS role_title varchar(120);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS public_email varchar(255);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS phone varchar(64);
ALTER TABLE advisor_portal ADD COLUMN IF NOT EXISTS bio text;
