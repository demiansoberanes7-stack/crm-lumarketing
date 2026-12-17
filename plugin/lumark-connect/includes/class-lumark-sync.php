<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Sync {
    const OPTION = 'lumark_connect_inventory';
    const MAX_PAGES = 100;

    /** Sincroniza todos los catálogos conectados o uno identificado explícitamente. */
    public static function run(bool $manual = false, ?string $connectionId = null): array {
        if ($connectionId !== null) return self::sync_connection($connectionId, $manual);

        $results = [];
        foreach (Lumark_Connect_Permissions::connections() as $id => $connection) {
            if (($connection['connection_status'] ?? '') !== 'connected') continue;
            $results[] = self::sync_connection((string) $id, $manual);
        }
        if (!$results) return ['ok' => false, 'message' => __('No hay inventarios conectados.', 'lumark-connect'), 'count' => 0];

        $count = array_sum(array_map(static fn($result) => (int) ($result['count'] ?? 0), $results));
        $failed = array_values(array_filter($results, static fn($result) => empty($result['ok'])));
        return [
            'ok' => !$failed,
            'count' => $count,
            'message' => $failed
                ? sprintf(__('Sincronizados %d elementos; %d inventarios requieren atención.', 'lumark-connect'), $count, count($failed))
                : sprintf(__('Sincronización completada: %d elementos en %d inventarios.', 'lumark-connect'), $count, count($results)),
            'results' => $results,
        ];
    }

    private static function sync_connection(string $connectionId, bool $forceSnapshot = false): array {
        $settings = Lumark_Connect_Client::connection_settings($connectionId);
        if (!$settings || ($settings['connection_status'] ?? '') !== 'connected') {
            return ['ok' => false, 'connection_id' => $connectionId, 'message' => __('El inventario no está conectado.', 'lumark-connect'), 'count' => 0];
        }
        $nextSyncAt = (int) ($settings['next_sync_at'] ?? 0);
        if (!$forceSnapshot && $nextSyncAt > time()) {
            return ['ok' => true, 'connection_id' => $connectionId, 'message' => __('Sincronización pospuesta por reintento automático.', 'lumark-connect'), 'count' => 0, 'deferred' => true];
        }
        if (!Lumark_Connect_Permissions::can('inventory.read', $connectionId)) {
            $message = __('Sin permiso de lectura de inventario.', 'lumark-connect');
            Lumark_Connect_Permissions::update_connection($connectionId, [
                'selected' => false,
                'status_reason' => 'inventory_permission_not_granted',
                'last_error' => $message,
            ]);
            self::clear($connectionId);
            return ['ok' => false, 'connection_id' => $connectionId, 'message' => $message, 'count' => 0];
        }
        $lock = 'lumark_connect_sync_' . $connectionId;
        if (get_transient($lock)) {
            return ['ok' => false, 'connection_id' => $connectionId, 'message' => __('Ya hay una sincronización en curso.', 'lumark-connect'), 'count' => 0];
        }
        set_transient($lock, 1, 5 * MINUTE_IN_SECONDS);

        $optionName = self::option_for($connectionId);
        $cached = get_option($optionName, []);
        $capabilities = array_map('strval', (array) ($settings['capabilities'] ?? []));
        $lastFullSync = (int) ($cached['last_full_sync'] ?? 0);
        $fullSyncDue = $lastFullSync < 1 || (time() - $lastFullSync) >= DAY_IN_SECONDS;
        $fullSnapshot = $forceSnapshot || empty($cached['items']) || $fullSyncDue
            || !in_array('inventory.incremental', $capabilities, true);
        $cursor = (string) ($cached['sync_cursor'] ?? $settings['sync_cursor'] ?? '');
        if (!$fullSnapshot && (!$cursor || !strtotime($cursor))) $fullSnapshot = true;
        $sinceCursor = $cursor;

        $items = [];
        $removedIds = [];
        $offset = 0;
        $limit = 100;
        $total = 0;
        $error = '';
        $errorStatus = 0;
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $query = [
                'limit' => $limit,
                'offset' => $offset,
                'order' => 'recientes',
            ];
            if (!$fullSnapshot) $query['updatedAfter'] = $sinceCursor;
            $result = Lumark_Connect_Client::request('api/connect/v1/inventory', $query, true, (string) $settings['crm_base_url'], (string) $settings['api_key']);
            if (!$result['ok']) {
                $error = (string) $result['message'];
                $errorStatus = (int) ($result['status'] ?? 0);
                break;
            }
            $pageItems = (array) ($result['body']['data'] ?? []);
            $pagination = (array) ($result['body']['pagination'] ?? []);
            $sync = (array) ($result['body']['sync'] ?? []);
            if (!empty($sync['cursor'])) $cursor = (string) $sync['cursor'];
            foreach ((array) ($sync['removedIds'] ?? []) as $removedId) {
                if (is_string($removedId) && $removedId !== '') $removedIds[] = $removedId;
            }
            $total = (int) ($pagination['total'] ?? count($pageItems));
            foreach ($pageItems as $item) {
                if (!is_array($item)) continue;
                $items[] = self::filter((array) $item, $connectionId);
            }
            $offset += count($pageItems);
            if (empty($pagination['hasMore']) || count($pageItems) === 0) break;
        }

        if ($error !== '') {
            if (in_array($errorStatus, [401, 403], true)) {
                Lumark_Connect_Permissions::update_connection($connectionId, [
                    'connection_status' => 'disconnected',
                    'status_reason' => 'credentials_or_permission_revoked',
                    'selected' => false,
                    'last_error' => $error,
                ]);
                self::clear($connectionId);
            } else {
                self::fail($connectionId, $error);
            }
            delete_transient($lock);
            return ['ok' => false, 'connection_id' => $connectionId, 'message' => $error, 'count' => count($items)];
        }

        $now = time();
        $merged = [];
        if (!$fullSnapshot) {
            foreach ((array) ($cached['items'] ?? []) as $oldItem) {
                if (!is_array($oldItem)) continue;
                $id = (string) ($oldItem['id'] ?? '');
                if ($id !== '' && !in_array($id, $removedIds, true)) $merged[$id] = $oldItem;
            }
        }
        foreach ($items as $item) {
            $id = (string) ($item['id'] ?? '');
            if ($id !== '') $merged[$id] = $item;
        }
        $syncedItems = array_values($merged);
        // A one-minute overlap prevents changes committed while paging from falling
        // between requests; merging by CRM identifier makes the overlap harmless.
        if (!$fullSnapshot && $cursor !== '') {
            $cursorTimestamp = strtotime($cursor);
            if ($cursorTimestamp !== false) $cursor = gmdate('c', max(0, $cursorTimestamp - 60));
        }
        update_option(self::option_for($connectionId), [
            'connection_id' => $connectionId,
            'items' => $syncedItems,
            'total' => $fullSnapshot ? $total : count($syncedItems),
            'synced_at' => $now,
            'api_version' => (string) ($settings['api_version'] ?? ''),
            'sync_cursor' => $cursor,
            'last_full_sync' => $fullSnapshot ? $now : $lastFullSync,
            'mode' => $fullSnapshot ? 'snapshot' : 'incremental',
        ], false);
        self::report($settings, count($syncedItems), $now);
        Lumark_Connect_Permissions::update_connection($connectionId, [
            'connection_status' => 'connected',
            'last_sync' => $now,
            'last_success' => $now,
            'last_error' => '',
            'status_reason' => '',
            'sync_cursor' => $cursor,
            'next_sync_at' => 0,
            'failure_count' => 0,
        ]);
        delete_transient($lock);
        return [
            'ok' => true,
            'connection_id' => $connectionId,
            'count' => count($syncedItems),
            'total' => $fullSnapshot ? $total : count($syncedItems),
            'mode' => $fullSnapshot ? 'snapshot' : 'incremental',
            'message' => sprintf(__('Inventario sincronizado (%s): %d elementos.', 'lumark-connect'), $fullSnapshot ? __('completo', 'lumark-connect') : __('incremental', 'lumark-connect'), count($syncedItems)),
        ];
    }

    private static function option_for(string $connectionId): string {
        return 'lumark_connect_inventory_' . sanitize_key($connectionId);
    }

    private static function report(array $settings, int $count, int $at): void {
        $endpoint = (string) ($settings['endpoints']['report'] ?? '/api/connect/v1/report');
        wp_remote_post(rtrim((string) $settings['crm_base_url'], '/') . '/' . ltrim($endpoint, '/'), [
            'headers' => [
                'Content-Type' => 'application/json',
                'X-API-Key' => (string) $settings['api_key'],
                'User-Agent' => 'LumarkConnect/' . LUMARK_CONNECT_VERSION,
                'X-Lumark-Protocol-Version' => '1.2.0',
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

    private static function filter(array $item, string $connectionId): array {
        $out = [];
        foreach (Lumark_Connect_Permissions::visible_fields($connectionId) as $field) {
            if (array_key_exists($field, $item)) $out[$field] = $item[$field];
        }
        // Local provenance is never sent back to the CRM and lets details resolve
        // IDs that happen to be identical in two different owners' inventories.
        $out['__lumark_connection_id'] = $connectionId;
        return $out;
    }

    private static function fail(string $connectionId, string $message): void {
        $connection = Lumark_Connect_Permissions::connection($connectionId) ?? [];
        $failures = min(10, (int) ($connection['failure_count'] ?? 0) + 1);
        $backoff = min(3600, 30 * (2 ** min(7, $failures - 1)));
        Lumark_Connect_Permissions::update_connection($connectionId, [
            'last_error' => $message,
            'status_reason' => 'sync_error',
            'failure_count' => $failures,
            'next_sync_at' => time() + $backoff,
        ]);
    }

    public static function items(bool $selectedOnly = true): array {
        $items = [];
        foreach (Lumark_Connect_Permissions::connections() as $id => $connection) {
            if ($selectedOnly && empty($connection['selected'])) continue;
            if (($connection['connection_status'] ?? '') !== 'connected') continue;
            $items = array_merge($items, self::items_for_connection((string) $id));
        }
        return $items;
    }

    public static function items_for_connection(string $connectionId): array {
        $data = get_option(self::option_for($connectionId), []);
        return (array) ($data['items'] ?? []);
    }

    public static function find(string $id, ?string $connectionId = null): ?array {
        if ($connectionId !== null) {
            $connection = Lumark_Connect_Permissions::connection($connectionId);
            if (!$connection || empty($connection['selected']) || ($connection['connection_status'] ?? '') !== 'connected') return null;
            if (!Lumark_Connect_Permissions::can('property.read', $connectionId)) return null;
            foreach (self::items_for_connection($connectionId) as $item) {
                if ((string) ($item['id'] ?? '') === $id) return (array) $item;
            }
            return null;
        }
        foreach (self::items() as $item) {
            if ((string) ($item['id'] ?? '') === $id) return (array) $item;
        }
        return null;
    }

    public static function meta(?string $connectionId = null, bool $selectedOnly = true): array {
        if ($connectionId !== null) {
            $data = get_option(self::option_for($connectionId), []);
            return ['total' => (int) ($data['total'] ?? 0), 'synced_at' => (int) ($data['synced_at'] ?? 0)];
        }
        $total = 0;
        $syncedAt = 0;
        foreach (Lumark_Connect_Permissions::connections() as $id => $connection) {
            if ($selectedOnly && empty($connection['selected'])) continue;
            $meta = self::meta((string) $id);
            $total += $meta['total'];
            $syncedAt = max($syncedAt, $meta['synced_at']);
        }
        return ['total' => $total, 'synced_at' => $syncedAt];
    }

    public static function clear(?string $connectionId = null): void {
        if ($connectionId !== null) {
            delete_option(self::option_for($connectionId));
            delete_transient('lumark_connect_sync_' . $connectionId);
            return;
        }
        foreach (Lumark_Connect_Permissions::connections() as $id => $_connection) self::clear((string) $id);
        update_option(self::OPTION, ['items' => [], 'total' => 0, 'synced_at' => 0]);
    }

    public static function is_fresh(int $maxAge = 86400): bool {
        $connections = array_filter(Lumark_Connect_Permissions::connections(), static fn($c) => !empty($c['selected']));
        if (!$connections) return false;
        foreach ($connections as $id => $_connection) {
            $meta = self::meta((string) $id);
            if ($meta['synced_at'] < 1 || (time() - $meta['synced_at']) > $maxAge) return false;
        }
        return true;
    }
}
