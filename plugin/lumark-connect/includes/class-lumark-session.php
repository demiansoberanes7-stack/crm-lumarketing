<?php
if (!defined('ABSPATH')) exit;

/** Sesión local del visitante ligada a un token emitido por el CRM. */
final class Lumark_Connect_Session {
    const COOKIE = 'lumark_connect_session';
    const PREFIX = 'lumark_connect_user_';
    const MAX_TTL = 43200;

    public static function instance(): self {
        static $instance = null;
        if (!$instance) $instance = new self();
        return $instance;
    }

    private function __construct() {
        add_action('template_redirect', [$this, 'handle_return']);
        add_action('init', [$this, 'handle_logout']);
    }

    /** Intercambia el token de retorno del CRM por una sesión local HttpOnly. */
    public function handle_return(): void {
        if (!isset($_GET['lumark_connect_token'])) return;
        $token = sanitize_text_field(wp_unslash($_GET['lumark_connect_token']));
        $result = self::start($token);
        $target = self::current_url_without(['lumark_connect_token', 'lumark_connect_error']);
        if (!$result['ok']) {
            $target = add_query_arg('lumark_connect_error', '1', $target);
        }
        wp_safe_redirect($target, 302, 'WordPress Connect');
        exit;
    }

    public function handle_logout(): void {
        if (!isset($_POST['lumark_connect_logout'])) return;
        if (!wp_verify_nonce(sanitize_text_field(wp_unslash($_POST['lumark_connect_nonce'] ?? '')), 'lumark_connect_panel')) return;
        self::clear();
        wp_safe_redirect(self::current_url_without(['lumark_connect_error']), 303, 'WordPress Connect');
        exit;
    }

    /** @return array{ok:bool,message:string} */
    public static function start(string $token): array {
        $token = trim($token);
        if (!str_starts_with($token, 'lmk_u_')) {
            return ['ok' => false, 'message' => __('Token de sesión no válido.', 'lumark-connect')];
        }
        $me = Lumark_Connect_Client::me($token);
        if (!$me['ok'] || empty($me['body']['user']['scope'])) {
            return ['ok' => false, 'message' => (string) ($me['message'] ?: __('No se pudo validar la sesión con el CRM.', 'lumark-connect'))];
        }
        $expiresAt = !empty($me['body']['expiresAt']) ? strtotime((string) $me['body']['expiresAt']) : time() + self::MAX_TTL;
        $ttl = min(self::MAX_TTL, max(60, (int) $expiresAt - time()));
        $sid = bin2hex(random_bytes(24));
        set_transient(self::PREFIX . hash('sha256', $sid), [
            'token_cipher' => Lumark_Connect_Client::protect($token),
            'user' => (array) $me['body']['user'],
            'expires_at' => (int) $expiresAt,
        ], $ttl);
        setcookie(self::COOKIE, $sid, [
            'expires' => time() + $ttl,
            'path' => defined('COOKIEPATH') && COOKIEPATH ? COOKIEPATH : '/',
            'secure' => is_ssl(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        $_COOKIE[self::COOKIE] = $sid;
        return ['ok' => true, 'message' => ''];
    }

    /** @return array{token:string,user:array,expires_at:int}|null */
    public static function current(): ?array {
        $sid = isset($_COOKIE[self::COOKIE]) ? sanitize_text_field(wp_unslash($_COOKIE[self::COOKIE])) : '';
        if ($sid === '' || strlen($sid) < 32) return null;
        $data = get_transient(self::PREFIX . hash('sha256', $sid));
        if (!is_array($data) || empty($data['token_cipher'])) {
            self::clear();
            return null;
        }
        if (!empty($data['expires_at']) && (int) $data['expires_at'] <= time()) {
            self::clear();
            return null;
        }
        return [
            'token' => Lumark_Connect_Client::unprotect((string) $data['token_cipher']),
            'user' => (array) ($data['user'] ?? []),
            'expires_at' => (int) ($data['expires_at'] ?? 0),
        ];
    }

    public static function clear(): void {
        $sid = isset($_COOKIE[self::COOKIE]) ? sanitize_text_field(wp_unslash($_COOKIE[self::COOKIE])) : '';
        if ($sid !== '') delete_transient(self::PREFIX . hash('sha256', $sid));
        unset($_COOKIE[self::COOKIE]);
        setcookie(self::COOKIE, '', [
            'expires' => time() - 3600,
            'path' => defined('COOKIEPATH') && COOKIEPATH ? COOKIEPATH : '/',
            'secure' => is_ssl(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    private static function current_url_without(array $remove): string {
        $path = isset($_SERVER['REQUEST_URI']) ? (string) wp_unslash($_SERVER['REQUEST_URI']) : home_url('/');
        $url = home_url($path);
        foreach ($remove as $key) $url = remove_query_arg($key, $url);
        return $url;
    }

    /** Enlace de inicio de sesión: el usuario se autentica primero en el CRM. */
    public static function login_url(): string {
        $settings = Lumark_Connect_Permissions::settings();
        $base = rtrim((string) ($settings['crm_base_url'] ?? ''), '/');
        $publicId = (string) ($settings['integration_public_id'] ?? '');
        if ($base === '' || $publicId === '') return '';
        return add_query_arg([
            'integration' => $publicId,
            'redirect' => '1',
        ], $base . '/api/connect/user-token');
    }
}
