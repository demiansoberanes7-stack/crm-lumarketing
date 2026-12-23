<?php
if (!defined('ABSPATH')) exit;

final class Wppc_Client {
    const USER_META = '_wppc_panel_session';
    const PREFIX = 'lmkp1.';

    /** @return array{ok:bool,base:string,key:string,message:string} */
    public static function parse_key(string $value): array {
        $value = trim($value);
        if (!str_starts_with($value, self::PREFIX)) return self::error(__('La clave debe comenzar con lmkp1..', 'wordpress-panel-crm'));
        $encoded = substr($value, strlen(self::PREFIX));
        $encoded = strtr($encoded, '-_', '+/');
        $encoded .= str_repeat('=', (4 - strlen($encoded) % 4) % 4);
        $json = base64_decode($encoded, true);
        $data = $json !== false ? json_decode($json, true) : null;
        if (!is_array($data) || ($data['v'] ?? null) !== 1) return self::error(__('La clave de acceso no es válida.', 'wordpress-panel-crm'));
        $base = rtrim((string) ($data['u'] ?? ''), '/');
        $token = (string) ($data['k'] ?? '');
        if ($base === '' || $token === '' || !self::valid_url($base) || !str_starts_with($token, 'lmk_u_')) {
            return self::error(__('La clave de acceso no es válida.', 'wordpress-panel-crm'));
        }
        return ['ok' => true, 'base' => $base, 'key' => $token, 'message' => ''];
    }

    public static function valid_url(string $value): bool {
        $parts = wp_parse_url($value);
        if (!is_array($parts) || empty($parts['scheme']) || empty($parts['host'])) return false;
        if (!empty($parts['user']) || !empty($parts['pass'])) return false;
        $host = strtolower((string) $parts['host']);
        if (($parts['scheme'] ?? '') === 'https') return true;
        return ($parts['scheme'] ?? '') === 'http' && in_array($host, ['localhost', '127.0.0.1', '::1'], true);
    }

    /** @return array{ok:bool,status:int,body:array,message:string} */
    public static function panel(string $base, string $token): array {
        if (!self::valid_url($base) || !str_starts_with($token, 'lmk_u_')) {
            return self::error(__('La clave de acceso no es válida.', 'wordpress-panel-crm'));
        }
        $response = wp_remote_get(rtrim($base, '/') . '/api/connect/v1/panel', [
            'headers' => [
                'Accept' => 'application/json',
                'X-Lumark-User-Token' => $token,
                'User-Agent' => 'WordPressPanelCRM/' . LUMARK_CONNECT_VERSION,
            ],
            'timeout' => 15,
            'redirection' => 0,
        ]);
        if (is_wp_error($response)) return self::error($response->get_error_message());
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = json_decode(wp_remote_retrieve_body($response), true);
        if (!is_array($body)) return self::error(sprintf(__('El CRM devolvió una respuesta no válida (HTTP %d).', 'wordpress-panel-crm'), $status));
        if ($status < 200 || $status >= 300) {
            return ['ok' => false, 'status' => $status, 'body' => $body,
                'message' => (string) ($body['error']['message'] ?? sprintf(__('HTTP %d', 'wordpress-panel-crm'), $status))];
        }
        return ['ok' => true, 'status' => $status, 'body' => $body, 'message' => ''];
    }

    /** Valida la clave en el CRM antes de ligarla al usuario actual de WordPress. */
    public static function connect_user(string $panelKey, int $wpUserId): array|WP_Error {
        $parsed = self::parse_key($panelKey);
        if (empty($parsed['ok'])) return new WP_Error('wppc_invalid_key', $parsed['message']);
        $result = self::panel($parsed['base'], $parsed['key']);
        if (empty($result['ok'])) return new WP_Error('wppc_remote_error', $result['message']);
        $expiresAt = (string) ($result['body']['expiresAt'] ?? '');
        update_user_meta($wpUserId, self::USER_META, [
            'base' => $parsed['base'],
            'token_cipher' => self::encrypt($parsed['key']),
            'user' => (array) ($result['body']['user'] ?? []),
            'integration' => (array) ($result['body']['integration'] ?? []),
            'expires_at' => $expiresAt,
            'linked_at' => time(),
        ]);
        return $result['body'];
    }

    /** @return array{ok:bool,body:array,message:string} */
    public static function current_panel(int $wpUserId): array {
        $saved = get_user_meta($wpUserId, self::USER_META, true);
        if (!is_array($saved) || empty($saved['base']) || empty($saved['token_cipher'])) {
            return ['ok' => false, 'body' => [], 'message' => __('Vincula tu clave personal de acceso al CRM.', 'wordpress-panel-crm')];
        }
        $token = self::decrypt((string) $saved['token_cipher']);
        $result = self::panel((string) $saved['base'], $token);
        if (!$result['ok']) {
            if (in_array($result['status'], [401, 403], true)) delete_user_meta($wpUserId, self::USER_META);
            return ['ok' => false, 'body' => [], 'message' => $result['message']];
        }
        return ['ok' => true, 'body' => $result['body'], 'message' => ''];
    }

    /** Desvincula al usuario y revoca su clave, salvo que el inventario del sitio dependa de ella. */
    public static function disconnect_user(int $wpUserId): bool {
        $revoke = false;
        $saved = get_user_meta($wpUserId, self::USER_META, true);
        if (is_array($saved) && !empty($saved['base']) && !empty($saved['token_cipher'])) {
            $token = self::decrypt((string) $saved['token_cipher']);
            $revoke = !self::publishes_inventory($token);
            if ($revoke) wp_remote_request(rtrim((string) $saved['base'], '/') . '/api/connect/v1/panel', [
                'method' => 'DELETE',
                'headers' => ['X-Lumark-User-Token' => $token, 'Accept' => 'application/json'],
                'timeout' => 10,
                'redirection' => 0,
            ]);
        }
        delete_user_meta($wpUserId, self::USER_META);
        return $revoke;
    }

    private static function publishes_inventory(string $token): bool {
        foreach (array_keys(Lumark_Connect_Permissions::connections()) as $connectionId) {
            $connection = Lumark_Connect_Client::connection_settings((string) $connectionId);
            if ($token !== '' && in_array($token, [$connection['api_key'], $connection['user_token']], true)) return true;
        }
        return false;
    }

    private static function error(string $message): array {
        return ['ok' => false, 'status' => 0, 'body' => [], 'message' => $message];
    }

    private static function encrypt(string $value): string {
        if (!function_exists('openssl_encrypt')) throw new RuntimeException('OpenSSL es necesario para guardar la clave del panel.');
        $key = hash('sha256', wp_salt('auth'), true);
        $iv = random_bytes(16);
        $cipher = openssl_encrypt($value, 'AES-256-CBC', $key, 0, $iv);
        if ($cipher === false) throw new RuntimeException('No se pudo cifrar la clave del panel.');
        return 'enc:' . base64_encode($iv . $cipher);
    }

    private static function decrypt(string $value): string {
        if (!str_starts_with($value, 'enc:') || !function_exists('openssl_decrypt')) return '';
        $data = base64_decode(substr($value, 4), true);
        if ($data === false || strlen($data) <= 16) return '';
        $plain = openssl_decrypt(substr($data, 16), 'AES-256-CBC', hash('sha256', wp_salt('auth'), true), 0, substr($data, 0, 16));
        return $plain === false ? '' : $plain;
    }
}
