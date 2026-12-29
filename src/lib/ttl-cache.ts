/**
 * Caché en memoria con caducidad y tope de entradas.
 *
 * Quien llama pone el negocio (y la persona, si aplica) en la clave: nada se
 * comparte entre organizaciones. Peticiones simultáneas de lo mismo esperan una
 * sola consulta. Los errores no se guardan.
 */
export class TtlCache<T> {
  private entries = new Map<string, { value: T; expiresAt: number }>();
  private loading = new Map<string, Promise<T>>();

  constructor(private readonly ttlMs: number, private readonly maxEntries = 200) {}

  async load(key: string, read: () => Promise<T>): Promise<T> {
    const found = this.entries.get(key);
    if (found && found.expiresAt > Date.now()) return found.value;
    const pending = this.loading.get(key);
    if (pending) return pending;
    const work = read().then((value) => {
      // Si se olvidó la clave mientras se leía, lo leído ya puede ser viejo.
      if (this.loading.get(key) === work) this.store(key, value);
      return value;
    }).finally(() => { if (this.loading.get(key) === work) this.loading.delete(key); });
    this.loading.set(key, work);
    return work;
  }

  private store(key: string, value: T): void {
    const now = Date.now();
    if (this.entries.size >= this.maxEntries) for (const [old, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(old);
    // Aún lleno: sale la más antigua.
    while (this.entries.size >= this.maxEntries) this.entries.delete(this.entries.keys().next().value!);
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + this.ttlMs });
  }

  forget(prefix: string): void {
    for (const map of [this.entries, this.loading]) for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
  }

  get size(): number { return this.entries.size; }
}
