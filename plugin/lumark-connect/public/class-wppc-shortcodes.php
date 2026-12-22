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

    private static function assets(): void {
        wp_enqueue_style('wppc-panel', LUMARK_CONNECT_URL . 'assets/wppc-panel.css', [], LUMARK_CONNECT_VERSION);
    }

    private static function money($cents): string {
        if (!is_numeric($cents)) return '—';
        return '$' . number_format(((int) $cents) / 100, 2, '.', ',');
    }

    private static function text(array $item, array $keys): string {
        foreach ($keys as $key) {
            if (isset($item[$key]) && is_scalar($item[$key]) && (string) $item[$key] !== '') return (string) $item[$key];
        }
        return '';
    }

    public function panel(): string {
        self::assets();
        if (!is_user_logged_in()) {
            return '<section class="wppc-panel"><h2>' . esc_html__('Panel CRM', 'wordpress-panel-crm') . '</h2><p>'
                . esc_html__('Inicia sesión en WordPress para vincular tu clave personal del CRM.', 'wordpress-panel-crm') . '</p></section>';
        }
        if (!defined('DONOTCACHEPAGE')) define('DONOTCACHEPAGE', true);
        nocache_headers();

        $userId = get_current_user_id();
        $notice = '';
        if (isset($_SERVER['REQUEST_METHOD']) && strtoupper((string) $_SERVER['REQUEST_METHOD']) === 'POST'
            && isset($_POST['wppc_action'])) {
            $nonce = sanitize_text_field(wp_unslash($_POST['wppc_nonce'] ?? ''));
            if (!wp_verify_nonce($nonce, 'wppc_panel_' . $userId)) {
                $notice = '<p class="wppc-notice wppc-notice--error">' . esc_html__('La solicitud venció. Recarga la página e inténtalo de nuevo.', 'wordpress-panel-crm') . '</p>';
            } else {
                $action = sanitize_key(wp_unslash($_POST['wppc_action']));
                if ($action === 'connect') {
                    $key = sanitize_text_field(wp_unslash($_POST['wppc_panel_key'] ?? ''));
                    $connected = Wppc_Client::connect_user($key, $userId);
                    if (is_wp_error($connected)) {
                        $notice = '<p class="wppc-notice wppc-notice--error">' . esc_html($connected->get_error_message()) . '</p>';
                    } else {
                        $notice = '<p class="wppc-notice wppc-notice--success">' . esc_html__('Tu clave quedó vinculada a tu usuario de WordPress.', 'wordpress-panel-crm') . '</p>';
                    }
                } elseif ($action === 'disconnect') {
                    Wppc_Client::disconnect_user($userId);
                    $notice = '<p class="wppc-notice wppc-notice--success">' . esc_html__('Se desconectó y revocó tu clave.', 'wordpress-panel-crm') . '</p>';
                }
            }
        }

        $result = Wppc_Client::current_panel($userId);
        $out = '<section class="wppc-panel">' . $notice;
        if (!$result['ok']) {
            $out .= '<header class="wppc-panel__heading"><span class="wppc-panel__eyebrow">WORDPRESS PANEL CRM</span><h2>'
                . esc_html__('Vincula tu cuenta del CRM', 'wordpress-panel-crm') . '</h2><p>'
                . esc_html__('En el CRM, abre Ajustes → Conexiones → WordPress Panel CRM y genera una clave para tu usuario. El alcance de los datos lo determina tu rol en el CRM.', 'wordpress-panel-crm') . '</p></header>';
            $out .= '<form method="post" class="wppc-key-form">'
                . wp_nonce_field('wppc_panel_' . $userId, 'wppc_nonce', true, false)
                . '<input type="hidden" name="wppc_action" value="connect">'
                . '<label>' . esc_html__('Clave de acceso', 'wordpress-panel-crm')
                . '<input name="wppc_panel_key" type="text" required autocomplete="off" placeholder="lmkp1.…"></label>'
                . '<button type="submit">' . esc_html__('Vincular mi clave', 'wordpress-panel-crm') . '</button></form>';
            if ($notice === '') $out .= '<p class="wppc-panel__hint">' . esc_html__('Las claves se cifran y se guardan solo en tu usuario de WordPress. Nadie más usa tu sesión.', 'wordpress-panel-crm') . '</p>';
            return $out . '</section>';
        }

        $body = (array) $result['body'];
        $user = (array) ($body['user'] ?? []);
        $scope = (string) ($user['scope'] ?? 'advisor');
        $metrics = (array) ($body['metrics'] ?? []);
        $out .= '<header class="wppc-panel__heading"><span class="wppc-panel__eyebrow">WORDPRESS PANEL CRM</span>'
            . '<div class="wppc-panel__hello"><div><h2>'
            . esc_html(sprintf(__('Hola, %s', 'wordpress-panel-crm'), (string) ($user['name'] ?? '')))
            . '</h2><p>' . esc_html($scope === 'admin' ? __('Administrador · Todos los datos', 'wordpress-panel-crm') : __('Asesor · Mis datos', 'wordpress-panel-crm')) . '</p></div>'
            . '<form method="post">' . wp_nonce_field('wppc_panel_' . $userId, 'wppc_nonce', true, false)
            . '<input type="hidden" name="wppc_action" value="disconnect"><button class="wppc-panel__disconnect" type="submit">'
            . esc_html__('Desconectar', 'wordpress-panel-crm') . '</button></form></div></header>';

        $cards = [
            [__('Respuestas IA · 24 h', 'wordpress-panel-crm'), (string) (int) ($metrics['agentResponses24h'] ?? 0)],
            [__('Prospectos nuevos', 'wordpress-panel-crm'), (string) (int) ($metrics['newLeads'] ?? 0)],
            [__('Cotizaciones', 'wordpress-panel-crm'), (string) (int) ($metrics['quotes'] ?? 0)],
        ];
        if ($scope === 'admin') {
            $cards[] = [__('Ingresos', 'wordpress-panel-crm'), self::money($metrics['incomeCents'] ?? null)];
            $cards[] = [__('Egresos', 'wordpress-panel-crm'), self::money($metrics['expenseCents'] ?? null)];
            $cards[] = [__('Neto', 'wordpress-panel-crm'), self::money($metrics['netCents'] ?? null)];
        }
        $out .= '<div class="wppc-metrics">';
        foreach ($cards as [$label, $value]) {
            $out .= '<article><span>' . esc_html($label) . '</span><strong>' . esc_html($value) . '</strong></article>';
        }
        $out .= '</div>';

        foreach ([
            'appointments' => __('Próximas citas', 'wordpress-panel-crm'),
            'activities' => __('Actividad reciente', 'wordpress-panel-crm'),
            'tasks' => __('Tareas programadas', 'wordpress-panel-crm'),
        ] as $key => $title) {
            $rows = array_slice((array) ($body[$key] ?? []), 0, 10);
            $out .= '<section class="wppc-panel__section"><h3>' . esc_html($title) . '</h3>';
            if (!$rows) {
                $out .= '<p class="wppc-panel__empty">' . esc_html__('No hay elementos para mostrar.', 'wordpress-panel-crm') . '</p></section>';
                continue;
            }
            $out .= '<ul class="wppc-list">';
            foreach ($rows as $row) {
                $row = (array) $row;
                $label = self::text($row, ['title', 'toStageName', 'status']);
                if ($label === '' && isset($row['type']) && $row['type'] === 'stage') $label = sprintf(__('Cambio de etapa: %s', 'wordpress-panel-crm'), (string) ($row['title'] ?? ''));
                $when = self::text($row, ['scheduledAt', 'occurredAt', 'dueDate']);
                $out .= '<li><strong>' . esc_html($label !== '' ? $label : __('Registro del CRM', 'wordpress-panel-crm')) . '</strong>'
                    . ($when !== '' ? '<time>' . esc_html(str_replace('T', ' ', substr($when, 0, 16))) . '</time>' : '') . '</li>';
            }
            $out .= '</ul></section>';
        }
        return $out . '</section>';
    }
}
