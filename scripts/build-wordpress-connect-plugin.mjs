#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const root = path.resolve(import.meta.dirname, "..");
const pluginRoot = path.join(root, "plugin", "lumark-connect");
const output = path.join(root, "public", "plugin", "lumark-connect.zip");
const files = [
  "lumark-connect.php",
  "admin/class-lumark-admin.php",
  "includes/class-lumark-client.php",
  "includes/class-lumark-permissions.php",
  "includes/class-lumark-session.php",
  "includes/class-lumark-render.php",
  "includes/class-lumark-sync.php",
  "includes/class-lumark-webhooks.php",
  "public/class-lumark-shortcodes.php",
  "assets/lumark-admin.css",
  "assets/lumark-admin.js",
  "assets/lumark-connect.css",
  "assets/lumark-connect.js",
  "readme.txt",
];

const entries = {};
for (const file of files) entries[`lumark-connect/${file}`] = new Uint8Array(readFileSync(path.join(pluginRoot, file)));
writeFileSync(output, zipSync(entries, { level: 9 }));
console.log(`WordPress Connect plugin rebuilt (${files.length} files).`);
