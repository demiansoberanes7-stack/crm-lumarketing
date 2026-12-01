<?php
/**
 * Plugin Name: Lumark Connect
 * Plugin URI: https://lumarkpropiedades.com/
 * Description: Publica el inventario inmobiliario de Lumark CRM en WordPress mediante API REST, con permisos granulares, mapeo de campos y webhooks firmados.
 * Version: 1.0.0
 * Requires at least: 6.4
 * Requires PHP: 8.1
 * License: MIT
 * Text Domain: lumark-connect
 */

if (!defined('ABSPATH')) exit;

define('LUMARK_CONNECT_VERSION', '1.0.0');
define('LUMARK_CONNECT_FILE', __FILE__);
define('LUMARK_CONNECT_PATH', plugin_dir_path(__FILE__));
define('LUMARK_CONNECT_URL', plugin_dir_url(__FILE__));

require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-client.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-permissions.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-render.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-webhooks.php';
require_once LUMARK_CONNECT_PATH . 'admin/class-lumark-admin.php';
require_once LUMARK_CONNECT_PATH . 'public/class-lumark-shortcodes.php';

function lumark_connect_boot(): void {
    Lumark_Connect_Admin::instance();
    Lumark_Connect_Shortcodes::instance();
    Lumark_Connect_Webhooks::instance();
}
add_action('plugins_loaded', 'lumark_connect_boot');

function lumark_connect_activate(): void {
    $defaults = [
        'connection_name' => '',
        'crm_base_url' => '',
        'integration_id' => '',
        'api_key' => '',
        'api_secret' => '',
        'auth_method' => 'api_key',
        'allowed_headers' => ['X-API-Key', 'X-API-Secret'],
        'timeout' => 15,
        'sync_interval' => 300,
        'webhook_secret' => '',
        'connection_status' => 'disconnected',
        'enabled_permissions' => [],
        'visible_fields' => ['id', 'name', 'descripcion', 'precio', 'fotoPrincipal', 'caracteristicas'],
        'field_labels' => [],
        'card_fields' => ['name', 'precio', 'descripcion'],
        'detail_fields' => ['name', 'descripcion', 'precio', 'caracteristicas', 'galeria'],
        'primary_color' => '#0f3d3e',
        'secondary_color' => '#b98a4b',
        'price_color' => '#0f3d3e',
        'font_family' => 'system-ui, sans-serif',
        'font_size' => '15px',
        'button_text' => 'Ver propiedad',
        'columns' => 3,
        'image_ratio' => '4 / 3',
        'border_radius' => '8px',
        'box_shadow' => '0 2px 12px rgba(0,0,0,.08)',
        'spacing' => '16px',
        'custom_css' => '',
        'cache' => [],
    ];
    add_option('lumark_connect_settings', $defaults);
    add_option('lumark_connect_presets', []);
    add_option('lumark_connect_webhook_events', []);
    add_option('lumark_connect_cache', []);
}
register_activation_hook(__FILE__, 'lumark_connect_activate');

function lumark_connect_deactivate(): void {
    wp_clear_scheduled_hook('lumark_connect_sync');
}
register_deactivation_hook(__FILE__, 'lumark_connect_deactivate');
