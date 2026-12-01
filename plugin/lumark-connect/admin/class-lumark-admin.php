<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Admin {
    const SLUG = 'lumark-connect';
    const OPTION = 'lumark_connect_settings';

    private const TABS = [
        'dashboard' => 'Dashboard',
        'connection' => 'Conexión API',
        'endpoints' => 'Endpoints',
        'permissions' => 'Permisos de acceso',
        'webhooks' => 'Webhooks',
        'inventory' => 'Inventario',
        'mapping' => 'Mapeo de campos',
        'design' => 'Diseño y personalización',
        'shortcodes' => 'Generador de shortcodes',
        'sync' => 'Sincronización',
        'documentation' => 'Documentación',
        'logs' => 'Registros y diagnóstico',
    ];

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_action('admin_menu', [$this, 'menu']);
        add_action('admin_init', [$this, 'handle']);
        add_action('admin_enqueue_scripts', [$this, 'assets']);
    }

    public function menu(): void {
        add_menu_page(
            __('Lumark Connect', 'lumark-connect'), __('Lumark Connect', 'lumark-connect'),
            'manage_options', self::SLUG, [$this, 'page'], 'dashicons-admin-links', 58
        );
    }

    public function assets(string $hook): void {
        if (!str_contains($hook, self::SLUG)) return;
        wp_enqueue_style('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.css', [], LUMARK_CONNECT_VERSION);
        wp_enqueue_script('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.js', [], LUMARK_CONNECT_VERSION, true);
    }

    public static function settings(): array {
        return array_merge((array) get_option(self::OPTION, []), Lumark_Connect_Permissions::settings());
    }

    public static function update_settings(array $changes): void {
        update_option(self::OPTION, array_merge(self::settings(), $changes));
    }

    public function handle(): void {
        if (!isset($_POST['lumark_connect_nonce'])) return;
        if (!current_user_can('manage_options')) return;
        if (!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['lumark_connect_nonce'])), 'lumark_connect_save')) return;

        $action = sanitize_key($_POST['lumark_action'] ?? 'save');
        if ($action === 'disconnect') {
            self::update_settings(['connection_status' => 'disconnected', 'granted_permissions' => []]);
            $this->redirect('disconnected');
        }
        if ($action === 'test') {
            $result = (new Lumark_Connect_Client())->test_connection();
            $this->redirect($result['ok'] ? 'connected' : 'error', $result['message']);
        }
        if ($action === 'sync') {
            $result = (new Lumark_Connect_Client())->inventory(['limit' => 100]);
            $this->redirect($result['ok'] ? 'synced' : 'error', $result['message']);
        }
        if ($action === 'preset_save') {
            $name = sanitize_key($_POST['preset_name'] ?? '');
            if ($name !== '') {
                $presets = get_option('lumark_connect_presets', []);
                $presets[$name] = [
                    'operation' => sanitize_text_field($_POST['operation'] ?? ''),
                    'featured' => !empty($_POST['featured']) ? 'true' : '',
                    'limit' => (int) ($_POST['limit'] ?? 24),
                    'columns' => (int) ($_POST['columns'] ?? 3),
                    'filters' => !empty($_POST['filters']) ? 'true' : '',
                ];
                update_option('lumark_connect_presets', $presets);
            }
            $this->redirect('preset_saved');
        }

        $keys = [
            'connection_name', 'crm_base_url', 'integration_id', 'api_key', 'api_secret',
            'webhook_secret', 'whatsapp', 'detail_page', 'button_text', 'custom_css',
            'primary_color', 'secondary_color', 'price_color', 'font_family', 'font_size',
            'border_radius', 'box_shadow', 'spacing', 'image_ratio',
        ];
        $changes = [];
        foreach ($keys as $key) {
            if (isset($_POST[$key])) {
                $value = wp_unslash($_POST[$key]);
                $changes[$key] = in_array($key, ['custom_css', 'box_shadow', 'font_family'], true)
                    ? wp_strip_all_tags($value)
                    : sanitize_text_field($value);
            }
        }
        foreach (['timeout' => 15, 'sync_interval' => 300, 'font_size_px' => 15, 'columns' => 3] as $key => $default) {
            if (isset($_POST[$key])) $changes[$key === 'font_size_px' ? 'font_size' : $key] = max(1, min(1000, (int) $_POST[$key]));
        }
        if (isset($_POST['allowed_headers'])) {
            $changes['allowed_headers'] = array_values(array_intersect(
                array_map('sanitize_text_field', (array) wp_unslash($_POST['allowed_headers'])),
                ['X-API-Key', 'X-API-Secret']
            ));
        }
        if (isset($_POST['enabled_permissions'])) {
            $changes['enabled_permissions'] = array_values(array_intersect(
                array_map('sanitize_key', (array) wp_unslash($_POST['enabled_permissions'])),
                array_keys(Lumark_Connect_Permissions::CATALOG)
            ));
        }
        foreach (['visible_fields', 'card_fields', 'detail_fields'] as $group) {
            if (isset($_POST[$group])) {
                $changes[$group] = array_values(array_intersect(
                    array_map('sanitize_key', (array) wp_unslash($_POST[$group])),
                    Lumark_Connect_Permissions::FIELDS
                ));
            }
        }
        if (isset($_POST['field_labels'])) {
            $labels = [];
            foreach ((array) wp_unslash($_POST['field_labels']) as $field => $label) {
                $field = sanitize_key($field);
                if (in_array($field, Lumark_Connect_Permissions::FIELDS, true)) $labels[$field] = sanitize_text_field($label);
            }
            $changes['field_labels'] = $labels;
        }
        $changes['connection_status'] = self::settings()['connection_status'] === 'connected' ? 'connected' : 'configured';
        self::update_settings($changes);
        $this->redirect('saved');
    }

    private function redirect(string $code, string $message = ''): void {
        $args = ['page' => self::SLUG, 'lumark_notice' => $code];
        if ($message !== '') $args['lumark_message'] = $message;
        wp_safe_redirect(add_query_arg($args, admin_url('admin.php')));
        exit;
    }

    public function page(): void {
        $tab = sanitize_key($_GET['tab'] ?? 'dashboard');
        if (!isset(self::TABS[$tab])) $tab = 'dashboard';
        echo '<div class="wrap lumark-admin">';
        echo '<h1>' . esc_html__('Lumark Connect', 'lumark-connect') . '</h1>';
        echo '<nav class="lumark-tabs">';
        foreach (self::TABS as $key => $label) {
            printf('<a class="%s" href="%s">%s</a>', $key === $tab ? 'active' : '',
                esc_url(add_query_arg(['page' => self::SLUG, 'tab' => $key], admin_url('admin.php'))), esc_html($label));
        }
        echo '</nav>';
        if (isset($_GET['lumark_notice'])) {
            echo '<div class="notice notice-success is-dismissible"><p>' . esc_html(sanitize_text_field($_GET['lumark_message'] ?? __('Cambios guardados.', 'lumark-connect'))) . '</p></div>';
        }
        echo '<form method="post" class="lumark-form">';
        wp_nonce_field('lumark_connect_save', 'lumark_connect_nonce');
        echo '<input type="hidden" name="lumark_action" value="save">';
        echo '<section class="lumark-panel">';
        $method = 'tab_' . $tab;
        $this->$method();
        echo '</section>';
        echo '</form></div>';
    }

    private function field(string $key, string $label, string $type = 'text'): void {
        $value = (string) (self::settings()[$key] ?? '');
        printf('<label class="lumark-field"><span>%s</span><input type="%s" name="%s" value="%s" autocomplete="off"></label>',
            esc_html($label), esc_attr($type), esc_attr($key), esc_attr($value));
    }

    private function checks(string $name, array $items, array $selected): void {
        foreach ($items as $key => $label) {
            printf('<label class="lumark-check"><input type="checkbox" name="%s[]" value="%s" %s><span>%s <code>%s</code></span></label>',
                esc_attr($name), esc_attr((string) $key), checked(in_array((string) $key, array_map('strval', $selected), true), true, false),
                esc_html(is_string($label) ? $label : (string) $key), esc_html((string) $key));
        }
    }

    private function button(string $action, string $label, string $class = 'button'): void {
        printf('<button type="button" class="%s lumark-action" data-action="%s">%s</button>', esc_attr($class), esc_attr($action), esc_html($label));
    }

    private function tab_dashboard(): void {
        $settings = self::settings();
        $client = new Lumark_Connect_Client();
        echo '<h2>' . esc_html__('Dashboard', 'lumark-connect') . '</h2>';
        echo '<p>' . esc_html__('Estado de la conexión con Lumark CRM.', 'lumark-connect') . '</p>';
        echo '<div class="lumark-stats">';
        foreach ([
            __('Estado', 'lumark-connect') => (string) ($settings['connection_status'] ?? 'disconnected'),
            __('Endpoint', 'lumark-connect') => $client->configured() ? esc_url($settings['crm_base_url'] . '/api/connect/v1') : __('sin configurar', 'lumark-connect'),
            __('Permisos concedidos', 'lumark-connect') => (string) count(Lumark_Connect_Permissions::granted()),
            __('Permisos habilitados', 'lumark-connect') => (string) count(Lumark_Connect_Permissions::enabled()),
        ] as $label => $value) printf('<div><span>%s</span><strong>%s</strong></div>', esc_html($label), $value);
        echo '</div>';
        $this->button('test', __('Probar conexión', 'lumark-connect'), 'button button-primary');
        $this->button('sync', __('Sincronizar inventario', 'lumark-connect'));
        $this->button('disconnect', __('Desconectar', 'lumark-connect'));
    }

    private function tab_connection(): void {
        echo '<h2>' . esc_html__('Conexión API', 'lumark-connect') . '</h2>';
        $this->field('connection_name', __('Nombre de la conexión', 'lumark-connect'));
        $this->field('crm_base_url', __('URL base del CRM', 'lumark-connect'), 'url');
        $this->field('integration_id', __('Identificador de integración', 'lumark-connect'));
        $this->field('api_key', __('API Key', 'lumark-connect'), 'password');
        $this->field('api_secret', __('API Secret', 'lumark-connect'), 'password');
        $this->field('webhook_secret', __('Webhook Secret', 'lumark-connect'), 'password');
        echo '<label class="lumark-field"><span>' . esc_html__('Método de autenticación', 'lumark-connect') . '</span><select name="auth_method"><option>api_key</option></select></label>';
        $this->checks('allowed_headers', ['X-API-Key' => 'X-API-Key', 'X-API-Secret' => 'X-API-Secret'], (array) (self::settings()['allowed_headers'] ?? []));
        $this->field('timeout', __('Tiempo máximo de respuesta (s)', 'lumark-connect'), 'number');
        $this->field('sync_interval', __('Frecuencia de sincronización (s)', 'lumark-connect'), 'number');
        $this->button('test', __('Verificar credenciales y permisos', 'lumark-connect'), 'button button-primary');
    }

    private function tab_endpoints(): void {
        echo '<h2>' . esc_html__('Endpoints', 'lumark-connect') . '</h2>';
        echo '<table class="widefat"><thead><tr><th>Método</th><th>Ruta</th><th>Permiso</th><th>Uso</th></tr></thead><tbody>';
        foreach ([
            ['GET', '/api/connect/v1/integrations', 'API Key', __('Verificar conexión y permisos', 'lumark-connect')],
            ['GET', '/api/connect/v1/inventory', 'inventory.read', __('Listado de propiedades', 'lumark-connect')],
            ['GET', '/api/connect/v1/inventory/{id}', 'property.read', __('Ficha individual', 'lumark-connect')],
            ['POST', Lumark_Connect_Webhooks::receiver_url(), 'webhook.receive', __('Receptor de eventos', 'lumark-connect')],
        ] as $row) {
            echo '<tr>';
            foreach ($row as $cell) echo '<td>' . esc_html($cell) . '</td>';
            echo '</tr>';
        }
        echo '</tbody></table>';
        $this->button('test', __('Verificar endpoints', 'lumark-connect'));
    }

    private function tab_permissions(): void {
        echo '<h2>' . esc_html__('Permisos de acceso', 'lumark-connect') . '</h2>';
        echo '<p>' . esc_html__('Solo puedes activar permisos concedidos por el CRM. La escritura y eliminación están bloqueadas en WordPress.', 'lumark-connect') . '</p>';
        $this->checks('enabled_permissions', Lumark_Connect_Permissions::CATALOG, Lumark_Connect_Permissions::enabled());
        echo '<h3>' . esc_html__('Concedidos por el CRM', 'lumark-connect') . '</h3><p><code>' . esc_html(implode(', ', Lumark_Connect_Permissions::granted())) . '</code></p>';
        echo '<h3>' . esc_html__('Restringidos localmente', 'lumark-connect') . '</h3><p><code>' . esc_html(implode(', ', array_diff(array_keys(Lumark_Connect_Permissions::CATALOG), Lumark_Connect_Permissions::enabled()))) . '</code></p>';
    }

    private function tab_webhooks(): void {
        echo '<h2>' . esc_html__('Webhooks', 'lumark-connect') . '</h2>';
        echo '<p>' . esc_html__('URL de recepción', 'lumark-connect') . ': <code>' . esc_url(Lumark_Connect_Webhooks::receiver_url()) . '</code></p>';
        $this->button('copy_webhook', __('Copiar URL', 'lumark-connect'));
        $this->checks('webhook_events', array_combine(Lumark_Connect_Permissions::EVENTS, Lumark_Connect_Permissions::EVENTS), (array) get_option('lumark_connect_webhook_events', []));
        $events = get_option('lumark_connect_webhook_events', []);
        echo '<h3>' . esc_html__('Eventos recibidos', 'lumark-connect') . '</h3><table class="widefat"><tbody>';
        foreach (array_slice((array) $events, -20) as $id => $event) {
            printf('<tr><td>%s</td><td>%s</td><td>%s</td></tr>', esc_html($id), esc_html($event['event'] ?? ''), esc_html($event['received_at'] ?? ''));
        }
        echo '</tbody></table>';
    }

    private function tab_inventory(): void {
        echo '<h2>' . esc_html__('Inventario', 'lumark-connect') . '</h2>';
        $this->button('sync', __('Actualizar inventario', 'lumark-connect'), 'button button-primary');
        $this->field('detail_page', __('Ruta base para fichas (slug o ruta)', 'lumark-connect'));
        $this->field('whatsapp', __('WhatsApp para contacto', 'lumark-connect'));
        echo '<p>' . esc_html__('Las propiedades se publican según las reglas definidas en el CRM. Las no autorizadas se retiran en la próxima sincronización.', 'lumark-connect') . '</p>';
    }

    private function tab_mapping(): void {
        echo '<h2>' . esc_html__('Mapeo de campos', 'lumark-connect') . '</h2>';
        echo '<p>' . esc_html__('Campos públicos del CRM. Nunca se muestran costos, comisiones, documentos ni datos de propietarios.', 'lumark-connect') . '</p>';
        $remote = (array) (self::settings()['remote_fields'] ?? Lumark_Connect_Permissions::FIELDS);
        $this->checks('visible_fields', array_combine($remote, $remote), Lumark_Connect_Permissions::visible_fields());
        echo '<h3>' . esc_html__('Etiquetas', 'lumark-connect') . '</h3>';
        $labels = (array) (self::settings()['field_labels'] ?? []);
        foreach (Lumark_Connect_Permissions::visible_fields() as $field) {
            printf('<label class="lumark-field"><span>%s</span><input name="field_labels[%s]" value="%s"></label>', esc_html($field), esc_attr($field), esc_attr($labels[$field] ?? ''));
        }
        echo '<h3>' . esc_html__('Campos en tarjetas', 'lumark-connect') . '</h3>';
        $this->checks('card_fields', array_combine(Lumark_Connect_Permissions::FIELDS, Lumark_Connect_Permissions::FIELDS), (array) (self::settings()['card_fields'] ?? []));
        echo '<h3>' . esc_html__('Campos en fichas', 'lumark-connect') . '</h3>';
        $this->checks('detail_fields', array_combine(Lumark_Connect_Permissions::FIELDS, Lumark_Connect_Permissions::FIELDS), (array) (self::settings()['detail_fields'] ?? []));
    }

    private function tab_design(): void {
        echo '<h2>' . esc_html__('Diseño y personalización', 'lumark-connect') . '</h2>';
        $this->field('primary_color', __('Color primario', 'lumark-connect'));
        $this->field('secondary_color', __('Color secundario', 'lumark-connect'));
        $this->field('price_color', __('Color de precios', 'lumark-connect'));
        $this->field('font_family', __('Tipografía', 'lumark-connect'));
        $this->field('font_size_px', __('Tamaño de texto (px)', 'lumark-connect'), 'number');
        $this->field('button_text', __('Texto del botón', 'lumark-connect'));
        $this->field('columns', __('Columnas', 'lumark-connect'), 'number');
        $this->field('image_ratio', __('Proporción de imagen', 'lumark-connect'));
        $this->field('border_radius', __('Bordes', 'lumark-connect'));
        $this->field('box_shadow', __('Sombras', 'lumark-connect'));
        $this->field('spacing', __('Espaciados', 'lumark-connect'));
        echo '<label class="lumark-field"><span>' . esc_html__('CSS personalizado', 'lumark-connect') . '</span><textarea name="custom_css" rows="6">' . esc_textarea((string) (self::settings()['custom_css'] ?? '')) . '</textarea></label>';
        echo '<div class="lumark-preview"><h3>' . esc_html__('Vista previa', 'lumark-connect') . '</h3><div class="lumark-inventory">' . Lumark_Connect_Render::card([
            'id' => 'demo', 'name' => __('Propiedad de ejemplo', 'lumark-connect'),
            'descripcion' => __('Descripción de ejemplo', 'lumark-connect'),
            'precio' => 1500000, 'moneda' => 'MXN', 'caracteristicas' => ['Recámaras' => '2'],
        ]) . '</div></div>';
    }

    private function tab_shortcodes(): void {
        echo '<h2>' . esc_html__('Generador de shortcodes', 'lumark-connect') . '</h2>';
        echo '<div class="lumark-generator">';
        $this->field('operation', __('Operación (venta/renta)', 'lumark-connect'));
        $this->field('limit', __('Cantidad', 'lumark-connect'), 'number');
        $this->field('columns', __('Columnas', 'lumark-connect'), 'number');
        echo '<label class="lumark-check"><input type="checkbox" name="featured" value="1"><span>' . esc_html__('Solo destacadas', 'lumark-connect') . '</span></label>';
        echo '<label class="lumark-check"><input type="checkbox" name="filters" value="1"><span>' . esc_html__('Mostrar filtros', 'lumark-connect') . '</span></label>';
        echo '</div>';
        $this->button('build_shortcode', __('Generar shortcode', 'lumark-connect'), 'button button-primary');
        echo '<p><code id="lumark-shortcode-output">[lumark_inventory]</code></p>';
        echo '<h3>' . esc_html__('Configuraciones guardadas', 'lumark-connect') . '</h3>';
        $this->field('preset_name', __('Nombre del preset', 'lumark-connect'));
        $this->button('preset_save', __('Guardar configuración', 'lumark-connect'));
        foreach ((array) get_option('lumark_connect_presets', []) as $name => $preset) {
            printf('<p><code>%s</code> → <code>%s</code></p>', esc_html($name), esc_html(Lumark_Connect_Shortcodes::build_shortcode((array) $preset)));
        }
    }

    private function tab_sync(): void {
        echo '<h2>' . esc_html__('Sincronización', 'lumark-connect') . '</h2>';
        $this->field('sync_interval', __('Intervalo (segundos)', 'lumark-connect'), 'number');
        $cache = (array) get_option('lumark_connect_cache', []);
        $last = 0;
        foreach ($cache as $entry) $last = max($last, (int) ($entry['time'] ?? 0));
        echo '<p>' . esc_html__('Última respuesta en caché:', 'lumark-connect') . ' ' . esc_html($last ? date_i18n('Y-m-d H:i:s', $last) : __('nunca', 'lumark-connect')) . '</p>';
        $this->button('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
    }

    private function tab_documentation(): void {
        echo '<h2>' . esc_html__('Documentación', 'lumark-connect') . '</h2>';
        echo '<ol>';
        foreach ([
            __('Instala el ZIP desde Plugins → Añadir nuevo → Subir plugin.', 'lumark-connect'),
            __('En el CRM: Configuración → Integraciones → WordPress — Lumark Connect.', 'lumark-connect'),
            __('Crea la integración y copia API Key, API Secret, ID y Webhook Secret.', 'lumark-connect'),
            __('Pega los valores en Conexión API y pulsa «Probar conexión».', 'lumark-connect'),
            __('Activa únicamente los permisos concedidos por el CRM.', 'lumark-connect'),
            __('Copia la URL del receptor y regístrala en el CRM.', 'lumark-connect'),
            __('Genera el shortcode y pégalo en una página o bloque Shortcode.', 'lumark-connect'),
        ] as $step) echo '<li>' . esc_html($step) . '</li>';
        echo '</ol>';
        echo '<pre>' . esc_html(
            "[lumark_inventory]\n[lumark_inventory operation=\"venta\"]\n[lumark_inventory operation=\"renta\"]\n[lumark_inventory featured=\"true\" limit=\"6\"]\n[lumark_inventory columns=\"3\" filters=\"true\"]\n[lumark_property id=\"cat_...\"]"
        ) . '</pre>';
    }

    private function tab_logs(): void {
        echo '<h2>' . esc_html__('Registros y diagnóstico', 'lumark-connect') . '</h2>';
        $settings = self::settings();
        foreach ([
            __('Versión del plugin', 'lumark-connect') => LUMARK_CONNECT_VERSION,
            __('Versión de WordPress', 'lumark-connect') => get_bloginfo('version'),
            __('Versión de PHP', 'lumark-connect') => PHP_VERSION,
            __('Estado', 'lumark-connect') => (string) ($settings['connection_status'] ?? 'disconnected'),
            __('Receptor de webhooks', 'lumark-connect') => Lumark_Connect_Webhooks::receiver_url(),
        ] as $label => $value) printf('<p><strong>%s:</strong> %s</p>', esc_html($label), esc_html($value));
        $events = get_option('lumark_connect_webhook_events', []);
        echo '<p>' . sprintf(esc_html__('Eventos de webhook registrados: %d', 'lumark-connect'), count((array) $events)) . '</p>';
        $this->button('test', __('Diagnóstico de conexión', 'lumark-connect'));
    }
}
