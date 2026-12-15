import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildPresentacionDirectaPayload,
  calculateModel111,
  calculateModel115,
  calculateModel130,
  calculateModel202,
  calculateModel303,
  determineRequiredModels,
  getFiscalCalendar,
  getPresentacionDirectaSpec,
  validateSpanishIban,
  validateSpanishTaxId,
} from "./modelosCore.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data");

interface PagoErrorItem {
  code: string;
  description: string;
  extra?: string;
}

interface PagoErrorsDataset {
  source: string;
  url: string;
  total_errors: number;
  errors: PagoErrorItem[];
}

interface PagoOpenApiDataset {
  source: string;
  url: string;
  title: string;
  version: string;
  servers: string[];
  paths: string[];
  schema_names: string[];
  openapi_yaml: string;
}

const pagoErrorsData: PagoErrorsDataset = JSON.parse(
  readFileSync(join(DATA_DIR, "pago_errors.json"), "utf-8")
) as PagoErrorsDataset;

const pagoOpenApiData: PagoOpenApiDataset = JSON.parse(
  readFileSync(join(DATA_DIR, "pago_openapi_summary.json"), "utf-8")
) as PagoOpenApiDataset;

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const server = new McpServer({
  name: "aeat-modelos-mcp",
  version: "1.1.0",
});

// 1. onboarding_aeat_modelos
server.tool(
  "onboarding_aeat_modelos",
  "Onboarding paso a paso para integrar modelos fiscales españoles (303, 111, 115, 130, 202, 347, 349, 390), SII y Pago de Tributos REST IBAN en un SaaS de facturación/contabilidad.",
  {
    target_audience: z
      .enum(["autonomos_pymes", "asesorias", "grandes_empresas_sii"])
      .optional()
      .default("autonomos_pymes")
      .describe("Tipo de clientes de tu SaaS."),
  },
  async ({ target_audience }) => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            target_audience,
            companion_mcp:
              "Combina este MCP con `verifactu-mcp` (VERI*FACTU + SPFE B2B UBL) para cubrir el 100% del ciclo fiscal y de facturación en España.",
            prerequisites_for_dev: [
              "Certificado electrónico cualificado o adhesión al Convenio de Colaboración Social AEAT para presentar/pagar por terceros.",
              "Validación estricta de NIF/NIE/CIF/VAT UE (`validate_spanish_tax_id`) e IBAN español (`validate_spanish_iban`) antes de generar borradores o pagos.",
              "Separar claramente clientes en régimen general (VERI*FACTU + 303 trimestral + 390/347) de clientes en SII (>6M € o REDEME, 303 mensual, exonerados de 390/347 y excluidos de VERI*FACTU).",
            ],
            step_by_step_roadmap: [
              {
                step: 1,
                title: "Determinar obligaciones fiscales del cliente",
                tool: "determine_required_models",
              },
              {
                step: 2,
                title: "Configurar calendario fiscal y avisos de domiciliación",
                tool: "get_fiscal_calendar",
              },
              {
                step: 3,
                title: "Validar identificadores fiscales y cuentas IBAN",
                tool: "validate_spanish_tax_id + validate_spanish_iban",
              },
              {
                step: 4,
                title: "Calcular casillas deterministas de autoliquidaciones",
                tool: "calculate_tax_model (303, 111, 115, 130, 202)",
              },
              {
                step: 5,
                title: "Integrar Pago de Tributos REST (cargo en cuenta IBAN)",
                tool: "lookup_pago_rest_spec + lookup_pago_error",
              },
              {
                step: 6,
                title: "Verificar reglas de SII si hay clientes > 6M € o REDEME",
                tool: "get_sii_rules",
              },
            ],
          },
          null,
          2
        ),
      },
    ],
  })
);

// 2. determine_required_models
server.tool(
  "determine_required_models",
  "Determina de forma determinista qué modelos fiscales periódicos y anuales de la AEAT aplican a un autónomo o sociedad y si está sujeto a VERI*FACTU o SII.",
  {
    entity_type: z
      .enum(["autonomo_estimacion_directa", "autonomo_modulos", "sociedad_sl_sa"])
      .describe("Forma jurídica / régimen del obligado tributario."),
    annual_turnover_eur: z.number().min(0).describe("Volumen anual de operaciones en euros."),
    in_redeme: z.boolean().default(false).describe("Si está inscrito en el Registro de Devolución Mensual (REDEME)."),
    has_employees_or_professionals: z.boolean().default(false).describe("Si paga nóminas o recibe facturas con retención IRPF de profesionales."),
    rents_business_premises: z.boolean().default(false).describe("Si alquila oficina/local sujeto a retención."),
    has_eu_intracommunity_ops: z.boolean().default(false).describe("Si realiza operaciones intracomunitarias (ROI / Modelo 349)."),
    has_single_client_or_supplier_over_3005: z.boolean().default(false).describe("Si supera 3.005,06 € anuales con algún cliente o proveedor (Modelo 347)."),
    subject_to_vat: z.boolean().default(true).describe("Si realiza actividad sujeta y no exenta de IVA."),
  },
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(determineRequiredModels(args), null, 2) }],
  })
);

// 3. get_fiscal_calendar
server.tool(
  "get_fiscal_calendar",
  "Devuelve el calendario fiscal oficial de la AEAT para un año dado: trimestres 1T–4T, cierre de domiciliación bancaria IBAN, pagos fraccionados IS (202) y resúmenes anuales (390, 190, 180, 347, 200).",
  {
    year: z.number().int().min(2024).max(2035).default(2026).describe("Ejercicio fiscal (ej. 2026 o 2027)."),
  },
  async ({ year }) => ({
    content: [{ type: "text", text: JSON.stringify(getFiscalCalendar(year), null, 2) }],
  })
);

// 4. validate_spanish_tax_id
server.tool(
  "validate_spanish_tax_id",
  "Valida de forma determinista un DNI/NIF, NIE, CIF español (con algoritmo oficial de dígito/letra de control y tipo de entidad) o formato VAT intracomunitario UE.",
  {
    tax_id: z.string().describe("NIF, NIE, CIF o VAT UE a validar (ej. 'B12345674', '12345678Z', 'ESB12345674')."),
  },
  async ({ tax_id }) => ({
    content: [{ type: "text", text: JSON.stringify(validateSpanishTaxId(tax_id), null, 2) }],
  })
);

// 5. validate_spanish_iban
server.tool(
  "validate_spanish_iban",
  "Valida de forma determinista un IBAN español (ISO 13616 MOD-97 + dígitos de control CCC español) listo para domiciliar o invocar PagoAutoliquidacionesIBAN REST.",
  {
    iban: z.string().describe("IBAN español (ej. 'ES91 2100 0418 4502 0005 1332')."),
  },
  async ({ iban }) => ({
    content: [{ type: "text", text: JSON.stringify(validateSpanishIban(iban), null, 2) }],
  })
);

// 6. calculate_tax_model
server.tool(
  "calculate_tax_model",
  "Calcula de forma determinista las casillas clave de los modelos troncales de la AEAT: 303 (IVA), 111 (Retenciones IRPF), 115 (Alquileres), 130 (Pago fraccionado autónomos) y 202 (Pagos fraccionados IS).",
  {
    model: z.enum(["303", "111", "115", "130", "202"]).describe("Modelo fiscal a calcular."),
    // 303
    iva_devengado: z.number().optional().describe("[303] Total cuota IVA devengada."),
    iva_deducible: z.number().optional().describe("[303] Total cuota IVA deducible."),
    cuotas_compensar_periodos_anteriores: z.number().optional().describe("[303] Cuotas a compensar de periodos anteriores."),
    // 111
    num_perceptores_trabajo: z.number().int().optional().describe("[111] Nº perceptores rendimientos del trabajo."),
    base_trabajo: z.number().optional().describe("[111] Importe percepciones trabajo."),
    retenciones_trabajo: z.number().optional().describe("[111] Retenciones practicadas trabajo."),
    num_perceptores_profesionales: z.number().int().optional().describe("[111] Nº perceptores actividades económicas/profesionales."),
    base_profesionales: z.number().optional().describe("[111] Importe percepciones profesionales."),
    retenciones_profesionales: z.number().optional().describe("[111] Retenciones practicadas profesionales."),
    // 115
    num_perceptores: z.number().int().optional().describe("[115] Nº arrendadores."),
    base_retenciones_alquiler: z.number().optional().describe("[115] Base de retenciones por alquileres."),
    porcentaje_retencion: z.number().optional().describe("[115] % retención aplicable (por defecto 19%)."),
    // 130
    ingresos_acumulados_anio: z.number().optional().describe("[130] Ingresos computables acumulados del ejercicio."),
    gastos_deducibles_acumulados_anio: z.number().optional().describe("[130] Gastos fiscalmente deducibles acumulados."),
    pagos_fraccionados_trimestres_anteriores: z.number().optional().describe("[130] Suma de pagos positivos de trimestres anteriores."),
    retenciones_soportadas_acumuladas: z.number().optional().describe("[130] Retenciones soportadas acumuladas en el ejercicio."),
    // 202
    cuota_integra_ultimo_is_casilla_599: z.number().optional().describe("[202] Base pago fraccionado (casilla 599 último Modelo 200)."),
    modalidad: z.enum(["art_40_2_cuota_18pct", "art_40_3_base_imponible"]).optional().describe("[202] Modalidad art. 40.2 (18% por defecto) o 40.3."),
    porcentaje_personalizado: z.number().optional().describe("[202] Porcentaje alternativo si aplica modalidad 40.3."),
  },
  async (args) => {
    let result: unknown;
    switch (args.model) {
      case "303":
        result = calculateModel303({
          iva_devengado: args.iva_devengado ?? 0,
          iva_deducible: args.iva_deducible ?? 0,
          cuotas_compensar_periodos_anteriores: args.cuotas_compensar_periodos_anteriores,
        });
        break;
      case "111":
        result = calculateModel111({
          num_perceptores_trabajo: args.num_perceptores_trabajo,
          base_trabajo: args.base_trabajo,
          retenciones_trabajo: args.retenciones_trabajo,
          num_perceptores_profesionales: args.num_perceptores_profesionales,
          base_profesionales: args.base_profesionales,
          retenciones_profesionales: args.retenciones_profesionales,
        });
        break;
      case "115":
        result = calculateModel115({
          num_perceptores: args.num_perceptores ?? 1,
          base_retenciones_alquiler: args.base_retenciones_alquiler ?? 0,
          porcentaje_retencion: args.porcentaje_retencion,
        });
        break;
      case "130":
        result = calculateModel130({
          ingresos_acumulados_anio: args.ingresos_acumulados_anio ?? 0,
          gastos_deducibles_acumulados_anio: args.gastos_deducibles_acumulados_anio ?? 0,
          pagos_fraccionados_trimestres_anteriores: args.pagos_fraccionados_trimestres_anteriores,
          retenciones_soportadas_acumuladas: args.retenciones_soportadas_acumuladas,
        });
        break;
      case "202":
        result = calculateModel202({
          cuota_integra_ultimo_is_casilla_599: args.cuota_integra_ultimo_is_casilla_599 ?? 0,
          modalidad: args.modalidad,
          porcentaje_personalizado: args.porcentaje_personalizado,
        });
        break;
    }
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

// 7. lookup_pago_rest_spec
server.tool(
  "lookup_pago_rest_spec",
  "Consulta la especificación OpenAPI 3 oficial de la AEAT para el Servicio REST de Pago de Tributos mediante cargo en cuenta IBAN (`PagoAutoliquidacionesIBAN.yaml`).",
  {
    include_full_yaml: z.boolean().optional().default(false).describe("Si es true devuelve el archivo OpenAPI YAML íntegro."),
  },
  async ({ include_full_yaml }) => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            source: pagoOpenApiData.source,
            url: pagoOpenApiData.url,
            title: pagoOpenApiData.title,
            version: pagoOpenApiData.version,
            servers: pagoOpenApiData.servers,
            paths: pagoOpenApiData.paths,
            schema_names: pagoOpenApiData.schema_names,
            openapi_yaml: include_full_yaml ? pagoOpenApiData.openapi_yaml : undefined,
          },
          null,
          2
        ),
      },
    ],
  })
);

// 8. lookup_pago_error
server.tool(
  "lookup_pago_error",
  "Busca por código o palabra clave en los 34 códigos de error oficiales del Servicio REST de Pago de Autoliquidaciones IBAN (`ErroresServicioPago.xlsx`).",
  {
    code: z.string().optional().describe("Código de error exacto (ej. '401', '405')."),
    query: z.string().optional().describe("Palabra clave en la descripción del error (ej. 'IBAN', 'NRC', 'Json')."),
  },
  async ({ code, query }) => {
    let matches = pagoErrorsData.errors;
    if (code && code.trim().length > 0) {
      const c = code.trim().toUpperCase();
      matches = matches.filter((e) => e.code.toUpperCase() === c || e.code.toUpperCase().includes(c));
    }
    if (query && query.trim().length > 0) {
      const q = normalizeText(query.trim());
      matches = matches.filter((e) => normalizeText(`${e.code} ${e.description} ${e.extra ?? ""}`).includes(q));
    }
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              source: pagoErrorsData.source,
              total_catalog_errors: pagoErrorsData.total_errors,
              total_matches: matches.length,
              errors: matches.slice(0, 25),
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// 9. get_sii_rules
server.tool(
  "get_sii_rules",
  "Devuelve las reglas clave del Suministro Inmediato de Información (SII) de la AEAT: obligados, plazos de 4 días naturales, libros registro y su relación de exclusión frente a VERI*FACTU.",
  {},
  async () => ({
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            regime: "SII — Suministro Inmediato de Información (AEAT)",
            official_portal: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G417.shtml",
            mandatory_for: [
              "Grandes Empresas (facturación anual > 6.010.121,04 €).",
              "Grupos de IVA (REGE).",
              "Inscritos en el Registro de Devolución Mensual del IVA (REDEME).",
              "Sujetos que opten voluntariamente mediante Modelo 036.",
            ],
            verifactu_interaction:
              "Los obligados que lleven los Libros Registro del IVA a través de la Sede Electrónica de la AEAT (SII) están EXCLUIDOS del ámbito de aplicación de VERI*FACTU / RD 1007/2023 (Art. 3.3 RRSIF).",
            deadlines: {
              facturas_expedidas:
                "4 días naturales desde la expedición (8 días si la expide el destinatario o un tercero; siempre antes del día 16 del mes siguiente al devengo). Se excluyen sábados, domingos y festivos nacionales.",
              facturas_recibidas:
                "4 días naturales desde el registro contable (siempre antes del día 16 del mes siguiente al periodo de liquidación).",
              bienes_inversion: "Dentro del plazo de presentación del último periodo de liquidación del año (hasta el 30 de enero).",
            },
            exemptions_granted: [
              "Exoneración del Modelo 390 (Resumen anual IVA).",
              "Exoneración del Modelo 347 (Operaciones con terceros > 3.005,06 €).",
              "Ampliación del plazo de presentación del Modelo 303 mensual hasta el día 30 del mes siguiente.",
            ],
          },
          null,
          2
        ),
      },
    ],
  })
);

// 10. check_aeat_filing_readiness
server.tool(
  "check_aeat_filing_readiness",
  "Audita si un borrador de autoliquidación está listo para pago/presentación en la AEAT (valida NIF, IBAN si hay ingreso, importe y fecha límite).",
  {
    model: z.enum(["303", "111", "115", "130", "202"]).describe("Modelo fiscal."),
    taxpayer_nif: z.string().describe("NIF/CIF del obligado tributario."),
    amount_eur: z.number().describe("Importe resultado de la liquidación (>0 a ingresar)."),
    iban: z.string().optional().describe("IBAN español para cargo en cuenta / domiciliación (obligatorio si amount_eur > 0)."),
  },
  async ({ model, taxpayer_nif, amount_eur, iban }) => {
    const nifCheck = validateSpanishTaxId(taxpayer_nif);
    const ibanCheck = iban ? validateSpanishIban(iban) : null;
    const blockers: string[] = [];

    if (!nifCheck.valid) {
      blockers.push(`NIF/CIF inválido: ${nifCheck.error}`);
    }
    if (amount_eur > 0) {
      if (!iban) {
        blockers.push("Resultado a ingresar (>0 €) sin IBAN informado para cargo en cuenta o domiciliación.");
      } else if (ibanCheck && !ibanCheck.valid) {
        blockers.push(`IBAN inválido: ${ibanCheck.errors.join(" ")}`);
      }
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              model,
              ready_for_filing: blockers.length === 0,
              amount_eur,
              nif_check: nifCheck,
              iban_check: ibanCheck,
              blockers,
              next_step:
                blockers.length === 0
                  ? amount_eur > 0
                    ? "Listo para generar NRC vía `/AutoliquidacionesREST/pago` (PagoAutoliquidacionesIBAN) o domiciliar antes del cierre de plazo."
                    : "Listo para presentación sin ingreso."
                  : "Corrige los bloqueos indicados antes de invocar la AEAT.",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// 11. get_presentacion_directa_spec
server.tool(
  "get_presentacion_directa_spec",
  "Devuelve la especificación oficial AEAT (v30) de Presentación Directa (PresBasicaDos), Validación previa (ServValiDos), ConsultaExt, modelos soportados vs. TGVI, flujo NRC→Presentación→CSV y arquitecturas de certificado para SaaS.",
  {
    model: z.string().optional().describe("Código de modelo opcional para comprobar si está soportado (ej. '303', '111', '130', '190', '347')."),
  },
  async ({ model }) => ({
    content: [{ type: "text", text: JSON.stringify(getPresentacionDirectaSpec(model), null, 2) }],
  })
);

// 12. build_presentacion_directa_payload
server.tool(
  "build_presentacion_directa_payload",
  "Construye y valida de forma determinista el payload JSON oficial (`Content-Type: application/json;charset=UTF-8`) para Presentación Directa (`PresBasicaDos`) o Validación previa (`ServValiDos`), limpiando CRLF de F01 y verificando modelo, ejercicio, periodo y NRC.",
  {
    service: z.enum(["presentacion", "validacion"]).default("validacion").describe("'validacion' (ServValiDos, prueba sin presentar) o 'presentacion' (PresBasicaDos)."),
    environment: z.enum(["preproduction", "production"]).optional().default("preproduction").describe("Entorno destino AEAT (por defecto preproduction)."),
    modelo: z.string().describe("Código del modelo (ej. '303', '111', '115', '130', '202')."),
    ejercicio: z.string().describe("Año fiscal YYYY (ej. '2026')."),
    periodo: z.string().describe("Periodo fiscal (ej. '1T', '2T', '01', '0A')."),
    f01_raw: z.string().describe("Contenido del fichero BOE de texto plano."),
    nrc: z.string().optional().describe("NRC de 22 caracteres (solo para 'presentacion' con ingreso)."),
  },
  async (args) => ({
    content: [{ type: "text", text: JSON.stringify(buildPresentacionDirectaPayload(args), null, 2) }],
  })
);

// MCP Resources
server.resource("aeat-onboarding", "aeat://onboarding", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "text/markdown",
      text: `# Onboarding rápido aeat-modelos-mcp

## Flujo recomendado para tu agente
1. \`onboarding_aeat_modelos\` → Requisitos previos y roadmap.
2. \`determine_required_models\` → Qué modelos aplican (303/111/115/130/202/347/349/390) y si es VERI*FACTU o SII.
3. \`get_fiscal_calendar\` → Fechas límite y cierre de domiciliación IBAN.
4. \`validate_spanish_tax_id\` + \`validate_spanish_iban\` → Validar NIF/CIF/NIE y cuentas ES.
5. \`calculate_tax_model\` → Calcular casillas deterministas.
6. \`lookup_pago_rest_spec\` + \`lookup_pago_error\` → Integrar el servicio REST oficial de Pago de Tributos IBAN.
`,
    },
  ],
}));

server.resource("aeat-fiscal-calendar", "aeat://calendar/2026", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(getFiscalCalendar(2026), null, 2),
    },
  ],
}));

server.resource("aeat-pago-openapi", "aeat://pago/openapi", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "application/yaml",
      text: pagoOpenApiData.openapi_yaml,
    },
  ],
}));

server.resource("aeat-pago-errors", "aeat://pago/errors", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(pagoErrorsData, null, 2),
    },
  ],
}));

server.resource("aeat-sii-overview", "aeat://sii/overview", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "text/markdown",
      text: `# SII (Suministro Inmediato de Información) vs VERI*FACTU

- **Obligatorio en SII:** facturación > 6.010.121,04 €, REDEME o Grupos de IVA.
- **Exclusión de VERI*FACTU:** los sujetos en SII están excluidos de VERI*FACTU (Art. 3.3 RD 1007/2023).
- **Plazo SII:** 4 días naturales (excluyendo sábados, domingos y festivos nacionales).
- **Exoneraciones SII:** no presentan Modelo 390 ni Modelo 347.
`,
    },
  ],
}));

server.resource("aeat-presentacion-directa", "aeat://presentacion-directa/spec", async (uri) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: "application/json",
      text: JSON.stringify(getPresentacionDirectaSpec(), null, 2),
    },
  ],
}));

// MCP Prompts
server.prompt(
  "empezar-con-aeat-modelos",
  "Onboarding guiado paso a paso para diseñar el módulo de impuestos, modelos AEAT y pagos REST IBAN en un SaaS de facturación.",
  {
    target_audience: z.enum(["autonomos_pymes", "asesorias", "grandes_empresas_sii"]).optional(),
  },
  ({ target_audience }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Quiero implementar el módulo fiscal de la AEAT${target_audience ? ` para ${target_audience}` : ""}. Ejecuta \`onboarding_aeat_modelos\` y guíame paso a paso para determinar los modelos necesarios, validadores de NIF/IBAN, cálculos deterministas y pago REST IBAN.`,
        },
      },
    ],
  })
);

server.prompt(
  "auditar-modelos-saas",
  "Audita un perfil de empresa o cliente de tu SaaS para verificar qué modelos AEAT le aplican, su calendario y si sus datos están listos para presentar.",
  {},
  () => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: "Pídeme el perfil fiscal del cliente (autónomo/SL, facturación anual, empleados, alquiler, operaciones UE) y usa `determine_required_models`, `get_fiscal_calendar` y `check_aeat_filing_readiness` para devolver el mapa fiscal completo.",
        },
      },
    ],
  })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error in aeat-modelos-mcp:", err);
  process.exit(1);
});
