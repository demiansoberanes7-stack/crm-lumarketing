<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Render {
    public static function wrapper_class(int $columns): string {
        return 'lumark-inventory lumark-cols-' . max(1, min(6, $columns));
    }

    public static function css_vars(): string {
        $s = Lumark_Connect_Permissions::settings();
        $themeMode = ($s['style_mode'] ?? 'custom') === 'theme';
        return '--lm-primary:' . esc_attr($themeMode ? 'var(--wp--preset--color--primary, #1d2327)' : ($s['primary_color'] ?? '#0f3d3e')) . ';'
            . '--lm-secondary:' . esc_attr($themeMode ? 'var(--wp--preset--color--secondary, currentColor)' : ($s['secondary_color'] ?? '#b98a4b')) . ';'
            . '--lm-price:' . esc_attr($themeMode ? 'currentColor' : ($s['price_color'] ?? '#9a7134')) . ';'
            . '--lm-title-color:' . esc_attr($themeMode ? 'inherit' : ($s['title_color'] ?? ($s['primary_color'] ?? '#0f3d3e'))) . ';'
            . '--lm-text:' . esc_attr($themeMode ? 'inherit' : ($s['text_color'] ?? '#5b6670')) . ';'
            . '--lm-button-text:' . esc_attr($themeMode ? 'var(--wp--preset--color--background, #ffffff)' : ($s['button_text_color'] ?? ($s['secondary_color'] ?? '#b98a4b'))) . ';'
            . '--lm-card-bg:' . esc_attr($themeMode ? 'var(--wp--preset--color--background, transparent)' : '#ffffff') . ';'
            . '--lm-card-text:' . esc_attr($themeMode ? 'inherit' : '#17202b') . ';'
            . '--lm-font:' . esc_attr($themeMode ? 'inherit' : ($s['font_family'] ?? 'inherit')) . ';'
            . '--lm-title-font:' . esc_attr($themeMode ? 'inherit' : ($s['title_font_family'] ?? 'Poppins, sans-serif')) . ';'
            . '--lm-size:' . esc_attr($s['font_size'] ?? '15px') . ';'
            . '--lm-gap:' . esc_attr($s['spacing'] ?? '16px') . ';'
            . '--lm-radius:' . esc_attr($s['border_radius'] ?? '8px') . ';'
            . '--lm-shadow:' . esc_attr($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)') . ';'
            . '--lm-ratio:' . esc_attr($s['image_ratio'] ?? '4 / 3') . ';'
            . '--lm-border-color:' . esc_attr($themeMode ? 'currentColor' : ($s['card_border_color'] ?? '#e7e9ed')) . ';'
            . '--lm-border-width:' . esc_attr($s['card_border_width'] ?? '1px') . ';'
            . '--lm-border-style:' . esc_attr($s['card_border_style'] ?? 'solid') . ';'
            . '--lm-card-padding:' . esc_attr($s['card_padding'] ?? '20px') . ';'
            . '--lm-content-width:' . esc_attr($s['content_width'] ?? '1240px') . ';'
            . '--lm-cols-tablet:' . esc_attr((string) ($s['tablet_columns'] ?? 2)) . ';'
            . '--lm-cols-mobile:' . esc_attr((string) ($s['mobile_columns'] ?? 1)) . ';';
    }

    public static function card(array $property, array $atts = []): string {
        $settings = Lumark_Connect_Permissions::settings();
        $connectionId = sanitize_key((string) ($property['__lumark_connection_id'] ?? ''));
        $fields = Lumark_Connect_Permissions::clean_fields(
            (array) ($atts['fields'] ?? ($settings['card_fields'] ?? []))
        );
        $fields = array_values(array_intersect($fields, Lumark_Connect_Permissions::visible_fields($connectionId ?: null)));
        $labels = (array) ($settings['field_labels'] ?? []);
        $alternate = (array) ($settings['alternate_text'] ?? []);
        $id = (string) ($property['id'] ?? '');
        $isProduct = ($property['tipo'] ?? '') === 'producto';
        $isProperty = !$isProduct;
        $schemaType = $isProduct ? 'Product' : 'Residence';
        $images = self::images($property, $fields, $connectionId);
        $url = Lumark_Connect_Permissions::can('property.read', $connectionId ?: null)
            ? self::property_url($id, $connectionId)
            : '';
        $html = '<article class="lumark-card lumark-card--' . ($isProduct ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $html .= '<div class="lumark-card__media">';
        $alt = (string) ($alternate[$id] ?? ($property['name'] ?? ''));
        $html .= self::cardCarousel($images, $url, $alt);
        $html .= '<div class="lumark-card__badges"><span class="lumark-badge">' . esc_html($isProduct ? __('Producto', 'lumark-connect') : __('Propiedad', 'lumark-connect')) . '</span>';
        $featuresAllowed = Lumark_Connect_Permissions::can('features.read', $connectionId ?: null)
            && in_array('caracteristicas', $fields, true);
        if ($featuresAllowed) {
            $category = self::itemCategory($property);
            if ($category !== '') $html .= '<span class="lumark-badge lumark-badge--soft">' . esc_html($category) . '</span>';
        }
        $html .= '</div></div><div class="lumark-card__body">';

        if ($isProperty) {
            if (in_array('name', $fields, true) && !empty($property['name'])) {
                $title = '<h3 class="lumark-card__title" itemprop="name">' . esc_html((string) $property['name']) . '</h3>';
                $html .= $url ? '<a class="lumark-card__title-link" href="' . esc_url($url) . '">' . $title . '</a>' : $title;
            }
            if (in_array('descripcion', $fields, true) && !empty($property['descripcion'])) {
                $html .= '<p class="lumark-card__description">' . esc_html((string) $property['descripcion']) . '</p>';
            }
            if ($featuresAllowed) {
                $location = self::featureValue($property, ['ubicacion', 'location', 'localidad']);
                if ($location !== '') $html .= '<p class="lumark-card__location"><span aria-hidden="true">⌖</span> ' . esc_html($location) . '</p>';
            }
            if (in_array('precio', $fields, true) && isset($property['precio'])) {
                $html .= '<p class="lumark-card__price" itemprop="offers" itemscope itemtype="https://schema.org/Offer">'
                    . '$<span itemprop="price">' . esc_html(number_format((float) $property['precio'], 0, '.', ',')) . '</span> '
                    . '<span itemprop="priceCurrency">' . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</span></p>';
            }
            if ($featuresAllowed) {
                $features = (array) ($property['caracteristicas'] ?? []);
                $html .= self::propertyStats($features);
                $html .= self::cardHighlights($features, false);
            }
            $status = self::availabilityText($property, $fields);
            if ($status !== '') {
                $html .= '<p class="lumark-card__availability ' . esc_attr(self::statusClass($status)) . '"><span aria-hidden="true">●</span> ' . esc_html($status) . '</p>';
            }
        } else {
            $status = self::availabilityText($property, $fields);
            if ($status !== '') {
                $html .= '<p class="lumark-card__availability ' . esc_attr(self::statusClass($status)) . '"><span aria-hidden="true">●</span> ' . esc_html($status) . '</p>';
            }
        }

        foreach ($fields as $field) {
            if (in_array($field, ['fotoPrincipal', 'galeria', 'tipo', 'estado', 'disponibilidad', 'destacada'], true)) continue;
            if ($isProperty && in_array($field, ['name', 'descripcion', 'precio', 'caracteristicas'], true)) continue;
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
                    . '$<span itemprop="price">' . esc_html(number_format((float) $value, 0, '.', ',')) . '</span> '
                    . '<span itemprop="priceCurrency">' . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</span></p>';
            } elseif ($field === 'name') {
                $html .= '<h3 class="lumark-card__title" itemprop="name">' . esc_html((string) $value) . '</h3>';
            } elseif ($field === 'descripcion') {
                $html .= '<p class="lumark-card__description">' . esc_html((string) $value) . '</p>';
            } else {
                $html .= '<p class="lumark-card__field"><span class="lumark-card__label">' . esc_html($label) . ':</span> ' . esc_html((string) $value) . '</p>';
            }
        }
        $whatsapp = self::whatsappUrl($property);
        if ($whatsapp !== '') {
            $buttonText = trim((string) ($settings['button_text'] ?? ''));
            if ($buttonText === '') $buttonText = __('Consultar por WhatsApp', 'lumark-connect');
            $html .= '<a class="lumark-card__link" target="_blank" rel="noopener" href="' . esc_url($whatsapp) . '" aria-label="' . esc_attr(sprintf(__('Consultar por WhatsApp: %s', 'lumark-connect'), (string) ($property['name'] ?? ''))) . '">'
                . esc_html($buttonText) . '</a>';
        } elseif ($url) {
            $html .= '<a class="lumark-card__link" href="' . esc_url($url) . '">' . esc_html($isProduct ? __('Ver producto', 'lumark-connect') : __('Ver propiedad', 'lumark-connect')) . '</a>';
        }
        return $html . '</div></article>';
    }

    private static function cardCarousel(array $images, string $url, string $alt): string {
        if (!$images) {
            return '<div class="lumark-card__placeholder" role="img" aria-label="' . esc_attr__('Foto no disponible', 'lumark-connect') . '"><span aria-hidden="true">▧</span><span>' . esc_html__('Foto no disponible', 'lumark-connect') . '</span></div>';
        }
        $html = '<div class="lumark-card__carousel" data-lumark-carousel role="group" aria-label="' . esc_attr(sprintf(__('Fotos de %s', 'lumark-connect'), $alt)) . '">';
        $image = '<img class="lumark-card__image" data-lumark-main src="' . esc_url($images[0]) . '" alt="' . esc_attr($alt) . '" loading="lazy" decoding="async" sizes="(max-width: 600px) 100vw, (max-width: 900px) 50vw, 33vw" itemprop="image">';
        $html .= $url !== '' ? '<a class="lumark-card__media-link" href="' . esc_url($url) . '">' . $image . '</a>' : $image;
        if (count($images) > 1) {
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--prev" data-lumark-step="-1" aria-label="' . esc_attr__('Foto anterior', 'lumark-connect') . '">‹</button>';
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--next" data-lumark-step="1" aria-label="' . esc_attr__('Foto siguiente', 'lumark-connect') . '">›</button>';
            $html .= '<span class="lumark-carousel__counter" data-lumark-counter aria-live="polite">1 / ' . count($images) . '</span><div class="lumark-card__slides" aria-hidden="true">';
            foreach ($images as $index => $image) {
                $html .= '<button type="button" tabindex="-1" data-lumark-index="' . (int) $index . '" data-lumark-src="' . esc_url($image) . '" data-lumark-alt="' . esc_attr($alt . ' · ' . ($index + 1)) . '" aria-pressed="' . ($index === 0 ? 'true' : 'false') . '"></button>';
            }
            $html .= '</div>';
        }
        return $html . '</div>';
    }

    public static function property_url(string $id, string $connectionId = ''): string {
        if ($id === '') return '';
        $slug = rawurlencode($id);
        if ($connectionId !== '') $slug .= '--' . rawurlencode($connectionId);
        return home_url('/propiedad-lumark/' . $slug . '/');
    }

    private static function images(array $item, array $allowedFields, string $connectionId = ''): array {
        if (!Lumark_Connect_Permissions::can('photo.read', $connectionId ?: null)) return [];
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
        $wanted = ($item['tipo'] ?? '') === 'producto'
            ? ['categoria', 'category']
            : ['subtipo', 'tipo de propiedad'];
        return self::featureValue($item, $wanted);
    }

    private static function featureValue(array $item, array $aliases): string {
        $features = (array) ($item['caracteristicas'] ?? []);
        $normalizedAliases = array_map(static fn($value) => strtolower(remove_accents((string) $value)), $aliases);
        foreach ($features as $key => $value) {
            if (in_array(strtolower(remove_accents((string) $key)), $normalizedAliases, true) && is_scalar($value)) {
                return trim((string) $value);
            }
        }
        return '';
    }

    private static function propertyStats(array $features): string {
        $item = ['caracteristicas' => $features];
        $bedrooms = self::featureValue($item, ['recamaras', 'recámara', 'bedrooms', 'bedroom']);
        $bathrooms = self::featureValue($item, ['banos', 'baño', 'bathrooms', 'bathroom']);
        if ($bedrooms === '' && $bathrooms === '') return '';

        $html = '<ul class="lumark-card__property-stats" aria-label="' . esc_attr__('Características principales', 'lumark-connect') . '">';
        if ($bedrooms !== '') {
            $html .= '<li aria-label="' . esc_attr(sprintf(__('%s recámaras', 'lumark-connect'), $bedrooms)) . '">'
                . '<svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M5 9V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3M3 18v2m18-2v2"/></svg>'
                . '<strong>' . esc_html($bedrooms) . '</strong><span>' . esc_html__('rec.', 'lumark-connect') . '</span></li>';
        }
        if ($bathrooms !== '') {
            $bathroomLabel = (float) $bathrooms === 1.0 ? __('baño', 'lumark-connect') : __('baños', 'lumark-connect');
            $html .= '<li aria-label="' . esc_attr(sprintf(__('%s %s', 'lumark-connect'), $bathrooms, $bathroomLabel)) . '">'
                . '<svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="M4 12V5a2 2 0 0 1 4 0v2m-4 5h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-2Zm3 7v2m10-2v2M8 7h4"/></svg>'
                . '<strong>' . esc_html($bathrooms) . '</strong><span>' . esc_html($bathroomLabel) . '</span></li>';
        }
        return $html . '</ul>';
    }

    private static function cardHighlights(array $features, bool $includeRoomStats = true): string {
        $wanted = [
            ['label' => 'Operación', 'keys' => ['operacion', 'operation']],
            ['label' => 'Subtipo', 'keys' => ['subtipo', 'tipo de propiedad']],
            ['label' => 'Recámaras', 'keys' => ['recamaras', 'recámara', 'bedrooms']],
            ['label' => 'Baños', 'keys' => ['banos', 'baños', 'bathrooms']],
            ['label' => 'Financiamiento', 'keys' => ['financiamiento', 'tipo de financiamiento']],
            ['label' => 'Superficie', 'keys' => ['superficie', 'm2', 'm²', 'area']],
        ];
        $values = [];
        foreach ($wanted as $field) {
            if (!$includeRoomStats && in_array($field['label'], ['Recámaras', 'Baños'], true)) continue;
            foreach ($features as $key => $value) {
                $normalized = strtolower(remove_accents((string) $key));
                $aliases = array_map(static fn($entry) => strtolower(remove_accents((string) $entry)), $field['keys']);
                if (!in_array($normalized, $aliases, true)) continue;
                if (is_scalar($value) && trim((string) $value) !== '') $values[] = ['label' => $field['label'], 'value' => (string) $value];
                break;
            }
            if (count($values) >= 5) break;
        }
        if (!$values) return '';
        $html = '<ul class="lumark-card__highlights">';
        foreach ($values as $entry) {
            $html .= '<li><span>' . esc_html($entry['label']) . '</span><strong>' . esc_html($entry['value']) . '</strong></li>';
        }
        return $html . '</ul>';
    }

    private static function statusClass(string $status): string {
        $status = strtolower(remove_accents($status));
        if (in_array($status, ['disponible', 'active', 'activo', 'vendido', 'rentado', 'si', 'true'], true)) return 'is-available';
        if (in_array($status, ['reservado', 'pendiente', 'en proceso', 'consultar'], true)) return 'is-pending';
        if (in_array($status, ['agotado', 'retirado', 'cancelado', 'no disponible', 'no', 'false'], true)) return 'is-unavailable';
        return 'is-pending';
    }

    private static function availabilityText(array $item, array $fields): string {
        if (in_array('disponibilidad', $fields, true) && array_key_exists('disponibilidad', $item)) {
            $availability = $item['disponibilidad'];
            if (is_bool($availability) || is_numeric($availability)) {
                return (float) $availability > 0
                    ? __('Disponible', 'lumark-connect')
                    : __('No disponible', 'lumark-connect');
            }
            if (is_scalar($availability) && trim((string) $availability) !== '') return trim((string) $availability);
        }
        if (in_array('estado', $fields, true) && is_scalar($item['estado'] ?? null)) {
            return trim((string) $item['estado']);
        }
        return '';
    }

    private static function whatsappUrl(array $item): string {
        $phone = preg_replace('/\D+/', '', (string) (Lumark_Connect_Permissions::settings()['whatsapp'] ?? ''));
        if ($phone === '') return '';
        $name = (string) ($item['name'] ?? '');
        return 'https://wa.me/' . $phone . '?text=' . rawurlencode(sprintf(__('Hola, me interesa %s', 'lumark-connect'), $name));
    }

    public static function gallery(array $property, array $fields = [], string $connectionId = ''): string {
        $images = self::images($property, $fields, $connectionId);
        if (!$images) {
            return '<div class="lumark-gallery lumark-gallery--empty"><div class="lumark-gallery__placeholder"><span aria-hidden="true">▧</span><span>' . esc_html__('Fotos no disponibles', 'lumark-connect') . '</span></div></div>';
        }
        $name = (string) ($property['name'] ?? '');
        $html = '<div class="lumark-carousel" data-lumark-carousel role="group" aria-label="' . esc_attr(sprintf(__('Fotos de %s', 'lumark-connect'), $name)) . '">';
        $html .= '<div class="lumark-carousel__stage"><img class="lumark-carousel__main" data-lumark-main src="' . esc_url($images[0]) . '" alt="' . esc_attr($name) . '" loading="eager" fetchpriority="high" decoding="async" sizes="(max-width: 900px) 100vw, 55vw">';
        if (count($images) > 1) {
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--prev" data-lumark-step="-1" aria-label="' . esc_attr__('Foto anterior', 'lumark-connect') . '">‹</button>';
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--next" data-lumark-step="1" aria-label="' . esc_attr__('Foto siguiente', 'lumark-connect') . '">›</button>';
        }
        $html .= '<span class="lumark-carousel__counter" data-lumark-counter aria-live="polite">1 / ' . count($images) . '</span></div>';
        if (count($images) > 1) {
            $html .= '<div class="lumark-carousel__thumbs" aria-label="' . esc_attr__('Seleccionar foto', 'lumark-connect') . '">';
            foreach ($images as $index => $image) {
                $html .= '<button type="button" class="lumark-carousel__thumb" data-lumark-index="' . (int) $index . '" data-lumark-src="' . esc_url($image) . '" data-lumark-alt="' . esc_attr($name . ' · ' . ($index + 1)) . '" aria-label="' . esc_attr(sprintf(__('Ver foto %d', 'lumark-connect'), $index + 1)) . '" aria-pressed="' . ($index === 0 ? 'true' : 'false') . '">'
                    . '<img src="' . esc_url($image) . '" alt="" loading="lazy" decoding="async"></button>';
            }
            $html .= '</div>';
        }
        return $html . '</div>';
    }

    public static function detail(array $property): string {
        $settings = Lumark_Connect_Permissions::settings();
        $connectionId = sanitize_key((string) ($property['__lumark_connection_id'] ?? ''));
        $fields = array_values(array_intersect(
            Lumark_Connect_Permissions::clean_fields((array) ($settings['detail_fields'] ?? [])),
            Lumark_Connect_Permissions::visible_fields($connectionId ?: null)
        ));
        $labels = (array) ($settings['field_labels'] ?? []);
        $schemaType = ($property['tipo'] ?? '') === 'producto' ? 'Product' : 'Residence';
        $html = '<article class="lumark-property lumark-property--' . (($property['tipo'] ?? '') === 'producto' ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . esc_attr($schemaType) . '">';
        $html .= self::gallery($property, $fields, $connectionId);
        $html .= '<div class="lumark-property__content">';
        $featuresAllowed = Lumark_Connect_Permissions::can('features.read', $connectionId ?: null)
            && in_array('caracteristicas', $fields, true);
        if (($property['tipo'] ?? '') !== 'producto') {
            $html .= '<div class="lumark-property__badges"><span class="lumark-badge">' . esc_html__('Propiedad', 'lumark-connect') . '</span>';
            $subtype = $featuresAllowed ? self::featureValue($property, ['subtipo', 'tipo de propiedad']) : '';
            if ($subtype !== '') $html .= '<span class="lumark-badge lumark-badge--soft">' . esc_html($subtype) . '</span>';
            $html .= '</div>';
        }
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
                if (($property['tipo'] ?? '') !== 'producto' && $featuresAllowed) {
                    $location = self::featureValue($property, ['ubicacion', 'location', 'localidad']);
                    if ($location !== '') $html .= '<p class="lumark-card__location"><span aria-hidden="true">⌖</span> ' . esc_html($location) . '</p>';
                }
            } elseif ($field === 'precio') {
                $html .= '<p class="lumark-property__price">$'
                    . esc_html(number_format((float) $value, 0, '.', ',')) . ' '
                    . esc_html((string) ($property['moneda'] ?? 'MXN')) . '</p>';
                if (($property['tipo'] ?? '') !== 'producto' && $featuresAllowed) {
                    $html .= self::cardHighlights((array) ($property['caracteristicas'] ?? []));
                }
            } elseif ($field === 'descripcion') {
                $html .= '<section class="lumark-property__description"><h2>' . esc_html($label) . '</h2><p>' . nl2br(esc_html((string) $value)) . '</p></section>';
            } elseif (in_array($field, ['estado', 'disponibilidad'], true)) {
                $status = $field === 'disponibilidad' && (is_bool($value) || is_numeric($value))
                    ? ((float) $value > 0 ? __('Disponible', 'lumark-connect') : __('No disponible', 'lumark-connect'))
                    : (string) $value;
                $html .= '<p class="lumark-card__availability ' . esc_attr(self::statusClass($status)) . '"><span aria-hidden="true">●</span> ' . esc_html($status) . '</p>';
            } else {
                $html .= '<p class="lumark-property__field"><strong>' . esc_html($label) . ':</strong> ' . esc_html((string) $value) . '</p>';
            }
        }
        $whatsapp = self::whatsappUrl($property);
        if ($whatsapp !== '') {
            $buttonText = trim((string) ($settings['button_text'] ?? ''));
            if ($buttonText === '') $buttonText = __('Consultar por WhatsApp', 'lumark-connect');
            $html .= '<a class="lumark-card__link" target="_blank" rel="noopener" href="' . esc_url($whatsapp) . '">' . esc_html($buttonText) . '</a>';
        }
        if (Lumark_Connect_Permissions::can('lead.create', $connectionId ?: null)) {
            $html .= self::lead_form($property, $connectionId);
        }
        return $html . '</div></article>';
    }

    private static function lead_form(array $property, string $connectionId): string {
        $privacyUrl = function_exists('get_privacy_policy_url') ? get_privacy_policy_url() : '';
        $html = '<section class="lumark-lead" aria-labelledby="lumark-lead-title-' . esc_attr(sanitize_html_class((string) ($property['id'] ?? 'property'))) . '">';
        $html .= '<h2 id="lumark-lead-title-' . esc_attr(sanitize_html_class((string) ($property['id'] ?? 'property'))) . '">' . esc_html__('Solicita información', 'lumark-connect') . '</h2>';
        $html .= '<p>' . esc_html__('El CRM recibirá tu consulta junto con la propiedad que estás viendo.', 'lumark-connect') . '</p>';
        $html .= '<form class="lumark-lead-form" data-lumark-lead-form data-endpoint="' . esc_url(rest_url('lumark-connect/v1/leads')) . '" novalidate>';
        $html .= '<input type="hidden" name="connection_id" value="' . esc_attr($connectionId) . '">';
        $html .= '<input type="hidden" name="property_id" value="' . esc_attr((string) ($property['id'] ?? '')) . '">';
        $html .= '<input type="hidden" name="form_started_at" value="0" data-lumark-form-started>';
        $html .= '<input type="hidden" name="idempotency_key" value="" data-lumark-idempotency>';
        $html .= '<label class="lumark-honeypot" aria-hidden="true">' . esc_html__('Dejar vacío', 'lumark-connect') . '<input type="text" name="website" value="" tabindex="-1" autocomplete="off"></label>';
        $html .= '<label>' . esc_html__('Nombre', 'lumark-connect') . '<input name="name" type="text" autocomplete="name" maxlength="255" required></label>';
        $html .= '<div class="lumark-lead-form__contact-fields">';
        $html .= '<label>' . esc_html__('Teléfono', 'lumark-connect') . '<input name="phone" type="tel" autocomplete="tel" maxlength="20" inputmode="tel"></label>';
        $html .= '<label>' . esc_html__('Correo electrónico', 'lumark-connect') . '<input name="email" type="email" autocomplete="email" maxlength="255"></label>';
        $html .= '</div><p class="lumark-lead-form__hint">' . esc_html__('Indica al menos un teléfono o correo.', 'lumark-connect') . '</p>';
        $html .= '<label>' . esc_html__('Mensaje', 'lumark-connect') . '<textarea name="message" rows="4" maxlength="2000" required></textarea></label>';
        $html .= '<label class="lumark-lead-form__consent"><input name="privacy_consent" type="checkbox" value="1" required> <span>';
        $html .= esc_html__('Acepto que mis datos se envíen al CRM para atender esta solicitud.', 'lumark-connect');
        if ($privacyUrl) $html .= ' <a href="' . esc_url($privacyUrl) . '" target="_blank" rel="noopener">' . esc_html__('Aviso de privacidad', 'lumark-connect') . '</a>';
        $html .= '</span></label>';
        $html .= '<button type="submit" class="lumark-lead-form__submit">' . esc_html__('Enviar solicitud', 'lumark-connect') . '</button>';
        $html .= '<p class="lumark-lead-form__status" data-lumark-form-status role="status" aria-live="polite"></p></form></section>';
        return $html;
    }

    public static function styles(): string {
        $settings = Lumark_Connect_Permissions::settings();
        if (($settings['style_mode'] ?? 'custom') !== 'custom') return '';
        $css = (string) ($settings['custom_css'] ?? '');
        if ($css === '') return '';
        $css = preg_replace('~/\*.*?\*/~s', '', $css) ?? '';
        $css = preg_replace('/@import\b|url\s*\([^)]*\)|expression\s*\(|javascript\s*:/i', '', $css) ?? '';
        return self::scopeCss($css);
    }

    /** Frontend CSS is emitted inline only after every selector is rooted here. */
    public static function scoped_styles(): string {
        $path = LUMARK_CONNECT_PATH . 'assets/lumark-connect.css';
        $css = is_readable($path) ? (string) file_get_contents($path) : '';
        $css = preg_replace('~/\*.*?\*/~s', '', $css) ?? '';
        return self::scopeCss($css) . "\n" . self::styles();
    }

    private static function scopeCss(string $css): string {
        $result = '';
        $length = strlen($css);
        $offset = 0;
        while ($offset < $length) {
            $open = strpos($css, '{', $offset);
            if ($open === false) break;
            $selector = trim(substr($css, $offset, $open - $offset));
            $depth = 1;
            $close = $open + 1;
            while ($close < $length && $depth > 0) {
                if ($css[$close] === '{') $depth++;
                elseif ($css[$close] === '}') $depth--;
                $close++;
            }
            if ($depth !== 0) break;
            $body = substr($css, $open + 1, $close - $open - 2);
            if (str_starts_with($selector, '@media') || str_starts_with($selector, '@supports') || str_starts_with($selector, '@container')) {
                $result .= $selector . '{' . self::scopeCss($body) . '}';
            } elseif ($selector !== '' && $selector[0] !== '@'
                && !preg_match('/(^|[\s>+~,])(html|body)([\s.#:\[>+~,]|$)/i', $selector)) {
                $scoped = [];
                foreach (explode(',', $selector) as $part) {
                    $part = trim($part);
                    if ($part === '') continue;
                    $scoped[] = str_starts_with($part, '.lumark-root') ? $part : '.lumark-root ' . $part;
                }
                if ($scoped) $result .= implode(',', $scoped) . '{' . $body . '}';
            }
            $offset = $close;
        }
        return $result;
    }
}
