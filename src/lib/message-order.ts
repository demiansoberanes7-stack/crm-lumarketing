/**
 * Suma un mensaje al hilo en el lugar de su hora. Casi siempre es el último,
 * pero la plataforma puede entregarlo segundos después de que salió otro.
 */
export function insertByTime<T extends { id: string; createdAt: string }>(
  messages: T[],
  message: T
): T[] {
  if (messages.some((m) => m.id === message.id)) return messages;
  const at = Date.parse(message.createdAt);
  let index = messages.length;
  while (index > 0 && Date.parse(messages[index - 1]!.createdAt) > at) index -= 1;
  return [...messages.slice(0, index), message, ...messages.slice(index)];
}
