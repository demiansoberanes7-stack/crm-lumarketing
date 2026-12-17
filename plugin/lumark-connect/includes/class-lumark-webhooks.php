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
            // Authoritative reconciliation also evicts cache rows which were
            // deleted in the CRM or became private/unpublished.
            Lumark_Connect_Sync::run(true, $connectionId !== '' ? $connectionId : null);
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
        register_rest_route('lumark-connect/v1', 'leads', [
            'methods' => 'POST',
            'callback' => [$this, 'receive_lead'],
            'permission_callback' => '__return_true',
        ]);
    }

    /** Formulario público controlado por el plugin; la credencial vive solo en PHP. */
    public function receive_lead(WP_REST_Request $request): WP_REST_Response {
        $data = $request->get_json_params();
        if (!is_array($data)) return new WP_REST_Response(['error' => 'invalid_request'], 400);
        $connectionId = sanitize_key((string) ($data['connection_id'] ?? ''));
        $propertyId = sanitize_text_field((string) ($data['property_id'] ?? ''));
        $name = sanitize_text_field((string) ($data['name'] ?? ''));
        $phone = substr((string) preg_replace('/[^0-9+() .-]/', '', (string) ($data['phone'] ?? '')), 0, 20);
        $email = sanitize_email((string) ($data['email'] ?? ''));
        $message = sanitize_textarea_field((string) ($data['message'] ?? ''));
        $honeypot = (string) ($data['website'] ?? '');
        $startedAt = (int) ($data['form_started_at'] ?? 0);
        $accepted = filter_var($data['privacy_consent'] ?? false, FILTER_VALIDATE_BOOLEAN);

        // A filled honeypot gets a successful-looking response without storing or forwarding data.
        if ($honeypot !== '') return new WP_REST_Response(['ok' => true, 'message' => __('Recibimos tu solicitud.', 'lumark-connect')], 202);
        if ($name === '' || $message === '' || $propertyId === '' || $connectionId === ''
            || (!$phone && !$email) || ($email && !is_email($email)) || !$accepted
            || $startedAt < 1 || time() - $startedAt < 2 || time() - $startedAt > 1800) {
            return new WP_REST_Response(['error' => 'invalid_submission', 'message' => __('Revisa los campos obligatorios y el consentimiento de privacidad.', 'lumark-connect')], 422);
        }
        $connection = Lumark_Connect_Permissions::connection($connectionId);
        if (!$connection || empty($connection['selected']) || ($connection['connection_status'] ?? '') !== 'connected'
            || !Lumark_Connect_Permissions::can('lead.create', $connectionId)
            || !Lumark_Connect_Sync::find($propertyId, $connectionId)) {
            return new WP_REST_Response(['error' => 'property_unavailable', 'message' => __('Esta propiedad ya no está disponible.', 'lumark-connect')], 404);
        }

        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
        $rateKey = 'lumark_lead_rate_' . substr(hash_hmac('sha256', $ip, wp_salt('auth')), 0, 40);
        $rate = get_transient($rateKey);
        if (is_array($rate) && (int) ($rate['count'] ?? 0) >= 5) {
            return new WP_REST_Response(['error' => 'rate_limited', 'message' => __('Espera un momento antes de volver a enviar.', 'lumark-connect')], 429);
        }
        set_transient($rateKey, ['count' => (int) ($rate['count'] ?? 0) + 1], 10 * MINUTE_IN_SECONDS);

        $attribution = [];
        foreach (['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'referrer', 'landingPage'] as $key) {
            if (isset($data['attribution'][$key]) && is_scalar($data['attribution'][$key])) {
                $attribution[$key] = substr(sanitize_text_field((string) $data['attribution'][$key]), 0, 200);
            }
        }
        $requestKey = sanitize_text_field((string) ($data['idempotency_key'] ?? ''));
        if (!preg_match('/^[a-fA-F0-9-]{16,128}$/', $requestKey)) $requestKey = wp_generate_uuid4();

        $result = Lumark_Connect_Client::submit_lead($connectionId, [
            'name' => $name,
            'phone' => $phone ?: null,
            'email' => $email ?: null,
            'message' => substr($message, 0, 2000),
            'propertyId' => $propertyId,
            'attribution' => $attribution,
            'privacyConsent' => true,
            'idempotencyKey' => $requestKey,
            'website' => '',
            'formStartedAt' => $startedAt * 1000,
        ]);
        if (!$result['ok']) {
            return new WP_REST_Response(['error' => 'crm_unavailable', 'message' => __('No pudimos enviar tu solicitud. Inténtalo de nuevo en unos minutos.', 'lumark-connect')], 502);
        }
        return new WP_REST_Response(['ok' => true, 'message' => __('Gracias. Recibimos tu solicitud y el equipo se pondrá en contacto contigo.', 'lumark-connect')], 201);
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
