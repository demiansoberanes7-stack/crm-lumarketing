<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Render {
    public static function wrapper_class(int $columns): string {
        return 'lumark-inventory lumark-cols-' . max(1, min(6, $columns));
    }

    /** Iconos de línea propios: el catálogo no depende de una fuente ni de un servicio externo. */
    private const ICONS = [
        'bed' => 'M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M5 9V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3M3 18v2m18-2v2',
        'bath' => 'M4 12V5a2 2 0 0 1 4 0v2m-4 5h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-2Zm3 7v2m10-2v2M8 7h4',
        'car' => 'M5 11l1.6-4.4A2 2 0 0 1 8.5 5.300h7a2 2 0 0 1 1.900 1.300L19 11M4 11h16a1 1 0 0 1 1 1v5H3v-5a1 1 0 0 1 1-1Zm1 6v2m14-2v2M7 14h.01M17 14h.01',
        'area' => 'M4 9V4h5M20 15v5h-5M4 4l6 6m10 10-6-6M15 4h5v5M9 20H4v-5',
        'pin' => 'M12 21s-7-6.200-7-11.500a7 7 0 0 1 14 0C19 14.800 12 21 12 21Zm0-9a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
        'photo' => 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 11 5-5 4 4 3-3 6 6M15.500 9.500h.01',
        'chat' => 'M4 20l1.300-4A8 8 0 1 1 8.200 19L4 20Zm5-9.500h6M9 13.500h4',
        'search' => 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 4 4',
        'back' => 'M19 12H5m6-6-6 6 6 6',
    ];

    public static function icon(string $name): string {
        return '<svg aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="' . self::ICONS[$name] . '"/></svg>';
    }

    public static function css_vars(): string {
        $s = Lumark_Connect_Permissions::settings();
        return '--lm-primary:' . esc_attr($s['primary_color'] ?? '#111111') . ';'
            . '--lm-secondary:' . esc_attr($s['secondary_color'] ?? '#c9a24b') . ';'
            . '--lm-price:' . esc_attr($s['price_color'] ?? '#8a6516') . ';'
            . '--lm-title-color:' . esc_attr($s['title_color'] ?? ($s['primary_color'] ?? '#111111')) . ';'
            . '--lm-text:' . esc_attr($s['text_color'] ?? '#55524b') . ';'
            . '--lm-button-text:' . esc_attr($s['button_text_color'] ?? ($s['secondary_color'] ?? '#c9a24b')) . ';'
            . '--lm-font:' . esc_attr($s['font_family'] ?? 'inherit') . ';'
            . '--lm-title-font:' . esc_attr($s['title_font_family'] ?? 'Poppins, sans-serif') . ';'
            . '--lm-size:' . esc_attr($s['font_size'] ?? '15px') . ';'
            . '--lm-gap:' . esc_attr($s['spacing'] ?? '24px') . ';'
            . '--lm-radius:' . esc_attr($s['border_radius'] ?? '16px') . ';'
            . '--lm-shadow:' . esc_attr($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)') . ';'
            . '--lm-ratio:' . esc_attr($s['image_ratio'] ?? '4 / 3') . ';';
    }

    /** @return array<int,string> Campos que esta ficha puede mostrar con los permisos vigentes. */
    private static function fields(string $group, string $connectionId): array {
        return array_values(array_intersect(
            Lumark_Connect_Permissions::clean_fields((array) (Lumark_Connect_Permissions::settings()[$group] ?? [])),
            Lumark_Connect_Permissions::visible_fields($connectionId ?: null)
        ));
    }

    public static function card(array $property): string {
        $connectionId = sanitize_key((string) ($property['__lumark_connection_id'] ?? ''));
        $fields = self::fields('card_fields', $connectionId);
        $alternate = (array) (Lumark_Connect_Permissions::settings()['alternate_text'] ?? []);
        $id = (string) ($property['id'] ?? '');
        $name = in_array('name', $fields, true) ? (string) ($property['name'] ?? '') : '';
        $isProduct = ($property['tipo'] ?? '') === 'producto';
        $features = in_array('caracteristicas', $fields, true) ? self::publicFeatures($property) : [];
        $url = Lumark_Connect_Permissions::can('property.read', $connectionId ?: null)
            ? self::property_url($id, $connectionId)
            : '';

        $html = '<article class="lumark-card lumark-card--' . ($isProduct ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . ($isProduct ? 'Product' : 'Residence') . '">'
            . '<div class="lumark-card__media">' . self::cardCarousel(self::images($property, $fields, $connectionId), $url, (string) ($alternate[$id] ?? ($property['name'] ?? '')))
            . self::badges($property, $features) . '</div><div class="lumark-card__body">';
        if (in_array('precio', $fields, true)) $html .= self::price($property, 'lumark-card__price');
        if ($name !== '') {
            $title = '<h3 class="lumark-card__title" itemprop="name">' . esc_html($name) . '</h3>';
            $html .= $url !== '' ? '<a class="lumark-card__title-link" href="' . esc_url($url) . '">' . $title . '</a>' : $title;
        }
        $html .= self::location($features);
        if (in_array('descripcion', $fields, true) && !empty($property['descripcion'])) {
            $html .= '<p class="lumark-card__description">' . esc_html((string) $property['descripcion']) . '</p>';
        }
        $html .= self::propertyStats($features);
        $financing = self::featureValue(['caracteristicas' => $features], ['financiamiento', 'tipo de financiamiento']);
        if ($financing !== '') $html .= self::tag(__('Financiamiento', 'lumark-connect'), $financing);
        $html .= self::availability(self::availabilityText($property, $fields));

        $whatsapp = self::whatsapp_url($property);
        $html .= '<div class="lumark-card__actions">';
        if ($url !== '') {
            $html .= '<a class="lumark-card__link" href="' . esc_url($url) . '" aria-label="' . esc_attr(sprintf(__('Ver detalles de %s', 'lumark-connect'), (string) ($property['name'] ?? ''))) . '">' . esc_html__('Ver detalles', 'lumark-connect') . '</a>';
        }
        if ($whatsapp !== '') {
            $html .= '<a class="' . ($url !== '' ? 'lumark-card__contact' : 'lumark-card__link') . '" target="_blank" rel="noopener" href="' . esc_url($whatsapp) . '" title="' . esc_attr(self::contact_text()) . '" aria-label="' . esc_attr(self::contact_text() . ': ' . (string) ($property['name'] ?? '')) . '">'
                . ($url !== '' ? self::icon('chat') : esc_html(self::contact_text())) . '</a>';
        }
        return $html . '</div></div></article>';
    }

    private static function contact_text(): string {
        return trim((string) (Lumark_Connect_Permissions::settings()['button_text'] ?? '')) ?: __('Consultar por WhatsApp', 'lumark-connect');
    }

    /** Operación y tipo: lo primero que alguien descarta al recorrer un catálogo. */
    private static function badges(array $property, array $features, string $class = 'lumark-card__badges'): string {
        $item = ['caracteristicas' => $features] + $property;
        $badges = array_filter([
            self::featureValue($item, ['operacion', 'operation']),
            self::itemCategory($item),
        ], static fn($value) => $value !== '');
        if (($property['destacada'] ?? false) === true || ($property['destacada'] ?? '') === 'true') array_unshift($badges, __('Destacada', 'lumark-connect'));
        if (!$badges) return '';
        $html = '';
        foreach (array_values($badges) as $index => $badge) $html .= '<span class="lumark-badge' . ($index === 0 ? '' : ' lumark-badge--soft') . '">' . esc_html($badge) . '</span>';
        return '<div class="' . esc_attr($class) . '">' . $html . '</div>';
    }

    /** Sin precio capturado no se inventa un $0. */
    private static function price(array $property, string $class): string {
        $price = is_numeric($property['precio'] ?? null) ? (float) $property['precio'] : 0.0;
        if ($price <= 0) return '<p class="' . esc_attr($class) . ' is-pending">' . esc_html__('Precio a consultar', 'lumark-connect') . '</p>';
        $currency = (string) ($property['moneda'] ?? 'MXN');
        return '<p class="' . esc_attr($class) . '" itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="' . esc_attr((string) $price) . '">'
            . '$' . esc_html(number_format($price, floor($price) === $price ? 0 : 2, '.', ',')) . ' <small itemprop="priceCurrency">' . esc_html($currency) . '</small></p>';
    }

    private static function location(array $features): string {
        $item = ['caracteristicas' => $features];
        $place = implode(', ', array_filter([
            self::featureValue($item, ['colonia']),
            self::featureValue($item, ['ciudad']) ?: self::featureValue($item, ['municipio']),
        ])) ?: self::featureValue($item, ['ubicacion', 'location', 'localidad']);
        return $place === '' ? '' : '<p class="lumark-card__location">' . self::icon('pin') . '<span>' . esc_html($place) . '</span></p>';
    }

    private static function tag(string $label, string $value): string {
        return '<ul class="lumark-card__highlights"><li><span>' . esc_html($label) . '</span><strong>' . esc_html($value) . '</strong></li></ul>';
    }

    private static function availability(string $status): string {
        if ($status === '') return '';
        return '<p class="lumark-card__availability ' . esc_attr(self::statusClass($status)) . '"><span aria-hidden="true">●</span> ' . esc_html(mb_strtoupper(mb_substr($status, 0, 1)) . mb_substr($status, 1)) . '</p>';
    }

    /**
     * Características que puede leer un visitante. El CRM ya filtra las privadas;
     * aquí se repite porque el sitio puede estar conectado a uno sin actualizar.
     */
    public static function publicFeatures(array $property): array {
        $out = [];
        foreach ((array) ($property['caracteristicas'] ?? []) as $key => $value) {
            $key = trim((string) $key);
            if ($key === '' || !is_scalar($value) || trim((string) $value) === '') continue;
            if (preg_match('/^_|propietari|dueno|intern[ao]|comision|costo|asesor|^destacada$|^latitud$|^longitud$/', strtolower(remove_accents($key)))) continue;
            $out[$key] = trim((string) $value);
        }
        return $out;
    }

    private static function cardCarousel(array $images, string $url, string $alt): string {
        if (!$images) {
            return '<div class="lumark-card__placeholder">' . self::icon('photo') . '<span>' . esc_html__('Foto no disponible', 'lumark-connect') . '</span></div>';
        }
        $html = '<div class="lumark-card__carousel" data-lumark-carousel role="group" aria-label="' . esc_attr(sprintf(__('Fotos de %s', 'lumark-connect'), $alt)) . '">';
        $image = '<img class="lumark-card__image" data-lumark-main src="' . esc_url($images[0]) . '" alt="' . esc_attr($alt) . '" loading="lazy" itemprop="image">';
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
        $parking = self::featureValue($item, ['autos', 'estacionamiento', 'estacionamientos']);
        $area = self::featureValue($item, ['superficie de construccion', 'superficie', 'superficie de terreno', 'm2', 'm²', 'area']);
        // El CRM pide solo el número, pero hay fichas capturadas como «120 m2».
        if (is_numeric($area)) $area = number_format((float) $area) . ' m²';
        $stats = array_filter([
            ['bed', $bedrooms, __('rec.', 'lumark-connect'), __('recámaras', 'lumark-connect')],
            ['bath', $bathrooms, (float) $bathrooms === 1.0 ? __('baño', 'lumark-connect') : __('baños', 'lumark-connect'), __('baños', 'lumark-connect')],
            ['car', $parking, __('autos', 'lumark-connect'), __('lugares de estacionamiento', 'lumark-connect')],
            ['area', $area, '', __('de superficie', 'lumark-connect')],
        ], static fn($stat) => $stat[1] !== '' && $stat[1] !== '0');
        if (!$stats) return '';

        $html = '<ul class="lumark-card__property-stats" aria-label="' . esc_attr__('Características principales', 'lumark-connect') . '">';
        foreach ($stats as [$icon, $value, $short, $label]) {
            $html .= '<li title="' . esc_attr($value . ' ' . $label) . '">' . self::icon($icon) . '<strong>' . esc_html($value) . '</strong>'
                . ($short !== '' ? '<span>' . esc_html($short) . '</span>' : '') . '</li>';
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

    /** Con una propiedad, el mensaje ya dice cuál interesa. */
    public static function whatsapp_url(array $item = []): string {
        $phone = preg_replace('/\D+/', '', (string) (Lumark_Connect_Permissions::settings()['whatsapp'] ?? ''));
        if ($phone === '') return '';
        $name = (string) ($item['name'] ?? '');
        return 'https://wa.me/' . $phone . '?text=' . rawurlencode($name !== ''
            ? sprintf(__('Hola, me interesa %s', 'lumark-connect'), $name)
            : __('Hola, quiero información', 'lumark-connect'));
    }

    public static function gallery(array $property, array $fields = [], string $connectionId = ''): string {
        $images = self::images($property, $fields, $connectionId);
        if (!$images) {
            return '<div class="lumark-gallery lumark-gallery--empty"><div class="lumark-gallery__placeholder">' . self::icon('photo') . '<span>' . esc_html__('Fotos no disponibles', 'lumark-connect') . '</span></div></div>';
        }
        $name = (string) ($property['name'] ?? '');
        $html = '<div class="lumark-carousel" data-lumark-carousel role="group" aria-label="' . esc_attr(sprintf(__('Fotos de %s', 'lumark-connect'), $name)) . '">';
        $html .= '<div class="lumark-carousel__stage"><img class="lumark-carousel__main" data-lumark-main src="' . esc_url($images[0]) . '" alt="' . esc_attr($name) . '" loading="eager">';
        if (count($images) > 1) {
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--prev" data-lumark-step="-1" aria-label="' . esc_attr__('Foto anterior', 'lumark-connect') . '">‹</button>';
            $html .= '<button type="button" class="lumark-carousel__arrow lumark-carousel__arrow--next" data-lumark-step="1" aria-label="' . esc_attr__('Foto siguiente', 'lumark-connect') . '">›</button>';
        }
        $html .= '<span class="lumark-carousel__counter" data-lumark-counter aria-live="polite">1 / ' . count($images) . '</span></div>';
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
        $connectionId = sanitize_key((string) ($property['__lumark_connection_id'] ?? ''));
        $fields = self::fields('detail_fields', $connectionId);
        $labels = (array) (Lumark_Connect_Permissions::settings()['field_labels'] ?? []);
        $isProduct = ($property['tipo'] ?? '') === 'producto';
        $features = in_array('caracteristicas', $fields, true) ? self::publicFeatures($property) : [];
        $has = static fn(string $field) => in_array($field, $fields, true) && isset($property[$field]) && $property[$field] !== '';

        $summary = self::badges($property, $features, 'lumark-property__badges');
        if ($has('name')) $summary .= '<h1 class="lumark-property__title" itemprop="name">' . esc_html((string) $property['name']) . '</h1>';
        $summary .= self::location($features);
        if (in_array('precio', $fields, true)) $summary .= self::price($property, 'lumark-property__price');
        $summary .= self::propertyStats($features) . self::availability(self::availabilityText($property, $fields));
        $whatsapp = self::whatsapp_url($property);
        if ($whatsapp !== '') {
            $summary .= '<a class="lumark-button lumark-button--primary" target="_blank" rel="noopener" href="' . esc_url($whatsapp) . '">' . self::icon('chat') . esc_html(self::contact_text()) . '</a>';
        }

        $content = '';
        if ($has('descripcion')) {
            $content .= '<section class="lumark-property__description"><h2>' . esc_html((string) (($labels['descripcion'] ?? '') ?: __('Descripción', 'lumark-connect'))) . '</h2><p>' . nl2br(esc_html((string) $property['descripcion'])) . '</p></section>';
        }
        if ($features) {
            $content .= '<section class="lumark-property__specs"><h2>' . esc_html__('Características', 'lumark-connect') . '</h2><dl>';
            foreach ($features as $key => $feature) $content .= '<div><dt>' . esc_html((string) $key) . '</dt><dd>' . esc_html($feature) . '</dd></div>';
            $content .= '</dl></section>';
        }
        $form = Lumark_Connect_Form::for_property($property);
        return '<a class="lumark-property__back" data-lumark-back hidden href="' . esc_url(home_url('/')) . '">' . self::icon('back') . esc_html__('Volver al catálogo', 'lumark-connect') . '</a>'
            . '<article class="lumark-property lumark-property--' . ($isProduct ? 'product' : 'property') . '" itemscope itemtype="https://schema.org/' . ($isProduct ? 'Product' : 'Residence') . '">'
            . self::gallery($property, $fields, $connectionId)
            . '<div class="lumark-property__aside"><div class="lumark-property__summary">' . $summary . '</div>' . $form . '</div>'
            . ($content !== '' ? '<div class="lumark-property__content">' . $content . '</div>' : '') . '</article>';
    }

    public static function styles(): string {
        return (string) (Lumark_Connect_Permissions::settings()['custom_css'] ?? '');
    }
}
