<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Sync {
    const OPTION = 'lumark_connect_inventory';
    const MAX_PAGES = 50;

    /** Sincronización completa y paginada desde el CRM; sustituye el inventario local. */
    public static function run(bool $manual = false): array {
        if (!Lumark_Connect_Permissions::is_connected()) {
            return ['ok' => false, 'message' => __('El plugin no está conectado.', 'lumark-connect'), 'count' => 0];
        }
        if (!Lumark_Connect_Permissions::can('inventory.read')) {
            return ['ok' => false, 'message' => __('Sin permiso de lectura de inventario.', 'lumark-connect'), 'count' => 0];
        }
        if (get_transient('lumark_connect_sync_lock')) {
            return ['ok' => false, 'message' => __('Ya hay una sincronización en curso.', 'lumark-connect'), 'count' => 0];
        }
        set_transient('lumark_connect_sync_lock', 1, 5 * MINUTE_IN_SECONDS);
        Lumark_Connect_Client::update(['connection_status' => 'syncing']);

        $items = [];
        $offset = 0;
        $limit = 100;
        $total = 0;
        $error = '';
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $result = Lumark_Connect_Client::request('api/connect/v1/inventory', [
                'limit' => $limit,
                'offset' => $offset,
                'order' => 'recientes',
            ]);
            if (!$result['ok']) {
                $error = (string) $result['message'];
                break;
            }
            $pageItems = (array) ($result['body']['data'] ?? []);
            $pagination = (array) ($result['body']['pagination'] ?? []);
            $total = (int) ($pagination['total'] ?? count($pageItems));
            foreach ($pageItems as $item) {
                if (!is_array($item)) continue;
                $items[] = self::filter((array) $item);
            }
            $offset += count($pageItems);
            if (empty($result['body']['pagination']['hasMore']) || count($pageItems) === 0) break;
        }
        if ($error !== '') {
            self::fail($error);
            return ['ok' => false, 'message' => $error, 'count' => count($items)];
        }

        update_option(self::OPTION, [
            'items' => $items,
            'total' => $total,
            'synced_at' => time(),
            'api_version' => (string) (Lumark_Connect_Permissions::settings()['api_version'] ?? ''),
        ]);
        self::report(count($items), time());
        Lumark_Connect_Client::update([
            'connection_status' => 'connected',
            'last_sync' => time(),
            'last_success' => time(),
            'last_error' => '',
            'status_reason' => '',
        ]);
        delete_transient('lumark_connect_sync_lock');
        return [
            'ok' => true,
            'count' => count($items),
            'total' => $total,
            'message' => sprintf(__('Sincronización completada: %d propiedades.', 'lumark-connect'), count($items)),
        ];
    }

    /** Informa al CRM de la sincronización real, sin credenciales adicionales. */
    private static function report(int $count, int $at): void {
        if (!Lumark_Connect_Permissions::is_connected()) return;
        $s = Lumark_Connect_Permissions::settings();
        $endpoint = (string) ($s['endpoints']['report'] ?? '/api/connect/v1/report');
        wp_remote_post(rtrim((string) $s['crm_base_url'], '/') . '/' . ltrim($endpoint, '/'), [
            'headers' => [
                'Content-Type' => 'application/json',
                'X-API-Key' => (string) $s['api_key'],
                'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
            ],
            'body' => wp_json_encode([
                'pluginVersion' => LUMARK_CONNECT_VERSION,
                'properties' => $count,
                'syncedAt' => gmdate('c', $at),
            ]),
            'timeout' => 10,
            'blocking' => false,
        ]);
    }

    private static function filter(array $item): array {
        $fields = Lumark_Connect_Permissions::visible_fields();
        $out = [];
        foreach ($fields as $field) {
            if (array_key_exists($field, $item)) $out[$field] = $item[$field];
        }
        return $out;
    }

    private static function fail(string $message): void {
        Lumark_Connect_Client::update([
            'connection_status' => 'connected',
            'last_error' => $message,
            'status_reason' => 'sync_error',
        ]);
        delete_transient('lumark_connect_sync_lock');
    }

    public static function items(): array {
        $data = get_option(self::OPTION, []);
        return (array) ($data['items'] ?? []);
    }

    public static function find(string $id): ?array {
        foreach (self::items() as $item) {
            if ((string) ($item['id'] ?? '') === $id) return (array) $item;
        }
        return null;
    }

    public static function meta(): array {
        $data = get_option(self::OPTION, []);
        return [
            'total' => (int) ($data['total'] ?? 0),
            'synced_at' => (int) ($data['synced_at'] ?? 0),
        ];
    }

    public static function clear(): void {
        update_option(self::OPTION, ['items' => [], 'total' => 0, 'synced_at' => 0]);
        delete_transient('lumark_connect_sync_lock');
    }

    /** El visitante nunca consulta al CRM: solo lee datos ya autorizados. */
    public static function is_fresh(int $maxAge = 86400): bool {
        $meta = self::meta();
        return $meta['synced_at'] > 0 && (time() - $meta['synced_at']) <= $maxAge;
    }
}
