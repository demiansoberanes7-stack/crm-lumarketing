<?php
/**
 * Plugin Name: Lumark Connect
 * Plugin URI: https://lumarkpropiedades.com/
 * Description: Conecta varios inventarios Lumark CRM autorizados por sus dueños, con sincronización, webhooks firmados y diseño configurable.
 * Version: 2.7.0
 * Requires at least: 6.4
 * Requires PHP: 8.1
 * License: MIT
 * Text Domain: lumark-connect
 */

if (!defined('ABSPATH')) exit;

define('LUMARK_CONNECT_VERSION', '2.7.0');
define('LUMARK_CONNECT_FILE', __FILE__);
define('LUMARK_CONNECT_PATH', plugin_dir_path(__FILE__));
define('LUMARK_CONNECT_URL', plugin_dir_url(__FILE__));

require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-permissions.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-client.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-sync.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-render.php';
require_once LUMARK_CONNECT_PATH . 'includes/class-lumark-webhooks.php';
require_once LUMARK_CONNECT_PATH . 'admin/class-lumark-admin.php';
require_once LUMARK_CONNECT_PATH . 'public/class-lumark-shortcodes.php';

function lumark_connect_boot(): void {
    lumark_connect_upgrade_settings();
    Lumark_Connect_Admin::instance();
    Lumark_Connect_Shortcodes::instance();
    Lumark_Connect_Webhooks::instance();
}
add_action('plugins_loaded', 'lumark_connect_boot');

/** Add new public card fields while retaining each site's styling and field labels. */
function lumark_connect_upgrade_settings(): void {
    $settings = get_option('lumark_connect_settings', null);
    if (!is_array($settings)) return;
    $version = (string) ($settings['lumark_connect_settings_version'] ?? '');
    if (version_compare($version, '2.7.0', '>=')) return;
    if (version_compare($version, '2.5.0', '<')) {
        if (($settings['price_color'] ?? '') === '#0f3d3e') $settings['price_color'] = '#9a7134';

    $cardFields = array_values(array_filter((array) ($settings['card_fields'] ?? []), 'is_string'));
    foreach (['fotoPrincipal', 'galeria', 'caracteristicas', 'estado'] as $field) {
        if (!in_array($field, $cardFields, true)) $cardFields[] = $field;
    }
    $detailFields = array_values(array_filter((array) ($settings['detail_fields'] ?? []), 'is_string'));
    foreach (['caracteristicas', 'galeria', 'estado'] as $field) {
        if (!in_array($field, $detailFields, true)) $detailFields[] = $field;
    }
    $remoteFields = array_values(array_filter((array) ($settings['remote_fields'] ?? []), 'is_string'));
    if (!in_array('tipo', $remoteFields, true)) $remoteFields[] = 'tipo';
    $visibleFields = array_values(array_filter((array) ($settings['visible_fields'] ?? []), 'is_string'));
    foreach (['tipo', 'galeria', 'caracteristicas', 'estado', 'disponibilidad'] as $field) {
        if (!in_array($field, $visibleFields, true)) $visibleFields[] = $field;
    }
    if (in_array((string) ($settings['button_text'] ?? ''), ['', 'Ver propiedad', 'Ver producto'], true)) {
        $settings['button_text'] = __('Consultar por WhatsApp', 'lumark-connect');
    }
        $settings['card_fields'] = $cardFields;
        $settings['detail_fields'] = $detailFields;
        $settings['remote_fields'] = $remoteFields;
        $settings['visible_fields'] = $visibleFields;
    }
    $defaults = [
        'style_mode' => 'custom',
        'card_border_color' => '#e7e9ed',
        'card_border_width' => '1px',
        'card_border_style' => 'solid',
        'card_padding' => '20px',
        'content_width' => '1240px',
        'tablet_columns' => 2,
        'mobile_columns' => 1,
        'lumark_connect_settings_version' => '2.7.0',
    ];
    foreach ($defaults as $key => $value) {
        if (!array_key_exists($key, $settings)) $settings[$key] = $value;
    }
    $settings['lumark_connect_settings_version'] = '2.7.0';
    update_option('lumark_connect_settings', $settings);
}

function lumark_connect_intervals(array $schedules): array {
    $seconds = max(60, (int) (Lumark_Connect_Permissions::settings()['sync_interval'] ?? 300));
    $schedules['lumark_connect'] = [
        'interval' => $seconds,
        'display' => sprintf(__('Lumark Connect (%d s)', 'lumark-connect'), $seconds),
    ];
    return $schedules;
}
add_filter('cron_schedules', 'lumark_connect_intervals');

add_action('lumark_connect_sync', [Lumark_Connect_Sync::class, 'run']);

function lumark_connect_activate(): void {
    add_option('lumark_connect_settings', [
        'crm_base_url' => '',
        'api_key' => '',
        'crm_name' => '',
        'integration_public_id' => '',
        'api_version' => '',
        'endpoints' => [],
        'connection_status' => 'disconnected',
        'status_reason' => '',
        'granted_permissions' => [],
        'enabled_permissions' => [],
        'remote_fields' => [],
        'visible_fields' => ['id', 'name', 'descripcion', 'tipo', 'estado', 'precio', 'moneda', 'fotoPrincipal', 'galeria', 'disponibilidad', 'destacada', 'caracteristicas'],
        'field_labels' => [],
        'field_formats' => [],
        'field_order' => [],
        'card_fields' => ['fotoPrincipal', 'galeria', 'name', 'descripcion', 'precio', 'caracteristicas', 'estado'],
        'detail_fields' => ['name', 'descripcion', 'precio', 'caracteristicas', 'galeria', 'estado'],
        'alternate_text' => [],
        'timeout' => 15,
        'sync_interval' => 300,
        'last_success' => 0,
        'last_sync' => 0,
        'last_error' => '',
        'webhook_status' => 'pending',
        'webhook_secret' => '',
        'whatsapp' => '',
        'button_text' => 'Consultar por WhatsApp',
        'primary_color' => '#0f3d3e',
        'secondary_color' => '#b98a4b',
        'price_color' => '#9a7134',
        'title_color' => '#0f3d3e',
        'text_color' => '#5b6670',
        'button_text_color' => '#b98a4b',
        'font_family' => 'inherit',
        'title_font_family' => 'Poppins, sans-serif',
        'font_size' => '15px',
        'style_mode' => 'custom',
        'columns' => 3,
        'tablet_columns' => 2,
        'mobile_columns' => 1,
        'image_ratio' => '4 / 3',
        'border_radius' => '8px',
        'card_border_color' => '#e7e9ed',
        'card_border_width' => '1px',
        'card_border_style' => 'solid',
        'card_padding' => '20px',
        'content_width' => '1240px',
        'box_shadow' => '0 2px 12px rgba(0,0,0,.08)',
        'spacing' => '16px',
        'custom_css' => '',
        'lumark_connect_settings_version' => '2.7.0',
    ]);
    add_option(Lumark_Connect_Permissions::CONNECTIONS_OPTION, []);
    add_option('lumark_connect_inventory', ['items' => [], 'total' => 0, 'synced_at' => 0]);
    add_option('lumark_connect_presets', []);
    add_option('lumark_connect_webhook_events', []);
    add_option('lumark_connect_seen_deliveries', []);
    add_rewrite_rule('^propiedad-lumark/([^/]+)/?$', 'index.php?lumark_property=$matches[1]', 'top');
    flush_rewrite_rules();
    if (!wp_next_scheduled('lumark_connect_sync')) {
        wp_schedule_event(time() + 60, 'lumark_connect', 'lumark_connect_sync');
    }
}
register_activation_hook(__FILE__, 'lumark_connect_activate');

function lumark_connect_deactivate(): void {
    wp_clear_scheduled_hook('lumark_connect_sync');
    wp_clear_scheduled_hook('lumark_connect_webhook_sync');
    wp_clear_scheduled_hook('lumark_connect_webhook_refresh');
    flush_rewrite_rules();
}
register_deactivation_hook(__FILE__, 'lumark_connect_deactivate');

add_filter('query_vars', function (array $vars): array {
    $vars[] = 'lumark_property';
    return $vars;
});
