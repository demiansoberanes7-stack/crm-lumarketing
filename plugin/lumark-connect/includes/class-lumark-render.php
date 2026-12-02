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
        $isProduct = ($property['tipo'] ?? '') === 'producto';
        $schemaType = $isProduct ? 'Product' : 'Residence';
        $images = self::images($property, $fields);
        $photo = $images[0] ?? null;
        $url = self::property_url($id);
        $html = '<article class="lumark-card lumark-card--' . ($isProduct ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $html .= '<div class="lumark-card__media">';
        if ($photo && $url) {
            $alt = (string) ($alternate[$id] ?? ($property['name'] ?? ''));
            $html .= '<a class="lumark-card__media-link" href="' . esc_url($url) . '"><img class="lumark-card__image" src="' . esc_url($photo) . '" alt="' . esc_attr($alt) . '" loading="lazy" itemprop="image"></a>';
        } elseif ($photo) {
            $alt = (string) ($alternate[$id] ?? ($property['name'] ?? ''));
            $html .= '<img class="lumark-card__image" src="' . esc_url($photo) . '" alt="' . esc_attr($alt) . '" loading="lazy" itemprop="image">';
        } else {
            $html .= '<div class="lumark-card__placeholder" aria-label="' . esc_attr__('Foto no disponible', 'lumark-connect') . '"><span aria-hidden="true">▧</span><span>' . esc_html__('Foto no disponible', 'lumark-connect') . '</span></div>';
        }
        $html .= '<div class="lumark-card__badges"><span class="lumark-badge">' . esc_html($isProduct ? __('Producto', 'lumark-connect') : __('Propiedad', 'lumark-connect')) . '</span>';
        if (Lumark_Connect_Permissions::can('features.read')
            && in_array('caracteristicas', Lumark_Connect_Permissions::visible_fields(), true)) {
            $category = self::itemCategory($property);
            if ($category !== '') $html .= '<span class="lumark-badge lumark-badge--soft">' . esc_html($category) . '</span>';
        }
        if (in_array('estado', $fields, true) && !empty($property['estado'])) {
            $html .= '<span class="lumark-badge lumark-badge--status">' . esc_html((string) $property['estado']) . '</span>';
        }
        $html .= '</div></div><div class="lumark-card__body">';
        foreach ($fields as $field) {
            if (in_array($field, ['fotoPrincipal', 'galeria', 'tipo', 'estado', 'destacada'], true)) continue;
            if (!array_key_exists($field, $property)) continue;
            $value = $property[$field];
            if ($field === 'caracteristicas' && is_array($value)) {
                $html .= self::cardHighlights($value);
                continue;
            }
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            if (is_bool($value)) $value = $value ? __('Disponible', 'lumark-connect') : __('No disponible', 'lumark-connect');
            if ($value === null || $value === '') continue;
            $label = (string) ($labels[$field] ?? (Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? ucfirst($field)));
            if ($field === 'precio') {
                $html .= '<p class="lumark-card__price" itemprop="offers" itemscope itemtype="https://schema.org/Offer">'
                    . '<span itemprop="price">' . esc_html(number_format((float) $value, 0, '.', ',')) . '</span> '
                    . '<span itemprop="priceCurrency">' . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</span></p>';
            } elseif ($field === 'name') {
                $html .= '<h3 class="lumark-card__title" itemprop="name">' . esc_html((string) $value) . '</h3>';
            } elseif ($field === 'descripcion') {
                $html .= '<p class="lumark-card__description">' . esc_html((string) $value) . '</p>';
            } else {
                $html .= '<p class="lumark-card__field"><span class="lumark-card__label">' . esc_html($label) . ':</span> ' . esc_html((string) $value) . '</p>';
            }
        }
        if ($url) {
            $defaultButtonText = $isProduct ? __('Ver producto', 'lumark-connect') : __('Ver propiedad', 'lumark-connect');
            $buttonText = (string) ($settings['button_text'] ?? '');
            if ($buttonText === '' || ($isProduct && $buttonText === 'Ver propiedad')) $buttonText = $defaultButtonText;
            $html .= '<a class="lumark-card__link" href="' . esc_url($url) . '" aria-label="' . esc_attr(sprintf(__('Ver detalles de %s', 'lumark-connect'), (string) ($property['name'] ?? ''))) . '">'
                . esc_html($buttonText) . '</a>';
        }
        return $html . '</div></article>';
    }

    public static function property_url(string $id): string {
        if ($id === '') return '';
        return home_url('/propiedad-lumark/' . rawurlencode($id) . '/');
    }

    private static function images(array $item, array $allowedFields): array {
        if (!Lumark_Connect_Permissions::can('photo.read')) return [];
        $urls = [];
        if (in_array('fotoPrincipal', $allowedFields, true) && !empty($item['fotoPrincipal'])) {
            $urls[] = (string) $item['fotoPrincipal'];
        }
        if (in_array('galeria', $allowedFields, true) && is_array($item['galeria'] ?? null)) {
            foreach ($item['galeria'] as $url) if (is_string($url) && $url !== '') $urls[] = $url;
        }
        return array_values(array_unique($urls));
    }

    private static function itemCategory(array $item): string {
        $features = (array) ($item['caracteristicas'] ?? []);
        $wanted = ($item['tipo'] ?? '') === 'producto'
            ? ['categoria', 'category']
            : ['subtipo', 'tipo de propiedad'];
        foreach ($features as $key => $value) {
            if (in_array(strtolower(remove_accents((string) $key)), $wanted, true) && is_scalar($value)) {
                return trim((string) $value);
            }
        }
        return '';
    }

    private static function cardHighlights(array $features): string {
        $wanted = ['Operación', 'Subtipo', 'Recámaras', 'Baños', 'Superficie', 'Ubicación', 'Categoría'];
        $values = [];
        foreach ($wanted as $label) {
            foreach ($features as $key => $value) {
                if (strtolower(remove_accents((string) $key)) !== strtolower(remove_accents($label))) continue;
                if (is_scalar($value) && trim((string) $value) !== '') $values[] = ['label' => $label, 'value' => (string) $value];
                break;
            }
            if (count($values) >= 4) break;
        }
        if (!$values) return '';
        $html = '<ul class="lumark-card__highlights">';
        foreach ($values as $entry) {
            $html .= '<li><span>' . esc_html($entry['label']) . '</span><strong>' . esc_html($entry['value']) . '</strong></li>';
        }
        return $html . '</ul>';
    }

    public static function gallery(array $property, array $fields = []): string {
        $images = self::images($property, $fields);
        if (!$images) {
            return '<div class="lumark-gallery lumark-gallery--empty"><div class="lumark-gallery__placeholder"><span aria-hidden="true">▧</span><span>' . esc_html__('Fotos no disponibles', 'lumark-connect') . '</span></div></div>';
        }
        $name = (string) ($property['name'] ?? '');
        $html = '<div class="lumark-carousel" data-lumark-carousel role="group" aria-label="' . esc_attr(sprintf(__('Fotos de %s', 'lumark-connect'), $name)) . '">';
        $html .= '<div class="lumark-carousel__stage"><img class="lumark-carousel__main" data-lumark-main src="' . esc_url($images[0]) . '" alt="' . esc_attr($name) . '" loading="eager">';
        if (count($images) > 1) {
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--prev" data-lumark-step="-1" aria-label="' . esc_attr__('Foto anterior', 'lumark-connect') . '">‹</button>';
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--next" data-lumark-step="1" aria-label="' . esc_attr__('Foto siguiente', 'lumark-connect') . '">›</button>';
        }
        $html .= '<span class="lumark-carousel__counter" data-lumark-counter>1 / ' . count($images) . '</span></div>';
        if (count($images) > 1) {
            $html .= '<div class="lumark-carousel__thumbs" aria-label="' . esc_attr__('Seleccionar foto', 'lumark-connect') . '">';
            foreach ($images as $index => $image) {
                $html .= '<button type="button" class="lumark-carousel__thumb" data-lumark-index="' . (int) $index . '" data-lumark-src="' . esc_url($image) . '" data-lumark-alt="' . esc_attr($name . ' · ' . ($index + 1)) . '" aria-label="' . esc_attr(sprintf(__('Ver foto %d', 'lumark-connect'), $index + 1)) . '" aria-pressed="' . ($index === 0 ? 'true' : 'false') . '">'
                    . '<img src="' . esc_url($image) . '" alt="" loading="lazy"></button>';
            }
            $html .= '</div>';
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
        $html = '<article class="lumark-property lumark-property--' . (($property['tipo'] ?? '') === 'producto' ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $html .= self::gallery($property, $fields);
        $html .= '<div class="lumark-property__content">';
        foreach ($fields as $field) {
            if (!isset($property[$field]) || in_array($field, ['fotoPrincipal', 'galeria'], true)) continue;
            $value = $property[$field];
            if ($field === 'caracteristicas' && is_array($value)) {
                if ($value) {
                    $html .= '<section class="lumark-property__specs"><h2>' . esc_html__('Características', 'lumark-connect') . '</h2><dl>';
                    foreach ($value as $key => $feature) {
                        if (!is_scalar($feature) || trim((string) $feature) === '') continue;
                        $html .= '<div><dt>' . esc_html((string) $key) . '</dt><dd>' . esc_html((string) $feature) . '</dd></div>';
                    }
                    $html .= '</dl></section>';
                }
                continue;
            }
            if (is_array($value)) $value = implode(' · ', array_map('strval', $value));
            if (is_bool($value)) $value = $value ? __('Disponible', 'lumark-connect') : __('No disponible', 'lumark-connect');
            $label = (string) ($labels[$field] ?? (Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? ucfirst($field)));
            if ($field === 'name') {
                $html .= '<h1 class="lumark-property__title" itemprop="name">' . esc_html((string) $value) . '</h1>';
            } elseif ($field === 'precio') {
                $html .= '<p class="lumark-property__price">' . esc_html($label) . ': '
                    . esc_html(number_format((float) $value, 0, '.', ',')) . ' '
                    . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</p>';
            } elseif ($field === 'descripcion') {
                $html .= '<section class="lumark-property__description"><h2>' . esc_html($label) . '</h2><p>' . nl2br(esc_html((string) $value)) . '</p></section>';
            } else {
                $html .= '<p class="lumark-property__field"><strong>' . esc_html($label) . ':</strong> ' . esc_html((string) $value) . '</p>';
            }
        }
        $phone = preg_replace('/\D+/', '', (string) ($settings['whatsapp'] ?? ''));
        if ($phone !== '') {
            $text = rawurlencode(sprintf(__('Me interesa %s', 'lumark-connect'), (string) ($property['name'] ?? '')));
            $html .= '<a class="lumark-card__link" target="_blank" rel="noopener" href="https://wa.me/' . esc_attr($phone) . '?text=' . $text . '">WhatsApp</a>';
        }
        return $html . '</div></article>';
    }

    public static function styles(): string {
        return (string) (Lumark_Connect_Permissions::settings()['custom_css'] ?? '');
    }
}
