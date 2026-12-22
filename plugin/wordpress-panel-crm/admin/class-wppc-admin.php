<?php
if (!defined('ABSPATH')) exit;

final class Wppc_Admin {
    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_action('admin_menu', [$this, 'menu']);
        add_action('admin_enqueue_scripts', [$this, 'assets']);
    }

    public function assets(string $hook): void {
        if (!str_contains($hook, 'wordpress-panel-crm')) return;
        wp_enqueue_style('wppc-admin', WPPC_URL . 'assets/wppc-admin.css', [], WPPC_VERSION);
    }

    public function menu(): void {
        add_options_page(
            __('WordPress Panel CRM', 'wordpress-panel-crm'),
            __('WordPress Panel CRM', 'wordpress-panel-crm'),
            'manage_options',
            'wordpress-panel-crm',
            [$this, 'page']
        );
    }

    public function page(): void {
        if (!current_user_can('manage_options')) return;
        echo '<div class="wrap wppc-admin"><h1>WordPress Panel CRM</h1>';
        echo '<p>' . esc_html__('Cada usuario vincula su propia clave de acceso del CRM dentro del panel. La clave queda cifrada en su usuario de WordPress; no se comparte con otros usuarios ni se guarda ninguna contraseña.', 'wordpress-panel-crm') . '</p>';
        echo '<div class="wppc-admin-card"><h2>' . esc_html__('Cómo instalar el panel', 'wordpress-panel-crm') . '</h2><ol>';
        echo '<li>' . esc_html__('En el CRM, abre Ajustes → Conexiones → WordPress Panel CRM.', 'wordpress-panel-crm') . '</li>';
        echo '<li>' . esc_html__('Genera tu clave de acceso personal y cópiala una sola vez.', 'wordpress-panel-crm') . '</li>';
        echo '<li>' . esc_html__('Crea una página de WordPress, inicia sesión con tu usuario y añade [wppc_panel].', 'wordpress-panel-crm') . '</li>';
        echo '<li>' . esc_html__('En esa página pega tu clave. Cada asesor debe vincular su propia clave; el administrador del CRM genera una con alcance de toda la organización.', 'wordpress-panel-crm') . '</li>';
        echo '</ol><p><code>[wppc_panel]</code></p></div>';
        echo '<p class="description">' . esc_html__('Las claves duran 30 días y pueden revocarse desde WordPress o desde el CRM. El contenido del shortcode requiere una sesión activa de WordPress.', 'wordpress-panel-crm') . '</p>';
        echo '</div>';
    }
}
