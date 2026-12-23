/**
 * Texto que sí se le puede enseñar a una persona.
 *
 * Los servicios lanzan `Error` con mensajes de negocio («El pago excede el
 * saldo»), pero por el mismo `catch` pasan los fallos de Drizzle y Postgres,
 * cuyo mensaje es el SQL completo con sus parámetros. Esos nunca salen.
 */
export function publicMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error) || !error.message) return fallback;
  const internal =
    "query" in error ||
    "severity" in error ||
    error.name === "PostgresError" ||
    error instanceof TypeError ||
    /^Failed query/i.test(error.message);
  return internal ? fallback : error.message;
}
