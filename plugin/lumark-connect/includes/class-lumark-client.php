<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Client {
    private array $settings;

    public function __construct() {
        $this->settings = Lumark_Connect_Permissions::settings();
    }

    private function base_url(): string {
        return rtrim((string) ($this->settings['crm_base_url'] ?? ''), '/');
    }

    private function headers(): array {
        $headers = [
            'Accept' => 'application/json',
            'Content-Type' => 'application/json',
            'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
        ];
        foreach ((array) ($this->settings['allowed_headers'] ?? []) as $header) {
            if (!in_array($header, ['X-API-Key', 'X-API-Secret'], true)) continue;
            if ($header === 'X-API-Key' && !empty($this->settings['api_key'])) $headers[$header] = $this->settings['api_key'];
            if ($header === 'X-API-Secret' && !empty($this->settings['api_secret'])) $headers[$header] = $this->settings['api_secret'];
        }
        return $headers;
    }

    public function configured(): bool {
        return $this->base_url() !== '' && !empty($this->settings['api_key']);
    }

    /** @return array{ok:bool,status:int,body:array,message:string} */
    public function request(string $path, array $query = []): array {
        if (!$this->configured()) {
            return ['ok' => false, 'status' => 0, 'body' => [], 'message' => __('La conexión no está configurada.', 'lumark-connect')];
        }
        $url = $this->base_url() . '/api/connect/v1/' . ltrim($path, '/');
        if ($query) $url = add_query_arg($query, $url);
        $response = wp_remote_get($url, [
            'headers' => $this->headers(),
            'timeout' => max(5, min(60, (int) ($this->settings['timeout'] ?? 15))),
            'redirection' => 0,
        ]);
        if (is_wp_error($response)) {
            return ['ok' => false, 'status' => 0, 'body' => [], 'message' => $response->get_error_message()];
        }
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);
        $body = is_array($body) ? $body : [];
        $ok = $status >= 200 && $status < 300;
        $message = $ok ? '' : ($body['error']['message'] ?? sprintf(__('HTTP %d', 'lumark-connect'), $status));
        return ['ok' => $ok, 'status' => $status, 'body' => $body, 'message' => $message];
    }

    public function test_connection(): array {
        $result = $this->request('integrations');
        if ($result['ok']) {
            $integration = $result['body']['integration'] ?? [];
            Lumark_Connect_Admin::update_settings([
                'connection_status' => 'connected',
                'granted_permissions' => array_values(array_intersect(
                    (array) ($integration['permissions'] ?? []),
                    array_keys(Lumark_Connect_Permissions::CATALOG)
                )),
                'remote_fields' => array_values(array_intersect(
                    (array) ($integration['fields'] ?? []),
                    Lumark_Connect_Permissions::FIELDS
                )),
            ]);
            $result['message'] = __('Conexión verificada. Permisos concedidos actualizados.', 'lumark-connect');
        }
        return $result;
    }

    public function inventory(array $args = []): array {
        $query = array_filter([
            'limit' => max(1, min(100, (int) ($args['limit'] ?? 24))),
            'offset' => max(0, (int) ($args['offset'] ?? 0)),
            'operation' => sanitize_text_field($args['operation'] ?? ''),
            'tipo' => sanitize_text_field($args['tipo'] ?? ''),
            'featured' => !empty($args['featured']) ? 'true' : '',
            'order' => in_array($args['order'] ?? '', ['recientes', 'precio_asc', 'precio_desc'], true) ? $args['order'] : 'recientes',
        ], fn($v) => $v !== '');
        if (!Lumark_Connect_Permissions::can('inventory.read')) {
            return ['ok' => false, 'status' => 403, 'body' => [], 'message' => __('El CRM no concede lectura de inventario.', 'lumark-connect')];
        }
        $result = $this->request('inventory', $query);
        if ($result['ok']) {
            $cache = get_option('lumark_connect_cache', []);
            $cache[md5(wp_json_encode($query))] = ['time' => time(), 'body' => $result['body']];
            update_option('lumark_connect_cache', array_slice($cache, -20, 20, true));
        }
        return $result;
    }

    public function property(string $id): array {
        if (!Lumark_Connect_Permissions::can('property.read')) {
            return ['ok' => false, 'status' => 403, 'body' => [], 'message' => __('El CRM no concede lectura individual.', 'lumark-connect')];
        }
        return $this->request('inventory/' . rawurlencode($id));
    }
}
