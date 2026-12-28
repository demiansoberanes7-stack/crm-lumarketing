/** Reglas de la alarma de un recordatorio, iguales para el servidor y la pantalla. */
export const ALARM = {
  /** Con el CRM cerrado, el aviso vuelve a sonar cada tantos minutos… */
  everyMinutes: 3,
  /** …hasta completar estas veces, contando la primera. */
  times: 5,
  snoozeMinutes: 10,
  /** Más viejo que esto ya no suena al abrir el CRM: queda en la campana. */
  freshMinutes: 30,
  /** Con el CRM abierto, el timbre se calla solo; la ventana se queda. */
  soundMinutes: 5,
} as const;

export type RingingReminder = {
  id: string;
  /** El aviso de la campana: leerlo detiene la alarma en todos los aparatos. */
  notificationId: string;
  title: string;
  notes: string | null;
  /** La vez que falta atender. */
  at: string;
};
