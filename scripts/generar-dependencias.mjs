/**
 * Lista de librerías que corren en producción, sacada de pnpm-lock.yaml. La usa
 * el panel de Seguridad para preguntar por vulnerabilidades conocidas.
 *
 *   pnpm deps:lista   → reescribe src/server/security/dependencies.json
 *
 * Una prueba unitaria falla si el candado cambió y la lista no.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const unquote = (text) => text.trim().replace(/^'(.*)'$/, "$1");
const withoutPeers = (key) => key.replace(/\(.*$/, "");

export function productionPackages(lock) {
  const lines = lock.split("\n");
  const roots = [];
  const graph = new Map();
  let area = "", importer = "", group = "", name = "", entry = "";
  for (const line of lines) {
    if (/^\S/.test(line)) { area = line.replace(/:.*$/, ""); importer = ""; entry = ""; continue; }
    if (area === "importers") {
      const at = line.match(/^ {2}(\S+):$/); if (at) { importer = unquote(at[1]); continue; }
      const kind = line.match(/^ {4}(\w+):$/); if (kind) { group = kind[1]; continue; }
      const dep = line.match(/^ {6}(\S+):$/); if (dep) { name = unquote(dep[1]); continue; }
      const version = line.match(/^ {8}version: (.+)$/);
      if (version && importer === "." && (group === "dependencies" || group === "optionalDependencies")) roots.push([name, unquote(version[1])]);
    } else if (area === "snapshots") {
      const at = line.match(/^ {2}(\S.*?):(?: \{\})?$/); if (at) { entry = unquote(at[1]); graph.set(entry, []); group = ""; continue; }
      const kind = line.match(/^ {4}(\w+):$/); if (kind) { group = kind[1]; continue; }
      const dep = line.match(/^ {6}(\S+): (.+)$/);
      if (dep && entry && (group === "dependencies" || group === "optionalDependencies")) graph.get(entry).push([unquote(dep[1]), unquote(dep[2])]);
    }
  }
  const keyOf = ([dep, version]) => (graph.has(version) ? version : `${dep}@${version}`);
  const seen = new Set();
  const queue = roots.map(keyOf);
  while (queue.length) {
    const key = queue.pop();
    if (seen.has(key)) continue;
    if (!graph.has(key)) throw new Error(`El candado no describe ${key}`);
    seen.add(key);
    queue.push(...graph.get(key).map(keyOf));
  }
  return [...new Set([...seen].map(withoutPeers))].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const packages = productionPackages(readFileSync("pnpm-lock.yaml", "utf8"));
  writeFileSync("src/server/security/dependencies.json", `${JSON.stringify(packages, null, 0).replaceAll('","', '",\n"')}\n`);
  console.log(`${packages.length} librerías en producción`);
}
