import { Loading } from "@/components/ui/loading";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Frontera de carga de toda la zona autenticada.
 *
 * Al pulsar un elemento del menú, App Router actualiza la URL al instante y
 * pinta la vista nueva cuando el servidor termina de renderizarla. Sin esta
 * frontera no hay nada entre ambos momentos: la pantalla anterior se queda
 * quieta y la navegación parece congelada. Con ella, el clic pinta de inmediato
 * la forma de un módulo —encabezado, buscador y lista— y la vista real la sustituye.
 */
export default function AppLoading() {
  return (
    <div className="flex h-full flex-col">
      <div className="loading-in space-y-3 border-b bg-card px-4 py-4 sm:px-6" aria-hidden><Skeleton className="h-7 w-44" /><Skeleton className="h-10 max-w-md" /></div>
      <Loading className="p-4 sm:p-6" />
    </div>
  );
}
