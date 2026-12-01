<?php
if (!defined('ABSPATH')) exit;

final class Lumark_Connect_Permissions {
    public const CATALOG = [
        'inventory.read' => 'Lectura de inventario',
        'property.read' => 'Lectura de propiedades individuales',
        'photo.read' => 'Lectura de fotografías',
        'price.read' => 'Lectura de precios',
        'features.read' => 'Lectura de características',
        'availability.read' => 'Lectura de disponibilidad',
        'advisor.read' => 'Información pública de asesores',
        'lead.create' => 'Creación de prospectos (deshabilitado en WordPress)',
        'record.update' => 'Actualización de registros (deshabilitado)',
        'record.delete' => 'Eliminación de registros (deshabilitado)',
        'webhook.receive' => 'Recepción de webhooks',
    ];

    public const WRITE_PERMISSIONS = ['lead.create', 'record.update', 'record.delete'];

    public const FIELDS = [
        'id', 'name', 'descripcion', 'tipo', 'estado', 'precio', 'moneda',
        'caracteristicas', 'fotoPrincipal', 'galeria', 'disponibilidad', 'destacada',
    ];

    public const PRIVATE_FIELDS = [
        'cost', 'costSummary', 'commission', 'owner', 'documents',
        'internalNotes', 'organizationId', 'userId',
    ];

    public const EVENTS = [
        'propiedad.creada', 'propiedad.actualizada', 'propiedad.eliminada',
        'precio.cambiado', 'disponibilidad.cambiada', 'fotos.cambiadas',
        'propiedad.publicada', 'propiedad.despublicada', 'webhook.prueba',
    ];

    public static function settings(): array {
        return get_option('lumark_connect_settings', []);
    }

    public static function granted(): array {
        return (array) (self::settings()['granted_permissions'] ?? []);
    }

    public static function enabled(): array {
        $granted = self::granted();
        $enabled = (array) (self::settings()['enabled_permissions'] ?? []);
        return array_values(array_intersect($enabled, $granted, array_keys(self::CATALOG)));
    }

    public static function can(string $permission): bool {
        return in_array($permission, self::enabled(), true);
    }

    /** WordPress nunca activa permisos de escritura: el CRM los conserva. */
    public static function can_write(): bool {
        return false;
    }

    public static function visible_fields(): array {
        $allowed = array_intersect(
            (array) (self::settings()['visible_fields'] ?? []),
            self::FIELDS
        );
        if (in_array('price.read', self::enabled(), true)) $allowed[] = 'precio';
        else $allowed = array_diff($allowed, ['precio']);
        if (in_array('photo.read', self::enabled(), true)) {
            $allowed[] = 'fotoPrincipal';
            $allowed[] = 'galeria';
        } else {
            $allowed = array_diff($allowed, ['fotoPrincipal', 'galeria']);
        }
        if (!in_array('features.read', self::enabled(), true)) $allowed = array_diff($allowed, ['caracteristicas']);
        if (!in_array('availability.read', self::enabled(), true)) $allowed = array_diff($allowed, ['disponibilidad']);
        return array_values(array_unique($allowed));
    }
}
