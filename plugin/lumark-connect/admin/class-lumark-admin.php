<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Admin {
    const SLUG = 'lumark-connect';

    private const TABS = [
        'inicio' => 'Inicio',
        'acceso' => 'Panel CRM',
        'inventario' => 'Propiedades',
        'diseno' => 'Apariencia',
        'conexion' => 'Conexión',
    ];

    /** Direcciones de versiones anteriores que alguien pudo guardar. */
    private const MOVED_TABS = [
        'permisos' => 'conexion',
        'whatsapp' => 'diseno',
        'shortcodes' => 'inicio',
        'sincronizacion' => 'conexion',
        'diagnostico' => 'conexion',
    ];

    /** Lo que se elige en «Qué se muestra» y los campos del CRM que cada opción controla. */
    private const CONTENT = [
        'fotos' => ['Fotografías', ['fotoPrincipal', 'galeria'], 'photo.read'],
        'precio' => ['Precio', ['precio'], 'price.read'],
        'descripcion' => ['Descripción', ['descripcion'], ''],
        'caracteristicas' => ['Recámaras, baños y características', ['caracteristicas'], 'features.read'],
        'estado' => ['Disponibilidad', ['estado', 'disponibilidad'], 'availability.read'],
    ];

    private const COLORS = [
        'primary_color' => 'Botones',
        'button_text_color' => 'Texto de los botones',
        'secondary_color' => 'Acento e iconos',
        'price_color' => 'Precios',
        'title_color' => 'Títulos',
        'text_color' => 'Texto',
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
        add_menu_page(__('WordPress Panel CRM', 'lumark-connect'), __('Panel CRM', 'lumark-connect'),
            'manage_options', self::SLUG, [$this, 'page'], 'dashicons-building', 58);
    }

    public function assets(string $hook): void {
        if (!str_contains($hook, self::SLUG)) return;
        wp_enqueue_style('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.css', ['dashicons'], LUMARK_CONNECT_VERSION);
        wp_enqueue_script('lumark-connect-admin', LUMARK_CONNECT_URL . 'assets/lumark-admin.js', [], LUMARK_CONNECT_VERSION, true);
        if ($this->current_tab() === 'acceso') Wppc_Shortcodes::assets();
    }

    private function current_tab(): string {
        $tab = sanitize_key(wp_unslash($_GET['tab'] ?? 'inicio'));
        $tab = self::MOVED_TABS[$tab] ?? $tab;
        return isset(self::TABS[$tab]) ? $tab : 'inicio';
    }

    /** Partes del plugin que viven en una página del sitio. */
    private static function blocks(): array {
        return [
            'catalogo' => [
                'title' => __('Catálogo de propiedades', 'lumark-connect'),
                'help' => __('Tus visitantes buscan, filtran y abren la ficha de cada propiedad.', 'lumark-connect'),
                'page' => __('Propiedades', 'lumark-connect'),
                'tags' => ['lumark_inventory'],
                'code' => '[lumark_inventory filters="true"]',
            ],
            'formulario' => [
                'title' => __('Formulario de contacto', 'lumark-connect'),
                'help' => __('Cada solicitud llega como prospecto a tu CRM.', 'lumark-connect'),
                'page' => __('Contacto', 'lumark-connect'),
                'tags' => ['lumark_lead_form'],
                'code' => '[lumark_lead_form]',
            ],
            'panel' => [
                'title' => __('Panel para tu equipo', 'lumark-connect'),
                'help' => __('Opcional. Tus asesores entran con su usuario de WordPress y ven solo sus datos.', 'lumark-connect'),
                'page' => __('Panel de asesores', 'lumark-connect'),
                'tags' => ['wppc_panel', 'lumark_panel'],
                'code' => '[wppc_panel]',
            ],
        ];
    }

    /** La página donde ya está puesto el bloque; las publicadas van primero. */
    private static function block_page(array $block): ?WP_Post {
        global $wpdb;
        $like = array_map(static fn($tag) => '%' . $wpdb->esc_like('[' . $tag) . '%', $block['tags']);
        $where = implode(' OR ', array_fill(0, count($like), 'post_content LIKE %s'));
        $id = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT ID FROM {$wpdb->posts} WHERE post_type IN ('page', 'post')
             AND post_status IN ('publish', 'private', 'future', 'pending', 'draft') AND ($where)
             ORDER BY post_status = 'publish' DESC, ID ASC LIMIT 1", // phpcs:ignore WordPress.DB.PreparedSQL
            $like
        ));
        return $id ? get_post($id) : null;
    }

    public function handle(): void {
        if (!isset($_POST['lc_nonce']) || !current_user_can('manage_options')) return;
        if (!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['lc_nonce'])), 'lumark_connect')) return;
        $tab = $this->posted_tab();
        $connectionId = sanitize_key(wp_unslash($_POST['lc_connection_id'] ?? ''));

        switch (sanitize_key(wp_unslash($_POST['lc_action'] ?? ''))) {
            case 'connect':
                $this->connect($tab);
            case 'sync':
                $result = Lumark_Connect_Sync::run(true);
                $this->redirect($tab, $result['message'], (bool) $result['ok']);
            case 'register_connection_webhook':
                $result = Lumark_Connect_Client::register_webhook($connectionId);
                $this->redirect($tab, $result['message'], (bool) $result['ok']);
            case 'disconnect_connection':
                Lumark_Connect_Client::disconnect_connection($connectionId);
                $this->redirect($tab, __('Catálogo desconectado de este sitio.', 'lumark-connect'));
            case 'create_page':
            case 'publish_page':
                $this->place_block(sanitize_key(wp_unslash($_POST['lc_action'])), sanitize_key(wp_unslash($_POST['lc_block'] ?? '')));
            case 'save_connection':
                $this->save_connection($connectionId);
                $this->redirect($tab, __('Cambios guardados.', 'lumark-connect'));
            case 'save_sync':
                Lumark_Connect_Client::update(['sync_interval' => max(60, min(DAY_IN_SECONDS, (int) wp_unslash($_POST['sync_interval'] ?? 300)))]);
                $this->redirect($tab, __('Cambios guardados.', 'lumark-connect'));
            case 'save_design':
                $this->save_design();
                $this->redirect($tab, __('Apariencia guardada. Ya se ve en tu sitio.', 'lumark-connect'));
        }
    }

    private function posted_tab(): string {
        $tab = sanitize_key(wp_unslash($_POST['lc_tab'] ?? 'inicio'));
        return isset(self::TABS[$tab]) ? $tab : 'inicio';
    }

    private function connect(string $tab): never {
        $result = Lumark_Connect_Client::connect(sanitize_text_field(wp_unslash($_POST['connection_key'] ?? '')));
        if (!$result['ok']) $this->redirect($tab, $result['message'], false);
        $connectionId = (string) ($result['connection_id'] ?? '');
        Lumark_Connect_Client::register_webhook($connectionId);
        $sync = Lumark_Connect_Sync::run(true, $connectionId);
        $this->redirect($tab, $result['message'] . ' ' . $sync['message'], (bool) $sync['ok']);
    }

    /** La página nace como borrador: el sitio no cambia hasta que alguien pulsa Publicar. */
    private function place_block(string $action, string $key): never {
        $block = self::blocks()[$key] ?? null;
        if (!$block || !current_user_can('publish_pages')) {
            $this->redirect('inicio', __('No tienes permiso para crear o publicar páginas.', 'lumark-connect'), false);
        }
        $page = self::block_page($block);
        if ($action === 'publish_page') {
            $done = $page && current_user_can('edit_post', $page->ID) ? wp_update_post(['ID' => $page->ID, 'post_status' => 'publish'], true) : 0;
            $message = __('Página publicada.', 'lumark-connect');
        } else {
            $done = $page ? $page->ID : wp_insert_post([
                'post_type' => 'page',
                'post_status' => 'draft',
                'post_title' => $block['page'],
                'post_content' => "<!-- wp:shortcode -->\n" . $block['code'] . "\n<!-- /wp:shortcode -->",
            ], true);
            $message = __('Página creada como borrador. Revísala y publícala cuando te guste.', 'lumark-connect');
        }
        if (!$done || is_wp_error($done)) $this->redirect('inicio', __('WordPress no pudo guardar la página.', 'lumark-connect'), false);
        $this->redirect('inicio', $message);
    }

    private function save_connection(string $connectionId): void {
        $connection = Lumark_Connect_Permissions::connection($connectionId);
        if (!$connection) return;
        $changes = [
            'selected' => !empty($_POST['selected']),
            'enabled_permissions' => array_values(array_intersect(
                array_map('strval', (array) wp_unslash($_POST['permissions'] ?? [])),
                Lumark_Connect_Permissions::granted($connectionId)
            )),
        ];
        if (isset($_POST['has_fields'])) {
            $changes['visible_fields'] = array_values(array_intersect(
                Lumark_Connect_Permissions::clean_fields((array) wp_unslash($_POST['visible_fields'] ?? [])),
                (array) ($connection['remote_fields'] ?? [])
            ));
        }
        Lumark_Connect_Permissions::update_connection($connectionId, $changes);
    }

    private function save_design(): void {
        $changes = [];
        foreach (['font_family', 'title_font_family', 'image_ratio', 'box_shadow'] as $key) {
            $value = sanitize_text_field(wp_unslash($_POST[$key] ?? ''));
            if (isset(self::choices($key)[$value])) $changes[$key] = $value;
        }
        foreach (array_keys(self::COLORS) as $key) {
            $color = sanitize_hex_color(wp_unslash($_POST[$key] ?? ''));
            if ($color) $changes[$key] = $color;
        }
        foreach (['font_size' => [12, 22], 'border_radius' => [0, 32], 'spacing' => [8, 48]] as $key => [$min, $max]) {
            if (isset($_POST[$key])) $changes[$key] = max($min, min($max, (int) wp_unslash($_POST[$key]))) . 'px';
        }
        $changes['button_text'] = mb_substr(sanitize_text_field(wp_unslash($_POST['button_text'] ?? '')), 0, 40);
        $changes['whatsapp'] = substr((string) preg_replace('/\D+/', '', sanitize_text_field(wp_unslash($_POST['whatsapp'] ?? ''))), 0, 15);
        $changes['custom_css'] = wp_strip_all_tags(wp_unslash($_POST['custom_css'] ?? ''));

        $settings = Lumark_Connect_Permissions::settings();
        $chosen = [];
        foreach (['card_fields', 'detail_fields'] as $group) {
            $current = Lumark_Connect_Permissions::clean_fields((array) ($settings[$group] ?? []));
            $checked = array_map('strval', (array) wp_unslash($_POST[$group] ?? []));
            foreach (self::CONTENT as $key => [, $fields]) {
                // Una casilla apagada desde Conexión no viaja en el formulario: se deja como estaba.
                if (!self::content_available($key)) continue;
                $current = array_diff($current, $fields);
                if (in_array($key, $checked, true)) {
                    $current = array_merge($current, $fields);
                    $chosen = array_merge($chosen, $fields);
                }
            }
            $changes[$group] = array_values($current);
        }
        Lumark_Connect_Client::update($changes);

        // Con un solo catálogo esta pantalla decide; con varios, cada uno conserva sus límites.
        $connections = Lumark_Connect_Permissions::connections();
        if (count($connections) === 1) {
            $id = (string) array_key_first($connections);
            $visible = array_merge((array) ($connections[$id]['visible_fields'] ?? []), $chosen);
            Lumark_Connect_Permissions::update_connection($id, [
                'visible_fields' => array_values(array_intersect(Lumark_Connect_Permissions::clean_fields($visible), (array) ($connections[$id]['remote_fields'] ?? []))),
            ]);
        }
    }

    /** Falso si ningún catálogo tiene encendido el permiso que esa información necesita. */
    private static function content_available(string $key): bool {
        $permission = self::CONTENT[$key][2];
        if ($permission === '') return true;
        foreach (array_keys(Lumark_Connect_Permissions::connections()) as $id) {
            if (Lumark_Connect_Permissions::can($permission, (string) $id)) return true;
        }
        return false;
    }

    private function redirect(string $tab, string $message, bool $ok = true): never {
        wp_safe_redirect(add_query_arg([
            'lc_notice' => $ok ? 'ok' : 'error',
            'lc_message' => rawurlencode($message),
        ], self::tab_url($tab)));
        exit;
    }

    private static function tab_url(string $tab): string {
        return add_query_arg(['page' => self::SLUG, 'tab' => $tab], admin_url('admin.php'));
    }

    public function page(): void {
        $connected = Lumark_Connect_Permissions::is_connected();
        $tab = $this->current_tab();
        echo '<div class="wrap lumark-admin">';
        $this->header($connected, $tab);
        if ($connected) {
            echo '<nav class="lumark-tabs" aria-label="' . esc_attr__('Secciones del plugin', 'lumark-connect') . '">';
            foreach (self::TABS as $key => $label) {
                printf('<a href="%s"%s>%s</a>', esc_url(self::tab_url($key)), $key === $tab ? ' class="active" aria-current="page"' : '', esc_html($label));
            }
            echo '</nav>';
        }
        echo '<hr class="wp-header-end">';
        if (isset($_GET['lc_notice'])) {
            printf('<div class="notice notice-%s is-dismissible"><p>%s</p></div>',
                $_GET['lc_notice'] === 'ok' ? 'success' : 'error',
                esc_html(sanitize_text_field(wp_unslash($_GET['lc_message'] ?? ''))));
        }
        if (!$connected) $this->welcome();
        elseif ($tab === 'acceso') echo '<div class="wppc-admin">' . Wppc_Shortcodes::instance()->panel() . '</div>';
        else $this->{'tab_' . $tab}();
        echo '</div>';
    }

    private function header(bool $connected, string $tab): void {
        echo '<header class="lumark-header"><div><h1>' . esc_html__('Panel CRM', 'lumark-connect') . '</h1>';
        if (!$connected) {
            echo '<p>' . esc_html__('Tu inventario y tus prospectos, conectados con tu sitio.', 'lumark-connect') . '</p></div></header>';
            return;
        }
        $errors = array_filter(Lumark_Connect_Permissions::connections(), static fn($connection) => !empty($connection['last_error']));
        $synced = (int) Lumark_Connect_Sync::meta()['synced_at'];
        printf('<p><span class="lumark-status%s">%s</span> %s</p></div>', $errors ? ' is-warning' : '',
            esc_html($errors ? __('Requiere atención', 'lumark-connect') : __('Conectado', 'lumark-connect')),
            esc_html($synced
                ? sprintf(__('Actualizado hace %s', 'lumark-connect'), human_time_diff($synced))
                : __('Aún sin sincronizar', 'lumark-connect')));
        // El Panel CRM ya trae su propio botón de sincronizar.
        if ($tab !== 'acceso') {
            $this->form_open($tab, 'sync');
            echo '<button class="button lumark-button"><span class="dashicons dashicons-update" aria-hidden="true"></span>' . esc_html__('Sincronizar ahora', 'lumark-connect') . '</button></form>';
        }
        echo '</header>';
    }

    private function form_open(string $tab, string $action = '', array $hidden = [], string $class = ''): void {
        echo '<form method="post"' . ($class ? ' class="' . esc_attr($class) . '"' : '') . '>';
        wp_nonce_field('lumark_connect', 'lc_nonce', false);
        foreach (array_filter(['lc_tab' => $tab, 'lc_action' => $action] + $hidden) as $name => $value) {
            printf('<input type="hidden" name="%s" value="%s">', esc_attr($name), esc_attr((string) $value));
        }
    }

    private static function origin(array $connection): string {
        return (string) (($connection['crm_business_name'] ?? '') ?: (($connection['crm_organization_name'] ?? '') ?: __('Catálogo sin nombre', 'lumark-connect')));
    }

    private function key_form(string $tab, string $button): void {
        $this->form_open($tab, 'connect', [], 'lumark-key');
        echo '<label for="lumark-key">' . esc_html__('Clave de conexión', 'lumark-connect') . '</label>'
            . '<div><input id="lumark-key" type="text" name="connection_key" required autocomplete="off" spellcheck="false" placeholder="lmkp1.…">'
            . '<button class="button button-primary lumark-button">' . esc_html($button) . '</button></div></form>';
    }

    private function welcome(): void {
        echo '<section class="lumark-card lumark-welcome"><h2>' . esc_html__('Conecta tu CRM en un minuto', 'lumark-connect') . '</h2><ol>'
            . '<li>' . esc_html__('En tu CRM abre Ajustes → Conexiones → WordPress Panel CRM.', 'lumark-connect') . '</li>'
            . '<li>' . esc_html__('Registra la dirección de este sitio y genera una clave.', 'lumark-connect') . ' <code>' . esc_html(home_url()) . '</code></li>'
            . '<li>' . esc_html__('Pégala aquí. El inventario se carga solo.', 'lumark-connect') . '</li></ol>';
        $this->key_form('inicio', __('Conectar', 'lumark-connect'));
        echo '</section>';
    }

    private function tab_inicio(): void {
        $connections = Lumark_Connect_Permissions::connections();
        foreach ($connections as $connection) {
            if (!empty($connection['last_error'])) {
                echo '<p class="lumark-error"><strong>' . esc_html(self::origin($connection)) . ':</strong> ' . esc_html((string) $connection['last_error'])
                    . ' <a href="' . esc_url(self::tab_url('conexion')) . '">' . esc_html__('Revisar conexión', 'lumark-connect') . '</a></p>';
            }
        }
        $total = (int) Lumark_Connect_Sync::meta()['total'];
        $phone = (string) (Lumark_Connect_Permissions::settings()['whatsapp'] ?? '');
        $blocks = self::blocks();
        $pages = array_map([self::class, 'block_page'], $blocks);
        $receives = Lumark_Connect_Form::default_connection() !== '';
        $published = static fn(string $key) => $pages[$key] && $pages[$key]->post_status === 'publish';
        $done = count(array_filter([true, $published('catalogo'), $published('formulario') && $receives, $phone !== '']));

        echo '<section class="lumark-card"><div class="lumark-card-head"><h2>' . esc_html__('Tu sitio', 'lumark-connect') . '</h2>'
            . '<span>' . esc_html($done === 4 ? __('Todo listo', 'lumark-connect') : sprintf(__('%d de 4 pasos listos', 'lumark-connect'), $done)) . '</span></div><ul class="lumark-steps">';
        $this->step(true, __('CRM conectado', 'lumark-connect'),
            implode(', ', array_map([self::class, 'origin'], $connections)) . ' · ' . sprintf(_n('%d propiedad publicada', '%d propiedades publicadas', $total, 'lumark-connect'), $total),
            fn() => $this->link(self::tab_url('inventario'), __('Ver propiedades', 'lumark-connect')));
        $this->block_step('catalogo', $blocks['catalogo'], $pages['catalogo'], $published('catalogo'));
        $this->block_step('formulario', $blocks['formulario'], $pages['formulario'], $published('formulario') && $receives,
            $receives ? '' : __('Falta un paso en el CRM: en Ajustes → Conexiones → WordPress Panel CRM activa «Recibir datos desde WordPress» y después pulsa «Sincronizar ahora».', 'lumark-connect'));
        $this->step($phone !== '', __('Botón de WhatsApp', 'lumark-connect'),
            $phone !== '' ? '+' . $phone : __('Agrega el número que recibirá las consultas.', 'lumark-connect'),
            fn() => $this->link(self::tab_url('diseno') . '#whatsapp', $phone !== '' ? __('Cambiar', 'lumark-connect') : __('Agregar número', 'lumark-connect'), $phone === ''));
        $this->block_step('panel', $blocks['panel'], $pages['panel'], $published('panel'));
        echo '</ul></section>';
    }

    /** @param callable $actions Dibuja los botones del paso. */
    private function step(bool $done, string $title, string $help, callable $actions, string $warning = ''): void {
        printf('<li class="%s"><span class="dashicons dashicons-%s" aria-hidden="true"></span><div><h3>%s<span class="screen-reader-text"> · %s</span></h3><p>%s</p>%s</div><div class="lumark-step-actions">',
            $done ? 'is-done' : '', $done ? 'yes-alt' : 'marker', esc_html($title),
            $done ? esc_html__('listo', 'lumark-connect') : esc_html__('pendiente', 'lumark-connect'), esc_html($help),
            $warning !== '' ? '<p class="lumark-warning">' . esc_html($warning) . '</p>' : '');
        $actions();
        echo '</div></li>';
    }

    private function block_step(string $key, array $block, ?WP_Post $page, bool $done, string $warning = ''): void {
        $help = $block['help'];
        if ($page) {
            $help = sprintf($page->post_status === 'publish' ? __('Publicado en la página «%s».', 'lumark-connect') : __('En la página «%s», sin publicar.', 'lumark-connect'), get_the_title($page));
        }
        $this->step($done, $block['title'], $help, function () use ($key, $block, $page) {
            if (!$page) {
                $this->form_open('inicio', 'create_page', ['lc_block' => $key]);
                echo '<button class="button button-primary lumark-button">' . esc_html__('Crear página', 'lumark-connect') . '</button></form>';
                printf('<button type="button" class="button lumark-button" data-lumark-copy="%s" title="%s">%s</button>', esc_attr($block['code']),
                    esc_attr__('Pégalo en un bloque «Shortcode» de una página que ya tengas', 'lumark-connect'), esc_html__('Copiar código', 'lumark-connect'));
                return;
            }
            $public = $page->post_status === 'publish';
            $this->link((string) ($public ? get_permalink($page) : get_preview_post_link($page)), $public ? __('Ver página', 'lumark-connect') : __('Vista previa', 'lumark-connect'), false, true);
            $this->link((string) get_edit_post_link($page->ID, 'raw'), __('Editar', 'lumark-connect'));
            if (!$public) {
                $this->form_open('inicio', 'publish_page', ['lc_block' => $key]);
                echo '<button class="button button-primary lumark-button">' . esc_html__('Publicar', 'lumark-connect') . '</button></form>';
            }
        }, $warning);
    }

    private function link(string $url, string $label, bool $primary = false, bool $external = false): void {
        printf('<a class="button%s lumark-button" href="%s"%s>%s</a>', $primary ? ' button-primary' : '', esc_url($url), $external ? ' target="_blank" rel="noopener"' : '', esc_html($label));
    }

    private function tab_inventario(): void {
        $items = Lumark_Connect_Sync::items(false);
        $connections = Lumark_Connect_Permissions::connections();
        $many = count($connections) > 1;
        echo '<section class="lumark-card"><div class="lumark-card-head"><div><h2>' . esc_html__('Propiedades', 'lumark-connect') . '</h2>'
            . '<p>' . esc_html__('Se editan en el CRM y aquí se actualizan solas.', 'lumark-connect') . '</p></div>';
        if ($items) echo '<input type="search" data-lumark-search placeholder="' . esc_attr__('Buscar propiedad', 'lumark-connect') . '" aria-label="' . esc_attr__('Buscar propiedad', 'lumark-connect') . '">';
        echo '</div>';
        if (!$items) {
            echo '<p class="lumark-empty">' . esc_html__('Todavía no hay propiedades. Publícalas en el CRM y pulsa «Sincronizar ahora».', 'lumark-connect') . '</p></section>';
            return;
        }
        echo '<table class="lumark-items"><thead><tr><th>' . esc_html__('Propiedad', 'lumark-connect') . '</th>' . ($many ? '<th>' . esc_html__('Catálogo', 'lumark-connect') . '</th>' : '')
            . '<th>' . esc_html__('Precio', 'lumark-connect') . '</th><th>' . esc_html__('Estado', 'lumark-connect') . '</th><th><span class="screen-reader-text">' . esc_html__('Acciones', 'lumark-connect') . '</span></th></tr></thead><tbody>';
        foreach ($items as $item) {
            $connectionId = (string) ($item['__lumark_connection_id'] ?? '');
            $connection = $connections[$connectionId] ?? [];
            $shown = !empty($connection['selected']);
            $photo = (string) ($item['fotoPrincipal'] ?? '');
            $price = (float) ($item['precio'] ?? 0);
            printf('<tr data-lumark-item><td><span class="lumark-thumb">%s</span><strong>%s</strong></td>%s<td>%s</td><td>%s</td><td>%s</td></tr>',
                $photo !== '' ? '<img src="' . esc_url($photo) . '" alt="" loading="lazy">' : '<span class="dashicons dashicons-format-image" aria-hidden="true"></span>',
                esc_html((string) ($item['name'] ?? '')),
                $many ? '<td>' . esc_html(self::origin($connection)) . '</td>' : '',
                esc_html($price > 0 ? '$' . number_format($price, 0, '.', ',') . ' ' . (string) ($item['moneda'] ?? 'MXN') : __('A consultar', 'lumark-connect')),
                esc_html(ucfirst((string) ($item['estado'] ?? ''))),
                $shown ? '<a href="' . esc_url(Lumark_Connect_Render::property_url((string) ($item['id'] ?? ''), $connectionId)) . '" target="_blank" rel="noopener">' . esc_html__('Ver ficha', 'lumark-connect') . '</a>' : esc_html__('Catálogo oculto', 'lumark-connect'));
        }
        echo '</tbody></table><p class="lumark-empty" data-lumark-none hidden>' . esc_html__('Ninguna propiedad coincide con la búsqueda.', 'lumark-connect') . '</p></section>';
    }

    /** Valores permitidos de cada lista de Apariencia, con su nombre visible. */
    private static function choices(string $key): array {
        $fonts = [
            'inherit' => __('La de mi tema', 'lumark-connect'),
            'Poppins, sans-serif' => 'Poppins',
            'Arial, Helvetica, sans-serif' => 'Arial',
            'Inter, Arial, sans-serif' => 'Inter',
            'Georgia, serif' => 'Georgia',
            'Verdana, sans-serif' => 'Verdana',
            'system-ui, sans-serif' => __('Sistema', 'lumark-connect'),
        ];
        return [
            'font_family' => $fonts,
            'title_font_family' => $fonts,
            'image_ratio' => ['4 / 3' => __('Horizontal 4:3', 'lumark-connect'), '3 / 2' => __('Horizontal 3:2', 'lumark-connect'), '16 / 9' => __('Panorámica 16:9', 'lumark-connect'), '1 / 1' => __('Cuadrada', 'lumark-connect')],
            'box_shadow' => ['none' => __('Sin sombra', 'lumark-connect'), '0 2px 12px rgba(0,0,0,.08)' => __('Suave', 'lumark-connect'), '0 8px 28px rgba(18,30,48,.12)' => __('Media', 'lumark-connect'), '0 14px 38px rgba(18,30,48,.16)' => __('Pronunciada', 'lumark-connect')],
        ][$key];
    }

    private function tab_diseno(): void {
        $s = Lumark_Connect_Permissions::settings();
        $this->form_open('diseno', 'save_design', [], 'lumark-design');

        $keys = ['primary_color', 'secondary_color', 'price_color', 'title_color', 'text_color', 'button_text_color'];
        $palettes = [
            [__('Arveo · negro y dorado', 'lumark-connect'), array_slice(array_values(LUMARK_CONNECT_DESIGN), 0, 6)],
            [__('Lumark clásico', 'lumark-connect'), ['#0f3d3e', '#b98a4b', '#9a7134', '#0f3d3e', '#5b6670', '#b98a4b']],
            [__('Océano', 'lumark-connect'), ['#174a7e', '#d29b3d', '#a65e28', '#16324f', '#56697a', '#ffffff']],
            [__('Olivo', 'lumark-connect'), ['#405a34', '#c87d3a', '#a95032', '#30442a', '#576354', '#ffffff']],
        ];
        $colors = [];
        foreach ($keys as $key) $colors[$key] = strtolower(sanitize_hex_color((string) ($s[$key] ?? '')) ?: LUMARK_CONNECT_DESIGN[$key]);
        echo '<section class="lumark-card"><h2>' . esc_html__('Colores', 'lumark-connect') . '</h2><div class="lumark-palettes">';
        foreach ($palettes as [$label, $values]) {
            $palette = array_combine($keys, $values);
            printf('<button type="button" class="lumark-palette" data-design-palette="%s" aria-pressed="%s"><span>', esc_attr((string) wp_json_encode($palette)), $palette === $colors ? 'true' : 'false');
            foreach (array_slice($values, 0, 5) as $color) printf('<i style="--swatch:%s"></i>', esc_attr($color));
            echo '</span>' . esc_html($label) . '</button>';
        }
        echo '</div><details' . (in_array($colors, array_map(static fn($palette) => array_combine($keys, $palette[1]), $palettes), true) ? '' : ' open') . '><summary>' . esc_html__('Personalizar cada color', 'lumark-connect') . '</summary><div class="lumark-grid">';
        foreach (self::COLORS as $key => $label) {
            printf('<label class="lumark-color"><input type="color" name="%1$s" data-design-color value="%2$s"><span>%3$s<small>%2$s</small></span></label>', esc_attr($key), esc_attr($colors[$key]), esc_html($label));
        }
        echo '</div></details></section>';

        echo '<section class="lumark-card"><h2>' . esc_html__('Qué se muestra', 'lumark-connect') . '</h2><table class="lumark-matrix"><thead><tr><th></th><th>' . esc_html__('En el catálogo', 'lumark-connect') . '</th><th>' . esc_html__('En la ficha', 'lumark-connect') . '</th></tr></thead><tbody>';
        $connections = Lumark_Connect_Permissions::connections();
        $visible = count($connections) === 1 ? Lumark_Connect_Permissions::visible_fields((string) array_key_first($connections)) : Lumark_Connect_Permissions::FIELDS;
        foreach (self::CONTENT as $key => [$label, $fields]) {
            $available = self::content_available($key);
            echo '<tr><th scope="row">' . esc_html($label) . ($available ? '' : '<small>' . esc_html__('Apagado en Conexión → Permisos', 'lumark-connect') . '</small>') . '</th>';
            foreach (['card_fields' => __('en el catálogo', 'lumark-connect'), 'detail_fields' => __('en la ficha', 'lumark-connect')] as $group => $where) {
                printf('<td><input type="checkbox" name="%s[]" value="%s" aria-label="%s"%s%s></td>', esc_attr($group), esc_attr($key), esc_attr($label . ' ' . $where),
                    checked((bool) array_intersect($fields, (array) ($s[$group] ?? []), $visible), true, false), disabled($available, false, false));
            }
            echo '</tr>';
        }
        echo '</tbody></table></section>';

        $phone = (string) ($s['whatsapp'] ?? '');
        echo '<section class="lumark-card" id="whatsapp"><h2>' . esc_html__('Botón de WhatsApp', 'lumark-connect') . '</h2><div class="lumark-grid">';
        printf('<label>%s<input type="tel" name="whatsapp" data-whatsapp-number value="%s" placeholder="526641234567" maxlength="20" autocomplete="tel"><small>%s <a data-whatsapp-preview target="_blank" rel="noopener" href="%s"%s>%s</a></small></label>',
            esc_html__('Número con código de país', 'lumark-connect'), esc_attr($phone), esc_html__('Déjalo vacío para no mostrar el botón.', 'lumark-connect'),
            esc_url('https://wa.me/' . $phone), $phone === '' ? ' hidden' : '', esc_html__('Probar número', 'lumark-connect'));
        printf('<label>%s<input type="text" name="button_text" value="%s" maxlength="40"></label></div></section>',
            esc_html__('Texto del botón', 'lumark-connect'), esc_attr((string) (($s['button_text'] ?? '') ?: __('Consultar por WhatsApp', 'lumark-connect'))));

        echo '<section class="lumark-card"><h2>' . esc_html__('Letra y forma', 'lumark-connect') . '</h2><div class="lumark-grid">';
        $this->select('title_font_family', __('Letra de los títulos', 'lumark-connect'), (string) ($s['title_font_family'] ?? 'Poppins, sans-serif'));
        $this->select('font_family', __('Letra del texto', 'lumark-connect'), (string) ($s['font_family'] ?? 'inherit'));
        $this->range('font_size', __('Tamaño del texto', 'lumark-connect'), (int) ($s['font_size'] ?? 15), 12, 22);
        $this->range('spacing', __('Espacio entre tarjetas', 'lumark-connect'), (int) ($s['spacing'] ?? 24), 8, 48);
        $this->range('border_radius', __('Esquinas redondeadas', 'lumark-connect'), (int) ($s['border_radius'] ?? 16), 0, 32);
        $this->select('image_ratio', __('Forma de las fotos', 'lumark-connect'), (string) ($s['image_ratio'] ?? '4 / 3'));
        $this->select('box_shadow', __('Sombra', 'lumark-connect'), (string) ($s['box_shadow'] ?? '0 2px 12px rgba(0,0,0,.08)'));
        echo '</div><details><summary>' . esc_html__('CSS propio (avanzado)', 'lumark-connect') . '</summary><textarea name="custom_css" rows="6" spellcheck="false" aria-label="CSS">' . esc_textarea((string) ($s['custom_css'] ?? '')) . '</textarea></details></section>';

        echo '<div class="lumark-save"><button class="button button-primary lumark-button">' . esc_html__('Guardar apariencia', 'lumark-connect') . '</button>';
        $page = self::block_page(self::blocks()['catalogo']);
        if ($page && $page->post_status === 'publish') $this->link((string) get_permalink($page), __('Ver catálogo', 'lumark-connect'), false, true);
        echo '</div></form>';
    }

    private function tab_conexion(): void {
        $s = Lumark_Connect_Permissions::settings();
        $connections = Lumark_Connect_Permissions::connections();
        foreach ($connections as $id => $connection) $this->connection((string) $id, $connection, count($connections) > 1);

        echo '<section class="lumark-card"><h2>' . esc_html__('Cambiar la clave o sumar otro catálogo', 'lumark-connect') . '</h2><p>' . esc_html__('Una clave nueva de este mismo sitio reemplaza a la anterior. Una clave de otro CRM agrega su inventario.', 'lumark-connect') . '</p>';
        $this->key_form('conexion', __('Conectar', 'lumark-connect'));
        echo '</section>';

        $interval = max(60, (int) ($s['sync_interval'] ?? 300));
        $options = [300 => __('Cada 5 minutos', 'lumark-connect'), 900 => __('Cada 15 minutos', 'lumark-connect'), 1800 => __('Cada 30 minutos', 'lumark-connect'), 3600 => __('Cada hora', 'lumark-connect')];
        $options += [$interval => sprintf(__('Cada %d minutos', 'lumark-connect'), max(1, (int) round($interval / 60)))];
        ksort($options);
        echo '<section class="lumark-card"><h2>' . esc_html__('Actualización automática', 'lumark-connect') . '</h2><p>' . esc_html__('Los cambios del CRM llegan al momento. Además, el sitio revisa el inventario completo:', 'lumark-connect') . '</p>';
        $this->form_open('conexion', 'save_sync', [], 'lumark-inline');
        echo '<select name="sync_interval" aria-label="' . esc_attr__('Frecuencia', 'lumark-connect') . '">';
        foreach ($options as $value => $label) printf('<option value="%d"%s>%s</option>', $value, selected($interval, $value, false), esc_html($label));
        echo '</select><button class="button lumark-button">' . esc_html__('Guardar', 'lumark-connect') . '</button></form>'
            . '<details><summary>' . esc_html__('Datos para soporte', 'lumark-connect') . '</summary><dl class="lumark-support">';
        foreach ([
            __('Versión del plugin', 'lumark-connect') => LUMARK_CONNECT_VERSION,
            __('Versión de la API', 'lumark-connect') => implode(', ', array_unique(array_filter(array_column($connections, 'api_version')))) ?: '—',
            __('Dirección de avisos', 'lumark-connect') => Lumark_Connect_Webhooks::receiver_url(),
        ] as $label => $value) {
            printf('<dt>%s</dt><dd>%s</dd>', esc_html($label), esc_html($value));
        }
        echo '</dl></details></section>';
    }

    private function connection(string $id, array $connection, bool $many): void {
        $connected = ($connection['connection_status'] ?? '') === 'connected';
        $live = ($connection['webhook_status'] ?? '') === 'verified';
        $this->form_open('conexion', '', ['lc_connection_id' => $id], 'lumark-card');
        echo '<div class="lumark-card-head"><div><h2>' . esc_html(self::origin($connection)) . '</h2><p>' . esc_html((string) ($connection['crm_base_url'] ?? '')) . '</p></div>'
            . '<span class="lumark-status' . ($connected ? '' : ' is-warning') . '">' . esc_html($connected ? __('Conectado', 'lumark-connect') : __('Desconectado', 'lumark-connect')) . '</span></div>';
        if (!empty($connection['last_error'])) echo '<p class="lumark-error">' . esc_html((string) $connection['last_error']) . '</p>';
        if ($connected && !$live) {
            echo '<p class="lumark-warning">' . esc_html__('Los avisos al momento no están activos; el inventario se actualiza solo en la revisión automática.', 'lumark-connect')
                . ' <button class="button-link" name="lc_action" value="register_connection_webhook">' . esc_html__('Activar avisos', 'lumark-connect') . '</button></p>';
        }
        $this->check('selected', '1', !empty($connection['selected']), __('Mostrar este catálogo en el sitio', 'lumark-connect'));

        echo '<details><summary>' . esc_html__('Permisos', 'lumark-connect') . '</summary><p>' . esc_html__('Es lo que el CRM autorizó a este sitio. Puedes apagar algo; para ampliarlo, hazlo en el CRM.', 'lumark-connect') . '</p><div class="lumark-grid">';
        $enabled = Lumark_Connect_Permissions::enabled($id);
        foreach (Lumark_Connect_Permissions::granted($id) as $permission) {
            $this->check('permissions[]', $permission, in_array($permission, $enabled, true), Lumark_Connect_Permissions::CATALOG[$permission], Lumark_Connect_Permissions::DESCRIPTIONS[$permission] ?? '');
        }
        echo '</div>';
        if ($many) {
            echo '<h3>' . esc_html__('Información visible de este catálogo', 'lumark-connect') . '</h3><input type="hidden" name="has_fields" value="1"><div class="lumark-grid">';
            $visible = Lumark_Connect_Permissions::clean_fields((array) ($connection['visible_fields'] ?? []));
            foreach (Lumark_Connect_Permissions::clean_fields((array) ($connection['remote_fields'] ?? [])) as $field) {
                $this->check('visible_fields[]', $field, in_array($field, $visible, true), Lumark_Connect_Permissions::FIELD_LABELS[$field]);
            }
            echo '</div>';
        }
        echo '</details><div class="lumark-actions"><button class="button button-primary lumark-button" name="lc_action" value="save_connection">' . esc_html__('Guardar', 'lumark-connect') . '</button>'
            . '<button class="button-link lumark-danger" name="lc_action" value="disconnect_connection" data-confirm="' . esc_attr__('¿Desconectar este catálogo? Sus propiedades dejarán de verse en el sitio.', 'lumark-connect') . '">' . esc_html__('Desconectar', 'lumark-connect') . '</button></div></form>';
    }

    private function check(string $name, string $value, bool $checked, string $label, string $help = ''): void {
        printf('<label class="lumark-check"><input type="checkbox" name="%s" value="%s"%s><span>%s%s</span></label>', esc_attr($name), esc_attr($value), checked($checked, true, false),
            esc_html($label), $help !== '' ? '<small>' . esc_html($help) . '</small>' : '');
    }

    private function select(string $key, string $label, string $current): void {
        printf('<label>%s<select name="%s">', esc_html($label), esc_attr($key));
        foreach (self::choices($key) as $value => $name) printf('<option value="%s"%s>%s</option>', esc_attr($value), selected($current, $value, false), esc_html($name));
        echo '</select></label>';
    }

    private function range(string $key, string $label, int $value, int $min, int $max): void {
        printf('<label><span class="lumark-range">%s<output>%dpx</output></span><input type="range" name="%s" data-design-range min="%d" max="%d" value="%d"></label>',
            esc_html($label), $value, esc_attr($key), $min, $max, max($min, min($max, $value)));
    }
}
