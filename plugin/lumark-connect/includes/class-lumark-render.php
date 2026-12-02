<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Render {
    public static function wrapper_class(int $columns): string {
        return 'lumark-inventory lumark-cols-' . max(1, min(6, $columns));
    }

    public static function css_vars(): string {
        $s = Lumark_Connect_Permissions::settings();
        return '--lm-primary:' . esc_attr($s['primary_color'] ?? '#0f3d3e') . ';'
            . '--lm-secondary:' . esc_attr($s['secondary_color'] ?? '#b98a4b') . ';'
            . '--lm-price:' . esc_attr($s['price_color'] ?? '#0f3d3e') . ';'
            . '--lm-font:' . esc_attr($s['font_family'] ?? 'inherit') . ';'
            . '--lm-size:' . esc_attr($s['font_size'] ?? '15px') . ';'
            . '--lm-gap:' . esc_attr($s['spacing'] ?? '16px') . ';'
            . '--lm-radius:' . esc_attr($s['border_radius'] ?? '8px') . ';'
            . '--lm-shadow:' . esc_attr($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)') . ';'
            . '--lm-ratio:' . esc_attr($s['image_ratio'] ?? '4 / 3') . ';';
    }

    public static function card(array $property, array $atts = []): string {
        $settings = Lumark_Connect_Permissions::settings();
        $fields = Lumark_Connect_Permissions::clean_fields(
            (array) ($atts['fields'] ?? ($settings['card_fields'] ?? []))
        );
        $fields = array_values(array_intersect($fields, Lumark_Connect_Permissions::visible_fields()));
        $labels = (array) ($settings['field_labels'] ?? []);
        $alternate = (array) ($settings['alternate_text'] ?? []);
        $id = (string) ($property['id'] ?? '');

        $schemaType = ($property['tipo'] ?? '') === 'producto' ? 'Product' : 'Residence';
        $html = '<article class="lumark-card" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $photo = $property['fotoPrincipal'] ?? ($property['galeria'][0] ?? null);
        if ($photo && in_array('fotoPrincipal', $fields, true)) {
            $alt = (string) ($alternate[$id] ?? ($property['name'] ?? ''));
            $html .= '<img class="lumark-card__image" src="' . esc_url((string) $photo) . '" alt="' . esc_attr($alt) . '" loading="lazy" itemprop="image">';
        }
        $html .= '<div class="lumark-card__body">';
        foreach ($fields as $field) {
            if (!array_key_exists($field, $property)) continue;
            $value = $property[$field];
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            if ($value === null || $value === '') continue;
            $label = (string) ($labels[$field] ?? (Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? ucfirst($field)));
            if ($field === 'precio') {
                $html .= '<p class="lumark-card__price" itemprop="offers" itemscope itemtype="https://schema.org/Offer">'
                    . '<span itemprop="price">' . esc_html(number_format((float) $value, 0, '.', ',')) . '</span> '
                    . '<span itemprop="priceCurrency">' . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</span></p>';
            } elseif ($field === 'name') {
                $html .= '<h3 class="lumark-card__title" itemprop="name">' . esc_html((string) $value) . '</h3>';
            } else {
                $html .= '<p class="lumark-card__field"><span class="lumark-card__label">' . esc_html($label) . ':</span> ' . esc_html((string) $value) . '</p>';
            }
        }
        $url = self::property_url($id);
        if ($url) {
            $isProduct = ($property['tipo'] ?? '') === 'producto';
            $defaultButtonText = $isProduct ? __('Ver producto', 'lumark-connect') : __('Ver propiedad', 'lumark-connect');
            $buttonText = (string) ($settings['button_text'] ?? '');
            if ($buttonText === '' || ($isProduct && $buttonText === 'Ver propiedad')) $buttonText = $defaultButtonText;
            $html .= '<a class="lumark-card__link" href="' . esc_url($url) . '">'
                . esc_html($buttonText) . '</a>';
        }
        return $html . '</div></article>';
    }

    public static function property_url(string $id): string {
        if ($id === '') return '';
        return home_url('/propiedad-lumark/' . rawurlencode($id) . '/');
    }

    public static function gallery(array $property): string {
        $images = $property['galeria'] ?? [];
        if (!is_array($images) || !$images) return '';
        $html = '<div class="lumark-gallery">';
        foreach ($images as $image) {
            $html .= '<img class="lumark-gallery__image" src="' . esc_url((string) $image) . '" alt="' . esc_attr((string) ($property['name'] ?? '')) . '" loading="lazy">';
        }
        return $html . '</div>';
    }

    public static function detail(array $property): string {
        $settings = Lumark_Connect_Permissions::settings();
        $fields = array_values(array_intersect(
            Lumark_Connect_Permissions::clean_fields((array) ($settings['detail_fields'] ?? [])),
            Lumark_Connect_Permissions::visible_fields()
        ));
        $labels = (array) ($settings['field_labels'] ?? []);
        $schemaType = ($property['tipo'] ?? '') === 'producto' ? 'Product' : 'Residence';
        $html = '<article class="lumark-property" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $html .= self::gallery($property);
        foreach ($fields as $field) {
            if (!isset($property[$field]) || $field === 'galeria') continue;
            $value = $property[$field];
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            $label = (string) ($labels[$field] ?? (Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? ucfirst($field)));
            if ($field === 'name') {
                $html .= '<h1 class="lumark-property__title" itemprop="name">' . esc_html((string) $value) . '</h1>';
            } elseif ($field === 'precio') {
                $html .= '<p class="lumark-property__price">' . esc_html($label) . ': '
                    . esc_html(number_format((float) $value, 0, '.', ',')) . ' '
                    . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</p>';
            } else {
                $html .= '<p class="lumark-property__field"><strong>' . esc_html($label) . ':</strong> ' . esc_html((string) $value) . '</p>';
            }
        }
        $phone = preg_replace('/\D+/', '', (string) ($settings['whatsapp'] ?? ''));
        if ($phone !== '') {
            $text = rawurlencode(sprintf(__('Me interesa %s', 'lumark-connect'), (string) ($property['name'] ?? '')));
            $html .= '<a class="lumark-card__link" target="_blank" rel="noopener" href="https://wa.me/' . esc_attr($phone) . '?text=' . $text . '">WhatsApp</a>';
        }
        return $html . '</article>';
    }

    public static function styles(): string {
        $columns = max(1, min(6, (int) (Lumark_Connect_Permissions::settings()['columns'] ?? 3)));
        $css = '.lumark-inventory{display:grid;gap:var(--lm-gap);font-family:var(--lm-font);font-size:var(--lm-size)}';
        for ($i = 1; $i <= 6; $i++) {
            $css .= '.lumark-inventory.lumark-cols-' . $i . '{grid-template-columns:repeat(' . $i . ',minmax(0,1fr))}';
        }
        $css .= '.lumark-card{border-radius:var(--lm-radius);box-shadow:var(--lm-shadow);overflow:hidden;background:#fff;color:#171a1c}';
        $css .= '.lumark-card__image{width:100%;aspect-ratio:var(--lm-ratio);object-fit:cover;display:block}';
        $css .= '.lumark-card__body{padding:var(--lm-gap)}';
        $css .= '.lumark-card__title{margin:0 0 8px;font-size:1.15em;color:var(--lm-primary)}';
        $css .= '.lumark-card__price{font-weight:700;color:var(--lm-price);font-size:1.2em;margin:4px 0}';
        $css .= '.lumark-card__label{font-weight:600;color:var(--lm-secondary)}';
        $css .= '.lumark-card__link{display:inline-block;margin-top:8px;padding:8px 14px;border-radius:var(--lm-radius);background:var(--lm-primary);color:#fff;text-decoration:none}';
        $css .= '.lumark-filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}';
        $css .= '.lumark-pagination{margin-top:16px}';
        $css .= '.lumark-gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:16px}';
        $css .= '.lumark-gallery__image{width:100%;aspect-ratio:4/3;object-fit:cover}';
        $css .= '.lumark-property__title{color:var(--lm-primary)}';
        $css .= '.lumark-property__price{color:var(--lm-price);font-size:1.25em;font-weight:700}';
        $css .= '.lumark-error{padding:12px;border:1px solid #dba;background:#fff6f5;color:#8a2b23}';
        $css .= '@media(max-width:900px){.lumark-inventory{grid-template-columns:repeat(2,minmax(0,1fr))!important}}';
        $css .= '@media(max-width:600px){.lumark-inventory{grid-template-columns:1fr!important}}';
        $css .= (string) (Lumark_Connect_Permissions::settings()['custom_css'] ?? '');
        return $css;
    }
}
