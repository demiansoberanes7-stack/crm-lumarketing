import { CalendarCheck, Mail, MessagesSquare, Search, Send, Star } from "lucide-react";
import { DataFields } from "@/components/ui/data-fields";
import { Metric, Panel } from "./overview-ui";

type IntegrationStatus = Record<string, string>;

function stateLabel(status: string | undefined): string {
  switch (status) {
    case "connected": return "Credenciales configuradas";
    case "configured": return "Configurada; falta lectura activa";
    case "reconnect_required": return "Requiere reconexión";
    case "error": return "Error de lectura";
    case "disabled": return "Apagada en el despliegue";
    default: return "Sin configurar";
  }
}

function metricValue(status: string | undefined, value: string): string {
  return status === "connected" ? value : "—";
}

function freshness(value: string | null): string {
  if (!value) return "Sin sincronización registrada";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Sin sincronización registrada" : `Última lectura ${date.toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" })}`;
}

const DIRECT_CHANNELS = [
  ["whatsapp_meta", "WhatsApp · Meta"],
  ["waha", "WhatsApp · WAHA"],
  ["instagram_meta", "Instagram · Meta"],
  ["messenger_meta", "Messenger · Meta"],
] as const;

export function IntegrationsSummary({
  status,
  freshnessByProvider,
  googleBusiness,
  email,
  intel,
  mercadoLibreConversations,
  capi,
}: {
  status: IntegrationStatus;
  freshnessByProvider: { googleBusinessLastSync: string | null; mercadoLibreLastPolled: string | null; intelLastIngest: string | null };
  googleBusiness: { locations: number; reviews: number; averageRating: number | null; newReviews: number; unansweredReviews: number };
  email: { accounts: number; unread: number; received: number; sent: number };
  intel: { activeTerms: number };
  mercadoLibreConversations: number;
  capi: { sent: number; pending: number; failed: number };
}) {
  return (
    <Panel title="Conexiones del negocio" subtitle="Métricas de proveedores configurados; sin credenciales ni datos inventados">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        <Metric
          icon={<Star className="h-4 w-4" />}
          label="Google Business · calificación"
          value={metricValue(status.google_business, googleBusiness.averageRating != null ? `${googleBusiness.averageRating.toFixed(1)} / 5` : "N/D")}
          hint={status.google_business === "connected" ? <DataFields columns={3} items={[{ label: "Reseñas", value: googleBusiness.reviews }, { label: "Nuevas", value: googleBusiness.newReviews }, { label: "Sin respuesta", value: googleBusiness.unansweredReviews }]} /> : stateLabel(status.google_business)}
          detail={freshness(freshnessByProvider.googleBusinessLastSync)}
        />
        <Metric
          icon={<Mail className="h-4 w-4" />}
          label="Correo · no leídos"
          value={metricValue(status.email, email.unread.toLocaleString("es-MX"))}
          hint={status.email === "connected" ? <DataFields columns={3} items={[{ label: "Cuentas", value: email.accounts }, { label: "Recibidos", value: email.received }, { label: "Enviados", value: email.sent }]} /> : stateLabel(status.email)}
        />
        <Metric
          icon={<MessagesSquare className="h-4 w-4" />}
          label="Mercado Libre · conversaciones"
          value={metricValue(status.mercado_libre, mercadoLibreConversations.toLocaleString("es-MX"))}
          hint={status.mercado_libre === "connected" ? freshness(freshnessByProvider.mercadoLibreLastPolled) : stateLabel(status.mercado_libre)}
        />
        <Metric
          icon={<Send className="h-4 w-4" />}
          label="Meta CAPI · conversiones enviadas"
          value={metricValue(status.capi, capi.sent.toLocaleString("es-MX"))}
          hint={status.capi === "connected" ? <DataFields columns={3} items={[{ label: "Pendientes", value: capi.pending }, { label: "Fallidas", value: capi.failed }]} /> : stateLabel(status.capi)}
        />
        <Metric
          icon={<Search className="h-4 w-4" />}
          label="Inteligencia · temas monitoreados"
          value={metricValue(status.intel, intel.activeTerms.toLocaleString("es-MX"))}
          hint={status.intel === "connected" ? freshness(freshnessByProvider.intelLastIngest) : stateLabel(status.intel)}
        />
        <Metric
          icon={<CalendarCheck className="h-4 w-4" />}
          label="Google Calendar"
          value={stateLabel(status.calendar)}
          hint={status.calendar === "connected" ? "Citas visibles en Historial de citas" : "La agenda del CRM sigue disponible"}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <span className="mr-1 text-[10.5px] font-medium text-text-3">Canales directos:</span>
        {DIRECT_CHANNELS.map(([key, label]) => {
          const state = status[key];
          if (!state || state === "not_configured" || state === "disabled") return null;
          return (
            <span key={key} className="rounded-full border border-border bg-subtle px-2.5 py-1 text-[10.5px] font-medium text-text-2">
              {label} · {stateLabel(state)}
            </span>
          );
        })}
      </div>
      <p className="mt-3 text-[10.5px] text-text-3">
        Zernio no se incluye. Google Ads solo aparece con valores cuando el lector devuelve métricas reales; credenciales guardadas sin lectura quedan marcadas como configuradas.
      </p>
    </Panel>
  );
}
