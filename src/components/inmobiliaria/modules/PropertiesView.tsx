import React, { useMemo, useState } from 'react';
import {
  Bath,
  BedDouble,
  Building2,
  Calendar,
  Car,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  FileDown,
  LayoutGrid,
  MapPin,
  Maximize2,
  Plus,
  SlidersHorizontal,
  Table as TableIcon,
  Users,
} from 'lucide-react';
import type {
  Advisor,
  Currency,
  Lead,
  ListingStatus,
  OperationType,
  Property,
  PropertyListingInput,
  PropertySaveData,
  PropertyStatus,
  PropertyType,
  RoleId,
  RolePermissionsMatrix,
  Visit,
} from '@/types/crm';
import {
  formatMoney,
  mapStatusToFrontend,
  parseMoneyToCents,
  primaryListing,
} from '@/lib/crm/property-mapping';
import {
  canEditProperty,
  filterProperties,
  hasPermission,
  type PropertyFilterCriteria,
} from '@/lib/crm/crmLogic';
import {
  DEFAULT_PROPERTY_CARD_CONFIG,
  PropertyCard,
  PropertyThumbnail,
  type PropertyCardConfig,
} from '@/components/inmobiliaria/ui/PropertyCard';
import { PropertyGallery } from '@/components/inmobiliaria/ui/PropertyGallery';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/inmobiliaria/ui/StatusBadge';
import {
  DataTable,
  DropdownSelect,
  EmptyState,
  FilterPanel,
  Modal,
  SearchInput,
  type ColumnDef,
} from '@/components/inmobiliaria/ui/Primitives';

export interface PropertiesViewProps {
  properties: Property[];
  advisors: Advisor[];
  leads: Lead[];
  visits: Visit[];
  activeRole: RoleId;
  activeAdvisorId: string;
  rolePermissions: RolePermissionsMatrix;
  sessionReady: boolean;
  propertiesLoading: boolean;
  propertiesError: string | null;
  parties: Array<{ id: string; name: string; kind: 'fisica' | 'moral' }>;
  partiesLoading: boolean;
  selectedProperty: Property | null;
  onSelectProperty: (prop: Property | null) => void;
  formModalOpen: boolean;
  editingProperty: Property | null;
  onOpenCreateForm: () => void;
  onOpenEditForm: (prop: Property) => void;
  onCloseFormModal: () => void;
  onSaveProperty: (data: PropertySaveData, existingId?: string) => Promise<void>;
  onDeletePhoto: (propertyId: string, photoId: string) => Promise<void>;
  onAssignOwner: (propertyId: string, owner: { parteId: string; ownershipPercent: number | null; validFrom: string | null; validTo: string | null }) => Promise<void>;
  onRemoveOwner: (propertyId: string, parteId: string) => Promise<void>;
  onCreateParty: (name: string, kind: 'fisica' | 'moral') => Promise<void>;
  onRefreshProperties: () => Promise<void>;
  onNotify: (title: string, description?: string) => void;
}

const DEFAULT_FILTERS: PropertyFilterCriteria = {
  query: '',
  operation: 'Todas',
  type: 'Todos',
  city: 'Todas',
  neighborhood: 'Todas',
  status: 'Todos',
  advisorId: 'Todos',
  currency: 'MXN',
  sortBy: 'recent',
};

const PAGE_SIZE = 6;

export const PropertiesView: React.FC<PropertiesViewProps> = ({
  properties,
  advisors,
  leads,
  visits,
  activeRole,
  activeAdvisorId,
  rolePermissions,
  sessionReady,
  propertiesLoading,
  propertiesError,
  parties,
  partiesLoading,
  selectedProperty,
  onSelectProperty,
  formModalOpen,
  editingProperty,
  onOpenCreateForm,
  onOpenEditForm,
  onCloseFormModal,
  onSaveProperty,
  onDeletePhoto,
  onAssignOwner,
  onRemoveOwner,
  onCreateParty,
  onRefreshProperties,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [showFilters, setShowFilters] = useState(true);
  const [showCardConfig, setShowCardConfig] = useState(false);
  const [cardConfig, setCardConfig] = useState<Required<PropertyCardConfig>>(DEFAULT_PROPERTY_CARD_CONFIG);
  const [filters, setFilters] = useState<PropertyFilterCriteria>(DEFAULT_FILTERS);
  const [page, setPage] = useState(1);
  const [bookmarks, setBookmarks] = useState<Record<string, boolean>>({});

  const canCreate = hasPermission(rolePermissions, activeRole, 'propiedades', 'create');

  const cities = useMemo(
    () => Array.from(new Set(properties.map((p) => p.city))).sort(),
    [properties],
  );
  const neighborhoods = useMemo(() => {
    const base =
      filters.city === 'Todas'
        ? properties
        : properties.filter((p) => p.city === filters.city);
    return Array.from(new Set(base.map((p) => p.neighborhood))).sort();
  }, [properties, filters.city]);

  const filtered = useMemo(
    () => filterProperties(properties, filters, activeRole, activeAdvisorId),
    [properties, filters, activeRole, activeAdvisorId],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleToggleBookmark = (id: string) => {
    setBookmarks((prev) => {
      const next = !prev[id];
      onNotify(next ? 'Propiedad guardada' : 'Propiedad removida de guardados');
      return { ...prev, [id]: next };
    });
  };

  const updateFilter = <K extends keyof PropertyFilterCriteria>(
    key: K,
    val: PropertyFilterCriteria[K],
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: val,
      ...(key === 'city' ? { neighborhood: 'Todas' } : {}),
    }));
    setPage(1);
  };

  const tableColumns: ColumnDef<Property>[] = [
    {
      key: 'title',
      header: 'Propiedad',
      render: (prop) => (
        <div className="flex min-w-0 items-center gap-3">
          <PropertyThumbnail
            src={prop.photos[0]?.url ?? prop.images[0]}
            title={prop.title}
            className="h-11 w-16 rounded-lg"
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onSelectProperty(prop)}
              className="block max-w-full truncate text-left text-xs font-semibold text-foreground transition-colors hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {prop.title}
            </button>
            <p className="mt-0.5 font-mono text-[11px] text-text-3 tabular-nums">
              {prop.code} · {prop.type}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'operation',
      header: 'Operación',
      render: (prop) => (
        <span className="text-xs font-semibold text-primary-text">
          {Array.from(new Set(prop.listings.map((listing) => listing.operation))).join(' · ')}
        </span>
      ),
    },
    {
      key: 'location',
      header: 'Ubicación',
      render: (prop) => (
        <span className="text-xs text-text-2">
          {prop.neighborhood}, {prop.city}
        </span>
      ),
    },
    {
      key: 'area',
      header: 'Superficie',
      align: 'right',
      render: (prop) => <span className="text-xs font-medium">{prop.areaM2} m²</span>,
    },
    {
      key: 'price',
      header: 'Precio',
      align: 'right',
      render: (prop) => {
        const listing = primaryListing(prop);
        return (
          <span className="text-xs font-bold text-foreground tabular-nums">
            {listing ? formatMoney(listing.priceCents, listing.currency) : 'Sin precio'}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Estatus',
      render: (prop) => <StatusBadge status={prop.status} />,
    },
    {
      key: 'advisor',
      header: 'Asesor',
      render: (prop) => {
        const names = prop.assignments.map((assignment) => assignment.name);
        return <span className="text-xs text-text-2">{names.join(', ') || 'Sin asignar'}</span>;
      },
    },
    {
      key: 'actions',
      header: 'Acciones',
      align: 'right',
      render: (prop) => {
        const editable = canEditProperty(prop, activeRole, activeAdvisorId, rolePermissions);
        return (
          <div className="inline-flex items-center justify-end gap-1.5">
            {editable && (
              <button
                type="button"
                onClick={() => onOpenEditForm(prop)}
                aria-label={`Editar ${prop.title}`}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-strong bg-card px-2.5 text-[11px] font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Edit3 className="h-3 w-3" aria-hidden="true" />
                <span>Editar</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectProperty(prop)}
              aria-label={`Ver ficha de ${prop.title}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <Eye className="h-3 w-3" aria-hidden="true" />
              <span>Ver</span>
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="ui-panel flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <SearchInput
            value={filters.query}
            onChange={(q) => updateFilter('query', q)}
            placeholder="Buscar por título, código, ciudad o colonia..."
            ariaLabel="Buscar propiedades"
            className="w-full sm:w-72"
          />

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showFilters
                ? 'border-primary-soft bg-primary-tint text-primary-text'
                : 'border-border-strong bg-card text-text-2 hover:bg-hover hover:text-foreground'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Filtros</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCardConfig((v) => !v)}
            aria-expanded={showCardConfig}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Personalizar tarjetas</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Cambiar vista de propiedades"
            className="inline-flex items-center rounded-lg border border-border bg-panel p-1"
          >
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-label="Vista de tarjetas"
              aria-pressed={viewMode === 'cards'}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === 'cards'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-text-2 hover:bg-hover hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tarjetas</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Vista de tabla"
              aria-pressed={viewMode === 'table'}
              className={`inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === 'table'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-text-2 hover:bg-hover hover:text-foreground'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tabla</span>
            </button>
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={onOpenCreateForm}
              disabled={!sessionReady}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3.5 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Registrar propiedad</span>
            </button>
          )}
        </div>
      </div>

      {/* Card Configurator (demonstrates configurable PropertyCard) */}
      {showCardConfig && (
        <div className="ui-panel border-primary-soft bg-primary-tint p-4">
          <p className="mb-2.5 text-xs font-semibold text-foreground">
            Campos visibles en el componente reutilizable PropertyCard:
          </p>
          <div className="flex flex-wrap gap-3">
            {(
              [
                ['showImage', 'Fotografía'],
                ['showPrice', 'Precio y moneda'],
                ['showType', 'Tipo de inmueble'],
                ['showOperation', 'Operación'],
                ['showLocation', 'Ubicación'],
                ['showSpecs', 'Superficie y recámaras'],
                ['showStatus', 'Estatus'],
                ['showAdvisor', 'Asesor'],
                ['showTags', 'Etiquetas'],
                ['showQuickActions', 'Acciones rápidas'],
              ] as [keyof PropertyCardConfig, string][]
            ).map(([key, label]) => (
              <label key={key} className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-text-2">
                <input
                  type="checkbox"
                  checked={cardConfig[key]}
                  onChange={() =>
                    setCardConfig((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                  className="h-4 w-4 rounded border-border-strong accent-primary"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Advanced Filters */}
      {showFilters && (
        <FilterPanel
          onReset={() => {
            setFilters(DEFAULT_FILTERS);
            setPage(1);
          }}
        >
          <DropdownSelect
            label="Operación"
            value={filters.operation}
            onChange={(v) => updateFilter('operation', v as 'Todas' | OperationType)}
            options={[
              { value: 'Todas', label: 'Venta y Renta' },
              { value: 'Venta', label: 'Venta' },
              { value: 'Renta', label: 'Renta' },
            ]}
          />
          <DropdownSelect
            label="Tipo de inmueble"
            value={filters.type}
            onChange={(v) => updateFilter('type', v as 'Todos' | PropertyType)}
            options={[
              { value: 'Todos', label: 'Todos los tipos' },
              { value: 'Casa', label: 'Casa' },
              { value: 'Departamento', label: 'Departamento' },
              { value: 'Terreno', label: 'Terreno' },
              { value: 'Local', label: 'Local comercial' },
            ]}
          />
          <DropdownSelect
            label="Ciudad"
            value={filters.city}
            onChange={(v) => updateFilter('city', v)}
            options={[
              { value: 'Todas', label: 'Todas las ciudades' },
              ...cities.map((c) => ({ value: c, label: c })),
            ]}
          />
          <DropdownSelect
            label="Colonia"
            value={filters.neighborhood}
            onChange={(v) => updateFilter('neighborhood', v)}
            options={[
              { value: 'Todas', label: 'Todas las colonias' },
              ...neighborhoods.map((n) => ({ value: n, label: n })),
            ]}
          />
          <DropdownSelect
            label="Estatus"
            value={filters.status}
            onChange={(v) => updateFilter('status', v as 'Todos' | PropertyStatus)}
            options={[
              { value: 'Todos', label: 'Todos los estatus' },
              { value: 'Disponible', label: 'Disponible' },
              { value: 'Apartada', label: 'Apartada' },
              { value: 'Vendida', label: 'Vendida' },
              { value: 'Rentada', label: 'Rentada' },
              { value: 'Borrador', label: 'Borrador' },
              { value: 'Retirada', label: 'Retirada' },
            ]}
          />
          <DropdownSelect
            label="Asesor / Orden"
            value={filters.advisorId}
            onChange={(v) => updateFilter('advisorId', v)}
            options={[
              { value: 'Todos', label: 'Todos los asesores' },
              ...advisors.map((a) => ({ value: a.id, label: a.name })),
            ]}
          />

          <DropdownSelect
            label="Moneda del filtro"
            value={filters.currency ?? 'MXN'}
            onChange={(v) => updateFilter('currency', v as Currency)}
            options={[
              { value: 'MXN', label: 'MXN — Peso mexicano' },
              { value: 'USD', label: 'USD — Dólar' },
            ]}
          />

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-text-3">
              Precio mínimo ({filters.currency ?? 'MXN'})
            </span>
            <input
              type="number"
              min={0}
              placeholder="Ej. 30000"
              value={filters.minPrice ?? ''}
              onChange={(e) =>
                updateFilter('minPrice', e.target.value ? Number(e.target.value) : undefined)
              }
              className="ui-control h-9 text-xs tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-text-3">
              Precio máximo ({filters.currency ?? 'MXN'})
            </span>
            <input
              type="number"
              min={0}
              placeholder="Ej. 15000000"
              value={filters.maxPrice ?? ''}
              onChange={(e) =>
                updateFilter('maxPrice', e.target.value ? Number(e.target.value) : undefined)
              }
              className="ui-control h-9 text-xs tabular-nums"
            />
          </label>

          <DropdownSelect
            label="Ordenar por"
            value={filters.sortBy}
            onChange={(v) => updateFilter('sortBy', v as PropertyFilterCriteria['sortBy'])}
            options={[
              { value: 'recent', label: 'Más recientes' },
              { value: 'price-desc', label: 'Mayor precio' },
              { value: 'price-asc', label: 'Menor precio' },
              { value: 'area-desc', label: 'Mayor superficie' },
            ]}
          />
        </FilterPanel>
      )}

      {/* Results Header */}
      <div className="flex items-center justify-between text-xs text-text-3">
        <span className="tabular-nums">
          Mostrando <strong className="text-foreground">{paginated.length}</strong> de{' '}
          <strong className="text-foreground">{filtered.length}</strong> inmuebles
        </span>
        {activeRole === 'asesor' && (
          <span>Visualizando catálogo activo y tus propiedades asignadas</span>
        )}
      </div>

      {/* Catalog Content */}
      {propertiesLoading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-label="Cargando propiedades" aria-busy="true">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
              <div className="ui-skeleton aspect-[4/3] rounded-none border-0 sm:aspect-[16/10]" />
              <div className="space-y-3 p-4">
                <div className="ui-skeleton h-3 w-2/5 rounded-md" />
                <div className="ui-skeleton h-5 w-4/5 rounded-md" />
                <div className="ui-skeleton h-6 w-1/2 rounded-md" />
                <div className="ui-skeleton h-3 w-3/4 rounded-md" />
                <div className="flex gap-2 border-t border-border pt-3">
                  <div className="ui-skeleton h-4 flex-1 rounded-md" />
                  <div className="ui-skeleton h-4 flex-1 rounded-md" />
                  <div className="ui-skeleton h-4 flex-1 rounded-md" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : propertiesError ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="No se pudo cargar el inventario"
          description={propertiesError}
          actionLabel="Reintentar"
          onAction={() => void onRefreshProperties()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-6 w-6" />}
          title="Sin propiedades coincidentes"
          description="Ningún inmueble coincide con los criterios seleccionados. Limpia los filtros o registra una nueva propiedad."
          actionLabel="Restablecer filtros"
          onAction={() => setFilters(DEFAULT_FILTERS)}
        />
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {paginated.map((prop) => (
            <PropertyCard
              key={prop.id}
              property={prop}
              advisor={advisors.find((a) => a.id === prop.advisorId)}
              config={cardConfig}
              canEdit={canEditProperty(prop, activeRole, activeAdvisorId, rolePermissions)}
              isBookmarked={Boolean(bookmarks[prop.id])}
              onSelect={onSelectProperty}
              onEdit={onOpenEditForm}
              onBookmark={handleToggleBookmark}
            />
          ))}
        </div>
      ) : (
        <DataTable
          columns={tableColumns}
          rows={paginated}
          keyExtractor={(p) => p.id}
        />
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between border-t border-border pt-4">
          <span className="text-xs text-text-3 tabular-nums">
            Página {safePage} de {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Página anterior"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Página siguiente"
              className="inline-flex h-9 items-center gap-1 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Siguiente</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Property Detail Modal */}
      {selectedProperty && (
        <Modal
          open={Boolean(selectedProperty)}
          onClose={() => onSelectProperty(null)}
          title={selectedProperty.title}
          subtitle={`${selectedProperty.code} · ${selectedProperty.type} · ${selectedProperty.neighborhood}, ${selectedProperty.city}`}
          size="xl"
        >
          <PropertyDetailContent
            property={selectedProperty}
            advisor={advisors.find((a) => a.id === selectedProperty.assignments[0]?.userId)}
            relatedLeads={leads.filter((l) => l.propertyId === selectedProperty.id)}
            relatedVisits={visits.filter((v) => v.propertyId === selectedProperty.id)}
            canEdit={canEditProperty(selectedProperty, activeRole, activeAdvisorId, rolePermissions)}
            onDeletePhoto={(photoId) => onDeletePhoto(selectedProperty.id, photoId)}
            onEdit={() => {
              const target = selectedProperty;
              onSelectProperty(null);
              onOpenEditForm(target);
            }}
          />
        </Modal>
      )}

      {/* Property Create / Edit Modal */}
      {formModalOpen && (
        <Modal
          open={formModalOpen}
          onClose={onCloseFormModal}
          title={editingProperty ? `Editar ${editingProperty.title}` : 'Registrar nueva propiedad'}
          subtitle="Los datos se guardan en PostgreSQL. Una propiedad puede tener publicaciones independientes de venta y renta."
          size="lg"
        >
          <PropertyForm
            initial={editingProperty}
            advisors={advisors}
            canAdminister={activeRole === 'administrador'}
            sessionReady={sessionReady}
            parties={parties}
            partiesLoading={partiesLoading}
            onAssignOwner={onAssignOwner}
            onRemoveOwner={onRemoveOwner}
            onCreateParty={onCreateParty}
            onCancel={onCloseFormModal}
            onSave={onSaveProperty}
          />
        </Modal>
      )}
    </div>
  );
};

/* -------------------- Property Detail Subview -------------------- */
const PropertyDetailContent: React.FC<{
  property: Property;
  advisor?: Advisor;
  relatedLeads: Lead[];
  relatedVisits: Visit[];
  canEdit: boolean;
  onEdit: () => void;
  onDeletePhoto: (photoId: string) => Promise<void>;
}> = ({ property, advisor, relatedLeads, relatedVisits, canEdit, onEdit, onDeletePhoto }) => (
  <div className="space-y-6">
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <PropertyGallery
          images={property.images}
          photos={property.photos}
          title={property.title}
          canDelete={canEdit}
          onDeletePhoto={onDeletePhoto}
        />
      </div>

      <div className="flex flex-col justify-between space-y-4 lg:col-span-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge status={property.status} size="md" />
            <span className="text-xs font-medium text-text-3 tabular-nums">
              {property.viewsCount} visualizaciones
            </span>
          </div>

          <div>
            <h4 className="mb-2 text-xs font-semibold text-foreground">Publicaciones</h4>
            <div className="space-y-2">
              {property.listings.map((listing) => (
                <div key={listing.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-subtle px-3 py-2.5">
                  <div>
                    <p className="text-sm font-bold text-foreground tabular-nums">
                      {formatMoney(listing.priceCents, listing.currency)}
                      {listing.operation === 'Renta' && <span className="ml-1 text-xs font-normal text-text-3">/ mes</span>}
                    </p>
                    <p className="text-[11px] text-text-3">{listing.operation}</p>
                  </div>
                  <StatusBadge status={mapStatusToFrontend(listing.status)} />
                </div>
              ))}
              {property.listings.length === 0 && <p className="text-xs text-text-3">Sin publicaciones registradas.</p>}
            </div>
          </div>

          <div>
            <p className="mt-1 flex items-start gap-1.5 text-xs text-text-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
              <span>{property.address}</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-border bg-subtle p-3 tabular-nums">
            <div className="flex items-center gap-2 text-xs">
              <Maximize2 className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span><strong>{property.areaM2} m²</strong> superficie</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <BedDouble className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span><strong>{property.bedrooms}</strong> recámaras</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Bath className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span><strong>{property.bathrooms}</strong> baños</span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <Car className="h-4 w-4 text-primary-text" aria-hidden="true" />
              <span><strong>{property.parking}</strong> estacionamientos</span>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-foreground">Descripción</h4>
            <p className="mt-1 text-xs leading-relaxed text-text-2">
              {property.description}
            </p>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-foreground">Características</h4>
            {property.amenities.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {property.amenities.map((amenity) => (
                  <span key={amenity} className="inline-flex items-center gap-1 rounded-md border border-border bg-subtle px-2 py-1 text-[11px] font-medium text-text-2">
                    <span className="status-dot bg-success" aria-hidden="true" />
                    {amenity}
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-text-3">Sin características registradas.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          {advisor && (
            <div className="flex items-center gap-2.5">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold text-overlay-foreground"
                style={{ backgroundColor: advisor.avatarColor }}
              >
                {advisor.avatarInitials}
              </span>
              <div>
                <p className="text-xs font-semibold text-foreground">
                  {advisor.name}
                </p>
                <p className="text-[11px] text-text-3">Asesor responsable</p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/propiedades/${property.id}/ficha-pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-card px-3 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Descargar Ficha PDF</span>
            </a>
            {canEdit && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar ficha</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>

    {/* Map preview + Related Leads + Visits + Activity */}
    <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 md:grid-cols-3">
      <div className="ui-panel p-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <MapPin className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
            <span>Ubicación geográfica</span>
          </h4>
          {property.coordinates && (
            <a
              href={`https://www.openstreetmap.org/?mlat=${property.coordinates.lat}&mlon=${property.coordinates.lng}#map=16/${property.coordinates.lat}/${property.coordinates.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] font-medium text-primary-text hover:underline"
            >
              Abrir mapa
            </a>
          )}
        </div>
        {property.coordinates ? (
          <div className="mt-2.5 overflow-hidden rounded-lg border border-border">
            <iframe
              title={`Mapa de ${property.title}`}
              className="h-28 w-full border-0"
              loading="lazy"
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${(property.coordinates.lng - 0.008).toFixed(5)}%2C${(property.coordinates.lat - 0.005).toFixed(5)}%2C${(property.coordinates.lng + 0.008).toFixed(5)}%2C${(property.coordinates.lat + 0.005).toFixed(5)}&layer=mapnik&marker=${property.coordinates.lat.toFixed(5)}%2C${property.coordinates.lng.toFixed(5)}`}
            />
            <div className="flex items-center justify-between border-t border-border bg-subtle px-2.5 py-1.5">
              <span className="truncate text-[11px] font-medium text-text-2">
                {property.neighborhood}, {property.city}
              </span>
              <span className="font-mono text-[10px] text-text-3 tabular-nums">
                {property.coordinates.lat.toFixed(4)}, {property.coordinates.lng.toFixed(4)}
              </span>
            </div>
          </div>
        ) : (
          <p className="mt-3 text-xs text-text-3">
            No se han registrado coordenadas para esta propiedad.
          </p>
        )}
      </div>

      <div className="ui-panel p-4">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Users className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
          <span>Prospectos interesados ({relatedLeads.length})</span>
        </h4>
        <ul className="mt-2.5 space-y-2">
          {relatedLeads.length === 0 ? (
            <li className="text-xs text-text-3">Sin prospectos asociados aún.</li>
          ) : (
            relatedLeads.map((l) => (
              <li key={l.id} className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground truncate">
                  {l.name}
                </span>
                <span className="text-[11px] text-text-3">{l.stage}</span>
              </li>
            ))
          )}
        </ul>
      </div>

      <div className="ui-panel p-4">
        <h4 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Calendar className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
          <span>Visitas y actividad ({relatedVisits.length})</span>
        </h4>
        <ul className="mt-2.5 space-y-2">
          {relatedVisits.slice(0, 2).map((v) => (
            <li key={v.id} className="flex items-center justify-between text-xs tabular-nums">
              <span className="text-text-2">
                {v.date} · {v.time}
              </span>
              <StatusBadge status={v.status} />
            </li>
          ))}
          {property.activities.slice(0, 2).map((act) => (
            <li key={act.id} className="text-[11px] text-text-3">
              <span className="font-medium text-text-2">{act.date}:</span>{' '}
              {act.description}
            </li>
          ))}
        </ul>
      </div>
    </div>

    <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2">
      <div className="ui-panel p-4">
        <h4 className="text-xs font-semibold text-foreground">Asesores asignados</h4>
        <p className="mt-2 text-xs text-text-2">
          {property.assignments.map((assignment) => assignment.name).join(', ') || 'Sin asignar'}
        </p>
      </div>
      <div className="ui-panel p-4">
        <h4 className="text-xs font-semibold text-foreground">Titulares</h4>
        {property.owners.length ? (
          <ul className="mt-2 space-y-1 text-xs text-text-2">
            {property.owners.map((owner) => (
              <li key={owner.parteId} className="flex justify-between gap-3">
                <span>{owner.name}</span>
                <span>{owner.ownershipPercent === null ? 'Sin %' : `${owner.ownershipPercent}%`}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-xs text-text-3">Sin titulares registrados.</p>}
      </div>
    </div>
  </div>
);

/* -------------------- Property Create / Edit Form -------------------- */
type PartyOption = { id: string; name: string; kind: 'fisica' | 'moral' };
type ListingDraft = PropertyListingInput & { price: string };

const STATUS_LABELS: Record<ListingStatus, string> = {
  borrador: 'Borrador',
  activa: 'Disponible',
  apartada: 'Apartada',
  vendida: 'Vendida',
  rentada: 'Rentada',
  retirada: 'Retirada',
};

const NEXT_STATUSES: Record<ListingStatus, ListingStatus[]> = {
  borrador: ['borrador', 'activa', 'retirada'],
  activa: ['activa', 'apartada', 'vendida', 'rentada', 'retirada'],
  apartada: ['apartada', 'activa', 'vendida', 'rentada', 'retirada'],
  vendida: ['vendida'],
  rentada: ['rentada'],
  retirada: ['retirada', 'borrador', 'activa'],
};

function requiresTransitionReason(from: ListingStatus, to: ListingStatus) {
  return (from === 'apartada' && to === 'activa') || (from === 'retirada' && (to === 'activa' || to === 'borrador'));
}

const PropertyForm: React.FC<{
  initial: Property | null;
  advisors: Advisor[];
  canAdminister: boolean;
  sessionReady: boolean;
  parties: PartyOption[];
  partiesLoading: boolean;
  onAssignOwner: (propertyId: string, owner: { parteId: string; ownershipPercent: number | null; validFrom: string | null; validTo: string | null }) => Promise<void>;
  onRemoveOwner: (propertyId: string, parteId: string) => Promise<void>;
  onCreateParty: (name: string, kind: 'fisica' | 'moral') => Promise<void>;
  onCancel: () => void;
  onSave: (data: PropertySaveData, existingId?: string) => Promise<void>;
}> = ({
  initial,
  advisors,
  canAdminister,
  sessionReady,
  parties,
  partiesLoading,
  onAssignOwner,
  onRemoveOwner,
  onCreateParty,
  onCancel,
  onSave,
}) => {
  const [code, setCode] = useState(initial?.code ?? `LMK-${Date.now().toString(36).toUpperCase()}`);
  const [type, setType] = useState<PropertyType>(initial?.type ?? 'Casa');
  const [listings, setListings] = useState<ListingDraft[]>(() => {
    const source = initial?.listings.length ? initial.listings : [{
      id: undefined,
      operation: 'Venta' as OperationType,
      priceCents: 0,
      currency: 'MXN' as Currency,
      status: 'borrador' as ListingStatus,
      createdAt: '',
    }];
    return source.map((listing) => ({
      ...listing,
      price: listing.priceCents ? String(listing.priceCents / 100) : '',
      originalStatus: listing.status,
      originalPriceCents: listing.priceCents,
      originalCurrency: listing.currency,
      transitionReason: '',
    }));
  });
  const [city, setCity] = useState(initial?.city ?? 'Tijuana');
  const [neighborhood, setNeighborhood] = useState(initial?.neighborhood ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [areaM2, setAreaM2] = useState(initial ? String(initial.areaM2) : '');
  const [bedrooms, setBedrooms] = useState(initial ? String(initial.bedrooms) : '');
  const [bathrooms, setBathrooms] = useState(initial ? String(initial.bathrooms) : '');
  const [parking, setParking] = useState(initial ? String(initial.parking) : '');
  const [advisorIds, setAdvisorIds] = useState<string[]>(initial?.assignments.map((assignment) => assignment.userId) ?? []);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [latitude, setLatitude] = useState(initial?.coordinates ? String(initial.coordinates.lat) : '');
  const [longitude, setLongitude] = useState(initial?.coordinates ? String(initial.coordinates.lng) : '');
  const [photos, setPhotos] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [ownershipPercent, setOwnershipPercent] = useState('');
  const [ownerValidFrom, setOwnerValidFrom] = useState('');
  const [ownerValidTo, setOwnerValidTo] = useState('');
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyKind, setNewPartyKind] = useState<'fisica' | 'moral'>('fisica');
  const [ownerPending, setOwnerPending] = useState(false);

  const updateListing = (index: number, patch: Partial<ListingDraft>) => {
    setListings((current) => current.map((listing, listingIndex) => listingIndex === index ? { ...listing, ...patch } : listing));
  };

  const addListing = () => {
    setListings((current) => [...current, {
      operation: 'Venta',
      price: '',
      priceCents: 0,
      currency: 'MXN',
      status: 'borrador',
      createdAt: '',
    }]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!code.trim() || !neighborhood.trim() || !address.trim()) {
      setError('Completa código, colonia y dirección.');
      return;
    }
    if (listings.length === 0) {
      setError('Incluye al menos una publicación.');
      return;
    }

    const parsedListings: PropertyListingInput[] = [];
    for (const [index, listing] of listings.entries()) {
      const priceCents = parseMoneyToCents(listing.price);
      if (priceCents === null || priceCents <= 0) {
        setError(`La publicación ${index + 1} necesita un precio válido con máximo dos decimales.`);
        return;
      }
      if (canAdminister && requiresTransitionReason(listing.originalStatus ?? listing.status, listing.status) && !listing.transitionReason?.trim()) {
        setError(`Indica el motivo del cambio de estado de la publicación ${index + 1}.`);
        return;
      }
      parsedListings.push({
        id: listing.id,
        operation: listing.operation,
        priceCents,
        currency: listing.currency,
        status: listing.status,
        originalStatus: listing.originalStatus,
        originalPriceCents: listing.originalPriceCents,
        originalCurrency: listing.originalCurrency,
        transitionReason: listing.transitionReason?.trim() || null,
      });
    }

    let coordinates: { lat: number; lng: number } | null = null;
    if (latitude.trim() || longitude.trim()) {
      const lat = Number(latitude);
      const lng = Number(longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        setError('Las coordenadas no son válidas.');
        return;
      }
      coordinates = { lat, lng };
    }

    const optionalNumber = (value: string) => value.trim() === '' ? null : Number(value);
    setSaving(true);
    try {
      await onSave({
        code: code.trim(),
        type,
        address: address.trim(),
        city: city.trim(),
        neighborhood: neighborhood.trim(),
        areaM2: optionalNumber(areaM2),
        bedrooms: optionalNumber(bedrooms),
        bathrooms: optionalNumber(bathrooms),
        parking: optionalNumber(parking),
        description: description.trim() || null,
        coordinates,
        listings: parsedListings,
        advisorIds: canAdminister ? advisorIds : initial?.assignments.map((assignment) => assignment.userId) ?? [],
        photos,
      }, initial?.id);
    } finally {
      setSaving(false);
    }
  };

  const assignSelectedOwner = async () => {
    if (!initial || !selectedPartyId) return;
    setOwnerPending(true);
    setError('');
    try {
      await onAssignOwner(initial.id, {
        parteId: selectedPartyId,
        ownershipPercent: ownershipPercent.trim() === '' ? null : Number(ownershipPercent),
        validFrom: ownerValidFrom || null,
        validTo: ownerValidTo || null,
      });
      setSelectedPartyId('');
      setOwnershipPercent('');
      setOwnerValidFrom('');
      setOwnerValidTo('');
    } catch (ownerError) {
      setError(ownerError instanceof Error ? ownerError.message : 'No se pudo asignar el titular.');
    } finally {
      setOwnerPending(false);
    }
  };

  const createParty = async () => {
    if (!newPartyName.trim()) return;
    setOwnerPending(true);
    setError('');
    try {
      await onCreateParty(newPartyName.trim(), newPartyKind);
      setNewPartyName('');
    } catch (partyError) {
      setError(partyError instanceof Error ? partyError.message : 'No se pudo crear el titular.');
    } finally {
      setOwnerPending(false);
    }
  };

  const inputCls = 'ui-control text-xs';

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div role="alert" className="rounded-lg border border-danger-soft bg-danger-tint px-3 py-2 text-xs font-medium text-danger-text">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Código interno *</span>
          <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} className={`${inputCls} font-mono`} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Tipo de propiedad</span>
          <select value={type} onChange={(e) => setType(e.target.value as PropertyType)} className={inputCls}>
            <option value="Casa">Casa</option>
            <option value="Departamento">Departamento</option>
            <option value="Terreno">Terreno</option>
            <option value="Local">Local</option>
          </select>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Ciudad *</span>
          <input type="text" required value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Colonia *</span>
          <input type="text" required value={neighborhood} onChange={(e) => setNeighborhood(e.target.value)} className={inputCls} />
        </label>
        <label className="sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-text-2">Dirección completa *</span>
          <input type="text" required value={address} onChange={(e) => setAddress(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Superficie (m²)</span>
          <input type="number" min="0" step="0.01" value={areaM2} onChange={(e) => setAreaM2(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Recámaras / Baños / Est.</span>
          <div className="grid grid-cols-3 gap-2">
            <input type="number" min="0" aria-label="Recámaras" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} className={inputCls} />
            <input type="number" min="0" step="0.5" aria-label="Baños" value={bathrooms} onChange={(e) => setBathrooms(e.target.value)} className={inputCls} />
            <input type="number" min="0" aria-label="Estacionamientos" value={parking} onChange={(e) => setParking(e.target.value)} className={inputCls} />
          </div>
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Latitud</span>
          <input type="number" step="any" value={latitude} onChange={(e) => setLatitude(e.target.value)} className={inputCls} />
        </label>
        <label>
          <span className="mb-1 block text-xs font-medium text-text-2">Longitud</span>
          <input type="number" step="any" value={longitude} onChange={(e) => setLongitude(e.target.value)} className={inputCls} />
        </label>
        <label className="sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-text-2">Descripción comercial</span>
          <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="ui-control h-auto min-h-20 py-2 text-xs" />
        </label>
      </div>

      <section className="space-y-3 rounded-xl border border-border p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-foreground">Publicaciones</h3>
            <p className="mt-0.5 text-[11px] text-text-3">Cada operación conserva su precio, moneda y estado sin conversiones implícitas.</p>
          </div>
          {canAdminister && (
            <Button type="button" onClick={addListing} variant="outline" size="sm" className="shrink-0">
              <Plus className="h-3.5 w-3.5" /> Añadir publicación
            </Button>
          )}
        </div>

        {listings.map((listing, index) => {
          const currentStatus = listing.originalStatus ?? listing.status;
          const availableStatuses = NEXT_STATUSES[currentStatus].filter((status) => {
            if (status === 'vendida') return listing.operation === 'Venta';
            if (status === 'rentada') return listing.operation === 'Renta';
            return true;
          });
          return (
            <div key={listing.id ?? `new-${index}`} className="space-y-3 rounded-lg bg-subtle p-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <label>
                  <span className="mb-1 block text-[11px] font-medium text-text-3">Operación</span>
                  <select
                    value={listing.operation}
                    disabled={!canAdminister || Boolean(listing.id)}
                    onChange={(e) => updateListing(index, { operation: e.target.value as OperationType, status: 'borrador' })}
                    className={inputCls}
                  >
                    <option value="Venta">Venta</option>
                    <option value="Renta">Renta</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-[11px] font-medium text-text-3">Precio *</span>
                  <input type="text" inputMode="decimal" required disabled={!canAdminister} value={listing.price} onChange={(e) => updateListing(index, { price: e.target.value })} className={`${inputCls} tabular-nums`} />
                </label>
                <label>
                  <span className="mb-1 block text-[11px] font-medium text-text-3">Moneda</span>
                  <select value={listing.currency} disabled={!canAdminister} onChange={(e) => updateListing(index, { currency: e.target.value as Currency })} className={inputCls}>
                    <option value="MXN">MXN</option>
                    <option value="USD">USD</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-[11px] font-medium text-text-3">Estado</span>
                  <select value={listing.status} disabled={!canAdminister} onChange={(e) => updateListing(index, { status: e.target.value as ListingStatus, transitionReason: '' })} className={inputCls}>
                    {availableStatuses.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                  </select>
                </label>
              </div>
              {canAdminister && requiresTransitionReason(currentStatus, listing.status) && (
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-text-3">Motivo del cambio de estado *</span>
                  <input type="text" required value={listing.transitionReason ?? ''} onChange={(e) => updateListing(index, { transitionReason: e.target.value })} className={inputCls} />
                </label>
              )}
              {listing.operation === 'Renta' && listing.status === 'rentada' && currentStatus !== 'rentada' && (
                <p className="text-[11px] text-warning-text">Para marcar como rentada debe existir un contrato de renta vigente vinculado a esta publicación.</p>
              )}
              {!listing.id && canAdminister && listings.length > 1 && (
                <Button type="button" onClick={() => setListings((current) => current.filter((_, listingIndex) => listingIndex !== index))} variant="ghost" size="sm" className="h-auto min-h-8 px-1 text-[11px] text-danger-text hover:bg-danger-tint hover:text-danger-text">Quitar publicación sin guardar</Button>
              )}
            </div>
          );
        })}
      </section>

      {canAdminister && (
        <section className="space-y-3 rounded-xl border border-border p-3.5">
          <h3 className="text-xs font-semibold text-foreground">Asesores asignados</h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {advisors.map((advisor) => (
              <label key={advisor.id} className="inline-flex items-center gap-2 text-xs text-text-2">
                <input type="checkbox" checked={advisorIds.includes(advisor.id)} disabled={!advisor.active && !advisorIds.includes(advisor.id)} onChange={() => setAdvisorIds((current) => current.includes(advisor.id) ? current.filter((id) => id !== advisor.id) : [...current, advisor.id])} className="rounded border-border-strong accent-primary disabled:opacity-50" />
                {advisor.name}{!advisor.active ? " (suspendido)" : ""}
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-border p-3.5">
        <div>
          <h3 className="text-xs font-semibold text-foreground">Fotografías</h3>
          <p className="mt-0.5 text-[11px] text-text-3">JPG o PNG. Máximo 10 MiB por archivo. Se almacenan de forma privada.</p>
        </div>
        <input
          type="file"
          accept="image/jpeg,image/png"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            const invalid = files.find((file) => file.size > 10 * 1024 * 1024);
            if (invalid) {
              setError(`${invalid.name} supera el límite de 10 MiB.`);
              return;
            }
            setPhotos(files);
          }}
          className="block w-full text-xs text-text-2 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-tint file:px-3 file:py-2 file:text-xs file:font-semibold file:text-brand-text"
        />
        {photos.length > 0 && <p className="text-[11px] text-text-3">{photos.length} archivo(s) listo(s) para subir al guardar.</p>}
      </section>

      {canAdminister && initial && (
        <section className="space-y-3 rounded-xl border border-border p-3.5">
          <h3 className="text-xs font-semibold text-foreground">Titulares de la propiedad</h3>
          {initial.owners.map((owner) => (
            <div key={owner.parteId} className="flex items-center justify-between gap-3 text-xs text-text-2">
              <span>{owner.name} · {owner.ownershipPercent === null ? 'Sin porcentaje' : `${owner.ownershipPercent}%`}</span>
              <Button type="button" variant="ghost" size="sm" disabled={ownerPending} onClick={async () => {
                setOwnerPending(true);
                try { await onRemoveOwner(initial.id, owner.parteId); } finally { setOwnerPending(false); }
              }} className="min-h-8 px-1 text-xs font-medium text-danger-text hover:bg-danger-tint hover:text-danger-text disabled:opacity-50">Retirar</Button>
            </div>
          ))}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="sm:col-span-2">
              <span className="mb-1 block text-[11px] font-medium text-text-3">Titular existente</span>
              <select value={selectedPartyId} disabled={partiesLoading} onChange={(e) => setSelectedPartyId(e.target.value)} className={inputCls}>
                <option value="">{partiesLoading ? 'Cargando…' : 'Selecciona un titular'}</option>
                {parties.map((party) => <option key={party.id} value={party.id}>{party.name}</option>)}
              </select>
            </label>
            <label>
              <span className="mb-1 block text-[11px] font-medium text-text-3">% propiedad</span>
              <input type="number" min="0" max="100" step="0.01" value={ownershipPercent} onChange={(e) => setOwnershipPercent(e.target.value)} className={inputCls} />
            </label>
            <label>
              <span className="mb-1 block text-[11px] font-medium text-text-3">Válido desde</span>
              <input type="date" value={ownerValidFrom} onChange={(e) => setOwnerValidFrom(e.target.value)} className={inputCls} />
            </label>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-48 flex-1">
              <span className="mb-1 block text-[11px] font-medium text-text-3">Válido hasta</span>
              <input type="date" value={ownerValidTo} onChange={(e) => setOwnerValidTo(e.target.value)} className={inputCls} />
            </label>
            <Button type="button" variant="outline" size="sm" disabled={!selectedPartyId || ownerPending} onClick={() => void assignSelectedOwner()}>Asignar titular</Button>
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
            <label className="min-w-48 flex-1">
              <span className="mb-1 block text-[11px] font-medium text-text-3">Nuevo titular</span>
              <input type="text" value={newPartyName} onChange={(e) => setNewPartyName(e.target.value)} className={inputCls} />
            </label>
            <select aria-label="Tipo de titular" value={newPartyKind} onChange={(e) => setNewPartyKind(e.target.value as 'fisica' | 'moral')} className={inputCls}>
              <option value="fisica">Persona física</option>
              <option value="moral">Persona moral</option>
            </select>
            <Button type="button" variant="outline" size="sm" disabled={!newPartyName.trim() || ownerPending} onClick={() => void createParty()}>Crear titular</Button>
          </div>
        </section>
      )}

      <div className="flex justify-end gap-2.5 border-t border-border pt-4">
        <Button type="button" variant="outline" size="sm" disabled={saving} onClick={onCancel}>Cancelar</Button>
        <Button type="submit" size="sm" disabled={saving || !sessionReady}>
          {saving ? 'Guardando…' : initial ? 'Guardar cambios' : 'Registrar propiedad'}
        </Button>
      </div>
    </form>
  );
};
