<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Webhooks {
    const ENDPOINT = 'lumark-connect/v1/receive';
    const OPTION_EVENTS = 'lumark_connect_webhook_events';

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_action('rest_api_init', [$this, 'register_route']);
    }

    public static function receiver_url(): string {
        return rest_url(self::ENDPOINT);
    }

    public function register_route(): void {
        register_rest_route('lumark-connect/v1', 'receive', [
            'methods' => 'POST',
            'callback' => [$this, 'receive'],
            'permission_callback' => '__return_true',
        ]);
    }

    public function receive(WP_REST_Request $request): WP_REST_Response {
        $raw = $request->get_body();
        $secret = (string) (Lumark_Connect_Permissions::settings()['webhook_secret'] ?? '');
        $timestamp = (string) $request->get_header('X-Lumark-Timestamp');
        $signature = (string) $request->get_header('X-Lumark-Signature');
        $event = (string) $request->get_header('X-Lumark-Event');
        $delivery = (string) $request->get_header('X-Lumark-Delivery');

        if ($secret === '' || $timestamp === '' || $signature === '' || $delivery === '') {
            return new WP_REST_Response(['error' => 'missing_headers'], 401);
        }
        $expected = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $raw, $secret);
        if (!hash_equals($expected, $signature) || abs(time() - (int) $timestamp) > 300) {
            return new WP_REST_Response(['error' => 'invalid_signature'], 401);
        }
        if (!in_array($event, Lumark_Connect_Permissions::EVENTS, true)) {
            return new WP_REST_Response(['error' => 'unknown_event'], 422);
        }
        if (!Lumark_Connect_Permissions::can('webhook.receive')) {
            return new WP_REST_Response(['error' => 'not_allowed'], 403);
        }

        $events = get_option(self::OPTION_EVENTS, []);
        if (isset($events[$delivery])) {
            return new WP_REST_Response(['ok' => true, 'duplicate' => true], 200);
        }
        $events[$delivery] = [
            'event' => $event,
            'received_at' => current_time('mysql'),
            'body' => wp_json_encode(json_decode($raw, true) ?: []),
        ];
        update_option(self::OPTION_EVENTS, array_slice($events, -200, 200, true));

        $force = in_array($event, [
            'propiedad.creada', 'propiedad.actualizada', 'propiedad.eliminada',
            'precio.cambiado', 'disponibilidad.cambiada', 'fotos.cambiadas',
            'propiedad.publicada', 'propiedad.despublicada',
        ], true);
        if ($force) do_action('lumark_connect_inventory_changed', $event);

        return new WP_REST_Response(['ok' => true, 'duplicate' => false, 'delivery' => $delivery], 202);
    }
}
