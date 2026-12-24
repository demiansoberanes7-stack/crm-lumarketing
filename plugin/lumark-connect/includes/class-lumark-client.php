<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Client {
    /** @return array{ok:bool,status:int,body:array,message:string} */
    public static function request(string $path, array $query = [], bool $useKey = true, ?string $base = null, ?string $key = null, ?string $userToken = null): array {
        $settings = Lumark_Connect_Permissions::settings();
        if ($base === null || ($useKey && $key === null)) {
            $primaryId = (string) ($settings['integration_public_id'] ?? '');
            foreach (Lumark_Connect_Permissions::connections() as $connectionId => $connection) {
                if ($primaryId !== '' && ($connection['public_id'] ?? '') === $primaryId) {
                    $primary = self::connection_settings((string) $connectionId);
                    $base = $base ?? (string) ($primary['crm_base_url'] ?? '');
                    if ($useKey && $key === null) $key = (string) ($primary['api_key'] ?? '');
                    break;
                }
            }
        }
        $base = rtrim((string) ($base ?? ($settings['crm_base_url'] ?? '')), '/');
        $key = (string) ($key ?? ($settings['api_key'] ?? ''));
        if (($userToken === null || $userToken === '') && str_starts_with($key, 'lmk_u_')) $userToken = $key;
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
        if ($userToken !== null && $userToken !== '') $headers['X-Lumark-User-Token'] = $userToken;
        $headers['X-Lumark-Site-Url'] = home_url('/');

        $response = wp_remote_get($url, [
            'headers' => $headers,
            'timeout' => max(5, min(60, (int) ($settings['timeout'] ?? 15))),
            'redirection' => 0,
        ]);
        return self::parse($response);
    }

    /**
     * Alta en el CRM. La clave viaja de servidor a servidor: nunca llega al navegador.
     * @return array{ok:bool,status:int,body:array,message:string}
     */
    public static function post(string $path, array $payload, string $base, array $headers): array {
        $base = rtrim($base, '/');
        if ($base === '' || !self::valid_url($base)) return self::error(__('Conecta primero con el CRM.', 'lumark-connect'));
        return self::parse(wp_remote_post($base . '/' . ltrim($path, '/'), [
            'headers' => $headers + [
                'Accept' => 'application/json',
                'Content-Type' => 'application/json',
                'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
            ],
            'body' => wp_json_encode($payload),
            'timeout' => 15,
            'redirection' => 0,
        ]));
    }

    /** @param array|WP_Error $response */
    private static function parse($response): array {
        if (is_wp_error($response)) return self::error($response->get_error_message());
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);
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
     * Clave de conexión de un solo campo: acepta lmk1 (inventario) y lmkp1
     * (Panel CRM + lectura de inventario con la identidad/alcance del usuario).
     */
    public static function parse_connection_key(string $value): array {
        $value = trim($value);
        $panelKey = str_starts_with($value, 'lmkp1.');
        if ($panelKey || str_starts_with($value, 'lmk1.')) {
            $prefixLength = $panelKey ? 6 : 5;
            $encoded = substr($value, $prefixLength);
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
            if ($panelKey && !str_starts_with($key, 'lmk_u_')) return self::error(__('La clave de acceso no es válida.', 'lumark-connect'));
            return ['ok' => true, 'base' => $url, 'key' => $key, 'user_token' => $panelKey ? $key : '', 'message' => ''];
        }
        return ['ok' => false, 'base' => '', 'key' => '', 'message' => ''];
    }

    /** Handshake: cada clave crea o actualiza una instancia aislada en este sitio. */
    public static function connect(string $baseOrKey, string $keyOrBase = ''): array {
        $parsed = self::parse_connection_key($baseOrKey);
        $userToken = '';
        if ($parsed['ok']) {
            $base = (string) $parsed['base'];
            $key = (string) $parsed['key'];
            $userToken = (string) ($parsed['user_token'] ?? '');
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
        $result = self::request('api/connect/v1/integrations', [], true, $base, $key, $userToken);
        if (!$result['ok']) return $result;
        $body = $result['body'];
            if (($body['protocol'] ?? '') !== 'lumark-connect' || empty($body['apiVersion'])) {
                return self::error(__('El servidor no responde al protocolo WordPress Connect.', 'lumark-connect'));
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
        $publicId = (string) $integration['publicId'];
        $id = substr(hash('sha256', strtolower($base) . '|' . $publicId), 0, 24);
        $connections = Lumark_Connect_Permissions::connections();
        $existing = $connections[$id] ?? [];
        $enabled = Lumark_Connect_Permissions::merge_enabled($existing, $granted);
        $visible = Lumark_Connect_Permissions::clean_fields((array) ($existing['visible_fields'] ?? ($fields ?: Lumark_Connect_Permissions::FIELDS)));
        $connection = array_merge($existing, [
            'id' => $id,
            'public_id' => $publicId,
            'crm_base_url' => $base,
            'api_key_cipher' => self::protect($key),
            'user_token_cipher' => $userToken !== '' ? self::protect($userToken) : (string) ($existing['user_token_cipher'] ?? ''),
            'crm_name' => sanitize_text_field((string) ($body['crm']['name'] ?? 'Lumark CRM')),
            'crm_organization_name' => sanitize_text_field((string) ($body['crm']['organizationName'] ?? '')),
            'crm_business_name' => sanitize_text_field((string) ($body['crm']['businessName'] ?? '')),
            'api_version' => (string) $body['apiVersion'],
            'endpoints' => (array) ($body['endpoints'] ?? []),
            'granted_permissions' => $granted,
            'enabled_permissions' => $enabled,
            'remote_fields' => $fields,
            'visible_fields' => array_values(array_intersect($visible, $fields ?: Lumark_Connect_Permissions::FIELDS)),
            'selected' => array_key_exists('selected', $existing) ? (bool) $existing['selected'] : true,
            'connection_status' => 'connected',
            'status_reason' => '',
            'last_success' => time(),
            'last_error' => '',
            'webhook_status' => (string) ($existing['webhook_status'] ?? 'pending'),
            'webhook_secret' => (string) ($existing['webhook_secret'] ?? ''),
            'webhook_events' => (array) ($existing['webhook_events'] ?? Lumark_Connect_Permissions::EVENTS),
            'added_at' => (int) ($existing['added_at'] ?? time()),
        ]);
        $connections[$id] = $connection;
        update_option(Lumark_Connect_Permissions::CONNECTIONS_OPTION, $connections, false);

        // The legacy settings record remains as the display/design profile and
        // as a compatibility path for existing sites and their saved styling.
        $legacy = Lumark_Connect_Permissions::settings();
        $legacyPublicId = (string) ($legacy['integration_public_id'] ?? '');
        if ($legacyPublicId === '' || $legacyPublicId === $publicId || !self::has_primary_connection($connections, $legacy)) {
            self::update([
                'crm_base_url' => $base,
                'api_key' => '',
                'crm_name' => $connection['crm_name'],
                'crm_organization_name' => $connection['crm_organization_name'],
                'crm_business_name' => $connection['crm_business_name'],
                'integration_public_id' => $publicId,
                'api_version' => (string) $body['apiVersion'],
                'endpoints' => (array) ($body['endpoints'] ?? []),
                'granted_permissions' => $granted,
                'remote_fields' => $fields,
                'enabled_permissions' => $enabled,
                'visible_fields' => $connection['visible_fields'],
                'connection_status' => 'connected',
                'status_reason' => '',
                'last_success' => time(),
                'last_error' => '',
            ]);
        }
        // Una clave personal lmkp1 también vincula automáticamente el panel
        // para el usuario WordPress que está instalando/configurando el plugin.
        if ($userToken !== '' && is_user_logged_in()) {
            Wppc_Client::connect_user($baseOrKey, get_current_user_id());
        }
        $result['message'] = sprintf(__('Conectado con %s · API %s', 'lumark-connect'),
            (string) ($body['crm']['name'] ?? 'Lumark CRM'), (string) $body['apiVersion']);
        $result['connection_id'] = $id;
        return $result;
    }

    private static function has_primary_connection(array $connections, array $legacy): bool {
        $publicId = (string) ($legacy['integration_public_id'] ?? '');
        foreach ($connections as $connection) {
            if (($connection['public_id'] ?? '') === $publicId && $publicId !== '') return true;
        }
        return !empty($legacy['connection_status']) && $legacy['connection_status'] === 'connected';
    }

    public static function connection_settings(string $connectionId): array {
        $connection = Lumark_Connect_Permissions::connection($connectionId) ?? [];
        if (!empty($connection['api_key_cipher'])) {
            $connection['api_key'] = self::unprotect((string) $connection['api_key_cipher']);
        } else {
            $connection['api_key'] = '';
        }
        $connection['user_token'] = !empty($connection['user_token_cipher'])
            ? self::unprotect((string) $connection['user_token_cipher'])
            : (str_starts_with((string) ($connection['api_key'] ?? ''), 'lmk_u_') ? (string) $connection['api_key'] : '');
        return $connection;
    }

    public static function disconnect(): void {
        foreach (array_keys(Lumark_Connect_Permissions::connections()) as $connectionId) {
            self::disconnect_connection((string) $connectionId);
        }
    }

    public static function disconnect_connection(string $connectionId): void {
        $connection = Lumark_Connect_Permissions::connection($connectionId);
        if (!$connection) return;
        Lumark_Connect_Permissions::remove_connection($connectionId);
        $legacy = Lumark_Connect_Permissions::settings();
        if (($legacy['integration_public_id'] ?? '') === ($connection['public_id'] ?? '')) {
            self::update([
                'connection_status' => 'disconnected',
                'status_reason' => 'disconnected',
                'api_key' => '',
                'granted_permissions' => [],
                'enabled_permissions' => [],
                'webhook_status' => 'pending',
                'webhook_secret' => '',
            ]);
        }
    }

    public static function update(array $changes): void {
        update_option('lumark_connect_settings', array_merge(Lumark_Connect_Permissions::settings(), $changes));
    }

    /** Registro automático del receptor: el CRM envía un evento de prueba firmado. */
    public static function register_webhook(?string $connectionId = null): array {
        if ($connectionId === null) {
            $legacy = Lumark_Connect_Permissions::settings();
            $primaryId = (string) ($legacy['integration_public_id'] ?? '');
            foreach (Lumark_Connect_Permissions::connections() as $id => $connection) {
                if ($primaryId !== '' && ($connection['public_id'] ?? '') === $primaryId) {
                    $connectionId = (string) $id;
                    break;
                }
            }
        }
        $settings = $connectionId ? self::connection_settings($connectionId) : Lumark_Connect_Permissions::settings();
        if (!$settings || ($connectionId && ($settings['connection_status'] ?? '') !== 'connected')) {
            return self::error(__('Conecta primero con el CRM.', 'lumark-connect'));
        }
        $endpoint = (string) ($settings['endpoints']['webhookRegister'] ?? '/api/connect/v1/webhooks/register');
        $events = array_values(array_intersect(
            Lumark_Connect_Permissions::EVENTS,
            (array) ($settings['webhook_events'] ?? Lumark_Connect_Permissions::EVENTS)
        ));
        $url = rest_url('lumark-connect/v1/receive');
        $requestUrl = rtrim((string) $settings['crm_base_url'], '/') . '/' . ltrim($endpoint, '/');
        $requestArgs = [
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
        ];
        $response = wp_remote_post($requestUrl, $requestArgs);
        if (is_wp_error($response)) return self::error($response->get_error_message());
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);
        if (!is_array($body)) return self::error(__('Respuesta inválida al registrar el webhook.', 'lumark-connect'));
        $verified = !empty($body['verified']);
        $secret = (string) ($body['webhookSecret'] ?? '');

        // The CRM's first signed test arrives before WordPress has received its
        // new secret. Save that secret, then repeat registration once; the CRM
        // reuses it for the same callback URL and the verification can succeed.
        if (!$verified && $secret !== '') {
            $pendingChanges = [
                'webhook_status' => 'pending',
                'webhook_secret' => self::encrypt($secret),
                'webhook_events' => $events,
            ];
            if ($connectionId) Lumark_Connect_Permissions::update_connection($connectionId, $pendingChanges);
            else self::update($pendingChanges);

            $retry = wp_remote_post($requestUrl, $requestArgs);
            if (is_wp_error($retry)) return self::error($retry->get_error_message());
            $status = (int) wp_remote_retrieve_response_code($retry);
            $retryBody = json_decode(wp_remote_retrieve_body($retry), true);
            if (!is_array($retryBody)) return self::error(__('Respuesta inválida al verificar el webhook.', 'lumark-connect'));
            $body = $retryBody;
            $verified = !empty($body['verified']);
            $secret = (string) ($body['webhookSecret'] ?? $secret);
        }
        $changes = [
            'webhook_status' => $verified ? 'verified' : 'failed',
            'webhook_secret' => $secret !== '' ? self::encrypt($secret) : '',
            'webhook_events' => $events,
            'last_error' => $verified ? '' : (string) ($body['error'] ?? 'webhook no verificado'),
        ];
        if ($connectionId) Lumark_Connect_Permissions::update_connection($connectionId, $changes);
        else self::update($changes);
        return [
            'ok' => $verified,
            'status' => $status,
            'body' => $body,
            'message' => $verified ? __('Webhook verificado.', 'lumark-connect') : __('El CRM no pudo verificar el receptor.', 'lumark-connect'),
        ];
    }

    public static function webhook_secret(?string $connectionId = null): string {
        if ($connectionId === null) {
            $legacy = Lumark_Connect_Permissions::settings();
            $primaryId = (string) ($legacy['integration_public_id'] ?? '');
            foreach (Lumark_Connect_Permissions::connections() as $id => $connection) {
                if ($primaryId !== '' && ($connection['public_id'] ?? '') === $primaryId) {
                    $connectionId = (string) $id;
                    break;
                }
            }
        }
        $settings = $connectionId ? (Lumark_Connect_Permissions::connection($connectionId) ?? []) : Lumark_Connect_Permissions::settings();
        return self::decrypt((string) ($settings['webhook_secret'] ?? ''));
    }

    /** Conexión principal para las consultas de sesión individual. */
    private static function primary_connection(): array {
        $settings = Lumark_Connect_Permissions::settings();
        $primaryId = (string) ($settings['integration_public_id'] ?? '');
        foreach (Lumark_Connect_Permissions::connections() as $connectionId => $connection) {
            if ($primaryId !== '' && ($connection['public_id'] ?? '') === $primaryId) {
                return self::connection_settings((string) $connectionId);
            }
        }
        foreach (Lumark_Connect_Permissions::connections() as $connectionId => $connection) {
            if (($connection['connection_status'] ?? '') === 'connected') {
                return self::connection_settings((string) $connectionId);
            }
        }
        return [];
    }

    /** Valida un token de usuario del CRM sin pedir ni guardar contraseñas. */
    public static function me(string $userToken): array {
        return self::user_request('me', '/api/connect/v1/me', $userToken);
    }

    /** Resumen del panel filtrado por el rol del usuario en el CRM. */
    public static function overview(string $userToken): array {
        return self::user_request('overview', '/api/connect/v1/overview', $userToken);
    }

    private static function user_request(string $endpointKey, string $fallback, string $userToken): array {
        $settings = self::primary_connection();
        if (empty($settings['crm_base_url']) || empty($settings['api_key'])) {
            return self::error(__('Conecta primero con el CRM.', 'lumark-connect'));
        }
        $endpoint = (string) ($settings['endpoints'][$endpointKey] ?? $fallback);
        return self::request($endpoint, [], true,
            (string) $settings['crm_base_url'], (string) $settings['api_key'], $userToken);
    }

    public static function protect(string $value): string { return self::encrypt($value); }
    public static function unprotect(string $value): string { return self::decrypt($value); }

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
