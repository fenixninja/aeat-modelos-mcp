import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");
const serverPath = join(root, "dist", "index.js");

const proc = spawn(process.execPath, [serverPath], {
  stdio: ["pipe", "pipe", "pipe"],
});

let buffer = "";
const pending = new Map();

proc.stdout.setEncoding("utf-8");
proc.stdout.on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop() || "";
  for (const line of lines) {
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const resolve = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  }
});

let nextId = 1;
function rpc(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout on ${method}`)), 8000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      if (msg.error) reject(new Error(`${method} error: ${JSON.stringify(msg.error)}`));
      else resolve(msg.result);
    });
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

try {
  const init = await rpc("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "smoke-test", version: "1.0.0" },
  });
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  assert.equal(init.serverInfo.name, "aeat-modelos-mcp");

  const tools = await rpc("tools/list");
  assert.equal(tools.tools.length, 12, `Expected 12 tools, got ${tools.tools.length}`);

  const prompts = await rpc("prompts/list");
  assert.equal(prompts.prompts.length, 2, `Expected 2 prompts, got ${prompts.prompts.length}`);

  const resources = await rpc("resources/list");
  assert.equal(resources.resources.length, 6, `Expected 6 resources, got ${resources.resources.length}`);

  // Validate DNI/NIF
  const nifRes = await rpc("tools/call", {
    name: "validate_spanish_tax_id",
    arguments: { tax_id: "12345678Z" },
  });
  assert.equal(JSON.parse(nifRes.content[0].text).valid, true);

  // Validate Spanish IBAN (official test IBAN ES91 2100 0418 4502 0005 1332)
  const ibanRes = await rpc("tools/call", {
    name: "validate_spanish_iban",
    arguments: { iban: "ES91 2100 0418 4502 0005 1332" },
  });
  assert.equal(JSON.parse(ibanRes.content[0].text).valid, true);

  // Calculate Modelo 303
  const m303Res = await rpc("tools/call", {
    name: "calculate_tax_model",
    arguments: { model: "303", iva_devengado: 2100, iva_deducible: 600, cuotas_compensar_periodos_anteriores: 200 },
  });
  assert.equal(JSON.parse(m303Res.content[0].text).casillas_clave.casilla_71_resultado_liquidacion, 1300);

  // Calculate Modelo 130
  const m130Res = await rpc("tools/call", {
    name: "calculate_tax_model",
    arguments: { model: "130", ingresos_acumulados_anio: 20000, gastos_deducibles_acumulados_anio: 5000, retenciones_soportadas_acumuladas: 1000 },
  });
  assert.equal(JSON.parse(m130Res.content[0].text).casillas_clave.casilla_19_total_liquidacion, 2000);

  // Lookup Pago REST error
  const errRes = await rpc("tools/call", {
    name: "lookup_pago_error",
    arguments: { code: "401" },
  });
  assert.equal(JSON.parse(errRes.content[0].text).total_matches, 1);

  // Lookup Pago REST OpenAPI spec
  const specRes = await rpc("tools/call", {
    name: "lookup_pago_rest_spec",
    arguments: {},
  });
  assert.equal(JSON.parse(specRes.content[0].text).paths.length, 3);

  // Test Presentación Directa spec & payload builder
  const pdSpecRes = await rpc("tools/call", {
    name: "get_presentacion_directa_spec",
    arguments: { model: "303" },
  });
  assert.equal(JSON.parse(pdSpecRes.content[0].text).model_check.supported_in_presentacion_directa, true);

  const pdPayloadRes = await rpc("tools/call", {
    name: "build_presentacion_directa_payload",
    arguments: {
      service: "validacion",
      environment: "preproduction",
      modelo: "303",
      ejercicio: "2026",
      periodo: "1T",
      f01_raw: "<T30301000>TEST\r\nLINE2</T30301000>",
    },
  });
  const pdPayloadJson = JSON.parse(pdPayloadRes.content[0].text);
  assert.equal(pdPayloadJson.valid, true);
  assert.ok(!pdPayloadJson.payload.F01.includes("\n"));

  console.log(
    `[PASS] aeat-modelos-mcp v${init.serverInfo.version}: ${tools.tools.length} tools, ${prompts.prompts.length} prompts, ${resources.resources.length} resources verified.`
  );
} finally {
  proc.kill();
}
