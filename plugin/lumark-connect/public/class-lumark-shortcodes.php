<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Shortcodes {
    const PRESETS = 'lumark_connect_presets';
    private static ?array $current = null;
    private static bool $assetsLoaded = false;

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('lumark_inventory', [$this, 'inventory']);
        add_shortcode('lumark_property', [$this, 'property']);
        add_action('wp_head', [$this, 'seo']);
        add_filter('the_content', [$this, 'property_from_rewrite']);
    }

    private static function assets(): void {
        if (self::$assetsLoaded) return;
        self::$assetsLoaded = true;
        $settings = Lumark_Connect_Permissions::settings();
        $fontDeps = [];
        if (($settings['style_mode'] ?? 'custom') === 'custom'
            && (str_contains((string) ($settings['font_family'] ?? ''), 'Poppins') || str_contains((string) ($settings['title_font_family'] ?? ''), 'Poppins'))) {
            if (!wp_style_is('lumark-poppins', 'registered')) {
                wp_register_style('lumark-poppins', 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap', [], null);
            }
            $fontDeps[] = 'lumark-poppins';
        }
        if (!wp_style_is('lumark-connect', 'registered')) {
            wp_register_style('lumark-connect', false, $fontDeps, LUMARK_CONNECT_VERSION);
        }
        if (!wp_script_is('lumark-connect-frontend', 'registered')) {
            wp_register_script('lumark-connect-frontend', LUMARK_CONNECT_URL . 'assets/lumark-connect.js', [], LUMARK_CONNECT_VERSION, true);
        }
        wp_enqueue_style('lumark-connect');
        wp_add_inline_style('lumark-connect', Lumark_Connect_Render::scoped_styles());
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
        $settings = Lumark_Connect_Permissions::settings();
        $atts = shortcode_atts([
            'operation' => '', 'tipo' => '', 'categoria' => '', 'featured' => '', 'limit' => 24,
            'columns' => (int) ($settings['columns'] ?? 3), 'filters' => '', 'order' => 'recientes', 'preset' => '',
        ], $atts, 'lumark_inventory');
        if ($atts['preset'] !== '') {
            $presets = (array) get_option(self::PRESETS, []);
            $key = sanitize_key($atts['preset']);
            if (isset($presets[$key])) $atts = array_merge($atts, (array) $presets[$key]);
        }

        $items = Lumark_Connect_Sync::items();
        if (!$items) {
            return '<p class="lumark-error">' . esc_html__('El inventario todavía no se ha sincronizado.', 'lumark-connect') . '</p>';
        }
        $operation = sanitize_text_field((string) ($_GET['lm_operacion'] ?? $atts['operation']));
        $tipo = sanitize_text_field((string) ($_GET['lm_tipo'] ?? $atts['tipo']));
        $category = sanitize_text_field((string) ($_GET['lm_categoria'] ?? $atts['categoria']));
        $filtered = [];
        foreach ($items as $item) {
            $features = (array) ($item['caracteristicas'] ?? []);
            $op = strtolower((string) ($features['Operacion'] ?? ''));
            if ($operation !== '' && strpos($op, strtolower($operation)) === false) continue;
            if ($tipo !== '' && strtolower((string) ($item['tipo'] ?? '')) !== strtolower($tipo)) continue;
            if ($category !== '' && stripos(self::category($item), $category) === false) continue;
            if (!empty($atts['featured']) && ($item['destacada'] ?? false) !== true && ($item['destacada'] ?? '') !== 'true') continue;
            $filtered[] = $item;
        }
        if ($atts['order'] === 'precio_asc') usort($filtered, fn($a, $b) => (float) ($a['precio'] ?? 0) <=> (float) ($b['precio'] ?? 0));
        if ($atts['order'] === 'precio_desc') usort($filtered, fn($a, $b) => (float) ($b['precio'] ?? 0) <=> (float) ($a['precio'] ?? 0));

        $limit = max(1, min(100, (int) $atts['limit']));
        $paged = max(1, (int) ($_GET['lm_page'] ?? 1));
        $pageItems = array_slice($filtered, ($paged - 1) * $limit, $limit);
        $pages = (int) ceil(count($filtered) / $limit);

        self::assets();
        $html = '<div class="lumark-root">';
        if ($atts['filters'] === 'true') {
            $html .= '<form class="lumark-filters" method="get">'
                . '<label>' . esc_html__('Operación', 'lumark-connect') . ' <input name="lm_operacion" value="' . esc_attr($operation) . '"></label>'
                . '<label>' . esc_html__('Inventario', 'lumark-connect') . ' <select name="lm_tipo"><option value="">' . esc_html__('Todos', 'lumark-connect') . '</option><option value="inmueble" ' . selected($tipo, 'inmueble', false) . '>' . esc_html__('Propiedades', 'lumark-connect') . '</option><option value="producto" ' . selected($tipo, 'producto', false) . '>' . esc_html__('Productos', 'lumark-connect') . '</option></select></label>'
                . '<label>' . esc_html__('Categoría', 'lumark-connect') . ' <input name="lm_categoria" value="' . esc_attr($category) . '"></label>'
                . '<button type="submit">' . esc_html__('Buscar', 'lumark-connect') . '</button></form>';
        }
        $html .= '<div class="' . esc_attr(Lumark_Connect_Render::wrapper_class((int) $atts['columns'])) . '" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">';
        foreach ($pageItems as $item) $html .= Lumark_Connect_Render::card((array) $item);
        $html .= '</div>';
        if ($pages > 1) {
            $html .= '<nav class="lumark-pagination">';
            for ($i = 1; $i <= $pages; $i++) {
                $html .= '<a href="' . esc_url(add_query_arg('lm_page', $i)) . '">' . $i . '</a> ';
            }
            $html .= '</nav>';
        }
        return $html . '</div>';
    }

    private static function category(array $item): string {
        $features = (array) ($item['caracteristicas'] ?? []);
        $wanted = ($item['tipo'] ?? '') === 'inmueble'
            ? ['subtipo', 'tipo de propiedad']
            : ['categoria', 'category'];
        foreach ($features as $key => $value) {
            $normalized = strtolower(remove_accents((string) $key));
            if (in_array($normalized, $wanted, true) && is_scalar($value) && trim((string) $value) !== '') {
                return trim((string) $value);
            }
        }
        return __('Sin categoría', 'lumark-connect');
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
        self::$current = $property;
        self::assets();
        return '<div class="lumark-root" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">'
            . Lumark_Connect_Render::detail($property) . self::related($property) . '</div>';
    }

    public function property_from_rewrite(string $content): string {
        $slug = (string) get_query_var('lumark_property');
        if ($slug === '') return $content;
        $source = '';
        if (preg_match('/^(.*)--([a-f0-9]{24})$/', $slug, $matches)) {
            $slug = (string) $matches[1];
            $source = (string) $matches[2];
        }
        return $this->property(['id' => rawurldecode($slug), 'source' => $source]) . $content;
    }

    private function related(array $property): string {
        $items = array_filter(Lumark_Connect_Sync::items(), fn($i) =>
            (string) ($i['id'] ?? '') !== (string) ($property['id'] ?? '')
            || (string) ($i['__lumark_connection_id'] ?? '') !== (string) ($property['__lumark_connection_id'] ?? '')
        );
        $items = array_slice($items, 0, 3);
        if (!$items) return '';
        $html = '<h3 class="lumark-related-title">' . esc_html__('Propiedades relacionadas', 'lumark-connect') . '</h3>';
        $html .= '<div class="' . esc_attr(Lumark_Connect_Render::wrapper_class(3)) . '" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">';
        foreach ($items as $item) $html .= Lumark_Connect_Render::card((array) $item);
        return $html . '</div>';
    }

    public function seo(): void {
        if (!self::$current) return;
        $p = self::$current;
        $title = (string) ($p['name'] ?? 'Propiedad');
        $desc = wp_strip_all_tags((string) ($p['descripcion'] ?? ''));
        if (function_exists('wp_get_document_title')) {
            echo '<title>' . esc_html($title . ' | ' . get_bloginfo('name')) . '</title>';
        }
        echo '<link rel="canonical" href="' . esc_url(Lumark_Connect_Render::property_url((string) ($p['id'] ?? ''), (string) ($p['__lumark_connection_id'] ?? ''))) . '">';
        echo '<meta property="og:type" content="website">';
        echo '<meta property="og:title" content="' . esc_attr($title) . '">';
        echo '<meta property="og:description" content="' . esc_attr(mb_substr($desc, 0, 155)) . '">';
        $photo = $p['fotoPrincipal'] ?? ($p['galeria'][0] ?? '');
        if ($photo) echo '<meta property="og:image" content="' . esc_url((string) $photo) . '">';
    }
}
