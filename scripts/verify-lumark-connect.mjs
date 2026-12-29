#!/usr/bin/env node
/** Verificación estática del ZIP y del contrato del plugin (sin ejecutar PHP). */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const pluginDir = path.join(root, "plugin", "lumark-connect");
const zip = path.join(root, "public", "plugin", "lumark-connect.zip");
const failures = [];
const files = [
  "lumark-connect.php",
  "admin/class-lumark-admin.php",
  "includes/class-lumark-client.php",
  "includes/class-lumark-permissions.php",
  "includes/class-lumark-render.php",
  "includes/class-lumark-sync.php",
  "includes/class-lumark-webhooks.php",
  "public/class-lumark-shortcodes.php",
  "assets/lumark-admin.css",
  "assets/lumark-admin.js",
  "assets/lumark-connect.css",
  "assets/lumark-connect.js",
  "assets/lumark-origen.js",
  "readme.txt",
];
for (const file of files) {
  if (!existsSync(path.join(pluginDir, file))) failures.push(`falta ${file}`);
}
for (const file of files.filter((f) => f.endsWith(".php"))) {
  const source = readFileSync(path.join(pluginDir, file), "utf8");
  const opens = (source.match(/\{/g) ?? []).length;
  const closes = (source.match(/\}/g) ?? []).length;
  if (opens !== closes) failures.push(`${file}: llaves ${opens}/${closes}`);
  if (!source.startsWith("<?php")) failures.push(`${file}: falta apertura PHP`);
}
const all = files.filter((f) => f.endsWith(".php"))
  .map((f) => readFileSync(path.join(pluginDir, f), "utf8")).join("\n");
const pluginSource = readFileSync(path.join(pluginDir, "lumark-connect.php"), "utf8");
const apiSource = readFileSync(path.join(root, "src", "app", "api", "settings", "integrations", "route.ts"), "utf8");
const pluginVersion = pluginSource.match(/define\('LUMARK_CONNECT_VERSION',\s*'([^']+)'\)/)?.[1];
const apiVersion = apiSource.match(/const LUMARK_CONNECT_PLUGIN_VERSION = "([^"]+)"/)?.[1];
if (!pluginVersion || pluginVersion !== apiVersion) failures.push("la versión del plugin no coincide con la versión del CRM");
for (const symbol of [
  "add_menu_page", "register_rest_route", "add_shortcode", "wp_remote_get",
  "wp_remote_post", "wp_schedule_event", "wp_schedule_single_event",
  "hash_hmac", "hash_equals", "wp_verify_nonce", "register_activation_hook",
  "X-Lumark-Signature", "X-API-Key", "lumark_inventory", "lumark_property",
  "api/connect/v1/integrations", "webhooks/register",
  "lmk1.", "parse_connection_key", "connection_key", "cardCarousel",
  "tab_whatsapp", "data-design-range", "data-design-color",
  "lumark_connect_connections", "api_key_cipher", "connection_selected[",
  "__lumark_connection_id", "integrationId",
]) {
  if (!all.includes(symbol)) failures.push(`falta símbolo ${symbol}`);
}
for (const forbidden of ["wp_remote_request", "DELETE FROM", "UPDATE /*", "sanitize_key($field"]) {
  if (all.includes(forbidden)) failures.push(`operación no autorizada: ${forbidden}`);
}
if (!all.includes('wp_verify_nonce') || !all.includes('openssl_encrypt')) {
  failures.push("faltan controles de seguridad (nonce/cifrado)");
}
if (!existsSync(zip)) {
  failures.push("falta public/plugin/lumark-connect.zip");
} else {
  const listing = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8" });
  for (const file of files) {
    if (!listing.split("\n").includes(`lumark-connect/${file}`)) failures.push(`ZIP: falta ${file}`);
    else {
      const archived = execFileSync("unzip", ["-p", zip, `lumark-connect/${file}`]);
      const source = readFileSync(path.join(pluginDir, file));
      if (!archived.equals(source)) failures.push(`ZIP desactualizado: ${file}`);
    }
  }
  if (listing.includes(".env") || listing.includes(".git")) failures.push("ZIP contiene archivos privados");
  const hash = createHash("sha256").update(readFileSync(zip)).digest("hex");
  console.log("ZIP SHA-256:", hash);
}
if (failures.length) {
  console.error("FALLOS:\n- " + failures.join("\n- "));
  process.exit(1);
}
console.log("Verificación del plugin: OK");
