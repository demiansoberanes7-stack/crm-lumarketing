import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  isValidSignature,
  isValidWebhookToken,
  safeEqual,
} from "@/server/inbox/webhook";
import { isValidZernioSignature } from "@/server/zernio";

describe("capa 1: token en la ruta (FR-041/FR-083)", () => {
  it("segmento correcto → válido", () => {
    expect(isValidWebhookToken("token-abc", "token-abc")).toBe(true);
  });

  it("segmento incorrecto → inválido (la ruta responde 404)", () => {
    expect(isValidWebhookToken("token-xyz", "token-abc")).toBe(false);
  });

  it("verify token vacío jamás valida", () => {
    expect(isValidWebhookToken("", "")).toBe(false);
  });
});

describe("capa 2: firma x-hub-signature-256 (FR-042)", () => {
  const secret = "app-secret-de-prueba";
  const body = JSON.stringify({ object: "whatsapp_business_account" });

  function sign(payload: string, key: string): string {
    return `sha256=${createHmac("sha256", key).update(payload, "utf8").digest("hex")}`;
  }

  it("firma válida → pasa", () => {
    expect(isValidSignature(body, sign(body, secret), secret)).toBe(true);
  });

  it("firma inválida → rechaza (la ruta responde 401)", () => {
    expect(isValidSignature(body, sign(body, "otro-secreto"), secret)).toBe(
      false
    );
  });

  it("firma de otro body → rechaza", () => {
    expect(isValidSignature("{}", sign(body, secret), secret)).toBe(false);
  });

  it("header ausente con secreto configurado → rechaza", () => {
    expect(isValidSignature(body, null, secret)).toBe(false);
  });

  it("sin secreto configurado la capa queda desactivada y avisa", () => {
    expect(isValidSignature(body, null, undefined)).toBe(true);
    expect(isValidSignature(body, "sha256=basura", undefined)).toBe(true);
  });
});

describe("firma de Zernio (capa propia por cuenta)", () => {
  const secret = "zernio-signing-secret";
  const body = JSON.stringify({ event: "message.received" });

  function sign(payload: string, key: string): string {
    return createHmac("sha256", key).update(payload, "utf8").digest("hex");
  }

  it("firma válida → pasa", () => {
    expect(isValidZernioSignature(body, sign(body, secret), secret)).toBe(true);
  });

  it("firma con prefijo sha256= → pasa", () => {
    expect(isValidZernioSignature(body, `sha256=${sign(body, secret)}`, secret)).toBe(true);
  });

  it("sin cabecera de firma pero con secreto → rechaza", () => {
    expect(isValidZernioSignature(body, null, secret)).toBe(false);
  });

  it("firma de otro secreto o de otro body → rechaza", () => {
    expect(isValidZernioSignature(body, sign(body, "otro"), secret)).toBe(false);
    expect(isValidZernioSignature("{}", sign(body, secret), secret)).toBe(false);
  });

  it("cuenta sin signing secret: acepta solo por el segmento de la URL", () => {
    expect(isValidZernioSignature(body, null, null)).toBe(true);
  });
});

describe("safeEqual", () => {
  it("longitudes distintas no lanzan", () => {
    expect(safeEqual("a", "aa")).toBe(false);
  });
});
