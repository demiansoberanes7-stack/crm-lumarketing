<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Webhooks {
    const ENDPOINT = 'lumark-connect/v1/receive';
    const OPTION_DELIVERIES = 'lumark_connect_seen_deliveries';
    const SYNC_EVENTS = [
        'propiedad.creada', 'propiedad.actualizada', 'propiedad.eliminada',
        'precio.cambiado', 'disponibilidad.cambiada', 'fotos.cambiadas',
        'propiedad.publicada', 'propiedad.despublicada', 'permisos.cambiados',
    ];

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_action('rest_api_init', [$this, 'register_route']);
        add_action('lumark_connect_webhook_sync', function (string $connectionId = ''): void {
            Lumark_Connect_Sync::run(false, $connectionId !== '' ? $connectionId : null);
        });
        add_action('lumark_connect_webhook_refresh', function (string $connectionId): void {
            $settings = Lumark_Connect_Client::connection_settings($connectionId);
            if (empty($settings['crm_base_url']) || empty($settings['api_key'])) return;
            $result = Lumark_Connect_Client::connect((string) $settings['crm_base_url'], (string) $settings['api_key']);
            if (!empty($result['ok'])) Lumark_Connect_Sync::run(false, (string) ($result['connection_id'] ?? $connectionId));
        });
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
        $timestamp = trim((string) $request->get_header('X-Lumark-Timestamp'));
        $signature = (string) $request->get_header('X-Lumark-Signature');
        $event = (string) $request->get_header('X-Lumark-Event');
        $delivery = (string) $request->get_header('X-Lumark-Delivery');

        if ($timestamp === '' || $signature === '' || $delivery === '' || strlen($delivery) > 128) {
            return new WP_REST_Response(['error' => 'missing_headers'], 401);
        }
        $ts = (int) $timestamp;
        $tsMs = $ts < 1e12 ? $ts * 1000 : $ts;
        if (abs(time() * 1000 - $tsMs) > 300000) {
            return new WP_REST_Response(['error' => 'expired'], 401);
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            return new WP_REST_Response(['error' => 'invalid_json'], 422);
        }
        $publicId = sanitize_text_field((string) ($decoded['integrationId'] ?? ($decoded['data']['integrationId'] ?? '')));
        $connectionId = '';
        $connections = Lumark_Connect_Permissions::connections();
        foreach ($connections as $id => $connection) {
            if ($publicId !== '' && (string) ($connection['public_id'] ?? '') !== $publicId) continue;
            $candidateSecret = Lumark_Connect_Client::webhook_secret((string) $id);
            if ($candidateSecret === '') continue;
            $expected = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $raw, $candidateSecret);
            if (hash_equals($expected, $signature)) {
                $connectionId = (string) $id;
                break;
            }
        }
        // Compatibility for legacy deployments before each connection had its
        // own row: accept the former single-instance signature when applicable.
        if ($connectionId === '' && $publicId === '') {
            $secret = Lumark_Connect_Client::webhook_secret();
            $expected = 'sha256=' . hash_hmac('sha256', $timestamp . '.' . $raw, $secret);
            if ($secret !== '' && hash_equals($expected, $signature)) $connectionId = 'legacy';
        }
        if ($connectionId === '') {
            return new WP_REST_Response(['error' => 'invalid_signature'], 401);
        }
        if (!Lumark_Connect_Permissions::can('webhook.receive', $connectionId === 'legacy' ? null : $connectionId)) {
            return new WP_REST_Response(['error' => 'not_allowed'], 403);
        }
        if (!in_array($event, Lumark_Connect_Permissions::EVENTS, true)) {
            return new WP_REST_Response(['error' => 'unknown_event'], 422);
        }

        $deliveryKey = $connectionId . ':' . $delivery;
        $seen = (array) get_option(self::OPTION_DELIVERIES, []);
        if (isset($seen[$deliveryKey])) {
            return new WP_REST_Response(['ok' => true, 'duplicate' => true], 200);
        }
        $seen[$deliveryKey] = [
            'event' => $event,
            'connection_id' => $connectionId,
            'at' => time(),
            'body' => wp_json_encode($decoded),
        ];
        update_option(self::OPTION_DELIVERIES, array_slice($seen, -200, 200, true));

        if ($event === 'integracion.revocada') {
            if ($connectionId === 'legacy') Lumark_Connect_Client::disconnect();
            else Lumark_Connect_Client::disconnect_connection($connectionId);
            return new WP_REST_Response(['ok' => true, 'disconnected' => true], 202);
        }
        if ($event === 'permisos.cambiados') {
            if ($connectionId !== 'legacy') wp_schedule_single_event(time() + 5, 'lumark_connect_webhook_refresh', [$connectionId]);
            return new WP_REST_Response(['ok' => true, 'duplicate' => false, 'delivery' => $delivery], 202);
        }
        if (in_array($event, self::SYNC_EVENTS, true)) {
            wp_schedule_single_event(time() + 5, 'lumark_connect_webhook_sync', [$connectionId === 'legacy' ? '' : $connectionId]);
        }
        return new WP_REST_Response(['ok' => true, 'duplicate' => false, 'delivery' => $delivery], 202);
    }
}
