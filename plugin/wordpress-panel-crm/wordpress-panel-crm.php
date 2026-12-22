<?php
/**
 * Plugin Name: WordPress Panel CRM
 * Plugin URI: https://lumarkpropiedades.com/
 * Description: Muestra el resumen individual del CRM ARVEO en WordPress mediante una clave de acceso revocable, sin contraseñas en el sitio.
 * Version: 1.0.0
 * Requires at least: 6.4
 * Requires PHP: 8.1
 * License: MIT
 * Text Domain: wordpress-panel-crm
 */

if (!defined('ABSPATH')) exit;

define('WPPC_VERSION', '1.0.0');
define('WPPC_FILE', __FILE__);
define('WPPC_PATH', plugin_dir_path(__FILE__));
define('WPPC_URL', plugin_dir_url(__FILE__));

require_once WPPC_PATH . 'includes/class-wppc-client.php';
require_once WPPC_PATH . 'admin/class-wppc-admin.php';
require_once WPPC_PATH . 'public/class-wppc-shortcodes.php';

function wppc_boot(): void {
    Wppc_Admin::instance();
    Wppc_Shortcodes::instance();
}
add_action('plugins_loaded', 'wppc_boot');

function wppc_activate(): void {
    add_option('wppc_settings', [
        'crm_base_url' => '',
        'panel_key_cipher' => '',
        'integration_public_id' => '',
    ]);
    add_option('wppc_state', []);
}
register_activation_hook(__FILE__, 'wppc_activate');

function wppc_deactivate(): void {
    // El estado local se conserva; la clave solo se revoca desde el CRM.
}
register_deactivation_hook(__FILE__, 'wppc_deactivate');
