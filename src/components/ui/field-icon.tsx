import {
  AlignLeft, AtSign, Banknote, Briefcase, Building2, CalendarDays, ChevronDown, ChevronRight, Clock, Flag, Folder, Globe, Handshake,
  Heart, IdCard, Layers, Link2, Mail, MapPin, Megaphone, MessageCircle, NotebookText, Package, Phone, Star, Store, Tag, Target,
  TriangleAlert, Type, UserCheck, UserRound, type LucideIcon,
} from "lucide-react";

/** Del más concreto al más general: gana el primero que aparece en el nombre del dato. */
const ICONS: [RegExp, LucideIcon][] = [
  [/tel[eé]fono/i, Phone], [/correo/i, Mail], [/notas/i, NotebookText], [/descripci[oó]n/i, AlignLeft],
  [/fecha/i, CalendarDays], [/duraci[oó]n|horario/i, Clock], [/enlace/i, Link2], [/sitio web/i, Globe],
  [/domicilio|direcci[oó]n|lugar/i, MapPin], [/monto|precio|pago|moneda/i, Banknote], [/responsable|asesor/i, UserCheck],
  [/medio de contacto/i, Megaphone], [/tipo de contacto|categor[ií]a/i, Tag], [/contacto|nombre comercial/i, Handshake],
  [/canal/i, MessageCircle], [/etapa/i, Target], [/prioridad/i, Flag], [/estado civil/i, Heart], [/estado/i, Layers],
  [/fuente/i, AtSign], [/inter[eé]s/i, Heart], [/riesgo/i, TriangleAlert], [/rfc|curp|identificaci[oó]n/i, IdCard],
  [/calificaci[oó]n/i, Star], [/servicio|ocupaci[oó]n/i, Briefcase], [/producto/i, Package], [/t[ií]tulo/i, Type],
  [/proyecto/i, Folder], [/inmueble|propiedad/i, Building2], [/proveedor/i, Store], [/nombre|representante/i, UserRound],
];

/**
 * El icono de un dato y, si se puede corregir, la flecha que lo dice. Solo se
 * ven dentro de un `RecordGrid`; en las demás pantallas quedan ocultos.
 */
export function FieldMarks({ label, icon, go }: { label: string; icon?: LucideIcon; go?: "edit" | "choose" }) {
  const Icon = icon ?? ICONS.find(([name]) => name.test(label))?.[1] ?? Tag;
  const Arrow = go === "choose" ? ChevronDown : ChevronRight;
  return (
    <>
      <Icon data-field-icon strokeWidth={1.8} aria-hidden />
      {go && <Arrow data-field-go strokeWidth={2} aria-hidden />}
    </>
  );
}
