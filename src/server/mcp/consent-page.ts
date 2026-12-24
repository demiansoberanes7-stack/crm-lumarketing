import { scopeLabel } from "@/server/mcp/scope-labels";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/**
 * Pantalla de permiso para conectar un asistente de IA. HTML sin scripts: vive
 * en `/oauth/authorize`, fuera del árbol de páginas, y el formulario se envía a
 * la misma dirección con todos sus parámetros.
 */
export function consentPage(input: {
  clientName: string;
  destination: string;
  userEmail: string;
  scopes: string[];
}): Response {
  const items = input.scopes.map((scope) => `<li>${escapeHtml(scopeLabel(scope))}</li>`).join("");
  const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conectar un asistente de IA</title>
<style>
:root{color-scheme:light dark;--bg:#fafaf9;--card:#fff;--ink:#1c1917;--soft:#57534e;--line:#e7e5e4}
@media (prefers-color-scheme:dark){:root{--bg:#0c0a09;--card:#1c1917;--ink:#fafaf9;--soft:#a8a29e;--line:#44403c}}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:16px;box-sizing:border-box;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{box-sizing:border-box;width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px}
h1{font-size:20px;line-height:1.3;margin:0 0 8px;overflow-wrap:anywhere}p{margin:0 0 16px;color:var(--soft);overflow-wrap:anywhere}ul{margin:0 0 16px;padding-left:20px}
form{display:flex;gap:12px}button{flex:1;min-height:44px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer}
button[value=allow]{background:var(--ink);color:var(--card);border-color:var(--ink)}
</style></head><body><main>
<h1>¿Permitir que ${escapeHtml(input.clientName)} use tu CRM?</h1>
<p>Entraste como ${escapeHtml(input.userEmail)}. La información se enviará a ${escapeHtml(input.destination)}.</p>
<p>Podrá usar:</p><ul>${items}</ul>
<form method="post"><button name="decision" value="deny">Cancelar</button><button name="decision" value="allow">Permitir</button></form>
</main></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    },
  });
}
