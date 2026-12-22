import React, { useState } from 'react';
import {
  Bath,
  BedDouble,
  Bookmark,
  Building2,
  Car,
  Edit3,
  Eye,
  MapPin,
  Maximize2,
} from 'lucide-react';
import type { Advisor, Property } from '@/types/crm';
import { formatMoney, primaryListing } from '@/lib/crm/property-mapping';
import { StatusBadge } from './StatusBadge';

export interface PropertyCardConfig {
  showImage?: boolean;
  showPrice?: boolean;
  showType?: boolean;
  showOperation?: boolean;
  showLocation?: boolean;
  showSpecs?: boolean;
  showStatus?: boolean;
  showAdvisor?: boolean;
  showTags?: boolean;
  showQuickActions?: boolean;
}

export const DEFAULT_PROPERTY_CARD_CONFIG: Required<PropertyCardConfig> = {
  showImage: true,
  showPrice: true,
  showType: true,
  showOperation: true,
  showLocation: true,
  showSpecs: true,
  showStatus: true,
  showAdvisor: true,
  showTags: true,
  showQuickActions: true,
};

export interface PropertyCardProps {
  property: Property;
  advisor?: Advisor;
  variant?: 'grid' | 'compact';
  config?: PropertyCardConfig;
  canEdit?: boolean;
  isBookmarked?: boolean;
  onSelect?: (property: Property) => void;
  onEdit?: (property: Property) => void;
  onBookmark?: (propertyId: string) => void;
  className?: string;
}

export const PropertyThumbnail: React.FC<{
  src?: string;
  title: string;
  className?: string;
}> = ({ src, title, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <span
        className={`flex shrink-0 items-center justify-center border border-border bg-panel text-text-3 ${className}`}
        role="img"
        aria-label={`${title}: sin fotografía`}
      >
        <Building2 className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`shrink-0 border border-border bg-panel object-cover ${className}`}
    />
  );
};

export const PropertyCard: React.FC<PropertyCardProps> = ({
  property,
  advisor,
  variant = 'grid',
  config,
  canEdit = false,
  isBookmarked = false,
  onSelect,
  onEdit,
  onBookmark,
  className = '',
}) => {
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const cfg = { ...DEFAULT_PROPERTY_CARD_CONFIG, ...config };
  const safeImageIndex = Math.min(activeImageIndex, Math.max(0, property.photos.length - 1));
  const mainImage = property.photos[safeImageIndex]?.url ?? property.images[0];
  const primary = primaryListing(property);
  const isCompact = variant === 'compact';

  return (
    <article
      data-testid={`property-card-${property.id}`}
      className={`group flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md ${className}`}
    >
      {cfg.showImage && (
        <div className={`relative w-full overflow-hidden bg-panel ${isCompact ? 'aspect-[16/9]' : 'aspect-[4/3] sm:aspect-[16/10]'}`}>
          {mainImage && !failed[safeImageIndex] ? (
            <img
              src={mainImage}
              alt={`${property.title} en ${property.neighborhood}, ${property.city}`}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setFailed((prev) => ({ ...prev, [safeImageIndex]: true }))}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-br from-subtle to-panel p-4 text-text-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-border bg-card shadow-xs">
                <Building2 className="h-6 w-6" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold">Sin fotografía</span>
              <span className="max-w-[16rem] truncate text-[11px] text-text-4">{property.type} · {property.code}</span>
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-overlay to-transparent" />

          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            {cfg.showStatus && <StatusBadge status={property.status} className="shadow-sm" />}
          </div>

          {onBookmark && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onBookmark(property.id);
              }}
              aria-label={isBookmarked ? `Quitar ${property.title} de guardados` : `Guardar ${property.title}`}
              className={`absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-lg border shadow-sm backdrop-blur-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isBookmarked
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border-strong bg-card text-text-2 hover:bg-hover hover:text-foreground'
              }`}
            >
              <Bookmark className={`h-4 w-4 ${isBookmarked ? 'fill-current' : ''}`} aria-hidden="true" />
            </button>
          )}

          {!isCompact && property.photos.length > 1 && (
            <div className="absolute bottom-3 left-3 flex max-w-[calc(100%_-_1.5rem)] gap-1.5 overflow-x-auto rounded-lg border border-border bg-card p-1 shadow-sm backdrop-blur-sm">
              {property.photos.slice(0, 4).map((photo, index) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setActiveImageIndex(index)}
                  aria-label={`Ver fotografía ${index + 1} de ${property.title}`}
                  aria-pressed={safeImageIndex === index}
                  className={`h-9 w-12 shrink-0 overflow-hidden rounded-md border-2 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    safeImageIndex === index ? 'border-primary opacity-100' : 'border-transparent opacity-65 hover:opacity-100'
                  }`}
                >
                  {!failed[index] ? (
                    <img
                      src={photo.url}
                      alt=""
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      onError={() => setFailed((prev) => ({ ...prev, [index]: true }))}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center bg-panel text-text-3">
                      <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className={`flex flex-1 flex-col justify-between ${isCompact ? 'p-3.5' : 'p-4'}`}>
        <div>
          {(cfg.showType || cfg.showOperation) && (
            <div className="mb-2 flex min-h-4 flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] font-medium text-text-3">
              {cfg.showType && <span>{property.type}</span>}
              {cfg.showType && cfg.showOperation && <span aria-hidden="true">·</span>}
              {cfg.showOperation && (
                <span className="font-semibold text-primary-text">
                  {Array.from(new Set(property.listings.map((listing) => listing.operation))).join(' · ') || 'Sin publicación'}
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{property.code}</span>
            </div>
          )}

          <h3 className={`${isCompact ? 'line-clamp-1' : 'line-clamp-2 min-h-10'} text-[15px] font-semibold leading-5 text-foreground`}>
            {property.title}
          </h3>

          {cfg.showPrice && (
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
              <span className="text-xl font-bold tracking-tight text-foreground tabular-nums">
                {primary ? formatMoney(primary.priceCents, primary.currency) : 'Sin precio'}
              </span>
              {primary?.operation === 'Renta' && (
                <span className="text-xs font-medium text-text-3">/ mes</span>
              )}
              {property.listings.length > 1 && (
                <span className="rounded-full border border-primary-soft bg-primary-tint px-2 py-0.5 text-[10px] font-semibold text-primary-text">
                  {property.listings.length} publicaciones
                </span>
              )}
            </div>
          )}

          {cfg.showLocation && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-text-2">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-text-3" aria-hidden="true" />
              <span className="truncate">
                {property.neighborhood}, {property.city}
              </span>
            </p>
          )}

          {cfg.showTags && property.tags.length > 0 && !isCompact && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {property.tags.slice(0, 3).map((tag) => (
                <span key={tag} className="rounded-md border border-border bg-subtle px-2 py-1 text-[10px] font-medium text-text-2">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4 border-t border-border pt-3">
          {cfg.showSpecs && (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-xs font-medium text-text-2 tabular-nums">
              <span className="inline-flex items-center gap-1" title="Superficie">
                <Maximize2 className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />
                {property.areaM2} m²
              </span>
              {property.bedrooms > 0 && (
                <span className="inline-flex items-center gap-1" title="Recámaras">
                  <BedDouble className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />
                  {property.bedrooms} rec.
                </span>
              )}
              {property.bathrooms > 0 && (
                <span className="inline-flex items-center gap-1" title="Baños">
                  <Bath className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />
                  {property.bathrooms} baños
                </span>
              )}
              {property.parking > 0 && (
                <span className="inline-flex items-center gap-1" title="Estacionamientos">
                  <Car className="h-3.5 w-3.5 text-text-3" aria-hidden="true" />
                  {property.parking} est.
                </span>
              )}
            </div>
          )}

          {(cfg.showAdvisor || cfg.showQuickActions) && (
            <div className="mt-3 flex items-center justify-between gap-2">
              {cfg.showAdvisor && advisor ? (
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-overlay-foreground ring-2 ring-card"
                    style={{ backgroundColor: advisor.avatarColor }}
                  >
                    {advisor.avatarInitials}
                  </span>
                  <span className="truncate text-xs font-medium text-text-2">
                    {advisor.name}
                  </span>
                </div>
              ) : (
                <span />
              )}

              {cfg.showQuickActions && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {canEdit && onEdit && (
                    <button
                      type="button"
                      onClick={() => onEdit(property)}
                      aria-label={`Editar ${property.title}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-strong bg-card px-2.5 text-xs font-semibold text-text-2 transition-colors hover:bg-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                  )}
                  {onSelect && (
                    <button
                      type="button"
                      onClick={() => onSelect(property)}
                      aria-label={`Ver detalle de ${property.title}`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ver ficha</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
};
