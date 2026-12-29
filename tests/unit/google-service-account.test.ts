import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { failureText, GOOGLE_FAILURES } from "@/lib/google-services";
import { readServiceAccountFile, signServiceJwt } from "@/server/google/service-account";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const good = { type: "service_account", client_email: "crm@demo.iam.gserviceaccount.com", private_key: PEM };
const read = (value: unknown) => readServiceAccountFile(typeof value === "string" ? value : JSON.stringify(value));

describe("archivo JSON de una cuenta de servicio", () => {
  it("toma solo correo y clave, aunque traiga marca de orden de bytes", () => {
    expect(read(`\uFEFF${JSON.stringify({ ...good, token_uri: "https://malo.test" })}\n`)).toEqual({ key: { client_email: good.client_email, private_key: PEM } });
  });
  it.each([
    ["{\"type\":", "no es un JSON completo"],
    ["[]", "no es un JSON completo"],
    [{ web: { client_id: "x" } }, "ID de cliente"],
    [{ installed: { client_id: "x" } }, "ID de cliente"],
    [{ ...good, type: "authorized_user" }, "no es de una cuenta de servicio"],
    [{ ...good, client_email: "ana@gmail.com" }, "correo del archivo"],
    [{ ...good, private_key: PEM.slice(0, 300) }, "incompleta"],
  ])("explica qué está mal: %#", (value, text) => {
    const result = read(value);
    expect("problem" in result && result.problem).toContain(text);
  });
  it("firma un comprobante que la clave pública reconoce", () => {
    const [head, claims, signature] = signServiceJwt(good, "permiso").split(".") as [string, string, string];
    expect(verify("RSA-SHA256", Buffer.from(`${head}.${claims}`), publicKey, Buffer.from(signature, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toMatchObject({ iss: good.client_email, scope: "permiso", aud: "https://oauth2.googleapis.com/token" });
  });
  it("los avisos del archivo no piden reconectar una cuenta", () => {
    expect(failureText("forbidden", true)).toContain("Lector");
    expect(failureText("needs_reauth", true)).not.toBe(GOOGLE_FAILURES.needs_reauth);
    expect(failureText("quota", true)).toBe(GOOGLE_FAILURES.quota);
  });
});
