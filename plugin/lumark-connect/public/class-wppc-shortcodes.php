<?php
if (!defined('ABSPATH')) exit;

final class Wppc_Shortcodes {
    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_shortcode('wppc_panel', [$this, 'panel']);
        add_shortcode('lumark_panel', [$this, 'panel']);
    }

    public static function assets(): void {
        wp_enqueue_style('wppc-poppins', 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap', [], null);
        wp_enqueue_style('wppc-panel', LUMARK_CONNECT_URL . 'assets/wppc-panel.css', [], LUMARK_CONNECT_VERSION);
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

    /** @return array{0:string,1:string} Aviso y vista con la que abre el panel. */
    private function handle(int $userId): array {
        if (strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? '')) !== 'POST' || !isset($_POST['wppc_action'])) return ['', 'inicio'];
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
