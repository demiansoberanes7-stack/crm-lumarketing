<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Admin {
    const SLUG = 'lumark-connect';

    private const TABS = [
        'inicio' => 'Inicio',
        'conexion' => 'Conexión a WordPress',
        'permisos' => 'Permisos y campos',
        'inventario' => 'Inventario',
        'diseno' => 'Diseño',
        'whatsapp' => 'WhatsApp',
        'shortcodes' => 'Shortcodes',
        'sincronizacion' => 'Sincronización',
        'diagnostico' => 'Diagnóstico',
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
        add_menu_page(__('Conexión a WordPress', 'lumark-connect'), __('Conexión a WordPress', 'lumark-connect'),
            'manage_options', self::SLUG, [$this, 'page'], 'dashicons-admin-links', 58);
    }

    public function assets(string $hook): void {
        if (!str_contains($hook, self::SLUG)) return;
        wp_enqueue_style('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.css', [], LUMARK_CONNECT_VERSION);
        wp_enqueue_script('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.js', [], LUMARK_CONNECT_VERSION, true);
        if (sanitize_key(wp_unslash($_GET['tab'] ?? '')) === 'diseno') {
            wp_add_inline_style('lumark-connect-admin', Lumark_Connect_Render::scoped_styles());
        }
    }

    public function handle(): void {
        if (!isset($_POST['lc_nonce']) || !current_user_can('manage_options')) return;
        if (!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['lc_nonce'])), 'lumark_connect')) return;
        $action = sanitize_key(wp_unslash($_POST['lc_action'] ?? 'save'));
        $tab = sanitize_key(wp_unslash($_POST['lc_tab'] ?? 'inicio'));

        if ($action === 'connect') {
            $result = Lumark_Connect_Client::connect(
                sanitize_text_field(wp_unslash($_POST['connection_key'] ?? $_POST['api_key'] ?? '')),
                esc_url_raw(wp_unslash($_POST['crm_url'] ?? ''))
            );
            if ($result['ok']) {
                $connectionId = (string) ($result['connection_id'] ?? '');
                $webhook = Lumark_Connect_Client::register_webhook($connectionId);
                $sync = Lumark_Connect_Sync::run(true, $connectionId);
                $msg = $result['message'] . ' · '
                    . ($webhook['ok'] ? __('Webhook verificado.', 'lumark-connect') : __('Webhook pendiente.', 'lumark-connect')) . ' · '
                    . ($sync['ok'] ? $sync['message'] : __('Sincronización pendiente.', 'lumark-connect'));
                $this->redirect($tab, $msg, $result['ok']);
            }
            $this->redirect($tab, $result['message'], false);
        }
        if ($action === 'disconnect_connection') {
            $connectionId = sanitize_key(wp_unslash($_POST['lc_connection_id'] ?? ''));
            Lumark_Connect_Client::disconnect_connection($connectionId);
            $this->redirect('conexion', __('Inventario desconectado de este sitio.', 'lumark-connect'));
        }
        if ($action === 'sync_connection') {
            $connectionId = sanitize_key(wp_unslash($_POST['lc_connection_id'] ?? ''));
            $result = Lumark_Connect_Sync::run(true, $connectionId);
            $this->redirect('conexion', $result['message'], (bool) $result['ok']);
        }
        if ($action === 'register_connection_webhook') {
            $connectionId = sanitize_key(wp_unslash($_POST['lc_connection_id'] ?? ''));
            $result = Lumark_Connect_Client::register_webhook($connectionId);
            $this->redirect('conexion', $result['message'], (bool) $result['ok']);
        }
        if ($action === 'disconnect') {
            Lumark_Connect_Client::disconnect();
            $this->redirect('inicio', __('Integración desconectada. Los datos locales se conservan.', 'lumark-connect'));
        }
        if ($action === 'sync') {
            $result = Lumark_Connect_Sync::run(true);
            $this->redirect($tab, $result['message'], $result['ok']);
        }
        if ($action === 'register_webhook') {
            $results = [];
            foreach (Lumark_Connect_Permissions::connections() as $connectionId => $_connection) {
                $results[] = Lumark_Connect_Client::register_webhook((string) $connectionId);
            }
            $failed = array_values(array_filter($results, static fn($result) => empty($result['ok'])));
            $this->redirect($tab,
                $failed ? sprintf(__('%d webhooks pendientes o fallidos de %d inventarios.', 'lumark-connect'), count($failed), count($results))
                    : sprintf(__('Webhooks verificados para %d inventarios.', 'lumark-connect'), count($results)),
                !$failed && count($results) > 0);
        }
        if ($action === 'clear_logs') {
            update_option('lumark_connect_seen_deliveries', []);
            $this->redirect($tab, __('Registro de eventos limpiado.', 'lumark-connect'));
        }
        if ($action === 'preset_save') {
            $name = sanitize_key(wp_unslash($_POST['preset_name'] ?? ''));
            if ($name !== '') {
                $presets = (array) get_option(Lumark_Connect_Shortcodes::PRESETS, []);
                $presets[$name] = [
                    'operation' => sanitize_text_field(wp_unslash($_POST['preset_operation'] ?? '')),
                    'tipo' => sanitize_text_field(wp_unslash($_POST['preset_tipo'] ?? '')),
                    'categoria' => sanitize_text_field(wp_unslash($_POST['preset_categoria'] ?? '')),
                    'featured' => !empty($_POST['preset_featured']) ? 'true' : '',
                    'limit' => (int) ($_POST['preset_limit'] ?? 24),
                    'columns' => (int) ($_POST['preset_columns'] ?? 3),
                    'filters' => !empty($_POST['preset_filters']) ? 'true' : '',
                    'order' => sanitize_text_field(wp_unslash($_POST['preset_order'] ?? 'recientes')),
                ];
                update_option(Lumark_Connect_Shortcodes::PRESETS, $presets);
            }
            $this->redirect($tab, __('Configuración guardada.', 'lumark-connect'));
        }
        if ($action === 'preset_delete') {
            $presets = (array) get_option(Lumark_Connect_Shortcodes::PRESETS, []);
            unset($presets[sanitize_key(wp_unslash($_POST['preset'] ?? ''))]);
            update_option(Lumark_Connect_Shortcodes::PRESETS, $presets);
            $this->redirect($tab, __('Configuración eliminada.', 'lumark-connect'));
        }

        $changes = [];
        foreach (['timeout' => 15, 'sync_interval' => 300] as $key => $default) {
            if (isset($_POST[$key])) $changes[$key] = max(1, min(86400, (int) wp_unslash($_POST[$key])));
        }
        foreach (['columns' => [1, 6], 'tablet_columns' => [1, 4], 'mobile_columns' => [1, 2]] as $key => [$min, $max]) {
            if (isset($_POST[$key])) $changes[$key] = max($min, min($max, (int) wp_unslash($_POST[$key])));
        }
        foreach (['button_text', 'font_family', 'title_font_family', 'font_size', 'image_ratio', 'border_radius', 'box_shadow', 'spacing', 'style_mode', 'card_border_style'] as $key) {
            if (isset($_POST[$key])) $changes[$key] = sanitize_text_field(wp_unslash($_POST[$key]));
        }
        foreach (['primary_color', 'secondary_color', 'price_color', 'title_color', 'text_color', 'button_text_color', 'card_border_color'] as $key) {
            if (!isset($_POST[$key])) continue;
            $color = sanitize_hex_color(wp_unslash($_POST[$key]));
            if ($color) $changes[$key] = $color;
        }
        foreach ([
            'font_size' => [12, 22], 'border_radius' => [0, 32], 'spacing' => [8, 48],
            'card_border_width' => [0, 8], 'card_padding' => [8, 40], 'content_width' => [800, 1600],
        ] as $key => [$min, $max]) {
            if (isset($_POST[$key])) $changes[$key] = max($min, min($max, (int) wp_unslash($_POST[$key]))) . 'px';
        }
        if (isset($changes['style_mode']) && !in_array($changes['style_mode'], ['theme', 'custom'], true)) unset($changes['style_mode']);
        if (isset($changes['card_border_style']) && !in_array($changes['card_border_style'], ['solid', 'dashed', 'none'], true)) unset($changes['card_border_style']);
        $fontFamilies = ['Poppins, sans-serif', 'inherit', 'Arial, Helvetica, sans-serif', 'Inter, Arial, sans-serif', 'Georgia, serif', 'Verdana, sans-serif', 'system-ui, sans-serif'];
        if (isset($changes['font_family']) && !in_array($changes['font_family'], $fontFamilies, true)) unset($changes['font_family']);
        if (isset($changes['title_font_family']) && !in_array($changes['title_font_family'], $fontFamilies, true)) unset($changes['title_font_family']);
        $ratios = ['4 / 3', '1 / 1', '3 / 2', '16 / 9'];
        if (isset($changes['image_ratio']) && !in_array($changes['image_ratio'], $ratios, true)) unset($changes['image_ratio']);
        $shadows = [
            'none',
            '0 2px 12px rgba(0,0,0,.08)',
            '0 8px 28px rgba(18,30,48,.12)',
            '0 14px 38px rgba(18,30,48,.16)',
        ];
        if (isset($changes['box_shadow']) && !in_array($changes['box_shadow'], $shadows, true)) unset($changes['box_shadow']);
        if (isset($_POST['whatsapp'])) {
            $changes['whatsapp'] = substr((string) preg_replace('/\D+/', '', sanitize_text_field(wp_unslash($_POST['whatsapp']))), 0, 15);
        }
        if (isset($_POST['custom_css'])) $changes['custom_css'] = wp_strip_all_tags(wp_unslash($_POST['custom_css']));
        if ($tab === 'permisos') {
            foreach (Lumark_Connect_Permissions::connections() as $connectionId => $connection) {
                $connectionId = (string) $connectionId;
                $enabled = array_values(array_intersect(
                    array_map('strval', (array) wp_unslash($_POST['connection_enabled_permissions'][$connectionId] ?? [])),
                    Lumark_Connect_Permissions::granted($connectionId)
                ));
                $visible = Lumark_Connect_Permissions::clean_fields(
                    (array) wp_unslash($_POST['connection_visible_fields'][$connectionId] ?? [])
                );
                Lumark_Connect_Permissions::update_connection($connectionId, [
                    'enabled_permissions' => $enabled,
                    'visible_fields' => array_values(array_intersect($visible, (array) ($connection['remote_fields'] ?? []))),
                ]);
            }
            foreach (['card_fields', 'detail_fields'] as $group) {
                $changes[$group] = isset($_POST[$group])
                    ? Lumark_Connect_Permissions::clean_fields((array) wp_unslash($_POST[$group]))
                    : [];
            }
            if (isset($_POST['field_labels'])) {
                $labels = [];
                foreach ((array) wp_unslash($_POST['field_labels']) as $field => $label) {
                    if (in_array((string) $field, Lumark_Connect_Permissions::FIELDS, true)) {
                        $labels[(string) $field] = sanitize_text_field($label);
                    }
                }
                $changes['field_labels'] = $labels;
            }
            if (isset($_POST['alternate_text'])) {
                $alt = [];
                foreach ((array) wp_unslash($_POST['alternate_text']) as $id => $text) {
                    $alt[sanitize_text_field((string) $id)] = sanitize_text_field($text);
                }
                $changes['alternate_text'] = $alt;
            }
            if (isset($_POST['field_order'])) {
                $changes['field_order'] = Lumark_Connect_Permissions::clean_fields(
                    explode(',', (string) wp_unslash($_POST['field_order']))
                );
            }
        }
        Lumark_Connect_Client::update($changes);
        if ($tab === 'conexion') {
            foreach (Lumark_Connect_Permissions::connections() as $connectionId => $connection) {
                Lumark_Connect_Permissions::update_connection((string) $connectionId, [
                    'selected' => isset($_POST['connection_selected'][$connectionId]),
                ]);
            }
        }
        $this->redirect($tab, __('Cambios guardados.', 'lumark-connect'));
    }

    private function redirect(string $tab, string $message, bool $ok = true): void {
        wp_safe_redirect(add_query_arg([
            'page' => self::SLUG, 'tab' => $tab,
            'lc_notice' => $ok ? 'ok' : 'error',
            'lc_message' => $message,
        ], admin_url('admin.php')));
        exit;
    }

    public function page(): void {
        $settings = Lumark_Connect_Permissions::settings();
        $connected = Lumark_Connect_Permissions::is_connected();
        $tab = sanitize_key(wp_unslash($_GET['tab'] ?? 'inicio'));
        if (!isset(self::TABS[$tab])) $tab = 'inicio';
        echo '<div class="wrap lumark-admin">';
        if (!$connected) {
            $this->welcome();
            echo '</div>';
            return;
        }
        echo '<header class="lumark-header">';
        echo '<div><p class="lumark-eyebrow">INTEGRATION HUB · WORDPRESS</p><h1>Conexión a WordPress</h1>'
            . '<p class="lumark-lead">Los catálogos seleccionados de cada instancia Lumark CRM, sincronizados de forma segura.</p></div>';
        echo '<span class="lumark-pill">' . esc_html($this->status_label()) . '</span></header>';
        echo '<nav class="lumark-tabs">';
        foreach (self::TABS as $key => $label) {
            printf('<a class="%s" href="%s">%s</a>', $key === $tab ? 'active' : '',
                esc_url(add_query_arg(['page' => self::SLUG, 'tab' => $key], admin_url('admin.php'))), esc_html($label));
        }
        echo '</nav>';
        if (isset($_GET['lc_notice'])) {
            printf('<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
                $_GET['lc_notice'] === 'ok' ? 'success' : 'error',
                esc_html(sanitize_text_field(wp_unslash($_GET['lc_message'] ?? ''))));
        }
        echo '<form method="post" class="lumark-form">';
        wp_nonce_field('lumark_connect', 'lc_nonce');
        echo '<input type="hidden" name="lc_tab" value="' . esc_attr($tab) . '">';
        echo '<input type="hidden" name="lc_action" value="save">';
        echo '<input type="hidden" name="lc_connection_id" value="">';
        echo '<section class="lumark-panel">';
        $method = 'tab_' . $tab;
        $this->$method();
        echo '</section>';
        if (in_array($tab, ['conexion', 'permisos', 'diseno', 'whatsapp', 'sincronizacion'], true)) {
            $saveLabel = $tab === 'permisos' ? __('Guardar permisos y campos', 'lumark-connect')
                : ($tab === 'diseno' ? __('Guardar diseño', 'lumark-connect')
                    : ($tab === 'whatsapp' ? __('Guardar WhatsApp', 'lumark-connect') : __('Guardar cambios', 'lumark-connect')));
            echo '<p class="submit"><button type="submit" class="button button-primary">'
                . esc_html($saveLabel)
                . '</button></p>';
        }
        echo '</form></div>';
    }

    private function status_label(): string {
        $connections = Lumark_Connect_Permissions::connections();
        $selected = count(array_filter($connections, static fn($connection) => !empty($connection['selected'])));
        return sprintf(_n('%d catálogo conectado', '%d catálogos conectados', $selected, 'lumark-connect'), $selected);
    }

    private function action(string $action, string $label, string $class = 'button'): void {
        printf('<button type="button" class="%s lumark-action" data-action="%s">%s</button>', esc_attr($class), esc_attr($action), esc_html($label));
    }

    private function connection_action(string $action, string $connectionId, string $label): void {
        printf('<button type="button" class="button lumark-action" data-action="%s" data-connection-id="%s">%s</button> ',
            esc_attr($action), esc_attr($connectionId), esc_html($label));
    }

    private function welcome(): void {
        echo '<header class="lumark-header"><div><p class="lumark-eyebrow">INTEGRATION HUB · WORDPRESS</p>'
            . '<h1>Conexión a WordPress</h1>'
            . '<p class="lumark-lead">Conecta los inventarios que cada dueño haya autorizado para publicar en tu sitio.</p></div></header>';
        if (isset($_GET['lc_notice'])) {
            printf('<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
                $_GET['lc_notice'] === 'ok' ? 'success' : 'error',
                esc_html(sanitize_text_field(wp_unslash($_GET['lc_message'] ?? ''))));
        }
        echo '<div class="lumark-welcome">';
        echo '<form method="post" class="lumark-connect-card">';
        wp_nonce_field('lumark_connect', 'lc_nonce');
        echo '<input type="hidden" name="lc_action" value="connect"><input type="hidden" name="lc_tab" value="inicio">';
        echo '<h2>Conectar con Lumark CRM</h2>';
        echo '<label>Clave de conexión<input type="text" name="connection_key" required autocomplete="off" placeholder="lmk1...." value=""></label>';
        echo '<button type="submit" class="button button-primary button-hero">' . esc_html__('Conectar con Lumark CRM', 'lumark-connect') . '</button>';
        echo '<p class="lumark-hint">' . esc_html__('Obtén la clave en Lumark CRM → Configuración → Integraciones → Lumark Connect.', 'lumark-connect') . '</p>';
        echo '</form>';
        echo '<aside class="lumark-guide"><h2>Cómo empezar</h2><ol>'
            . '<li>Descarga el plugin desde el CRM e instálalo aquí.</li>'
            . '<li>En el CRM escribe la URL de este sitio y genera la clave.</li>'
            . '<li>Copia la clave de conexión.</li>'
            . '<li>Pega la clave aquí y pulsa Conectar.</li>'
            . '<li>El plugin valida la clave, registra el webhook y sincroniza el inventario autorizado.</li>'
            . '<li>Repite el proceso con cada instancia que el dueño te autorice a publicar.</li>'
            . '</ol></aside></div>';
        echo '</div>';
    }

    private function tab_inicio(): void {
        $connections = Lumark_Connect_Permissions::connections();
        $meta = Lumark_Connect_Sync::meta();
        echo '<h2>Inicio</h2><div class="lumark-summary">';
        $selected = array_filter($connections, static fn($connection) => !empty($connection['selected']));
        foreach ([
            __('Catálogos conectados', 'lumark-connect') => (string) count($connections),
            __('Catálogos publicados', 'lumark-connect') => (string) count($selected),
            __('Elementos', 'lumark-connect') => (string) $meta['total'],
            __('Última sincronización', 'lumark-connect') => $meta['synced_at'] ? date_i18n('d/m/Y H:i', $meta['synced_at']) : __('nunca', 'lumark-connect'),
            __('Webhooks', 'lumark-connect') => (string) count(array_filter($selected, static fn($connection) => ($connection['webhook_status'] ?? '') === 'verified')) . ' / ' . count($selected) . ' ' . __('verificados', 'lumark-connect'),
        ] as $label => $value) {
            printf('<div><span>%s</span><strong>%s</strong></div>', esc_html($label), esc_html($value));
        }
        echo '</div>';
        $this->action('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
        $this->action('register_webhook', __('Verificar webhooks', 'lumark-connect'));
        foreach ($connections as $connection) {
            if (!empty($connection['last_error'])) {
                echo '<p class="lumark-error">' . esc_html((string) (($connection['crm_business_name'] ?? '') ?: ($connection['crm_organization_name'] ?? ''))) . ': ' . esc_html((string) $connection['last_error']) . '</p>';
            }
        }
    }

    private function tab_conexion(): void {
        $s = Lumark_Connect_Permissions::settings();
        $connections = Lumark_Connect_Permissions::connections();
        echo '<h2>Conexiones e inventarios</h2>';
        echo '<p>' . esc_html__('Cada dueño autoriza su inventario con una clave de su propia instancia. Marca cuáles catálogos quieres publicar en el shortcode [lumark_inventory].', 'lumark-connect') . '</p>';
        if (!$connections) echo '<div class="lumark-empty">' . esc_html__('Aún no hay inventarios conectados.', 'lumark-connect') . '</div>';
        foreach ($connections as $id => $connection) {
            $id = (string) $id;
            $meta = Lumark_Connect_Sync::meta($id);
            $origin = (string) (($connection['crm_business_name'] ?? '') ?: ($connection['crm_organization_name'] ?? __('Sin nombre de origen', 'lumark-connect')));
            echo '<div class="lumark-connection">';
            echo '<label class="lumark-check"><input type="checkbox" name="connection_selected[' . esc_attr($id) . ']" value="1" ' . checked(!empty($connection['selected']), true, false) . '><span><strong>' . esc_html($origin) . '</strong><br><small>' . esc_html((string) ($connection['crm_name'] ?? 'Lumark CRM')) . ' · ' . esc_html((string) ($connection['crm_base_url'] ?? '')) . '</small><br><small>' . esc_html__('Mostrar este catálogo en WordPress', 'lumark-connect') . '</small></span></label>';
            printf('<p class="lumark-hint">%s · %s: %s · %s · %s: %s · %s: %s</p>',
                esc_html((string) ($connection['public_id'] ?? '')),
                esc_html__('Estado', 'lumark-connect'), esc_html((string) ($connection['connection_status'] ?? 'disconnected')),
                esc_html(sprintf(__('%d elementos sincronizados', 'lumark-connect'), $meta['total'])),
                esc_html__('Webhook', 'lumark-connect'), esc_html((string) ($connection['webhook_status'] ?? 'pending')),
                esc_html__('Última sincronización', 'lumark-connect'), esc_html($meta['synced_at'] ? date_i18n('d/m/Y H:i', $meta['synced_at']) : __('nunca', 'lumark-connect')));
            $this->connection_action('sync_connection', $id, __('Sincronizar', 'lumark-connect'));
            $this->connection_action('register_connection_webhook', $id, __('Verificar webhook', 'lumark-connect'));
            $this->connection_action('disconnect_connection', $id, __('Desconectar', 'lumark-connect'));
            if (!empty($connection['last_error'])) echo '<p class="lumark-error">' . esc_html((string) $connection['last_error']) . '</p>';
            echo '</div>';
        }
        echo '<h3>' . esc_html__('Agregar inventario de otra instancia', 'lumark-connect') . '</h3>';
        echo '<p>' . esc_html__('Pide al dueño que genere una clave de conexión para este sitio desde su propia instancia de Lumark CRM.', 'lumark-connect') . '</p>';
        echo '<label class="lumark-field"><span>' . esc_html__('Clave de conexión', 'lumark-connect') . '</span><input type="text" name="connection_key" autocomplete="off" placeholder="lmk1...."></label>';
        $this->action('connect', __('Conectar inventario', 'lumark-connect'), 'button button-primary');
        echo '<p><strong>Última comunicación:</strong> ' . esc_html(!empty($s['last_success']) ? date_i18n('d/m/Y H:i', (int) $s['last_success']) : __('nunca', 'lumark-connect')) . '</p>';
        echo '<h3>' . esc_html__('Opciones avanzadas', 'lumark-connect') . '</h3>';
        $this->number('timeout', __('Tiempo de espera (s)', 'lumark-connect'), (int) ($s['timeout'] ?? 15));
        $this->number('sync_interval', __('Intervalo de sincronización (s)', 'lumark-connect'), (int) ($s['sync_interval'] ?? 300));
    }

    private function tab_permisos(): void {
        echo '<h2>Permisos y campos</h2>';
        echo '<p>' . esc_html__('En cada catálogo puedes reducir los permisos y campos concedidos por su dueño; no se pueden ampliar.', 'lumark-connect') . '</p>';
        $connections = Lumark_Connect_Permissions::connections();
        foreach ($connections as $id => $connection) {
            $id = (string) $id;
            $granted = Lumark_Connect_Permissions::granted($id);
            $enabled = Lumark_Connect_Permissions::enabled($id);
            $origin = (string) (($connection['crm_business_name'] ?? '') ?: ($connection['crm_organization_name'] ?? ''));
            echo '<fieldset class="lumark-connection"><legend>' . esc_html($origin) . '</legend>';
            foreach (Lumark_Connect_Permissions::CATALOG as $permission => $label) {
                $isGranted = in_array($permission, $granted, true);
                printf('<label class="lumark-check %s"><input type="checkbox" name="connection_enabled_permissions[%s][]" value="%s" %s %s><span><strong>%s</strong><br><small>%s</small></span></label>',
                    $isGranted ? '' : 'is-disabled', esc_attr($id), esc_attr($permission),
                    checked(in_array($permission, $enabled, true), true, false), disabled(!$isGranted, true, false),
                    esc_html($label), esc_html(Lumark_Connect_Permissions::DESCRIPTIONS[$permission] ?? ($isGranted ? __('Concedido por el CRM', 'lumark-connect') : __('No concedido', 'lumark-connect'))));
            }
            echo '<h4>' . esc_html__('Campos visibles', 'lumark-connect') . '</h4>';
            $fields = Lumark_Connect_Permissions::clean_fields((array) ($connection['remote_fields'] ?? []));
            $visible = Lumark_Connect_Permissions::visible_fields($id);
            foreach ($fields as $field) {
                printf('<label class="lumark-check"><input type="checkbox" name="connection_visible_fields[%s][]" value="%s" %s><span>%s <code>%s</code></span></label>',
                    esc_attr($id), esc_attr($field), checked(in_array($field, $visible, true), true, false),
                    esc_html(Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? $field), esc_html($field));
            }
            echo '</fieldset>';
        }
        $s = Lumark_Connect_Permissions::settings();
        $availableFields = [];
        foreach ($connections as $connection) $availableFields = array_merge($availableFields, (array) ($connection['remote_fields'] ?? []));
        $fields = Lumark_Connect_Permissions::clean_fields($availableFields ?: (array) ($s['remote_fields'] ?? []));
        echo '<h3>' . esc_html__('Etiquetas y orden', 'lumark-connect') . '</h3>';
        $labels = (array) ($s['field_labels'] ?? []);
        foreach ($fields as $field) {
            printf('<label class="lumark-field"><span>%s</span><input name="field_labels[%s]" value="%s"></label>',
                esc_html($field), esc_attr($field), esc_attr((string) ($labels[$field] ?? '')));
        }
        echo '<input type="hidden" name="field_order" value="' . esc_attr(implode(',', $fields)) . '">';
        echo '<h3>' . esc_html__('Tarjetas', 'lumark-connect') . '</h3>';
        $this->field_checks('card_fields', $fields, (array) ($s['card_fields'] ?? []));
        echo '<h3>' . esc_html__('Fichas individuales', 'lumark-connect') . '</h3>';
        $this->field_checks('detail_fields', $fields, (array) ($s['detail_fields'] ?? []));
    }

    private function tab_inventario(): void {
        $items = Lumark_Connect_Sync::items(false);
        $meta = Lumark_Connect_Sync::meta(null, false);
        echo '<h2>Inventario sincronizado</h2><p>' . sprintf(esc_html__('%d elementos · actualizado %s', 'lumark-connect'),
            (int) $meta['total'], $meta['synced_at'] ? esc_html(date_i18n('d/m/Y H:i', $meta['synced_at'])) : esc_html__('nunca', 'lumark-connect')) . '</p>';
        if (!$items) {
            echo '<div class="lumark-empty">' . esc_html__('Todavía no hay elementos sincronizados.', 'lumark-connect') . '</div>';
            $this->action('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
            return;
        }
        $connections = Lumark_Connect_Permissions::connections();
        echo '<table class="widefat striped"><thead><tr><th>Inventario</th><th>Título</th><th>ID</th><th>Precio</th><th>Estado</th><th></th></tr></thead><tbody>';
        foreach ($items as $item) {
            $connectionId = (string) ($item['__lumark_connection_id'] ?? '');
            $connection = $connections[$connectionId] ?? [];
            $origin = (string) (($connection['crm_business_name'] ?? '') ?: ($connection['crm_organization_name'] ?? '—'));
            printf('<tr><td>%s</td><td>%s</td><td><code>%s</code></td><td>%s</td><td>%s</td><td><a href="%s">%s</a></td></tr>',
                esc_html($origin), esc_html((string) ($item['name'] ?? '')), esc_html((string) ($item['id'] ?? '')),
                esc_html(number_format((float) ($item['precio'] ?? 0), 0, '.', ',') . ' ' . (string) ($item['moneda'] ?? 'MXN')),
                esc_html((string) ($item['estado'] ?? '')), esc_url(Lumark_Connect_Render::property_url((string) ($item['id'] ?? ''), $connectionId)),
                esc_html__('Ver', 'lumark-connect'));
        }
        echo '</tbody></table>';
    }

    private function tab_diseno(): void {
        $s = Lumark_Connect_Permissions::settings();
        echo '<h2>Diseño del catálogo</h2><p class="lumark-hint">Configura tarjetas y fichas; los cambios se limitan al contenedor de Lumark Connect y no alteran los estilos del tema.</p><div class="lumark-design">';
        echo '<div class="lumark-design-form">';
        echo '<label class="lumark-field"><span>' . esc_html__('Estilos', 'lumark-connect') . '</span><select name="style_mode" data-design-setting="style_mode"><option value="theme" ' . selected((string) ($s['style_mode'] ?? 'custom'), 'theme', false) . '>' . esc_html__('Heredar estilos del tema activo', 'lumark-connect') . '</option><option value="custom" ' . selected((string) ($s['style_mode'] ?? 'custom'), 'custom', false) . '>' . esc_html__('Usar estilos personalizados', 'lumark-connect') . '</option></select></label>';
        echo '<div class="lumark-custom-style-settings" data-custom-style-settings>';
        foreach ([
            'primary_color' => ['label' => __('Color primario', 'lumark-connect'), 'default' => '#0f3d3e'],
            'secondary_color' => ['label' => __('Color secundario', 'lumark-connect'), 'default' => '#b98a4b'],
            'price_color' => ['label' => __('Color de precios', 'lumark-connect'), 'default' => '#9a7134'],
            'title_color' => ['label' => __('Color de títulos', 'lumark-connect'), 'default' => '#0f3d3e'],
            'text_color' => ['label' => __('Color del texto', 'lumark-connect'), 'default' => '#5b6670'],
            'button_text_color' => ['label' => __('Color del texto del botón de contacto', 'lumark-connect'), 'default' => '#b98a4b'],
            'card_border_color' => ['label' => __('Color de borde', 'lumark-connect'), 'default' => '#e7e9ed'],
        ] as $key => $setting) {
            $color = sanitize_hex_color((string) ($s[$key] ?? $setting['default'])) ?: $setting['default'];
            printf('<label class="lumark-field"><span>%s</span><span class="lumark-color-control"><input type="color" name="%s" data-design-color="%s" value="%s"><input type="text" data-color-text="%s" value="%s" maxlength="7" aria-label="%s HEX"></span></label>',
                esc_html($setting['label']), esc_attr($key), esc_attr($key), esc_attr($color), esc_attr($key), esc_attr($color), esc_attr($setting['label']));
        }
        $palettes = [
            'lumark' => ['label' => __('Lumark clásico', 'lumark-connect'), 'colors' => ['#0f3d3e', '#b98a4b', '#9a7134', '#0f3d3e', '#5b6670', '#b98a4b']],
            'oceano' => ['label' => __('Océano', 'lumark-connect'), 'colors' => ['#174a7e', '#d29b3d', '#a65e28', '#16324f', '#56697a', '#ffffff']],
            'olivo' => ['label' => __('Olivo', 'lumark-connect'), 'colors' => ['#405a34', '#c87d3a', '#a95032', '#30442a', '#576354', '#ffffff']],
        ];
        echo '<fieldset class="lumark-palettes"><legend>' . esc_html__('Paletas rápidas', 'lumark-connect') . '</legend><p class="lumark-hint">Aplica una combinación inicial y después ajusta cada color por separado.</p><div class="lumark-palette-list">';
        foreach ($palettes as $paletteId => $palette) {
            printf('<button type="button" class="lumark-palette" data-design-palette="%s"><span class="lumark-palette-swatches">', esc_attr($paletteId));
            foreach (array_slice($palette['colors'], 0, 5) as $color) printf('<i style="--swatch:%s"></i>', esc_attr($color));
            printf('</span><span>%s</span></button>', esc_html($palette['label']));
        }
        echo '</div></fieldset>';
        $fonts = [
            'inherit' => __('Tema del sitio', 'lumark-connect'),
            'Poppins, sans-serif' => 'Poppins',
            'Arial, Helvetica, sans-serif' => 'Arial',
            'Inter, Arial, sans-serif' => 'Inter',
            'Georgia, serif' => 'Georgia',
            'Verdana, sans-serif' => 'Verdana',
            'system-ui, sans-serif' => __('Sistema', 'lumark-connect'),
        ];
        echo '<label class="lumark-field"><span>' . esc_html__('Tipografía', 'lumark-connect') . '</span><select name="font_family" data-design-setting="font_family">';
        foreach ($fonts as $value => $label) printf('<option value="%s" %s>%s</option>', esc_attr($value), selected((string) ($s['font_family'] ?? 'inherit'), $value, false), esc_html($label));
        echo '</select></label>';
        echo '<label class="lumark-field"><span>' . esc_html__('Tipografía de títulos', 'lumark-connect') . '</span><select name="title_font_family" data-design-setting="title_font_family">';
        foreach ($fonts as $value => $label) printf('<option value="%s" %s>%s</option>', esc_attr($value), selected((string) ($s['title_font_family'] ?? 'Poppins, sans-serif'), $value, false), esc_html($label));
        echo '</select></label>';
        $this->range('font_size', __('Tamaño de texto', 'lumark-connect'), (int) ($s['font_size'] ?? 15), 12, 22, 'px');
        $this->range('spacing', __('Espacio entre tarjetas y secciones', 'lumark-connect'), (int) ($s['spacing'] ?? 16), 8, 48, 'px');
        $this->range('border_radius', __('Redondeo de tarjetas y botones', 'lumark-connect'), (int) ($s['border_radius'] ?? 12), 0, 32, 'px');
        $this->range('card_border_width', __('Grosor del borde', 'lumark-connect'), (int) ($s['card_border_width'] ?? 1), 0, 8, 'px');
        $this->range('card_padding', __('Espaciado interior de tarjetas', 'lumark-connect'), (int) ($s['card_padding'] ?? 20), 8, 40, 'px');
        $this->range('content_width', __('Ancho máximo de la ficha', 'lumark-connect'), (int) ($s['content_width'] ?? 1240), 800, 1600, 'px');
        echo '<label class="lumark-field"><span>' . esc_html__('Estilo del borde', 'lumark-connect') . '</span><select name="card_border_style" data-design-setting="card_border_style">';
        foreach (['solid' => __('Continuo', 'lumark-connect'), 'dashed' => __('Discontinuo', 'lumark-connect'), 'none' => __('Sin borde', 'lumark-connect')] as $value => $label) printf('<option value="%s" %s>%s</option>', esc_attr($value), selected((string) ($s['card_border_style'] ?? 'solid'), $value, false), esc_html($label));
        echo '</select></label>';
        echo '<label class="lumark-field"><span>' . esc_html__('Proporción de fotografías', 'lumark-connect') . '</span><select name="image_ratio" data-design-setting="image_ratio">';
        foreach (['4 / 3' => 'Horizontal 4:3', '1 / 1' => 'Cuadrada 1:1', '3 / 2' => 'Horizontal 3:2', '16 / 9' => 'Panorámica 16:9'] as $value => $label) printf('<option value="%s" %s>%s</option>', esc_attr($value), selected((string) ($s['image_ratio'] ?? '4 / 3'), $value, false), esc_html($label));
        echo '</select></label>';
        echo '<label class="lumark-field"><span>' . esc_html__('Sombra', 'lumark-connect') . '</span><select name="box_shadow" data-design-setting="box_shadow">';
        foreach (['none' => 'Sin sombra', '0 2px 12px rgba(0,0,0,.08)' => 'Suave', '0 8px 28px rgba(18,30,48,.12)' => 'Media', '0 14px 38px rgba(18,30,48,.16)' => 'Pronunciada'] as $value => $label) printf('<option value="%s" %s>%s</option>', esc_attr($value), selected((string) ($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)'), $value, false), esc_html($label));
        echo '</select></label>';
        echo '</div>';
        $this->number('tablet_columns', __('Columnas en tablet', 'lumark-connect'), (int) ($s['tablet_columns'] ?? 2));
        $this->number('mobile_columns', __('Columnas en móvil', 'lumark-connect'), (int) ($s['mobile_columns'] ?? 1));
        printf('<label class="lumark-field"><span>%s</span><input name="button_text" data-design-setting="button_text" value="%s" maxlength="40"></label>', esc_html__('Texto del botón de contacto', 'lumark-connect'), esc_attr((string) ($s['button_text'] ?? __('Consultar por WhatsApp', 'lumark-connect'))));
        $this->number('columns', __('Columnas', 'lumark-connect'), (int) ($s['columns'] ?? 3));
        echo '<label class="lumark-field lumark-custom-css" data-custom-style-settings><span>' . esc_html__('CSS personalizado (se limita al plugin)', 'lumark-connect') . '</span><textarea name="custom_css" rows="5">' . esc_textarea((string) ($s['custom_css'] ?? '')) . '</textarea></label>';
        echo '</div><aside class="lumark-preview-panel"><h3>' . esc_html__('Vista previa del catálogo', 'lumark-connect') . '</h3><p class="lumark-hint">';
        $previewItems = Lumark_Connect_Sync::items();
        $preview = $previewItems[0] ?? null;
        echo $preview ? esc_html__('Vista previa con una ficha sincronizada desde el CRM.', 'lumark-connect') : esc_html__('Aún no hay una ficha sincronizada; mostramos una demostración visual.', 'lumark-connect');
        echo '</p><div class="lumark-preview-devices" role="group" aria-label="' . esc_attr__('Tamaño de vista previa', 'lumark-connect') . '">';
        foreach (['desktop' => __('Escritorio', 'lumark-connect'), 'tablet' => __('Tablet', 'lumark-connect'), 'mobile' => __('Móvil', 'lumark-connect')] as $device => $label) {
            printf('<button type="button" class="button" data-preview-device-button="%s" aria-pressed="%s">%s</button>', esc_attr($device), $device === 'desktop' ? 'true' : 'false', esc_html($label));
        }
        echo '</div><div class="lumark-preview-frame" data-preview-frame data-preview-device="desktop"><div class="lumark-root" data-lumark-preview-root style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '"><div class="lumark-inventory lumark-cols-' . (int) max(1, min(6, (int) ($s['columns'] ?? 3))) . '">';
        if ($preview) {
            echo Lumark_Connect_Render::card((array) $preview);
        } else {
            echo '<article class="lumark-card"><div class="lumark-card__media"><div class="lumark-card__placeholder"><span aria-hidden="true">▧</span><span>Vista demostrativa</span></div></div><div class="lumark-card__body"><h3 class="lumark-card__title">Casa demostrativa</h3><p class="lumark-card__description">La vista previa refleja proporciones, colores y espaciado.</p><p class="lumark-card__price">$4,250,000 MXN</p><ul class="lumark-card__highlights"><li>Recámaras <strong>3</strong></li><li>Baños <strong>2</strong></li></ul><a class="lumark-card__link" href="#">Consultar</a></div></article>';
        }
        echo '</div></div></div></aside></div>';
    }

    private function tab_whatsapp(): void {
        $s = Lumark_Connect_Permissions::settings();
        $phone = (string) ($s['whatsapp'] ?? '');
        echo '<h2>' . esc_html__('Contacto por WhatsApp', 'lumark-connect') . '</h2>';
        echo '<p>' . esc_html__('Configura el teléfono que recibirán las consultas desde las tarjetas y fichas del inventario. Incluye el código de país, sin espacios ni signos; por ejemplo 52 seguido del número.', 'lumark-connect') . '</p>';
        printf('<label class="lumark-field lumark-whatsapp-field"><span>%s</span><input type="tel" inputmode="tel" name="whatsapp" data-whatsapp-number value="%s" placeholder="525512345678" maxlength="20" autocomplete="tel"></label>',
            esc_html__('Número de WhatsApp', 'lumark-connect'), esc_attr($phone));
        $preview = preg_replace('/\D+/', '', $phone);
        $href = $preview !== '' ? 'https://wa.me/' . $preview : '#';
        echo '<p class="lumark-hint">' . esc_html__('Se usará el mensaje «Hola, me interesa [nombre del inmueble]». El botón se abrirá en WhatsApp.', 'lumark-connect') . '</p>';
        echo '<a class="button button-secondary" data-whatsapp-preview target="_blank" rel="noopener" href="' . esc_url($href) . '">' . esc_html__('Probar enlace de WhatsApp', 'lumark-connect') . '</a>';
    }

    private function tab_shortcodes(): void {
        echo '<h2>Generador de shortcodes</h2>';
        echo '<div class="lumark-generator">';
        echo '<label>Operación<input name="preset_operation" value=""></label>';
        echo '<label>Inventario<select name="preset_tipo"><option value="">Todos</option><option value="inmueble">Propiedades</option><option value="producto">Productos</option></select></label>';
        echo '<label>Categoría<input name="preset_categoria" value="" placeholder="Casa, Departamento…"></label>';
        echo '<label>Cantidad<input type="number" name="preset_limit" value="24"></label>';
        echo '<label>Columnas<input type="number" name="preset_columns" value="3"></label>';
        echo '<label>Orden<select name="preset_order"><option value="recientes">Recientes</option><option value="precio_asc">Precio ascendente</option><option value="precio_desc">Precio descendente</option></select></label>';
        echo '<label class="lumark-check"><input type="checkbox" name="preset_featured" value="1"> Destacadas</label>';
        echo '<label class="lumark-check"><input type="checkbox" name="preset_filters" value="1"> Mostrar filtros</label>';
        echo '</div>';
        $this->action('build_shortcode', __('Generar shortcode', 'lumark-connect'), 'button button-primary');
        echo '<p><code id="lumark-shortcode-output">[lumark_inventory]</code></p>';
        $this->action('copy_shortcode', __('Copiar', 'lumark-connect'));
        echo '<h3>' . esc_html__('Configuraciones guardadas', 'lumark-connect') . '</h3>';
        echo '<label class="lumark-field"><span>Nombre</span><input name="preset_name" placeholder="destacadas-home"></label>';
        $this->action('save_preset', __('Guardar configuración', 'lumark-connect'));
        foreach ((array) get_option(Lumark_Connect_Shortcodes::PRESETS, []) as $name => $preset) {
            printf('<div class="lumark-preset"><code>%s</code> <code>%s</code></div>', esc_html((string) $name),
                esc_html(Lumark_Connect_Shortcodes::build_shortcode((array) $preset)));
        }
    }

    private function tab_sincronizacion(): void {
        $s = Lumark_Connect_Permissions::settings();
        $meta = Lumark_Connect_Sync::meta();
        echo '<h2>Sincronización</h2>';
        $this->number('sync_interval', __('Intervalo automático (segundos)', 'lumark-connect'), (int) ($s['sync_interval'] ?? 300));
        echo '<p>' . sprintf(esc_html__('Última sincronización: %s · %d elementos locales', 'lumark-connect'),
            $meta['synced_at'] ? esc_html(date_i18n('d/m/Y H:i', $meta['synced_at'])) : esc_html__('nunca', 'lumark-connect'),
            (int) $meta['total']) . '</p>';
        echo '<p>' . esc_html__('La sincronización usa WP-Cron. Si el sitio tiene poco tráfico, puedes configurar un cron real del servidor hacia /wp-cron.php.', 'lumark-connect') . '</p>';
        $this->action('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
    }

    private function tab_diagnostico(): void {
        $s = Lumark_Connect_Permissions::settings();
        echo '<h2>Diagnóstico</h2><table class="widefat"><tbody>';
        foreach ([
            __('Versión del plugin', 'lumark-connect') => LUMARK_CONNECT_VERSION,
            __('Versión API', 'lumark-connect') => (string) ($s['api_version'] ?? '—'),
            __('Estado', 'lumark-connect') => $this->status_label(),
            __('Webhooks', 'lumark-connect') => (string) ($s['webhook_status'] ?? 'pending'),
            __('Último error', 'lumark-connect') => (string) ($s['last_error'] ?? '—'),
            __('Receptor', 'lumark-connect') => Lumark_Connect_Webhooks::receiver_url(),
        ] as $label => $value) {
            printf('<tr><th>%s</th><td>%s</td></tr>', esc_html($label), esc_html($value));
        }
        echo '</tbody></table>';
        $this->action('register_webhook', __('Probar y registrar webhook', 'lumark-connect'));
        $this->action('clear_logs', __('Limpiar registro de eventos', 'lumark-connect'));
    }

    private function number(string $key, string $label, int $value): void {
        printf('<label class="lumark-field"><span>%s</span><input type="number" name="%s" value="%d"></label>', esc_html($label), esc_attr($key), $value);
    }

    private function range(string $key, string $label, int $value, int $min, int $max, string $unit): void {
        printf('<label class="lumark-field lumark-range"><span>%s <output data-range-output="%s">%s%s</output></span><input type="range" name="%s" data-design-range="%s" data-unit="%s" min="%d" max="%d" value="%d"></label>',
            esc_html($label), esc_attr($key), esc_html((string) $value), esc_html($unit), esc_attr($key), esc_attr($key), esc_attr($unit), $min, $max, max($min, min($max, $value)));
    }

    private function field_checks(string $group, array $fields, array $selected): void {
        foreach ($fields as $field) {
            printf('<label class="lumark-check"><input type="checkbox" name="%s[]" value="%s" %s><span>%s</span></label>',
                esc_attr($group), esc_attr($field), checked(in_array($field, $selected, true), true, false),
                esc_html(Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? $field));
        }
    }
}
