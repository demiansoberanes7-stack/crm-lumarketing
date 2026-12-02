<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Permissions {
    public const CATALOG = [
        'inventory.read' => 'Consultar inventario',
        'property.read' => 'Consultar propiedades individuales',
        'photo.read' => 'Consultar fotografías',
        'price.read' => 'Consultar precios',
        'features.read' => 'Consultar características',
        'availability.read' => 'Consultar disponibilidad',
        'advisor.read' => 'Información pública de asesores',
        'lead.create' => 'Crear prospectos (no habilitado en WordPress)',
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

    public static function granted(): array {
        return array_values(array_intersect(
            (array) (self::settings()['granted_permissions'] ?? []),
            array_keys(self::CATALOG)
        ));
    }

    /** Permiso efectivo = concedido por CRM ∩ habilitado localmente. */
    public static function enabled(): array {
        return array_values(array_intersect(
            (array) (self::settings()['enabled_permissions'] ?? []),
            self::granted()
        ));
    }

    public static function can(string $permission): bool {
        return in_array($permission, self::enabled(), true);
    }

    public static function is_connected(): bool {
        return self::settings()['connection_status'] === 'connected'
            && !empty(self::settings()['crm_base_url'])
            && !empty(self::settings()['api_key']);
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
    public static function visible_fields(): array {
        $remote = self::clean_fields((array) (self::settings()['remote_fields'] ?? []));
        $selected = self::clean_fields((array) (self::settings()['visible_fields'] ?? []));
        $fields = $remote ? array_intersect($selected, $remote) : $selected;
        if (!self::can('price.read')) $fields = array_diff($fields, ['precio', 'moneda']);
        if (!self::can('photo.read')) $fields = array_diff($fields, ['fotoPrincipal', 'galeria']);
        if (!self::can('features.read')) $fields = array_diff($fields, ['caracteristicas']);
        if (!self::can('availability.read')) $fields = array_diff($fields, ['disponibilidad', 'estado']);
        return self::clean_fields((array) $fields);
    }
}
