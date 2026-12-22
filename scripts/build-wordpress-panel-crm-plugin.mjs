#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zipSync } from "fflate";

const root = path.resolve(import.meta.dirname, "..");
const pluginRoot = path.join(root, "plugin", "wordpress-panel-crm");
const output = path.join(root, "public", "plugin", "wordpress-panel-crm.zip");
const files = [
  "wordpress-panel-crm.php",
  "admin/class-wppc-admin.php",
  "includes/class-wppc-client.php",
  "public/class-wppc-shortcodes.php",
  "assets/wppc-admin.css",
  "assets/wppc-panel.css",
  "readme.txt",
];

const entries = {};
for (const file of files) entries[`wordpress-panel-crm/${file}`] = new Uint8Array(readFileSync(path.join(pluginRoot, file)));
writeFileSync(output, zipSync(entries, { level: 9 }));
console.log(`WordPress Panel CRM plugin rebuilt (${files.length} files).`);
