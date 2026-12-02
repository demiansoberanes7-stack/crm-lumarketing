<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Client {
    /** @return array{ok:bool,status:int,body:array,message:string} */
    public static function request(string $path, array $query = [], bool $useKey = true, ?string $base = null, ?string $key = null): array {
        $settings = Lumark_Connect_Permissions::settings();
        $base = rtrim((string) ($base ?? ($settings['crm_base_url'] ?? '')), '/');
        $key = (string) ($key ?? ($settings['api_key'] ?? ''));
        if ($base === '' || ($useKey && $key === '')) {
            return self::error(__('Faltan URL del CRM o API Key.', 'lumark-connect'));
        }
        if (!self::valid_url($base)) {
            return self::error(__('La URL del CRM debe ser HTTPS (HTTP solo en desarrollo local).', 'lumark-connect'));
        }
        $url = $base . '/' . ltrim($path, '/');
        if ($query) $url = add_query_arg($query, $url);
        $headers = [
            'Accept' => 'application/json',
            'Content-Type' => 'application/json',
            'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
        ];
        if ($useKey) $headers['X-API-Key'] = $key;
        $headers['X-Lumark-Site-Url'] = home_url('/');

        $response = wp_remote_get($url, [
            'headers' => $headers,
            'timeout' => max(5, min(60, (int) ($settings['timeout'] ?? 15))),
            'redirection' => 0,
        ]);
        if (is_wp_error($response)) return self::error($response->get_error_message());
        $status = (int) wp_remote_retrieve_response_code($response);
        $raw = wp_remote_retrieve_body($response);
        $body = json_decode($raw, true);
        if (!is_array($body)) {
            return ['ok' => false, 'status' => $status, 'body' => [],
                'message' => sprintf(__('El CRM devolvió una respuesta no válida (HTTP %d).', 'lumark-connect'), $status)];
        }
        if ($status < 200 || $status >= 300) {
            return ['ok' => false, 'status' => $status, 'body' => $body,
                'message' => (string) ($body['error']['message'] ?? sprintf(__('HTTP %d', 'lumark-connect'), $status))];
        }
        return ['ok' => true, 'status' => $status, 'body' => $body, 'message' => ''];
    }

    private static function error(string $message): array {
        return ['ok' => false, 'status' => 0, 'body' => [], 'message' => $message];
    }

    public static function valid_url(string $value): bool {
        $parts = wp_parse_url($value);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) return false;
        $host = strtolower((string) $parts['host']);
        if ($parts['scheme'] === 'https') return true;
        return $parts['scheme'] === 'http' && in_array($host, ['localhost', '127.0.0.1', '::1'], true);
    }

    /**
     * Clave de conexión de un solo campo: contiene la URL del CRM y la API Key.
     * Acepta también la pareja URL + API Key de versiones anteriores.
     */
    public static function parse_connection_key(string $value): array {
        $value = trim($value);
        if (str_starts_with($value, 'lmk1.')) {
            $encoded = substr($value, 5);
            $encoded = strtr($encoded, '-_', '+/');
            $encoded .= str_repeat('=', (4 - strlen($encoded) % 4) % 4);
            $json = base64_decode($encoded, true);
            if ($json === false) return self::error(__('La clave de conexión no es válida.', 'lumark-connect'));
            $data = json_decode($json, true);
            if (!is_array($data) || ($data['v'] ?? 0) !== 1) {
                return self::error(__('La clave de conexión no es válida.', 'lumark-connect'));
            }
            $url = rtrim((string) ($data['u'] ?? ''), '/');
            $key = (string) ($data['k'] ?? '');
            if ($url === '' || $key === '' || !self::valid_url($url)) {
                return self::error(__('La clave de conexión no es válida.', 'lumark-connect'));
            }
            return ['ok' => true, 'base' => $url, 'key' => $key, 'message' => ''];
        }
        return ['ok' => false, 'base' => '', 'key' => '', 'message' => ''];
    }

    /** Handshake: una clave de conexión (o URL + API Key) descubre toda la configuración. */
    public static function connect(string $baseOrKey, string $keyOrBase = ''): array {
        $parsed = self::parse_connection_key($baseOrKey);
        if ($parsed['ok']) {
            $base = (string) $parsed['base'];
            $key = (string) $parsed['key'];
        } elseif (self::valid_url(rtrim($keyOrBase, '/'))) {
            // Compatibilidad: el formulario anterior enviaba URL y API Key por separado.
            $base = rtrim($keyOrBase, '/');
            $key = $baseOrKey;
        } else {
            $base = rtrim($baseOrKey, '/');
            $key = $keyOrBase;
        }
        if ($base === '') return self::error(__('Introduce la clave de conexión.', 'lumark-connect'));
        if ($key === '') return self::error(__('Introduce la clave de conexión.', 'lumark-connect'));
        $result = self::request('api/connect/v1/integrations', [], true, $base, $key);
        if (!$result['ok']) return $result;
        $body = $result['body'];
        if (($body['protocol'] ?? '') !== 'lumark-connect' || empty($body['apiVersion'])) {
            return self::error(__('El servidor no responde al protocolo Lumark Connect.', 'lumark-connect'));
        }
        $integration = (array) ($body['integration'] ?? []);
        if (empty($integration['publicId'])) return self::error(__('Respuesta de integración incompleta.', 'lumark-connect'));
        if (($integration['status'] ?? '') !== 'activa') {
            return self::error(__('La integración está suspendida o revocada en el CRM.', 'lumark-connect'));
        }

        $granted = array_values(array_intersect(
            array_map('strval', (array) ($integration['permissions'] ?? [])),
            array_keys(Lumark_Connect_Permissions::CATALOG)
        ));
        $fields = Lumark_Connect_Permissions::clean_fields((array) ($integration['fields'] ?? []));
        $storedEnabled = (array) (Lumark_Connect_Permissions::settings()['enabled_permissions'] ?? []);
        $enabled = array_values(array_intersect($storedEnabled ?: $granted, $granted));
        self::update([
            'crm_base_url' => $base,
            'api_key' => $key,
            'crm_name' => (string) ($body['crm']['name'] ?? 'Lumark CRM'),
            'crm_organization_name' => sanitize_text_field((string) ($body['crm']['organizationName'] ?? '')),
            'crm_business_name' => sanitize_text_field((string) ($body['crm']['businessName'] ?? '')),
            'integration_public_id' => (string) $integration['publicId'],
            'api_version' => (string) $body['apiVersion'],
            'endpoints' => (array) ($body['endpoints'] ?? []),
            'granted_permissions' => $granted,
            'remote_fields' => $fields,
            'enabled_permissions' => $enabled,
            'visible_fields' => Lumark_Connect_Permissions::clean_fields($fields ?: Lumark_Connect_Permissions::FIELDS),
            'connection_status' => 'connected',
            'status_reason' => '',
            'last_success' => time(),
            'last_error' => '',
        ]);
        $result['message'] = sprintf(__('Conectado con %s · API %s', 'lumark-connect'),
            (string) ($body['crm']['name'] ?? 'Lumark CRM'), (string) $body['apiVersion']);
        return $result;
    }

    public static function disconnect(): void {
        self::update([
            'connection_status' => 'disconnected',
            'status_reason' => 'disconnected',
            'api_key' => '',
            'granted_permissions' => [],
            'enabled_permissions' => [],
            'webhook_status' => 'pending',
            'webhook_secret' => '',
        ]);
        Lumark_Connect_Sync::clear();
    }

    public static function update(array $changes): void {
        update_option('lumark_connect_settings', array_merge(Lumark_Connect_Permissions::settings(), $changes));
    }

    /** Registro automático del receptor: el CRM envía un evento de prueba firmado. */
    public static function register_webhook(): array {
        if (!Lumark_Connect_Permissions::is_connected()) return self::error(__('Conecta primero con el CRM.', 'lumark-connect'));
        $settings = Lumark_Connect_Permissions::settings();
        $endpoint = (string) ($settings['endpoints']['webhookRegister'] ?? '/api/connect/v1/webhooks/register');
        $events = array_values(array_intersect(
            Lumark_Connect_Permissions::EVENTS,
            (array) ($settings['webhook_events'] ?? Lumark_Connect_Permissions::EVENTS)
        ));
        $url = rest_url('lumark-connect/v1/receive');
        $response = wp_remote_post(rtrim((string) $settings['crm_base_url'], '/') . '/' . ltrim($endpoint, '/'), [
            'headers' => [
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
                'X-API-Key' => (string) $settings['api_key'],
                'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
            ],
            'body' => wp_json_encode([
                'url' => $url,
                'events' => $events,
                'pluginVersion' => LUMARK_CONNECT_VERSION,
                'siteUrl' => home_url('/'),
            ]),
            'timeout' => max(5, min(60, (int) ($settings['timeout'] ?? 15))),
            'redirection' => 0,
        ]);
        if (is_wp_error($response)) return self::error($response->get_error_message());
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);
        if (!is_array($body)) return self::error(__('Respuesta inválida al registrar el webhook.', 'lumark-connect'));
        $verified = !empty($body['verified']);
        self::update([
            'webhook_status' => $verified ? 'verified' : 'failed',
            'webhook_secret' => !empty($body['webhookSecret']) ? self::encrypt((string) $body['webhookSecret']) : '',
            'webhook_events' => $events,
            'last_error' => $verified ? '' : (string) ($body['error'] ?? 'webhook no verificado'),
        ]);
        return [
            'ok' => $verified,
            'status' => $status,
            'body' => $body,
            'message' => $verified ? __('Webhook verificado.', 'lumark-connect') : __('El CRM no pudo verificar el receptor.', 'lumark-connect'),
        ];
    }

    public static function webhook_secret(): string {
        return self::decrypt((string) (Lumark_Connect_Permissions::settings()['webhook_secret'] ?? ''));
    }

    private static function encrypt(string $value): string {
        if ($value === '') return '';
        if (function_exists('openssl_encrypt') && defined('AUTH_KEY')) {
            $key = hash('sha256', (defined('AUTH_SALT') ? AUTH_KEY . AUTH_SALT : AUTH_KEY), true);
            $iv = random_bytes(16);
            $cipher = openssl_encrypt($value, 'AES-256-CBC', $key, 0, $iv);
            if ($cipher !== false) return 'enc:' . base64_encode($iv . $cipher);
        }
        return 'raw:' . base64_encode($value);
    }

    private static function decrypt(string $value): string {
        if (str_starts_with($value, 'enc:') && function_exists('openssl_decrypt') && defined('AUTH_KEY')) {
            $key = hash('sha256', (defined('AUTH_SALT') ? AUTH_KEY . AUTH_SALT : AUTH_KEY), true);
            $data = base64_decode(substr($value, 4), true);
            if ($data !== false && strlen($data) > 16) {
                $plain = openssl_decrypt(substr($data, 16), 'AES-256-CBC', $key, 0, substr($data, 0, 16));
                if ($plain !== false) return $plain;
            }
        }
        if (str_starts_with($value, 'raw:')) return (string) base64_decode(substr($value, 4), true);
        return $value;
    }
}
