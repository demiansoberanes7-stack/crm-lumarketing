<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Permissions {
    public const CONNECTIONS_OPTION = 'lumark_connect_connections';
    public const CATALOG = [
        'inventory.read' => 'Consultar inventario',
        'property.read' => 'Consultar propiedades individuales',
        'photo.read' => 'Consultar fotografías',
        'price.read' => 'Consultar precios',
        'features.read' => 'Consultar características',
        'availability.read' => 'Consultar disponibilidad',
        'advisor.read' => 'Información pública de asesores',
        'lead.create' => 'Enviar al CRM los formularios de prospectos',
        'record.update' => 'Actualizar registros (no habilitado)',
        'record.delete' => 'Eliminar registros (no habilitado)',
        'webhook.receive' => 'Recibir eventos firmados',
    ];

    public const DESCRIPTIONS = [
        'inventory.read' => 'Permite mostrar los productos o propiedades autorizados en la integración.',
        'price.read' => 'Muestra precio y moneda en tarjetas y fichas.',
        'photo.read' => 'Muestra fotografías y galerías.',
        'features.read' => 'Muestra recámaras, baños, superficie y amenidades.',
        'availability.read' => 'Muestra la disponibilidad de cada elemento del inventario.',
        'lead.create' => 'Permite que el formulario público registre solicitudes. Se activa en el CRM con «Recibir datos desde WordPress».',
        'webhook.receive' => 'Permite al CRM notificar cambios al sitio.',
    ];

    /** Identificadores exactos de la API. Nunca se normalizan a minúsculas. */
    public const FIELDS = [
        'id', 'name', 'descripcion', 'tipo', 'estado', 'precio', 'moneda',
        'caracteristicas', 'fotoPrincipal', 'galeria', 'disponibilidad', 'destacada',
    ];

    public const FIELD_LABELS = [
        'id' => 'Identificador',
        'name' => 'Título',
        'descripcion' => 'Descripción',
        'tipo' => 'Tipo de inventario',
        'estado' => 'Estado',
        'precio' => 'Precio',
        'moneda' => 'Moneda',
        'caracteristicas' => 'Características',
        'fotoPrincipal' => 'Fotografía principal',
        'galeria' => 'Galería',
        'disponibilidad' => 'Disponibilidad',
        'destacada' => 'Destacada',
    ];

    public const PRIVATE_FIELDS = [
        'cost', 'costSummary', 'commission', 'owner', 'documents', 'internalNotes', 'organizationId', 'userId',
    ];

    public const EVENTS = [
        'propiedad.creada', 'propiedad.actualizada', 'propiedad.eliminada',
        'precio.cambiado', 'disponibilidad.cambiada', 'fotos.cambiadas',
        'propiedad.publicada', 'propiedad.despublicada',
        'permisos.cambiados', 'integracion.revocada', 'webhook.prueba',
    ];

    public static function settings(): array {
        return get_option('lumark_connect_settings', []);
    }

    /** Connected instances are kept separately so each owner's key and consent stay scoped. */
    public static function connections(): array {
        $stored = get_option(self::CONNECTIONS_OPTION, null);
        if (is_array($stored) && $stored) return $stored;

        $legacy = self::settings();
        if (($legacy['connection_status'] ?? '') !== 'connected'
            || empty($legacy['crm_base_url']) || empty($legacy['api_key'])) return [];

        $publicId = (string) ($legacy['integration_public_id'] ?? '');
        $id = substr(hash('sha256', strtolower((string) $legacy['crm_base_url']) . '|' . $publicId), 0, 24);
        $items = (array) (get_option('lumark_connect_inventory', [])['items'] ?? []);
        foreach ($items as &$item) $item['__lumark_connection_id'] = $id;
        unset($item);
        update_option('lumark_connect_inventory_' . $id, [
            'items' => $items,
            'total' => (int) (get_option('lumark_connect_inventory', [])['total'] ?? count($items)),
            'synced_at' => (int) (get_option('lumark_connect_inventory', [])['synced_at'] ?? 0),
            'api_version' => (string) ($legacy['api_version'] ?? ''),
        ], false);
        delete_option('lumark_connect_inventory');

        $connection = [
            'id' => $id,
            'public_id' => $publicId,
            'crm_base_url' => (string) $legacy['crm_base_url'],
            'api_key_cipher' => Lumark_Connect_Client::protect((string) $legacy['api_key']),
            'crm_name' => (string) ($legacy['crm_name'] ?? 'Lumark CRM'),
            'crm_organization_name' => (string) ($legacy['crm_organization_name'] ?? ''),
            'crm_business_name' => (string) ($legacy['crm_business_name'] ?? ''),
            'api_version' => (string) ($legacy['api_version'] ?? ''),
            'endpoints' => (array) ($legacy['endpoints'] ?? []),
            'granted_permissions' => (array) ($legacy['granted_permissions'] ?? []),
            'enabled_permissions' => (array) ($legacy['enabled_permissions'] ?? []),
            'remote_fields' => (array) ($legacy['remote_fields'] ?? []),
            'visible_fields' => (array) ($legacy['visible_fields'] ?? []),
            'selected' => true,
            'connection_status' => 'connected',
            'status_reason' => (string) ($legacy['status_reason'] ?? ''),
            'last_success' => (int) ($legacy['last_success'] ?? 0),
            'last_sync' => (int) ($legacy['last_sync'] ?? 0),
            'last_error' => (string) ($legacy['last_error'] ?? ''),
            'webhook_status' => (string) ($legacy['webhook_status'] ?? 'pending'),
            'webhook_secret' => (string) ($legacy['webhook_secret'] ?? ''),
            'webhook_events' => (array) ($legacy['webhook_events'] ?? self::EVENTS),
            'added_at' => time(),
        ];
        update_option(self::CONNECTIONS_OPTION, [$id => $connection], false);
        $legacy['api_key'] = '';
        update_option('lumark_connect_settings', $legacy, false);
        return [$id => $connection];
    }

    public static function connection(string $id): ?array {
        $connections = self::connections();
        return isset($connections[$id]) && is_array($connections[$id]) ? $connections[$id] : null;
    }

    public static function update_connection(string $id, array $changes): void {
        $connections = self::connections();
        if (!isset($connections[$id])) return;
        $connections[$id] = array_merge($connections[$id], $changes);
        update_option(self::CONNECTIONS_OPTION, $connections, false);
    }

    public static function remove_connection(string $id): void {
        $connections = self::connections();
        unset($connections[$id]);
        update_option(self::CONNECTIONS_OPTION, $connections, false);
        delete_option('lumark_connect_inventory_' . sanitize_key($id));
    }

    public static function granted(?string $connectionId = null): array {
        $settings = $connectionId ? (self::connection($connectionId) ?? []) : self::settings();
        return array_values(array_intersect(
            (array) ($settings['granted_permissions'] ?? []),
            array_keys(self::CATALOG)
        ));
    }

    /** Permiso efectivo = concedido por CRM ∩ habilitado localmente. */
    public static function enabled(?string $connectionId = null): array {
        $settings = $connectionId ? (self::connection($connectionId) ?? []) : self::settings();
        return array_values(array_intersect(
            (array) ($settings['enabled_permissions'] ?? []),
            self::granted($connectionId)
        ));
    }

    /** Lo recién concedido entra encendido; lo que el sitio había apagado sigue apagado. */
    public static function merge_enabled(array $connection, array $granted): array {
        if (!isset($connection['enabled_permissions'])) return $granted;
        $known = (array) ($connection['granted_permissions'] ?? []);
        return array_values(array_unique(array_merge(
            array_intersect((array) $connection['enabled_permissions'], $granted),
            array_diff($granted, $known)
        )));
    }

    public static function can(string $permission, ?string $connectionId = null): bool {
        return in_array($permission, self::enabled($connectionId), true);
    }

    public static function is_connected(): bool {
        foreach (self::connections() as $connection) {
            if (($connection['connection_status'] ?? '') === 'connected'
                && !empty($connection['crm_base_url']) && !empty($connection['api_key_cipher'])) return true;
        }
        return false;
    }

    public static function can_write(): bool {
        return false;
    }

    public static function clean_fields(array $value): array {
        $out = [];
        foreach ($value as $field) {
            $field = (string) $field;
            if (in_array($field, self::FIELDS, true)) $out[] = $field;
        }
        return array_values(array_unique($out));
    }

    /** Campos que realmente pueden renderizarse con los permisos efectivos. */
    public static function visible_fields(?string $connectionId = null): array {
        $settings = $connectionId ? (self::connection($connectionId) ?? []) : self::settings();
        $remote = self::clean_fields((array) ($settings['remote_fields'] ?? []));
        $selected = self::clean_fields((array) ($settings['visible_fields'] ?? []));
        $fields = $remote ? array_intersect($selected, $remote) : $selected;
        if (!self::can('price.read', $connectionId)) $fields = array_diff($fields, ['precio', 'moneda']);
        if (!self::can('photo.read', $connectionId)) $fields = array_diff($fields, ['fotoPrincipal', 'galeria']);
        if (!self::can('features.read', $connectionId)) $fields = array_diff($fields, ['caracteristicas']);
        if (!self::can('availability.read', $connectionId)) $fields = array_diff($fields, ['disponibilidad', 'estado']);
        return self::clean_fields((array) $fields);
    }
}
