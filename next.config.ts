import type { NextConfig } from "next";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// La versión sale de package.json y no de una constante aparte: duplicarla es
// tenerla desactualizada en uno de los dos lados, y justo esta no puede mentir.
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
) as { version: string };

// Hostinger construye desde el repositorio pero no anuncia el commit: se le
// pregunta a git. Sin git ni carpeta .git se queda vacío, como antes.
function commitFromGit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: fileURLToPath(new URL(".", import.meta.url)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

const nextConfig: NextConfig = {
  // standalone es para la imagen Docker (Linux). En Windows el trazado crea
  // symlinks que requieren permisos elevados, así que ahí se omite.
  output: process.platform === "win32" ? undefined : "standalone",
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  // Paquetes que no deben empaquetarse en el bundle: nativos o que usan
  // APIs de Node que solo existen en runtime.
  serverExternalPackages: ["postgres", "nodemailer", "imapflow", "@resvg/resvg-js", "sharp"],
  // @resvg/resvg-js y sharp eligen binarios nativos con require dinámico. Se
  // trazan sus paquetes de plataforma para que el standalone no los omita.
  outputFileTracingIncludes: {
    "/api/**/*": ["./node_modules/@resvg/**/*", "./node_modules/sharp/**/*", "./node_modules/@img/**/*", "./drizzle/**/*"],
    "/*": ["./drizzle/**/*"],
  },
  // Hojas de cálculo: el evaluador original de jspreadsheet ejecuta como código
  // el texto de las celdas. Ver src/lib/spreadsheet/engine.ts.
  webpack: (config) => {
    config.resolve.alias["@jspreadsheet/formula"] = fileURLToPath(new URL("./src/lib/spreadsheet/no-eval.cjs", import.meta.url));
    return config;
  },
  turbopack: { resolveAlias: { "@jspreadsheet/formula": "./src/lib/spreadsheet/no-eval.cjs" } },
  // Se congelan al construir: el binario lleva dentro de qué código salió, así
  // que no puede mentir en tiempo de ejecución. `SOURCE_COMMIT` lo inyecta
  // Coolify solo; con docker compose se pasa por `--build-arg` y si falta, la
  // app enseña solo la versión.
  env: {
    NEXT_PUBLIC_APP_VERSION: version,
    NEXT_PUBLIC_BUILD_COMMIT: process.env.SOURCE_COMMIT || process.env.GIT_SHA || commitFromGit(),
    // Responde «¿ya se publicó?» incluso donde no se conoce el commit.
    BUILD_TIME: new Date().toISOString(),
  },
  // Cabeceras de seguridad en todas las respuestas. No se declara CSP global:
  // Tailwind inyecta estilos en línea y una CSP mal calibrada rompería la UI en
  // producción. Lo que sí se acota sin riesgo es lo de abajo; el SVG que un
  // miembro sube como logo recibe su propio CSP+sandbox en la respuesta de media
  // (ver src/server/media-path.ts). El banner `X-Powered-By` no aporta nada a
  // un cliente y sí le dice a cualquiera qué stack mirar: fuera.
  poweredByHeader: false,
  async headers() {
    // El chat del sitio y los catálogos públicos de asesores son las vistas
    // enmarcables desde otro dominio. Se excluyen del comodín para no duplicar
    // X-Frame-Options; los catálogos solo exponen información pública y el iframe
    // firmado valida su código y origen exacto antes de cargar inventario.
    return [
      {
        // El navegador debe enterarse de inmediato de una versión nueva, y nadie
        // en medio (CDN del hosting) puede servir una vieja.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "CDN-Cache-Control", value: "no-store" },
        ],
      },
      {
        // Llevan la versión en el nombre: una vez descargados no cambian.
        source: "/modelos/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/advisor-web-template/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=600, stale-while-revalidate=60" }],
      },
      ...["common.js", "script.js", "properties.js", "styles.css", "properties.css"].map((file) => ({
        source: `/advisor-web-template/${file}`,
        headers: [{ key: "Cache-Control", value: "public, max-age=300, s-maxage=600, stale-while-revalidate=60" }],
      })),
      {
        source: "/((?!embed/webchat|c/).*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // El chat y los catálogos públicos tienen reglas de frame propias
          // debajo; el resto de la aplicación queda protegido contra clickjacking.
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Sin cámara ni geolocalización: la ubicación llega de WhatsApp. El
          // micrófono solo para esta app (notas de voz de la Bandeja), nunca
          // para algo incrustado.
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
          // 180 días, sin preload ni includeSubDomains: Caddy renueva el
          // certificado ACME solo, pero deja salida si algo volviera a servir
          // esta raíz por HTTP.
          { key: "Strict-Transport-Security", value: "max-age=15552000" },
        ],
      },
      {
        source: "/embed/webchat",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Content-Security-Policy", value: "frame-ancestors *" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=15552000" },
        ],
      },
      {
        // Los catálogos públicos son de solo lectura y se pueden embeber en el
        // dominio autorizado. La página valida el código y el Referer exacto.
        source: "/c/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Content-Security-Policy", value: "frame-ancestors *" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=15552000" },
        ],
      },
    ];
  },
};

export default nextConfig;
