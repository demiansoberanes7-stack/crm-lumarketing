import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { PrivateAddressError, privateAddress, publicLookup } from "./address";

const MAX_BYTES = 25_000_000;
const MAX_ERROR_BYTES = 16_000;

export type OutboundResponse = { status: number; contentType: string; body: Buffer; headers: IncomingHttpHeaders };

/**
 * Petición a una dirección escrita por un usuario. La IP se comprueba en la
 * propia conexión, no se siguen redirecciones y el tiempo y el tamaño de la
 * respuesta tienen tope. Con `read: "error"` un 2xx basta con su estado —lo que
 * el destino conteste después no convierte en fallo una entrega recibida— y de
 * un error se guarda solo el principio. `trusted` es para los hosts internos que autorizó el
 * despliegue: el que llama ya validó la URL.
 */
export async function outboundRequest(
  url: URL,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    trusted: boolean;
    timeoutMs: number;
    read: "all" | "error";
    /** Tope del cuerpo cuando se lee entero. */
    maxBytes?: number;
  }
): Promise<OutboundResponse> {
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  // Con una IP literal no hay resolución que vigilar.
  if (!init.trusted && isIP(hostname) && privateAddress(hostname)) throw new PrivateAddressError();
  const signal = AbortSignal.timeout(init.timeoutMs);
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const fail = (error: Error) => reject(signal.aborted ? signal.reason : error);
    const req = request(url, {
      method: init.method,
      headers: { Accept: "*/*", "User-Agent": "node", ...init.headers },
      agent: false,
      signal,
      ...(init.trusted ? {} : { lookup: publicLookup }),
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const status = res.statusCode ?? 0;
      const finish = () => resolve({
        status,
        contentType: res.headers["content-type"] ?? "",
        body: Buffer.concat(chunks),
        headers: res.headers,
      });
      if (init.read === "error" && status >= 200 && status < 300) {
        finish();
        res.destroy();
        return;
      }
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        chunks.push(chunk);
        if (init.read === "error" ? size > MAX_ERROR_BYTES : size > (init.maxBytes ?? MAX_BYTES)) {
          if (init.read === "error") finish();
          else reject(new Error("La respuesta es demasiado grande"));
          res.destroy();
        }
      });
      res.once("end", finish);
      res.on("error", init.read === "error" ? finish : fail);
    });
    // `on`: un segundo error tardío del socket sin quien lo oiga tumbaría el proceso.
    req.on("error", fail);
    req.end(init.body);
  });
}
