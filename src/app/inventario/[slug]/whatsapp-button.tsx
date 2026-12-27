import { MessageCircle } from "lucide-react";
import styles from "./inventory.module.css";

/** Abre el chat con el negocio. Sin número configurado no hay enlace, y tampoco botón. */
export function WhatsappButton({ url, about, inCard = false }: { url: string | null; about: string; inCard?: boolean }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Preguntar por WhatsApp: ${about}`} className={`${styles.whatsapp} ${inCard ? styles.whatsappCard : ""}`}>
      <MessageCircle width={20} height={20} strokeWidth={2} aria-hidden />
      Preguntar por WhatsApp
    </a>
  );
}
