<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Shortcodes {
    const PRESETS = 'lumark_connect_presets';
    private static ?array $current = null;

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('lumark_inventory', [$this, 'inventory']);
        add_shortcode('lumark_property', [$this, 'property']);
        add_shortcode('lumark_panel', [$this, 'panel']);
        add_action('wp_head', [$this, 'seo']);
        add_filter('the_content', [$this, 'property_from_rewrite']);
    }

    private static function assets(): void {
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
        $html = '<style>' . Lumark_Connect_Render::styles() . '</style>';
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
        return $html;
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
        return '<style>' . Lumark_Connect_Render::styles() . '</style><div style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">'
            . Lumark_Connect_Render::detail($property) . '</div>' . self::related($property);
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

    /** Panel del usuario CRM: cada persona ve solo los datos autorizados a su cuenta. */
    public function panel(): string {
        self::assets();
        $out = '<div class="lumark-panel">';
        if (isset($_GET['lumark_connect_error'])) {
            $out .= '<p class="lumark-panel__error">' . esc_html__('No se pudo iniciar la sesión con el CRM. Vuelve a intentarlo.', 'lumark-connect') . '</p>';
        }
        $session = Lumark_Connect_Session::current();
        if (!$session) {
            $login = Lumark_Connect_Session::login_url();
            $out .= '<h2>' . esc_html__('Acceso individual al CRM', 'lumark-connect') . '</h2>';
            $out .= '<p>' . esc_html__('Inicia sesión con tu cuenta del CRM para ver únicamente tus prospectos, citas, tareas y métricas. Los administradores ven los datos de toda la organización.', 'lumark-connect') . '</p>';
            $out .= $login
                ? '<p><a class="lumark-panel__button" href="' . esc_url($login) . '">' . esc_html__('Iniciar sesión en el CRM', 'lumark-connect') . '</a></p>'
                : '<p class="lumark-panel__error">' . esc_html__('Conecta primero este sitio con el CRM.', 'lumark-connect') . '</p>';
            return $out . '</div>';
        }

        $result = Lumark_Connect_Client::overview((string) $session['token']);
        if (!$result['ok']) {
            Lumark_Connect_Session::clear();
            $out .= '<p class="lumark-panel__error">' . esc_html__('Tu sesión expiró o fue revocada en el CRM.', 'lumark-connect') . '</p>';
            $out .= '<p><a class="lumark-panel__button" href="' . esc_url(Lumark_Connect_Session::login_url()) . '">' . esc_html__('Iniciar sesión de nuevo', 'lumark-connect') . '</a></p>';
            return $out . '</div>';
        }

        $body = $result['body'];
        $user = (array) ($session['user'] ?? []);
        $scope = (string) ($body['scope'] ?? ($user['scope'] ?? 'advisor'));
        $name = (string) ($user['name'] ?? '');
        $metrics = (array) ($body['metrics'] ?? []);
        $out .= '<div class="lumark-panel__head"><div><h2>' . esc_html($name !== '' ? sprintf(__('Hola, %s', 'lumark-connect'), $name) : __('Resumen', 'lumark-connect')) . '</h2>'
            . '<p>' . esc_html($scope === 'admin' ? __('Administrador · Todos los datos', 'lumark-connect') : __('Asesor · Mis datos', 'lumark-connect')) . '</p></div>';
        $out .= '<form method="post">'
            . wp_nonce_field('lumark_connect_panel', 'lumark_connect_nonce', true, false)
            . '<button type="submit" class="lumark-panel__link" name="lumark_connect_logout" value="1">' . esc_html__('Cerrar sesión', 'lumark-connect') . '</button></form></div>';

        $cards = [
            __('Respuestas del agente (24 h)', 'lumark-connect') => (string) (int) ($metrics['agentResponses24h'] ?? 0),
            __('Prospectos nuevos', 'lumark-connect') => (string) (int) ($metrics['newLeads'] ?? 0),
            __('Cotizaciones', 'lumark-connect') => (string) (int) ($metrics['quotes'] ?? 0),
        ];
        if ($scope === 'admin' && isset($metrics['netCents'])) {
            $cards[__('Neto del período (MXN)', 'lumark-connect')] = '$' . number_format(((int) $metrics['netCents']) / 100, 2);
        }
        $out .= '<div class="lumark-panel__metrics">';
        foreach ($cards as $label => $value) {
            $out .= '<div><span>' . esc_html($label) . '</span><strong>' . esc_html($value) . '</strong></div>';
        }
        $out .= '</div>';

        foreach ([
            'appointments' => __('Próximas citas', 'lumark-connect'),
            'activities' => __('Actividad reciente', 'lumark-connect'),
            'tasks' => __('Tareas programadas', 'lumark-connect'),
        ] as $key => $heading) {
            $rows = (array) ($body[$key] ?? []);
            $out .= '<h3>' . esc_html($heading) . '</h3>';
            if (!$rows) {
                $out .= '<p class="lumark-panel__empty">' . esc_html__('Sin registros en el período.', 'lumark-connect') . '</p>';
                continue;
            }
            $out .= '<ul class="lumark-panel__list">';
            foreach (array_slice($rows, 0, 10) as $item) {
                $item = (array) $item;
                $label = (string) ($item['title'] ?? '');
                $when = (string) ($item['scheduledAt'] ?? ($item['occurredAt'] ?? ($item['dueDate'] ?? '')));
                $out .= '<li><span>' . esc_html($label !== '' ? $label : __('Registro', 'lumark-connect')) . '</span>'
                    . ($when !== '' ? '<small>' . esc_html(mb_substr($when, 0, 16)) . '</small>' : '') . '</li>';
            }
            $out .= '</ul>';
        }
        return $out . '</div>';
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
