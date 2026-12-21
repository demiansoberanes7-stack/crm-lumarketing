UPDATE organization
SET slug = coalesce(
  nullif(left(regexp_replace(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 40), ''),
  'negocio'
) || '-' || substr(md5(id), 1, 12)
WHERE slug IS NULL OR btrim(slug) = '';
