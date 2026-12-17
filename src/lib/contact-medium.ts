/**
 * Catálogo de medios y normalización: fuente única en el dominio de
 * contactos. Se reexporta aquí para no romper a los consumidores históricos
 * (formularios y rutas) que importan desde `lib/contact-medium`.
 */
export {
  MEDIUM_LABELS,
  MEDIUM_VALUES,
  SOCIAL_LABELS,
  SOCIAL_NETWORKS,
  isMediumValue,
  isSocialNetwork,
  mediumLabel,
  normalizeMedium,
  type MediumInput,
  type MediumValue,
  type SocialNetwork,
} from "@/modules/contacts/domain/medium";
