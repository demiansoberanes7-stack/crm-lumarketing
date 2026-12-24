<?php
if (!defined('ABSPATH')) exit;

final class Wppc_Shortcodes {
    /** Alta => vista donde aparece el registro nuevo. */
    private const CREATED = ['lead' => 'prospectos', 'task' => 'tareas', 'offer' => 'comercial', 'form' => 'formularios'];

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('wppc_panel', [$this, 'panel']);
        add_shortcode('lumark_panel', [$this, 'panel']);
        add_action('wp_ajax_wppc_create', [$this, 'create']);
        add_action('wp_ajax_wppc_form', [$this, 'save_form']);
    }

    public static function assets(): void {
        wp_enqueue_style('wppc-poppins', 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap', [], null);
        wp_enqueue_style('wppc-panel', LUMARK_CONNECT_URL . 'assets/wppc-panel.css', [], LUMARK_CONNECT_VERSION);
        // La vista previa del formulario usa los mismos estilos que ve el visitante.
        wp_enqueue_style('lumark-connect', LUMARK_CONNECT_URL . 'assets/lumark-connect.css', [], LUMARK_CONNECT_VERSION);
        wp_enqueue_script('wppc-panel', LUMARK_CONNECT_URL . 'assets/wppc-panel.js', [], LUMARK_CONNECT_VERSION, true);
    }

    /** El mismo panel se muestra en los shortcodes y en la pestaña Panel CRM de wp-admin. */
    public function panel(): string {
        self::assets();
        if (!is_user_logged_in()) {
            return '<p>' . esc_html__('Inicia sesión en WordPress para ver tu panel del CRM.', 'wordpress-panel-crm')
                . ' <a href="' . esc_url(wp_login_url((string) get_permalink())) . '">' . esc_html__('Iniciar sesión', 'wordpress-panel-crm') . '</a></p>';
        }
        if (!defined('DONOTCACHEPAGE')) define('DONOTCACHEPAGE', true);
        nocache_headers();

        $userId = get_current_user_id();
        [$notice, $view] = $this->handle($userId);
        $result = Wppc_Client::current_panel($userId);
        if (!$result['ok']) return Wppc_Panel_View::login($userId, $notice, $notice === '' ? $result['message'] : '');
        return (new Wppc_Panel_View($result['body'], $userId, $notice))->render($view);
    }

    private static function verify(): int {
        $userId = get_current_user_id();
        if (!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['wppc_nonce'] ?? '')), 'wppc_panel_' . $userId)) {
            wp_send_json_error(['message' => __('La página estuvo abierta mucho tiempo. Recárgala e inténtalo de nuevo.', 'wordpress-panel-crm')]);
        }
        return $userId;
    }

    /** Botones del panel: crea el prospecto, la tarea o la oferta en el CRM. */
    public function create(): void {
        $userId = self::verify();
        $kind = sanitize_key(wp_unslash($_POST['kind'] ?? ''));
        $fields = [
            'lead' => ['name', 'phone', 'email', 'propertyId', 'assignedUserId', 'notes'],
            'task' => ['title', 'description', 'assigneeId', 'priority', 'dueDate'],
            'offer' => ['contactId', 'propertyId', 'message'],
        ][$kind] ?? null;
        if (!$fields) wp_send_json_error(['message' => __('Acción no válida.', 'wordpress-panel-crm')]);
        $payload = ['action' => $kind];
        foreach ($fields as $field) {
            $value = wp_unslash($_POST[$field] ?? '');
            $payload[$field] = is_scalar($value) ? sanitize_textarea_field((string) $value) : '';
        }
        $result = Wppc_Client::create($userId, $payload);
        if (!$result['ok']) wp_send_json_error(['message' => $result['message']]);
        wp_send_json_success(['view' => self::CREATED[$kind], 'done' => $kind]);
    }

    /** Configura el formulario público: exige administrar el sitio y el CRM. */
    public function save_form(): void {
        $userId = self::verify();
        if (!current_user_can('manage_options')) wp_send_json_error(['message' => __('Solo un administrador del sitio puede cambiar el formulario.', 'wordpress-panel-crm')]);
        $connectionId = Wppc_Client::connection_id($userId);
        if ($connectionId === '') wp_send_json_error(['message' => __('Solo un administrador del CRM puede cambiar el formulario.', 'wordpress-panel-crm')]);
        Lumark_Connect_Form::save(wp_unslash($_POST), $connectionId);
        wp_send_json_success(['view' => self::CREATED['form'], 'done' => 'form']);
    }

    /** Aviso tras un alta: el texto sale de esta lista, nunca de la dirección. */
    private static function done(): array {
        $done = sanitize_key(wp_unslash($_GET['wppc_done'] ?? ''));
        $message = [
            'lead' => __('El prospecto quedó registrado en el CRM.', 'wordpress-panel-crm'),
            'task' => __('La tarea quedó registrada en el CRM.', 'wordpress-panel-crm'),
            'offer' => __('La oferta quedó registrada en el CRM.', 'wordpress-panel-crm'),
            'form' => __('El formulario quedó guardado.', 'wordpress-panel-crm'),
        ][$done] ?? '';
        return $message === '' ? ['', 'inicio'] : [self::notice($message), self::CREATED[$done]];
    }

    /** @return array{0:string,1:string} Aviso y vista con la que abre el panel. */
    private function handle(int $userId): array {
        if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) !== 'POST' || !isset($_POST['wppc_action'])) return self::done();
        $nonce = sanitize_text_field(wp_unslash($_POST['wppc_nonce'] ?? ''));
        if (!wp_verify_nonce($nonce, 'wppc_panel_' . $userId)) {
            return [self::notice(__('La solicitud venció. Recarga la página e inténtalo de nuevo.', 'wordpress-panel-crm'), false), 'inicio'];
        }
        $action = sanitize_key(wp_unslash($_POST['wppc_action']));
        if ($action === 'connect') {
            $connected = Wppc_Client::connect_user(sanitize_text_field(wp_unslash($_POST['wppc_panel_key'] ?? '')), $userId);
            return [is_wp_error($connected)
                ? self::notice($connected->get_error_message(), false)
                : self::notice(__('Tu clave quedó vinculada a tu usuario de WordPress.', 'wordpress-panel-crm')), 'inicio'];
        }
        if ($action === 'disconnect') {
            $revoked = Wppc_Client::disconnect_user($userId);
            return [self::notice($revoked
                ? __('Se desvinculó y revocó tu clave.', 'wordpress-panel-crm')
                : __('Se desvinculó tu clave de este panel. Sigue activa porque también publica el inventario del sitio.', 'wordpress-panel-crm')), 'inicio'];
        }
        if ($action === 'sync' && current_user_can('manage_options')) {
            $sync = Lumark_Connect_Sync::run(true);
            return [self::notice((string) $sync['message'], (bool) $sync['ok']), 'conexiones'];
        }
        // El panel consulta al CRM en cada carga: si llega a dibujarse, la conexión funciona.
        if ($action === 'check') return [self::notice(__('El CRM respondió correctamente.', 'wordpress-panel-crm')), 'conexiones'];
        return ['', 'inicio'];
    }

    private static function notice(string $message, bool $ok = true): string {
        return '<p class="wppc-notice' . ($ok ? '' : ' wppc-notice--error') . '" role="status">' . esc_html($message) . '</p>';
    }
}
