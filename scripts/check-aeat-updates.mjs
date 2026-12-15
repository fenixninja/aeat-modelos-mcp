import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const manifestPath = join(root, "data", "sources_manifest.json");

const SOURCES = [
  {
    id: "aeat_pago_openapi_yaml",
    label: "AEAT Pago de Tributos REST — OpenAPI (PagoAutoliquidacionesIBAN.yaml)",
    url: "https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/Pago_impuestos/PagoAutoliquidacionesIBAN.yaml",
  },
  {
    id: "aeat_pago_errores_xlsx",
    label: "AEAT Pago de Tributos REST — Códigos de error (ErroresServicioPago.xlsx)",
    url: "https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/Pago_impuestos/ErroresServicioPago.xlsx",
  },
  {
    id: "aeat_pago_rest_pdf",
    label: "AEAT Pago de Tributos REST — Descripción técnica (PagoImpuestosServiciosREST.pdf)",
    url: "https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/Pago_impuestos/PagoImpuestosServiciosREST.pdf",
  },
];

const args = process.argv.slice(2);
const isInit = args.includes("--init");
const reportIdx = args.indexOf("--report");
const reportPath = reportIdx !== -1 ? args[reportIdx + 1] : null;

const snapshots = [];
for (const s of SOURCES) {
  const res = await fetch(s.url, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${s.url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  snapshots.push({
    id: s.id,
    label: s.label,
    url: s.url,
    bytes: buf.length,
    sha256: createHash("sha256").update(buf).digest("hex"),
    last_modified: res.headers.get("last-modified") ?? null,
    checked_at: new Date().toISOString(),
  });
}

if (isInit) {
  writeFileSync(
    manifestPath,
    JSON.stringify({ updated_at: new Date().toISOString(), sources: snapshots }, null, 2) + "\n",
    "utf-8"
  );
  console.log(`[INIT] Saved ${snapshots.length} AEAT source hashes to data/sources_manifest.json`);
  process.exit(0);
}

const existing = JSON.parse(readFileSync(manifestPath, "utf-8"));
const oldById = new Map(existing.sources.map((s) => [s.id, s]));
const changes = snapshots.filter((snap) => oldById.get(snap.id)?.sha256 !== snap.sha256);

if (changes.length === 0) {
  console.log(`[OK] All ${snapshots.length} official AEAT Pago REST sources are up to date.`);
  process.exit(0);
}

const report = [
  `## Actualización detectada en documentación oficial AEAT (${new Date().toISOString().slice(0, 10)})`,
  "",
  ...changes.map((s) => `- **${s.label}** (\`${s.id}\`): ${s.url} (nuevo SHA-256 \`${s.sha256.slice(0, 16)}...\`, ${s.bytes} bytes)`),
].join("\n");

console.log(report);
if (reportPath) writeFileSync(reportPath, report + "\n", "utf-8");
process.exit(2);
