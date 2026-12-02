<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Admin {
    const SLUG = 'lumark-connect';

    private const TABS = [
        'inicio' => 'Inicio',
        'conexion' => 'Conexión',
        'permisos' => 'Permisos y campos',
        'inventario' => 'Inventario',
        'diseno' => 'Diseño',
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
        add_menu_page(__('Lumark Connect', 'lumark-connect'), __('Lumark Connect', 'lumark-connect'),
            'manage_options', self::SLUG, [$this, 'page'], 'dashicons-admin-links', 58);
    }

    public function assets(string $hook): void {
        if (!str_contains($hook, self::SLUG)) return;
        wp_enqueue_style('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.css', [], LUMARK_CONNECT_VERSION);
        wp_enqueue_script('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.js', [], LUMARK_CONNECT_VERSION, true);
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
                $webhook = Lumark_Connect_Client::register_webhook();
                $sync = Lumark_Connect_Sync::run();
                $msg = $result['message'] . ' · '
                    . ($webhook['ok'] ? __('Webhook verificado.', 'lumark-connect') : __('Webhook pendiente.', 'lumark-connect')) . ' · '
                    . ($sync['ok'] ? $sync['message'] : __('Sincronización pendiente.', 'lumark-connect'));
                $this->redirect($tab, $msg, $result['ok']);
            }
            $this->redirect($tab, $result['message'], false);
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
            $result = Lumark_Connect_Client::register_webhook();
            $this->redirect($tab, $result['message'], $result['ok']);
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
        foreach (['timeout' => 15, 'sync_interval' => 300, 'columns' => 3] as $key => $default) {
            if (isset($_POST[$key])) $changes[$key] = max(1, min(86400, (int) wp_unslash($_POST[$key])));
        }
        foreach (['whatsapp', 'button_text', 'primary_color', 'secondary_color', 'price_color',
            'font_family', 'font_size', 'image_ratio', 'border_radius', 'box_shadow', 'spacing'] as $key) {
            if (isset($_POST[$key])) $changes[$key] = sanitize_text_field(wp_unslash($_POST[$key]));
        }
        if (isset($_POST['custom_css'])) $changes['custom_css'] = wp_strip_all_tags(wp_unslash($_POST['custom_css']));
        if (isset($_POST['enabled_permissions'])) {
            $changes['enabled_permissions'] = array_values(array_intersect(
                array_map('strval', (array) wp_unslash($_POST['enabled_permissions'])),
                Lumark_Connect_Permissions::granted()
            ));
        } else {
            $changes['enabled_permissions'] = [];
        }
        foreach (['visible_fields', 'card_fields', 'detail_fields'] as $group) {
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
        Lumark_Connect_Client::update($changes);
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
        echo '<div><p class="lumark-eyebrow">INTEGRACIÓN OFICIAL · LUMARK CRM</p><h1>Lumark Connect</h1>'
            . '<p class="lumark-lead">El inventario seleccionado en Lumark CRM, sincronizado de forma segura.</p></div>';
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
        echo '<section class="lumark-panel">';
        $method = 'tab_' . $tab;
        $this->$method();
        echo '</section>';
        if ($tab === 'permisos') {
            echo '<p class="submit"><button type="submit" class="button button-primary">'
                . esc_html__('Guardar permisos y campos', 'lumark-connect')
                . '</button></p>';
        }
        echo '</form></div>';
    }

    private function status_label(): string {
        $s = Lumark_Connect_Permissions::settings();
        $map = [
            'connected' => __('Conectado', 'lumark-connect'),
            'syncing' => __('Sincronizando', 'lumark-connect'),
            'disconnected' => __('Desconectado', 'lumark-connect'),
        ];
        $label = $map[$s['connection_status'] ?? 'disconnected'] ?? __('Sin configurar', 'lumark-connect');
        if (!empty($s['status_reason'])) $label .= ' · ' . (string) $s['status_reason'];
        return $label;
    }

    private function action(string $action, string $label, string $class = 'button'): void {
        printf('<button type="button" class="%s lumark-action" data-action="%s">%s</button>', esc_attr($class), esc_attr($action), esc_html($label));
    }

    private function welcome(): void {
        echo '<header class="lumark-header"><div><p class="lumark-eyebrow">LUMARK CONNECT</p>'
            . '<h1>Conecta tu sitio con Lumark CRM</h1>'
            . '<p class="lumark-lead">Pega una sola clave de conexión. La URL del CRM y los permisos se descubren automáticamente.</p></div></header>';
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
            . '<li>El plugin descubre permisos, registra el webhook y sincroniza el inventario.</li>'
            . '</ol></aside></div>';
        echo '</div>';
    }

    private function tab_inicio(): void {
        $s = Lumark_Connect_Permissions::settings();
        $meta = Lumark_Connect_Sync::meta();
        echo '<h2>Inicio</h2><div class="lumark-summary">';
        foreach ([
            __('Integración', 'lumark-connect') => (string) ($s['integration_public_id'] ?? '—'),
            __('CRM', 'lumark-connect') => (string) ($s['crm_name'] ?? 'Lumark CRM'),
            __('Origen del inventario', 'lumark-connect') => (string) ($s['crm_business_name'] ?: ($s['crm_organization_name'] ?? '—')),
            __('API', 'lumark-connect') => (string) ($s['api_version'] ?? '—'),
            __('Elementos', 'lumark-connect') => (string) $meta['total'],
            __('Última sincronización', 'lumark-connect') => $meta['synced_at'] ? date_i18n('d/m/Y H:i', $meta['synced_at']) : __('nunca', 'lumark-connect'),
            __('Webhooks', 'lumark-connect') => (string) ($s['webhook_status'] ?? 'pending'),
        ] as $label => $value) {
            printf('<div><span>%s</span><strong>%s</strong></div>', esc_html($label), esc_html($value));
        }
        echo '</div>';
        $this->action('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
        $this->action('register_webhook', __('Verificar webhooks', 'lumark-connect'));
        if (!empty($s['last_error'])) {
            echo '<p class="lumark-error">' . esc_html((string) $s['last_error']) . '</p>';
        }
    }

    private function tab_conexion(): void {
        $s = Lumark_Connect_Permissions::settings();
        echo '<h2>Conexión</h2>';
        echo '<p><strong>URL del CRM:</strong> <code>' . esc_url((string) $s['crm_base_url']) . '</code></p>';
        echo '<p><strong>Organización de origen:</strong> ' . esc_html((string) ($s['crm_business_name'] ?: ($s['crm_organization_name'] ?? '—'))) . '</p>';
        echo '<p><strong>Clave de conexión:</strong> <code>' . esc_html(substr((string) $s['api_key'], 0, 12)) . '••••••••</code></p>';
        echo '<p><strong>Última comunicación:</strong> ' . esc_html(!empty($s['last_success']) ? date_i18n('d/m/Y H:i', (int) $s['last_success']) : __('nunca', 'lumark-connect')) . '</p>';
        echo '<h3>' . esc_html__('Opciones avanzadas', 'lumark-connect') . '</h3>';
        $this->number('timeout', __('Tiempo de espera (s)', 'lumark-connect'), (int) ($s['timeout'] ?? 15));
        $this->number('sync_interval', __('Intervalo de sincronización (s)', 'lumark-connect'), (int) ($s['sync_interval'] ?? 300));
        $this->action('disconnect', __('Desconectar integración', 'lumark-connect'));
    }

    private function tab_permisos(): void {
        $s = Lumark_Connect_Permissions::settings();
        $granted = Lumark_Connect_Permissions::granted();
        $enabled = Lumark_Connect_Permissions::enabled();
        echo '<h2>Permisos y campos</h2>';
        echo '<p>' . esc_html__('Puedes reducir los permisos concedidos por el CRM, nunca ampliarlos.', 'lumark-connect') . '</p>';
        foreach (Lumark_Connect_Permissions::CATALOG as $permission => $label) {
            $isGranted = in_array($permission, $granted, true);
            printf('<label class="lumark-check %s"><input type="checkbox" name="enabled_permissions[]" value="%s" %s %s><span><strong>%s</strong><br><small>%s</small></span></label>',
                $isGranted ? '' : 'is-disabled', esc_attr($permission),
                checked(in_array($permission, $enabled, true), true, false), disabled(!$isGranted, true, false),
                esc_html($label), esc_html(Lumark_Connect_Permissions::DESCRIPTIONS[$permission] ?? ($isGranted ? __('Concedido por el CRM', 'lumark-connect') : __('No concedido', 'lumark-connect'))));
        }
        echo '<h3>' . esc_html__('Campos visibles', 'lumark-connect') . '</h3>';
        $fields = Lumark_Connect_Permissions::clean_fields((array) ($s['remote_fields'] ?? []));
        $visible = Lumark_Connect_Permissions::visible_fields();
        foreach ($fields as $field) {
            printf('<label class="lumark-check"><input type="checkbox" name="visible_fields[]" value="%s" %s><span>%s <code>%s</code></span></label>',
                esc_attr($field), checked(in_array($field, $visible, true), true, false),
                esc_html(Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? $field), esc_html($field));
        }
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
        $items = Lumark_Connect_Sync::items();
        $meta = Lumark_Connect_Sync::meta();
        echo '<h2>Inventario sincronizado</h2><p>' . sprintf(esc_html__('%d elementos · actualizado %s', 'lumark-connect'),
            (int) $meta['total'], $meta['synced_at'] ? esc_html(date_i18n('d/m/Y H:i', $meta['synced_at'])) : esc_html__('nunca', 'lumark-connect')) . '</p>';
        if (!$items) {
            echo '<div class="lumark-empty">' . esc_html__('Todavía no hay elementos sincronizados.', 'lumark-connect') . '</div>';
            $this->action('sync', __('Sincronizar ahora', 'lumark-connect'), 'button button-primary');
            return;
        }
        echo '<table class="widefat striped"><thead><tr><th>Título</th><th>ID</th><th>Precio</th><th>Estado</th><th></th></tr></thead><tbody>';
        foreach ($items as $item) {
            printf('<tr><td>%s</td><td><code>%s</code></td><td>%s</td><td>%s</td><td><a href="%s">%s</a></td></tr>',
                esc_html((string) ($item['name'] ?? '')), esc_html((string) ($item['id'] ?? '')),
                esc_html(number_format((float) ($item['precio'] ?? 0), 0, '.', ',') . ' ' . (string) ($item['moneda'] ?? 'MXN')),
                esc_html((string) ($item['estado'] ?? '')), esc_url(Lumark_Connect_Render::property_url((string) ($item['id'] ?? ''))),
                esc_html__('Ver', 'lumark-connect'));
        }
        echo '</tbody></table>';
    }

    private function tab_diseno(): void {
        $s = Lumark_Connect_Permissions::settings();
        echo '<h2>Diseño</h2><div class="lumark-design">';
        echo '<div class="lumark-design-form">';
        foreach ([
            'primary_color' => __('Color primario', 'lumark-connect'),
            'secondary_color' => __('Color secundario', 'lumark-connect'),
            'price_color' => __('Color de precios', 'lumark-connect'),
        ] as $key => $label) {
            printf('<label class="lumark-field"><span>%s</span><input type="text" name="%s" value="%s"></label>', esc_html($label), esc_attr($key), esc_attr((string) ($s[$key] ?? '')));
        }
        foreach ([
            'font_family' => __('Tipografía', 'lumark-connect'), 'font_size' => __('Tamaño de texto', 'lumark-connect'),
            'button_text' => __('Texto del botón', 'lumark-connect'), 'image_ratio' => __('Proporción de imagen', 'lumark-connect'),
            'border_radius' => __('Bordes', 'lumark-connect'), 'spacing' => __('Espaciado', 'lumark-connect'),
            'whatsapp' => __('WhatsApp', 'lumark-connect'),
        ] as $key => $label) {
            printf('<label class="lumark-field"><span>%s</span><input name="%s" value="%s"></label>', esc_html($label), esc_attr($key), esc_attr((string) ($s[$key] ?? '')));
        }
        $this->number('columns', __('Columnas', 'lumark-connect'), (int) ($s['columns'] ?? 3));
        echo '<label class="lumark-field"><span>' . esc_html__('CSS personalizado', 'lumark-connect') . '</span><textarea name="custom_css" rows="5">' . esc_textarea((string) ($s['custom_css'] ?? '')) . '</textarea></label>';
        echo '</div><div class="lumark-preview-wrap">';
        echo '<div class="lumark-devices"><button type="button" data-device="desktop">Escritorio</button><button type="button" data-device="tablet">Tablet</button><button type="button" data-device="mobile">Móvil</button></div>';
        $items = Lumark_Connect_Sync::items();
        $demo = $items ? array_slice($items, 0, 3) : [[
            'id' => 'demo', 'name' => __('Propiedad de ejemplo', 'lumark-connect'),
            'descripcion' => __('Datos de demostración', 'lumark-connect'),
            'precio' => 1500000, 'moneda' => 'MXN', 'caracteristicas' => ['Recámaras' => '2'],
        ]];
        if (!$items) echo '<p class="lumark-hint">' . esc_html__('Vista previa con datos de demostración.', 'lumark-connect') . '</p>';
        echo '<div class="lumark-preview" id="lumark-preview">';
        echo '<div class="lumark-inventory lumark-cols-' . (int) ($s['columns'] ?? 3) . '" style="' . esc_attr(Lumark_Connect_Render::css_vars()) . '">';
        foreach ($demo as $item) echo Lumark_Connect_Render::card((array) $item);
        echo '</div></div></div></div>';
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

    private function field_checks(string $group, array $fields, array $selected): void {
        foreach ($fields as $field) {
            printf('<label class="lumark-check"><input type="checkbox" name="%s[]" value="%s" %s><span>%s</span></label>',
                esc_attr($group), esc_attr($field), checked(in_array($field, $selected, true), true, false),
                esc_html(Lumark_Connect_Permissions::FIELD_LABELS[$field] ?? $field));
        }
    }
}
