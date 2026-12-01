<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Render {
    public static function card(array $property, array $atts = []): string {
        $settings = Lumark_Connect_Permissions::settings();
        $fields = array_values(array_intersect(
            (array) ($atts['fields'] ?? ($settings['card_fields'] ?? [])),
            Lumark_Connect_Permissions::visible_fields()
        ));
        $labels = (array) ($settings['field_labels'] ?? []);
        $html = '<article class="lumark-card" itemscope itemtype="https://schema.org/Residence">';
        $photo = $property['fotoPrincipal'] ?? null;
        if ($photo && in_array('fotoPrincipal', $fields, true)) {
            $html .= '<img class="lumark-card__image" src="' . esc_url($photo) . '" alt="' . esc_attr($property['name'] ?? '') . '" loading="lazy" itemprop="image">';
        }
        $html .= '<div class="lumark-card__body">';
        foreach ($fields as $field) {
            if (!array_key_exists($field, $property)) continue;
            $value = $property[$field];
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            if ($value === null || $value === '') continue;
            $label = $labels[$field] ?? ucfirst($field);
            if ($field === 'precio') {
                $html .= '<p class="lumark-card__price" itemprop="offers" itemscope itemtype="https://schema.org/Offer"><span itemprop="price">' . esc_html(number_format((float) $value, 0, '.', ',')) . '</span> <span itemprop="priceCurrency">' . esc_html($property['moneda'] ?? 'MXN') . '</span></p>';
            } elseif ($field === 'name') {
                $html .= '<h3 class="lumark-card__title" itemprop="name">' . esc_html($value) . '</h3>';
            } else {
                $html .= '<p class="lumark-card__field"><span class="lumark-card__label">' . esc_html($label) . ':</span> ' . esc_html($value) . '</p>';
            }
        }
        $label = (string) ($settings['button_text'] ?? 'Ver propiedad');
        $url = self::property_url($property);
        if ($url) $html .= '<a class="lumark-card__link" href="' . esc_url($url) . '">' . esc_html($label) . '</a>';
        $html .= '</div></article>';
        return $html;
    }

    public static function property_url(array $property): string {
        $id = (string) ($property['id'] ?? '');
        if ($id === '') return '';
        $base = (string) (Lumark_Connect_Permissions::settings()['detail_page'] ?? '');
        if ($base !== '') return add_query_arg('lumark_id', rawurlencode($id), home_url($base));
        return add_query_arg('lumark_id', rawurlencode($id), home_url('/'));
    }

    public static function gallery(array $property): string {
        if (!Lumark_Connect_Permissions::can('photo.read')) return '';
        $images = $property['galeria'] ?? [];
        if (!is_array($images) || !$images) return '';
        $html = '<div class="lumark-gallery">';
        foreach ($images as $image) {
            $html .= '<img class="lumark-gallery__image" src="' . esc_url((string) $image) . '" alt="' . esc_attr($property['name'] ?? '') . '" loading="lazy">';
        }
        return $html . '</div>';
    }

    public static function styles(): string {
        $s = Lumark_Connect_Permissions::settings();
        $columns = max(1, min(6, (int) ($s['columns'] ?? 3)));
        $css = '.lumark-inventory{display:grid;grid-template-columns:repeat(' . $columns . ',minmax(0,1fr));gap:' . esc_attr($s['spacing'] ?? '16px') . '}';
        $css .= '.lumark-card{border-radius:' . esc_attr($s['border_radius'] ?? '8px') . ';box-shadow:' . esc_attr($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)') . ';overflow:hidden;background:#fff;color:#171a1c;font-family:' . esc_attr($s['font_family'] ?? 'system-ui, sans-serif') . ';font-size:' . esc_attr($s['font_size'] ?? '15px') . '}';
        $css .= '.lumark-card__image{width:100%;aspect-ratio:' . esc_attr($s['image_ratio'] ?? '4 / 3') . ';object-fit:cover;display:block}';
        $css .= '.lumark-card__body{padding:' . esc_attr($s['spacing'] ?? '16px') . '}';
        $css .= '.lumark-card__title{margin:0 0 8px;font-size:1.15em;color:' . esc_attr($s['primary_color'] ?? '#0f3d3e') . '}';
        $css .= '.lumark-card__price{font-weight:700;color:' . esc_attr($s['price_color'] ?? '#0f3d3e') . ';font-size:1.2em}';
        $css .= '.lumark-card__label{font-weight:600;color:' . esc_attr($s['secondary_color'] ?? '#b98a4b') . '}';
        $css .= '.lumark-card__link{display:inline-block;margin-top:8px;padding:8px 14px;border-radius:' . esc_attr($s['border_radius'] ?? '8px') . ';background:' . esc_attr($s['primary_color'] ?? '#0f3d3e') . ';color:#fff;text-decoration:none}';
        $css .= '.lumark-filters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}';
        $css .= '.lumark-gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}';
        $css .= '.lumark-gallery__image{width:100%;aspect-ratio:4/3;object-fit:cover}';
        $css .= '@media(max-width:768px){.lumark-inventory{grid-template-columns:repeat(1,minmax(0,1fr))}}';
        $css .= (string) ($s['custom_css'] ?? '');
        return $css;
    }
}
