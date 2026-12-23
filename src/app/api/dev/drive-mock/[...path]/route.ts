import { mockGuard } from "@/lib/dev-guard";
import { driveMockState } from "@/server/dev/drive-mock-state";

export const dynamic = "force-dynamic";

/**
 * Google de mentira para los respaldos: consentimiento, token, Drive y Sheets.
 * Tras `mockGuard()`: 404 incondicional en producción.
 */
type Ctx = { params: Promise<{ path: string[] }> };

const TOKEN = "drive-token-de-mentira";
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const notFound = () => new Response(null, { status: 404 });
const authorized = (req: Request) => req.headers.get("authorization") === `Bearer ${TOKEN}`;

type Metadata = { name?: string; mimeType?: string; parents?: string[] };

export async function GET(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const route = (await ctx.params).path.join("/");
  const params = new URL(req.url).searchParams;
  const state = driveMockState();

  if (route === "_state") {
    return Response.json({
      files: [...state.files.values()].map(({ content, ...file }) => ({ ...file, bytes: content.length })),
      rows: state.rows,
      tabs: state.tabs,
    });
  }
  if (route === "o/oauth2/v2/auth") {
    const back = new URL(params.get("redirect_uri")!);
    if (params.get("scope") !== SCOPE) back.searchParams.set("error", "invalid_scope");
    else back.searchParams.set("code", "codigo-de-mentira");
    back.searchParams.set("state", params.get("state") ?? "");
    return Response.redirect(back.toString(), 302);
  }
  if (!authorized(req)) return new Response(null, { status: 401 });
  if (route === "drive/v3/files") return Response.json({ files: [] });

  const file = route.startsWith("drive/v3/files/") ? state.files.get(route.slice("drive/v3/files/".length)) : undefined;
  if (!file) return notFound();
  if (params.get("alt") === "media") return new Response(Buffer.from(file.content));
  return Response.json({ mimeType: file.mimeType, trashed: false, capabilities: { canEdit: true } });
}

export async function POST(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const route = decodeURIComponent((await ctx.params).path.join("/"));
  const state = driveMockState();

  if (route === "_control") {
    state.revoked = Boolean(((await req.json()) as { revoked?: boolean }).revoked);
    return Response.json({ ok: true });
  }
  if (route === "token") {
    const form = new URLSearchParams(await req.text());
    if (state.revoked) return Response.json({ error: "invalid_grant" }, { status: 400 });
    return Response.json({
      access_token: TOKEN,
      expires_in: 60, // se renueva en cada uso, para que revocar se note enseguida
      scope: SCOPE,
      ...(form.get("grant_type") === "authorization_code" ? { refresh_token: "drive-refresh-de-mentira" } : {}),
    });
  }
  if (!authorized(req)) return new Response(null, { status: 401 });

  if (route === "drive/v3/files" || route === "upload/drive/v3/files") {
    const { name = "", mimeType = "application/octet-stream", parents = [] } = (await req.json()) as Metadata;
    if (parents.some((parent) => !state.files.has(parent))) return notFound();
    const id = `drive_mock_${state.nextId++}`;
    if (route.startsWith("upload/")) {
      state.uploads.set(id, { id, name, mimeType, parents, chunks: [] });
      const location = new URL(req.url);
      location.pathname = location.pathname.replace(/\/upload\/.*$/, `/upload-session/${id}`);
      location.search = "";
      return new Response(null, { status: 200, headers: { location: location.toString() } });
    }
    state.files.set(id, { id, name, mimeType, parents, content: new Uint8Array() });
    return Response.json({ id });
  }

  const sheet = /^v4\/spreadsheets\/([^/:]+)(:batchUpdate|\/values\/([^!]+)!A1:append)$/.exec(route);
  if (!sheet || !state.files.has(sheet[1]!)) return notFound();
  if (sheet[2] === ":batchUpdate") {
    const body = (await req.json()) as { requests: { addSheet: { properties: { title: string } } }[] };
    state.tabs.push(...body.requests.map((item) => item.addSheet.properties.title));
    return Response.json({});
  }
  if (!state.tabs.includes(sheet[3]!)) return new Response(null, { status: 400 });
  state.rows.push(...((await req.json()) as { values: unknown[][] }).values);
  return Response.json({ updates: { updatedRange: `Backups!A${state.rows.length}:J${state.rows.length}` } });
}

export async function PUT(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  const [kind, id = ""] = (await ctx.params).path;
  const state = driveMockState();
  const upload = state.uploads.get(id);
  if (kind !== "upload-session" || !upload) return notFound();
  upload.chunks.push(new Uint8Array(await req.arrayBuffer()));
  const [, end, total] = /bytes \d+-(\d+)\/(\d+)/.exec(req.headers.get("content-range") ?? "") ?? [];
  if (Number(end) + 1 < Number(total)) return new Response(null, { status: 308 });
  const { chunks, ...file } = upload;
  state.files.set(id, { ...file, content: Buffer.concat(chunks) });
  state.uploads.delete(id);
  return Response.json({ id, webViewLink: `https://drive.google.com/file/d/${id}` });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const denied = mockGuard();
  if (denied) return denied;
  if (!authorized(req)) return new Response(null, { status: 401 });
  const removed = driveMockState().files.delete((await ctx.params).path.at(-1) ?? "");
  return removed ? new Response(null, { status: 204 }) : notFound();
}
