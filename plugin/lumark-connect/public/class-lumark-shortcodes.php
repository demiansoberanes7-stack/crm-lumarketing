<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Shortcodes {
    /** Negativo: ninguna entrada real puede tener este identificador. */
    private const PAGE_ID = -7319;
    const PRESETS = 'lumark_connect_presets';
    /** Ficha de la dirección /propiedad-lumark/…, si la visita es a una. */
    private static ?array $current = null;
    private static int $catalogs = 0;

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('lumark_inventory', [$this, 'inventory']);
        add_shortcode('lumark_property', [$this, 'property']);
        add_action('wp_head', [$this, 'seo']);
        add_filter('posts_pre_query', [$this, 'property_page'], 10, 2);
    }

    public static function assets(): void {
        if (!wp_style_is('lumark-poppins', 'registered')) {
            wp_register_style('lumark-poppins', 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap', [], null);
        }
        if (!wp_style_is('lumark-connect', 'registered')) {
            wp_register_style('lumark-connect', LUMARK_CONNECT_URL . 'assets/lumark-connect.css', ['lumark-poppins'], LUMARK_CONNECT_VERSION);
        }
        if (!wp_script_is('lumark-connect-frontend', 'registered')) {
            wp_register_script('lumark-connect-frontend', LUMARK_CONNECT_URL . 'assets/lumark-connect.js', [], LUMARK_CONNECT_VERSION, true);
        }
        wp_enqueue_style('lumark-connect');
        wp_enqueue_script('lumark-connect-frontend');
    }

    public static function build_shortcode(array $atts): string {
        $attrs = [
            'operation' => sanitize_text_field($atts['operation'] ?? ''),
            'tipo' => sanitize_text_field($atts['tipo'] ?? ''),
            'categoria' => sanitize_text_field($atts['categoria'] ?? ''),
            'featured' => !empty($atts['featured']) ? 'true' : '',
            'limit' => (int) ($atts['limit'] ?? 24),
            'columns' => (int) ($atts['columns'] ?? 3),
            'filters' => !empty($atts['filters']) ? 'true' : '',
            'order' => sanitize_text_field($atts['order'] ?? 'recientes'),
        ];
        $attrs = array_filter($attrs, fn($v) => $v !== '' && $v !== 0);
        $parts = [];
        foreach ($attrs as $key => $value) $parts[] = $key . '="' . esc_attr((string) $value) . '"';
        return '[lumark_inventory ' . implode(' ', $parts) . ']';
    }

    /** El frontend nunca llama al CRM: renderiza solo datos sincronizados. */
    public function inventory($atts): string {
        $atts = shortcode_atts([
            'operation' => '', 'tipo' => '', 'categoria' => '', 'featured' => '', 'limit' => 24,
            'columns' => 3, 'filters' => '', 'order' => 'recientes', 'preset' => '',
        ], $atts, 'lumark_inventory');
        if ($atts['preset'] !== '') {
            $presets = (array) get_option(self::PRESETS, []);
            $key = sanitize_key($atts['preset']);
            if (isset($presets[$key])) $atts = array_merge($atts, (array) $presets[$key]);
        }

        $items = Lumark_Connect_Sync::items();
        self::assets();
        if (!$items) {
            return '<p class="lumark-error">' . esc_html__('El inventario todavía no se ha sincronizado.', 'lumark-connect') . '</p>';
        }
        $operation = sanitize_text_field((string) wp_unslash($_GET['lm_operacion'] ?? $atts['operation']));
        $tipo = sanitize_text_field((string) wp_unslash($_GET['lm_tipo'] ?? $atts['tipo']));
        $category = sanitize_text_field((string) wp_unslash($_GET['lm_categoria'] ?? $atts['categoria']));
        $search = trim(sanitize_text_field((string) wp_unslash($_GET['lm_buscar'] ?? '')));
        $bedrooms = max(0, (int) ($_GET['lm_recamaras'] ?? 0));
        $order = sanitize_key((string) ($_GET['lm_orden'] ?? $atts['order']));
        $filtered = [];
        foreach ($items as $item) {
            if ($operation !== '' && !self::contains(self::feature($item, ['operacion', 'operation']), $operation)) continue;
            if ($tipo !== '' && strtolower((string) ($item['tipo'] ?? '')) !== strtolower($tipo)) continue;
            if ($category !== '' && !self::contains(self::category($item), $category)) continue;
            if ($search !== '' && !self::contains((string) ($item['name'] ?? '') . ' ' . (string) ($item['descripcion'] ?? '') . ' ' . implode(' ', Lumark_Connect_Render::publicFeatures($item)), $search)) continue;
            if ($bedrooms > 0 && (float) self::feature($item, ['recamaras', 'recamara', 'bedrooms']) < $bedrooms) continue;
            if (!empty($atts['featured']) && ($item['destacada'] ?? false) !== true && ($item['destacada'] ?? '') !== 'true') continue;
            $filtered[] = $item;
        }
        // Lo que no tiene precio va al final en ambos sentidos.
        if ($order === 'precio_asc') usort($filtered, fn($a, $b) => ((float) ($a['precio'] ?? 0) ?: INF) <=> ((float) ($b['precio'] ?? 0) ?: INF));
        if ($order === 'precio_desc') usort($filtered, fn($a, $b) => (float) ($b['precio'] ?? 0) <=> (float) ($a['precio'] ?? 0));

        $limit = max(1, min(100, (int) $atts['limit']));
        $paged = max(1, (int) ($_GET['lm_page'] ?? 1));
        $pageItems = array_slice($filtered, ($paged - 1) * $limit, $limit);
        $pages = (int) ceil(count($filtered) / $limit);

        self::$catalogs++;
        $anchor = 'lumark-inventario' . (self::$catalogs > 1 ? '-' . self::$catalogs : '');
        $html = '<style>' . Lumark_Connect_Render::styles() . '</style>'
            . '<section class="lumark-catalog alignwide" id="' . esc_attr($anchor) . '" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '" aria-label="' . esc_attr__('Catálogo', 'lumark-connect') . '">';
        if ($atts['filters'] === 'true') {
            $html .= self::filters($items, $anchor, compact('operation', 'tipo', 'category', 'search', 'bedrooms', 'order'), count($filtered));
        }
        if (!$pageItems) {
            $html .= '<div class="lumark-empty">' . Lumark_Connect_Render::icon('search') . '<strong>' . esc_html__('No encontramos resultados', 'lumark-connect') . '</strong><p>'
                . esc_html__('Prueba con otra zona, tipo de propiedad u operación.', 'lumark-connect') . '</p><a class="lumark-button lumark-button--primary" href="' . esc_url(self::clear_url($anchor)) . '">' . esc_html__('Ver todo el catálogo', 'lumark-connect') . '</a></div></section>';
            return $html;
        }
        $html .= '<div class="' . esc_attr(Lumark_Connect_Render::wrapper_class((int) $atts['columns'])) . '">';
        foreach ($pageItems as $item) $html .= Lumark_Connect_Render::card((array) $item);
        return $html . '</div>' . self::pagination($paged, $pages, $anchor) . '</section>';
    }

    /** Compara sin acentos ni mayúsculas: «recamaras» encuentra «Recámaras». */
    private static function contains(string $haystack, string $needle): bool {
        return str_contains(strtolower(remove_accents($haystack)), strtolower(remove_accents($needle)));
    }

    /** @param array{operation:string,tipo:string,category:string,search:string,bedrooms:int,order:string} $current */
    private static function filters(array $items, string $anchor, array $current, int $found): string {
        $operations = [];
        $categories = [];
        $kinds = [];
        $hasBedrooms = false;
        foreach ($items as $item) {
            $operations[] = self::feature($item, ['operacion', 'operation']);
            $categories[] = self::category($item);
            $kinds[] = (string) ($item['tipo'] ?? '');
            $hasBedrooms = $hasBedrooms || (float) self::feature($item, ['recamaras', 'recamara', 'bedrooms']) > 0;
        }
        $choices = static function (array $values): array {
            $values = array_unique(array_filter($values, static fn($value) => $value !== ''));
            natcasesort($values);
            return array_combine($values, $values);
        };
        $select = static function (string $name, string $label, string $all, array $options, string $selected): string {
            // Un valor que llega del shortcode o de un enlace puede venir escrito de otra forma.
            foreach (array_keys($options) as $value) {
                if ($selected !== '' && strcasecmp(remove_accents((string) $value), remove_accents($selected)) === 0) $selected = (string) $value;
            }
            if ($selected !== '' && !isset($options[$selected])) $options[$selected] = $selected;
            $html = '<label><span>' . esc_html($label) . '</span><select name="' . esc_attr($name) . '">' . ($all !== '' ? '<option value="">' . esc_html($all) . '</option>' : '');
            foreach ($options as $value => $text) $html .= '<option value="' . esc_attr((string) $value) . '" ' . selected($selected, (string) $value, false) . '>' . esc_html((string) $text) . '</option>';
            return $html . '</select></label>';
        };
        $operations = $choices($operations);
        $categories = $choices($categories);
        $html = '<form class="lumark-filters" method="get" action="#' . esc_attr($anchor) . '">';
        // Con enlaces simples la página viaja como ?page_id=…: sin esto el buscador saldría de ella.
        foreach ($_GET as $key => $value) {
            if (str_starts_with((string) $key, 'lm_') || !is_scalar($value)) continue;
            $html .= '<input type="hidden" name="' . esc_attr((string) $key) . '" value="' . esc_attr((string) wp_unslash($value)) . '">';
        }
        $html .= '<label class="lumark-filters__search"><span>' . esc_html__('Buscar', 'lumark-connect') . '</span><span class="lumark-filters__box">' . Lumark_Connect_Render::icon('search')
            . '<input type="search" name="lm_buscar" value="' . esc_attr($current['search']) . '" placeholder="' . esc_attr__('Zona, nombre o característica', 'lumark-connect') . '"></span></label>';
        if ($operations) $html .= $select('lm_operacion', __('Operación', 'lumark-connect'), __('Todas', 'lumark-connect'), $operations, $current['operation']);
        if (count(array_unique($kinds)) > 1) {
            $html .= $select('lm_tipo', __('Inventario', 'lumark-connect'), __('Todo', 'lumark-connect'), ['inmueble' => __('Propiedades', 'lumark-connect'), 'producto' => __('Productos', 'lumark-connect')], $current['tipo']);
        }
        if (count($categories) > 1) $html .= $select('lm_categoria', __('Tipo', 'lumark-connect'), __('Todos', 'lumark-connect'), $categories, $current['category']);
        if ($hasBedrooms) {
            $html .= $select('lm_recamaras', __('Recámaras', 'lumark-connect'), __('Cualquiera', 'lumark-connect'), ['1' => '1+', '2' => '2+', '3' => '3+', '4' => '4+'], $current['bedrooms'] > 0 ? (string) $current['bedrooms'] : '');
        }
        $html .= $select('lm_orden', __('Ordenar por', 'lumark-connect'), '', [
            'recientes' => __('Más recientes', 'lumark-connect'), 'precio_asc' => __('Menor precio', 'lumark-connect'), 'precio_desc' => __('Mayor precio', 'lumark-connect'),
        ], $current['order']);
        $html .= '<button type="submit" class="lumark-button lumark-button--primary">' . esc_html__('Buscar', 'lumark-connect') . '</button></form>';

        $active = array_filter(['lm_buscar', 'lm_operacion', 'lm_tipo', 'lm_categoria', 'lm_recamaras'], static fn($key) => ($_GET[$key] ?? '') !== '');
        return $html . '<div class="lumark-results" role="status"><span><strong>' . esc_html(number_format_i18n($found)) . '</strong> ' . esc_html(_n('resultado', 'resultados', $found, 'lumark-connect')) . '</span>'
            . ($active ? '<a href="' . esc_url(self::clear_url($anchor)) . '">' . esc_html__('Limpiar filtros', 'lumark-connect') . '</a>' : '') . '</div>';
    }

    private static function clear_url(string $anchor): string {
        return remove_query_arg(['lm_buscar', 'lm_operacion', 'lm_tipo', 'lm_categoria', 'lm_recamaras', 'lm_orden', 'lm_page']) . '#' . $anchor;
    }

    private static function pagination(int $current, int $pages, string $anchor): string {
        if ($pages < 2) return '';
        $link = static fn(int $page, string $text, string $label, string $attributes = '') =>
            '<a href="' . esc_url(add_query_arg('lm_page', $page) . '#' . $anchor) . '" aria-label="' . esc_attr($label) . '"' . $attributes . '>' . $text . '</a>';
        $html = '<nav class="lumark-pagination" aria-label="' . esc_attr__('Páginas del catálogo', 'lumark-connect') . '">';
        if ($current > 1) $html .= $link($current - 1, '←', __('Página anterior', 'lumark-connect'));
        $previous = 0;
        foreach (range(1, $pages) as $page) {
            if ($page !== 1 && $page !== $pages && abs($page - $current) > 1) continue;
            if ($page - $previous > 1) $html .= '<span aria-hidden="true">…</span>';
            $html .= $link($page, (string) $page, sprintf(__('Página %d', 'lumark-connect'), $page), $page === $current ? ' aria-current="page"' : '');
            $previous = $page;
        }
        if ($current < $pages) $html .= $link($current + 1, '→', __('Página siguiente', 'lumark-connect'));
        return $html . '</nav>';
    }

    private static function feature(array $item, array $wanted): string {
        foreach ((array) ($item['caracteristicas'] ?? []) as $key => $value) {
            if (in_array(strtolower(remove_accents((string) $key)), $wanted, true) && is_scalar($value) && trim((string) $value) !== '') return trim((string) $value);
        }
        return '';
    }

    private static function category(array $item): string {
        return self::feature($item, ($item['tipo'] ?? '') === 'inmueble' ? ['subtipo', 'tipo de propiedad'] : ['categoria', 'category'])
            ?: __('Sin categoría', 'lumark-connect');
    }

    public function property($atts): string {
        $atts = shortcode_atts(['id' => '', 'source' => ''], $atts, 'lumark_property');
        $id = sanitize_text_field((string) $atts['id']);
        $source = sanitize_key((string) $atts['source']);
        if ($id === '') return '';
        $property = Lumark_Connect_Sync::find($id, $source !== '' ? $source : null);
        if (!$property) {
            return '<p class="lumark-error">' . esc_html__('Este elemento no está disponible.', 'lumark-connect') . '</p>';
        }
        self::assets();
        return '<style>' . Lumark_Connect_Render::styles() . '</style><div class="lumark-catalog alignwide" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">'
            . Lumark_Connect_Render::detail($property) . self::related($property) . '</div>';
    }

    /**
     * La dirección de una ficha no corresponde a ninguna entrada de WordPress. Se
     * responde con una página en memoria: el tema dibuja una sola ficha, y la que
     * dejó de publicarse da un 404 de verdad.
     */
    public function property_page($posts, WP_Query $query) {
        $slug = $query->is_main_query() ? (string) $query->get('lumark_property') : '';
        if ($slug === '') return $posts;
        $source = '';
        if (preg_match('/^(.*)--([a-f0-9]{24})$/', $slug, $matches)) [, $slug, $source] = $matches;
        self::$current = Lumark_Connect_Sync::find(rawurldecode($slug), $source !== '' ? $source : null);
        $query->is_home = false;
        if (!self::$current) return [];

        $query->is_page = $query->is_singular = true;
        $query->found_posts = $query->max_num_pages = 1;
        $page = new WP_Post((object) [
            'ID' => self::PAGE_ID, 'post_type' => 'page', 'post_status' => 'publish', 'post_author' => 0,
            // El título lo dibuja la ficha; el de la pestaña del navegador sale de `document_title`.
            'post_title' => '', 'post_name' => 'propiedad-lumark',
            'post_content' => sprintf('[lumark_property id="%s" source="%s"]', esc_attr((string) self::$current['id']), esc_attr($source)),
            'post_date' => current_time('mysql'), 'post_date_gmt' => current_time('mysql', true),
            'comment_status' => 'closed', 'ping_status' => 'closed', 'filter' => 'raw',
        ]);
        add_filter('redirect_canonical', '__return_false');
        add_filter('pre_get_document_title', static fn() => (string) (self::$current['name'] ?? '') . ' | ' . get_bloginfo('name'));
        remove_action('template_redirect', 'wp_shortlink_header', 11);
        foreach (['rel_canonical', 'wp_shortlink_wp_head', 'wp_oembed_add_discovery_links'] as $hook) remove_action('wp_head', $hook, has_action('wp_head', $hook) ?: 10);
        return [$page];
    }

    private function related(array $property): string {
        $items = array_filter(Lumark_Connect_Sync::items(), fn($i) =>
            (string) ($i['id'] ?? '') !== (string) ($property['id'] ?? '')
            || (string) ($i['__lumark_connection_id'] ?? '') !== (string) ($property['__lumark_connection_id'] ?? '')
        );
        // Primero las del mismo tipo: son las que esa persona está comparando.
        $category = self::category($property);
        usort($items, static fn($a, $b) => (self::category($b) === $category) <=> (self::category($a) === $category));
        $items = array_slice($items, 0, 3);
        if (!$items) return '';
        $html = '<h2 class="lumark-related-title">' . esc_html__('También te puede interesar', 'lumark-connect') . '</h2>';
        $html .= '<div class="' . esc_attr(Lumark_Connect_Render::wrapper_class(3)) . '">';
        foreach ($items as $item) $html .= Lumark_Connect_Render::card((array) $item);
        return $html . '</div>';
    }

    public function seo(): void {
        if (!self::$current) return;
        $p = self::$current;
        $title = (string) ($p['name'] ?? 'Propiedad');
        $desc = wp_strip_all_tags((string) ($p['descripcion'] ?? ''));
        echo '<link rel="canonical" href="' . esc_url(Lumark_Connect_Render::property_url((string) ($p['id'] ?? ''), (string) ($p['__lumark_connection_id'] ?? ''))) . '">';
        echo '<meta property="og:type" content="website">';
        echo '<meta property="og:title" content="' . esc_attr($title) . '">';
        echo '<meta property="og:description" content="' . esc_attr(mb_substr($desc, 0, 155)) . '">';
        $photo = $p['fotoPrincipal'] ?? ($p['galeria'][0] ?? '');
        if ($photo) echo '<meta property="og:image" content="' . esc_url((string) $photo) . '">';
    }
}
