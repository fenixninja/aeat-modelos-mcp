export interface TaxIdValidationResult {
  input: string;
  normalized: string;
  valid: boolean;
  type: "DNI/NIF" | "NIE" | "CIF" | "VAT_UE" | "UNKNOWN";
  expected_control?: string;
  actual_control?: string;
  entity_type?: string;
  error?: string;
}

const NIF_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const CIF_LETTERS = "JABCDEFGHI";
const CIF_ENTITY_TYPES: Record<string, string> = {
  A: "Sociedad Anónima (S.A.)",
  B: "Sociedad de Responsabilidad Limitada (S.L.)",
  C: "Sociedad Colectiva",
  D: "Sociedad Comanditaria",
  E: "Comunidad de Bienes / Herencia Yacente",
  F: "Sociedad Cooperativa",
  G: "Asociación",
  H: "Comunidad de Propietarios",
  J: "Sociedad Civil",
  N: "Entidad extranjera",
  P: "Corporación Local",
  Q: "Organismo Público",
  R: "Congregación o Institución Religiosa",
  S: "Órgano de la Administración del Estado / CCAA",
  U: "Unión Temporal de Empresas (UTE)",
  V: "Otros tipos no definidos",
  W: "Establecimiento permanente de entidad no residente",
};

export function validateSpanishTaxId(raw: string): TaxIdValidationResult {
  const normalized = raw.trim().toUpperCase().replace(/[\s.-]/g, "");

  // 1. DNI / NIF (8 digits + letter)
  if (/^\d{8}[A-Z]$/.test(normalized)) {
    const num = Number(normalized.slice(0, 8));
    const expected = NIF_LETTERS[num % 23];
    const actual = normalized[8];
    return {
      input: raw,
      normalized,
      valid: actual === expected,
      type: "DNI/NIF",
      expected_control: expected,
      actual_control: actual,
      error: actual === expected ? undefined : `Letra de control incorrecta: esperada '${expected}', recibida '${actual}'.`,
    };
  }

  // 2. NIE (X/Y/Z + 7 digits + letter)
  if (/^[XYZ]\d{7}[A-Z]$/.test(normalized)) {
    const prefixMap: Record<string, string> = { X: "0", Y: "1", Z: "2" };
    const num = Number(prefixMap[normalized[0]] + normalized.slice(1, 8));
    const expected = NIF_LETTERS[num % 23];
    const actual = normalized[8];
    return {
      input: raw,
      normalized,
      valid: actual === expected,
      type: "NIE",
      expected_control: expected,
      actual_control: actual,
      error: actual === expected ? undefined : `Letra de control NIE incorrecta: esperada '${expected}', recibida '${actual}'.`,
    };
  }

  // 3. CIF (Letter + 7 digits + control digit/letter)
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(normalized)) {
    const first = normalized[0];
    const digits = normalized.slice(1, 8);
    const actual = normalized[8];

    let sumEven = 0;
    let sumOdd = 0;
    for (let i = 0; i < 7; i++) {
      const d = Number(digits[i]);
      if (i % 2 === 1) {
        sumEven += d;
      } else {
        const doubled = d * 2;
        sumOdd += Math.floor(doubled / 10) + (doubled % 10);
      }
    }
    const total = sumEven + sumOdd;
    const unit = total % 10;
    const controlDigit = unit === 0 ? 0 : 10 - unit;
    const controlLetter = CIF_LETTERS[controlDigit];

    const mustBeLetter = "KPQRSNW".includes(first);
    const mustBeDigit = "ABEH".includes(first);
    const valid = mustBeLetter
      ? actual === controlLetter
      : mustBeDigit
        ? actual === String(controlDigit)
        : actual === String(controlDigit) || actual === controlLetter;

    const expectedStr = mustBeLetter
      ? controlLetter
      : mustBeDigit
        ? String(controlDigit)
        : `${controlDigit} o ${controlLetter}`;

    return {
      input: raw,
      normalized,
      valid,
      type: "CIF",
      entity_type: CIF_ENTITY_TYPES[first],
      expected_control: expectedStr,
      actual_control: actual,
      error: valid ? undefined : `Carácter de control CIF incorrecto: esperado '${expectedStr}', recibido '${actual}'.`,
    };
  }

  // 4. EU VAT basic format check (2-letter ISO country + 4..14 alphanumeric)
  if (/^(AT|BE|BG|CY|CZ|DE|DK|EE|EL|FI|FR|HR|HU|IE|IT|LT|LU|LV|MT|NL|PL|PT|RO|SE|SI|SK)[A-Z0-9]{4,14}$/.test(normalized)) {
    return {
      input: raw,
      normalized,
      valid: true,
      type: "VAT_UE",
      entity_type: `Operador intracomunitario (${normalized.slice(0, 2)}) — verificar alta ROI en VIES antes de emitir factura exenta Art. 25 LIVA.`,
    };
  }

  return {
    input: raw,
    normalized,
    valid: false,
    type: "UNKNOWN",
    error: "No coincide con formato válido de DNI/NIF, NIE, CIF español ni VAT intracomunitario UE.",
  };
}

export interface IbanValidationResult {
  input: string;
  normalized: string;
  valid: boolean;
  country: string;
  check_digits_valid: boolean;
  ccc_valid?: boolean;
  bank_code?: string;
  branch_code?: string;
  account_number?: string;
  errors: string[];
}

function mod97(numStr: string): number {
  let remainder = 0;
  for (const ch of numStr) {
    remainder = (remainder * 10 + Number(ch)) % 97;
  }
  return remainder;
}

function calcCccDigit(tenDigits: string): number {
  const weights = [1, 2, 4, 8, 5, 10, 9, 7, 3, 6];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(tenDigits[i]) * weights[i];
  }
  const rem = 11 - (sum % 11);
  if (rem === 11) return 0;
  if (rem === 10) return 1;
  return rem;
}

export function validateSpanishIban(raw: string): IbanValidationResult {
  const normalized = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  const errors: string[] = [];

  if (!/^ES\d{22}$/.test(normalized)) {
    return {
      input: raw,
      normalized,
      valid: false,
      country: normalized.slice(0, 2) || "UNKNOWN",
      check_digits_valid: false,
      errors: ["Un IBAN español válido debe empezar por 'ES' seguido de 22 dígitos (24 caracteres totales)."],
    };
  }

  // ISO 13616 MOD-97 check: move first 4 chars to end, replace E=14, S=28
  const rearranged = normalized.slice(4) + "1428" + normalized.slice(2, 4);
  const checkDigitsValid = mod97(rearranged) === 1;
  if (!checkDigitsValid) {
    errors.push("Dígitos de control IBAN (ISO 13616 MOD-97) incorrectos.");
  }

  // Spanish CCC control digits check
  const bank = normalized.slice(4, 8);
  const branch = normalized.slice(8, 12);
  const dc1 = Number(normalized[12]);
  const dc2 = Number(normalized[13]);
  const account = normalized.slice(14, 24);

  const expectedDc1 = calcCccDigit("00" + bank + branch);
  const expectedDc2 = calcCccDigit(account);
  const cccValid = dc1 === expectedDc1 && dc2 === expectedDc2;
  if (!cccValid) {
    errors.push(`Dígitos de control CCC español incorrectos: esperados '${expectedDc1}${expectedDc2}', recibidos '${dc1}${dc2}'.`);
  }

  return {
    input: raw,
    normalized,
    valid: checkDigitsValid && cccValid,
    country: "ES",
    check_digits_valid: checkDigitsValid,
    ccc_valid: cccValid,
    bank_code: bank,
    branch_code: branch,
    account_number: account,
    errors,
  };
}

export interface TaxpayerProfile {
  entity_type: "autonomo_estimacion_directa" | "autonomo_modulos" | "sociedad_sl_sa";
  annual_turnover_eur: number;
  in_redeme: boolean;
  has_employees_or_professionals: boolean;
  rents_business_premises: boolean;
  has_eu_intracommunity_ops: boolean;
  has_single_client_or_supplier_over_3005: boolean;
  subject_to_vat: boolean;
}

export function determineRequiredModels(profile: TaxpayerProfile) {
  const periodic: Array<{ model: string; frequency: string; reason: string }> = [];
  const annual: Array<{ model: string; deadline: string; reason: string }> = [];
  const notes: string[] = [];

  const isSii = profile.annual_turnover_eur > 6_010_121.04 || profile.in_redeme;
  const billingSystem = isSii
    ? "SII (Suministro Inmediato de Información — plazo 4 días naturales). EXCLUIDO de VERI*FACTU (Art. 3.3 RD 1007/2023)."
    : "VERI*FACTU / RRSIF (RD 1007/2023, obligatorio 06/10/2028 según RD-ley 43/2026).";

  if (profile.subject_to_vat) {
    periodic.push({
      model: "303",
      frequency: isSii ? "Mensual" : "Trimestral",
      reason: "Autoliquidación periódica de IVA.",
    });
    if (!isSii) {
      annual.push({
        model: "390",
        deadline: "1 al 30 de enero",
        reason: "Declaración-resumen anual de IVA (exonerados los sujetos al SII).",
      });
    } else {
      notes.push("Al estar en SII, queda exonerado de presentar Modelo 390 y Modelo 347.");
    }
  }

  if (profile.has_employees_or_professionals) {
    periodic.push({
      model: "111",
      frequency: profile.annual_turnover_eur > 6_010_121.04 ? "Mensual" : "Trimestral",
      reason: "Retenciones e ingresos a cuenta de IRPF (nóminas y facturas de profesionales).",
    });
    annual.push({
      model: "190",
      deadline: "1 al 31 de enero",
      reason: "Resumen anual de retenciones del Modelo 111.",
    });
  }

  if (profile.rents_business_premises) {
    periodic.push({
      model: "115",
      frequency: profile.annual_turnover_eur > 6_010_121.04 ? "Mensual" : "Trimestral",
      reason: "Retenciones sobre arrendamiento de inmuebles urbanos.",
    });
    annual.push({
      model: "180",
      deadline: "1 al 31 de enero",
      reason: "Resumen anual de retenciones por alquileres (Modelo 115).",
    });
  }

  if (profile.entity_type === "autonomo_estimacion_directa") {
    periodic.push({
      model: "130",
      frequency: "Trimestral",
      reason: "Pago fraccionado IRPF en estimación directa (20% rendimiento neto acumulado), salvo que >=70% de ingresos profesionales lleven retención.",
    });
    annual.push({
      model: "100",
      deadline: "Abril – junio",
      reason: "Declaración anual de la Renta (IRPF).",
    });
  } else if (profile.entity_type === "autonomo_modulos") {
    periodic.push({
      model: "131",
      frequency: "Trimestral",
      reason: "Pago fraccionado IRPF en estimación objetiva (módulos).",
    });
    annual.push({
      model: "100",
      deadline: "Abril – junio",
      reason: "Declaración anual de la Renta (IRPF).",
    });
  } else {
    periodic.push({
      model: "202",
      frequency: "Abril (1P), Octubre (2P) y Diciembre (3P)",
      reason: "Pagos fraccionados a cuenta del Impuesto sobre Sociedades (obligatorio si resultado positivo ejercicio anterior o cifra > 6M €).",
    });
    annual.push({
      model: "200",
      deadline: "1 al 25 de julio (ejercicio coincidente con año natural)",
      reason: "Declaración anual del Impuesto sobre Sociedades.",
    });
  }

  if (profile.has_eu_intracommunity_ops) {
    periodic.push({
      model: "349",
      frequency: "Trimestral o Mensual (si entregas > 50.000 €/trimestre)",
      reason: "Declaración recapitulativa de operaciones intracomunitarias (requiere alta previa en ROI).",
    });
  }

  if (profile.has_single_client_or_supplier_over_3005 && !isSii) {
    annual.push({
      model: "347",
      deadline: "1 al 28/29 de febrero",
      reason: "Declaración anual de operaciones con terceros que superen 3.005,06 € (excluye operaciones ya declaradas en 190/180/349).",
    });
  }

  return {
    billing_reporting_regime: billingSystem,
    is_sii: isSii,
    periodic_models: periodic,
    annual_models: annual,
    notes,
  };
}

export function getFiscalCalendar(year: number) {
  return {
    year,
    note: "Si el día límite cae en sábado, domingo o festivo nacional, se traslada al siguiente día hábil. La domiciliación bancaria IBAN cierra habitualmente 5 días naturales antes del fin de plazo.",
    quarterly_periods: [
      {
        period: "1T (Enero–Marzo)",
        models: ["303", "111", "115", "130", "131", "349"],
        domiciliacion_deadline: `${year}-04-15`,
        filing_deadline: `${year}-04-20`,
      },
      {
        period: "2T (Abril–Junio)",
        models: ["303", "111", "115", "130", "131", "349"],
        domiciliacion_deadline: `${year}-07-15`,
        filing_deadline: `${year}-07-20`,
      },
      {
        period: "3T (Julio–Septiembre)",
        models: ["303", "111", "115", "130", "131", "349"],
        domiciliacion_deadline: `${year}-10-15`,
        filing_deadline: `${year}-10-20`,
      },
      {
        period: "4T (Octubre–Diciembre)",
        models: ["303", "111", "115", "130", "131", "349"],
        domiciliacion_deadline: `${year + 1}-01-25`,
        filing_deadline: `${year + 1}-01-30`,
        note_111_115: `Para 111 y 115 del 4T el plazo de presentación cierra el ${year + 1}-01-20 (domiciliación ${year + 1}-01-15).`,
      },
    ],
    sociedades_202: [
      { period: "1P (Abril)", domiciliacion_deadline: `${year}-04-15`, filing_deadline: `${year}-04-20` },
      { period: "2P (Octubre)", domiciliacion_deadline: `${year}-10-15`, filing_deadline: `${year}-10-20` },
      { period: "3P (Diciembre)", domiciliacion_deadline: `${year}-12-15`, filing_deadline: `${year}-12-20` },
    ],
    annual_summaries: [
      { model: "390", description: "Resumen anual IVA", deadline: `${year + 1}-01-30` },
      { model: "190", description: "Resumen anual retenciones IRPF", deadline: `${year + 1}-01-31` },
      { model: "180", description: "Resumen anual retenciones alquileres", deadline: `${year + 1}-01-31` },
      { model: "347", description: "Operaciones con terceros > 3.005,06 €", deadline: `${year + 1}-02-28` },
      { model: "200", description: "Impuesto sobre Sociedades (año natural)", deadline: `${year + 1}-07-25` },
    ],
  };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateModel303(input: {
  iva_devengado: number;
  iva_deducible: number;
  cuotas_compensar_periodos_anteriores?: number;
}) {
  const dev = round2(input.iva_devengado);
  const ded = round2(input.iva_deducible);
  const comp = round2(input.cuotas_compensar_periodos_anteriores ?? 0);
  const diferencia = round2(dev - ded);
  const resultado = round2(diferencia - comp);

  return {
    model: "303",
    casillas_clave: {
      casilla_27_total_cuota_devengada: dev,
      casilla_45_total_a_deducir: ded,
      casilla_46_diferencia: diferencia,
      casilla_67_cuotas_a_compensar_aplicadas: comp,
      casilla_71_resultado_liquidacion: resultado,
    },
    action:
      resultado > 0
        ? `A INGRESAR: ${resultado.toFixed(2)} € (admite cargo en cuenta vía PagoAutoliquidacionesIBAN REST o domiciliación).`
        : resultado < 0
          ? `A COMPENSAR (o a devolver en 4T / REDEME): ${Math.abs(resultado).toFixed(2)} €.`
          : "SIN ACTIVIDAD / RESULTADO CERO (0.00 €).",
  };
}

export function calculateModel111(input: {
  num_perceptores_trabajo?: number;
  base_trabajo?: number;
  retenciones_trabajo?: number;
  num_perceptores_profesionales?: number;
  base_profesionales?: number;
  retenciones_profesionales?: number;
}) {
  const retTrab = round2(input.retenciones_trabajo ?? 0);
  const retProf = round2(input.retenciones_profesionales ?? 0);
  const total = round2(retTrab + retProf);

  return {
    model: "111",
    casillas_clave: {
      casilla_01_perceptores_trabajo: input.num_perceptores_trabajo ?? 0,
      casilla_02_base_trabajo: round2(input.base_trabajo ?? 0),
      casilla_03_retenciones_trabajo: retTrab,
      casilla_07_perceptores_profesionales: input.num_perceptores_profesionales ?? 0,
      casilla_08_base_profesionales: round2(input.base_profesionales ?? 0),
      casilla_09_retenciones_profesionales: retProf,
      casilla_28_suma_retenciones: total,
      casilla_30_resultado_a_ingresar: total,
    },
    action: total > 0 ? `A INGRESAR: ${total.toFixed(2)} €.` : "RESULTADO NEGATIVO / CERO (0.00 €).",
  };
}

export function calculateModel115(input: {
  num_perceptores: number;
  base_retenciones_alquiler: number;
  porcentaje_retencion?: number;
}) {
  const pct = input.porcentaje_retencion ?? 19;
  const base = round2(input.base_retenciones_alquiler);
  const retencion = round2((base * pct) / 100);
  return {
    model: "115",
    casillas_clave: {
      casilla_01_num_perceptores: input.num_perceptores,
      casilla_02_base_retenciones: base,
      casilla_03_retenciones_e_ingresos_a_cuenta: retencion,
      casilla_05_resultado_a_ingresar: retencion,
    },
    applied_rate_pct: pct,
    action: retencion > 0 ? `A INGRESAR: ${retencion.toFixed(2)} €.` : "RESULTADO CERO (0.00 €).",
  };
}

export function calculateModel130(input: {
  ingresos_acumulados_anio: number;
  gastos_deducibles_acumulados_anio: number;
  pagos_fraccionados_trimestres_anteriores?: number;
  retenciones_soportadas_acumuladas?: number;
}) {
  const ing = round2(input.ingresos_acumulados_anio);
  const gas = round2(input.gastos_deducibles_acumulados_anio);
  const rendimientoNeto = round2(ing - gas);
  const cuota20 = rendimientoNeto > 0 ? round2(rendimientoNeto * 0.2) : 0;
  const pagosPrev = round2(input.pagos_fraccionados_trimestres_anteriores ?? 0);
  const retenciones = round2(input.retenciones_soportadas_acumuladas ?? 0);
  const resultado = round2(cuota20 - pagosPrev - retenciones);

  return {
    model: "130",
    casillas_clave: {
      casilla_01_ingresos_computables: ing,
      casilla_02_gastos_deducibles: gas,
      casilla_03_rendimiento_neto: rendimientoNeto,
      casilla_04_20pct_rendimiento: cuota20,
      casilla_05_pagos_anteriores: pagosPrev,
      casilla_06_retenciones_soportadas: retenciones,
      casilla_07_diferencia: resultado,
      casilla_19_total_liquidacion: resultado,
    },
    action:
      resultado > 0
        ? `A INGRESAR: ${resultado.toFixed(2)} €.`
        : `A DEDUCIR / NEGATIVO (${resultado.toFixed(2)} € — importe a ingresar 0.00 €).`,
  };
}

export function calculateModel202(input: {
  cuota_integra_ultimo_is_casilla_599: number;
  modalidad?: "art_40_2_cuota_18pct" | "art_40_3_base_imponible";
  porcentaje_personalizado?: number;
}) {
  const modalidad = input.modalidad ?? "art_40_2_cuota_18pct";
  const pct = input.porcentaje_personalizado ?? 18;
  const base = round2(input.cuota_integra_ultimo_is_casilla_599);
  const resultado = base > 0 ? round2((base * pct) / 100) : 0;

  return {
    model: "202",
    modalidad,
    applied_rate_pct: pct,
    casillas_clave: {
      casilla_01_base_pago_fraccionado: base,
      casilla_03_resultado_a_ingresar: resultado,
    },
    action:
      resultado > 0
        ? `A INGRESAR: ${resultado.toFixed(2)} € (modalidad ${modalidad}).`
        : "SIN INGRESO (base <= 0).",
  };
}

export const PRES_DIRECTA_SUPPORTED_MODELS = [
  "005", "030", "036", "100", "111", "115", "117", "123", "124", "126", "128",
  "130", "131", "151", "200", "202", "210", "211", "213", "216", "222", "232",
  "237", "242", "303", "308", "309", "319", "322", "353", "390", "490", "576",
  "604", "695", "696", "714", "780", "781", "792", "793", "VEG", "20A", "22A",
];

export const SERV_VALI_SUPPORTED_MODELS = [
  "100", "111", "115", "117", "123", "124", "126", "128", "130", "131", "151",
  "200", "202", "210", "211", "213", "216", "222", "232", "237", "242", "303",
  "308", "309", "319", "322", "353", "390", "490", "576", "604", "695", "696",
  "714", "780", "781", "792", "793", "20A", "22A",
];

export const TGVI_INFORMATIVAS_MODELS = ["180", "190", "193", "198", "347", "349", "720", "721"];

export function getPresentacionDirectaSpec(model?: string) {
  const m = model ? model.trim().toUpperCase() : undefined;
  const modelCheck = m
    ? {
        model: m,
        supported_in_presentacion_directa: PRES_DIRECTA_SUPPORTED_MODELS.includes(m),
        supported_in_validacion_impresion: SERV_VALI_SUPPORTED_MODELS.includes(m),
        uses_tgvi_instead: TGVI_INFORMATIVAS_MODELS.includes(m),
        note: TGVI_INFORMATIVAS_MODELS.includes(m)
          ? `El modelo ${m} es una Declaración Informativa: NO se envía por PresBasicaDos/ServValiDos, sino a través del sistema TGVI de la AEAT.`
          : PRES_DIRECTA_SUPPORTED_MODELS.includes(m)
            ? `El modelo ${m} SÍ está soportado por Presentación Directa (PresBasicaDos).`
            : `El modelo ${m} no figura en la lista estándar de PresBasicaDos (v30).`,
      }
    : undefined;

  return {
    source: "AEAT EspecificacionesServiciosDeclaracionesAEAT_ES.pdf (Versión 30)",
    authentication:
      "Firma No Criptográfica: conexión HTTPS POST con autenticación mutua TLS (mTLS) usando certificado electrónico cualificado (del obligado tributario o Colaborador Social). No se firma el contenido del fichero.",
    headers: {
      "Content-Type": "application/json;charset=UTF-8",
    },
    endpoints: {
      presentacion_directa_prod: "https://www1.agenciatributaria.gob.es/wlpl/PFTW-PICW/PresBasicaDos",
      presentacion_directa_preprod: "https://prewww1.aeat.es/wlpl/PFTW-PICW/PresBasicaDos",
      validacion_impresion_prod: "https://www2.agenciatributaria.gob.es/wlpl/PFTW-PICW/ServValiDos",
      validacion_impresion_preprod: "https://prewww2.aeat.es/wlpl/PFTW-PICW/ServValiDos",
      consulta_declaraciones_prod: "https://www1.agenciatributaria.gob.es/wlpl/SCEJ-MANT/ConsultaExt",
    },
    end_to_end_flow: [
      "1. Calcular autoliquidación y generar el fichero de texto plano con formato oficial BOE (sin caracteres CRLF).",
      "2. (Recomendado) Validar previamente contra `ServValiDos` para detectar errores o generar borrador PDF.",
      "3. Si el resultado es a ingresar (y no domiciliado), obtener NRC (22 chars) llamando a `/AutoliquidacionesREST/pago` (`PagoAutoliquidacionesIBAN`).",
      "4. Enviar JSON `{ MODELO, EJERCICIO, PERIODO, NRC, F01 }` a `PresBasicaDos` con mTLS → recibir `csv`, `justificante`, `expediente` y `urlPdf`.",
    ],
    certificate_architectures_for_saas: [
      {
        mode: "sin_custodia_local",
        risk: "bajo",
        description:
          "El SaaS genera y valida el fichero BOE; el usuario presenta desde su navegador / AutoFirma con su propio certificado FNMT/representante. Cero custodia de claves.",
      },
      {
        mode: "colaborador_social",
        risk: "bajo_medio",
        description:
          "El SaaS o asesoría adherida al Convenio de Colaboración Social presenta con su propio certificado tras autorización/apoderamiento del cliente.",
      },
      {
        mode: "custodia_certificado_cliente",
        risk: "alto",
        description:
          "El cliente sube su .p12/.pfx para presentación 1-clic. Requiere cifrado KMS/HSM por tenant, auditoría y mandato expreso (eIDAS / RGPD).",
      },
    ],
    supported_models_presentacion: PRES_DIRECTA_SUPPORTED_MODELS,
    supported_models_validacion: SERV_VALI_SUPPORTED_MODELS,
    model_check: modelCheck,
  };
}

export function buildPresentacionDirectaPayload(input: {
  service: "presentacion" | "validacion";
  environment?: "production" | "preproduction";
  modelo: string;
  ejercicio: string;
  periodo: string;
  f01_raw: string;
  nrc?: string;
}) {
  const env = input.environment ?? "preproduction";
  const modelo = input.modelo.trim().toUpperCase();
  const ejercicio = input.ejercicio.trim();
  const periodo = input.periodo.trim().toUpperCase();
  const cleanedF01 = input.f01_raw.replace(/\r?\n/g, "");
  const nrc = input.nrc ? input.nrc.trim().toUpperCase() : "";

  const errors: string[] = [];
  const warnings: string[] = [];

  if (input.service === "presentacion" && !PRES_DIRECTA_SUPPORTED_MODELS.includes(modelo)) {
    errors.push(
      TGVI_INFORMATIVAS_MODELS.includes(modelo)
        ? `Modelo '${modelo}' es una Declaración Informativa: debe presentarse vía TGVI, no mediante PresBasicaDos.`
        : `Modelo '${modelo}' no está en el listado oficial soportado por PresBasicaDos (v30).`
    );
  }
  if (input.service === "validacion" && !SERV_VALI_SUPPORTED_MODELS.includes(modelo)) {
    errors.push(`Modelo '${modelo}' no está soportado por ServValiDos (v30).`);
  }
  if (!/^\d{4}$/.test(ejercicio)) {
    errors.push(`EJERCICIO ('${ejercicio}') debe tener 4 dígitos (YYYY).`);
  }
  if (periodo && !/^(0[1-9]|1[0-2]|[1-4]T|0A|1P|2P|3P)$/.test(periodo)) {
    warnings.push(`PERIODO ('${periodo}') no sigue los códigos habituales (1T..4T, 01..12, 0A, 1P..3P).`);
  }
  if (!cleanedF01) {
    errors.push("F01 (contenido del fichero BOE) no puede estar vacío.");
  }
  if (cleanedF01 !== input.f01_raw) {
    warnings.push("Se han eliminado automáticamente saltos de línea CRLF/LF de F01 según especificación AEAT v30.");
  }
  if (nrc && nrc.length !== 22) {
    errors.push(`NRC ('${nrc}') debe tener exactamente 22 caracteres (recibidos: ${nrc.length}).`);
  }

  const endpoint =
    input.service === "presentacion"
      ? env === "production"
        ? "https://www1.agenciatributaria.gob.es/wlpl/PFTW-PICW/PresBasicaDos"
        : "https://prewww1.aeat.es/wlpl/PFTW-PICW/PresBasicaDos"
      : env === "production"
        ? "https://www2.agenciatributaria.gob.es/wlpl/PFTW-PICW/ServValiDos"
        : "https://prewww2.aeat.es/wlpl/PFTW-PICW/ServValiDos";

  const payload: Record<string, string> = {
    MODELO: modelo,
    EJERCICIO: ejercicio,
    PERIODO: periodo,
    F01: cleanedF01,
  };
  if (input.service === "presentacion" && nrc) {
    payload.NRC = nrc;
  }

  return {
    valid: errors.length === 0,
    service: input.service,
    environment: env,
    method: "POST",
    endpoint,
    headers: {
      "Content-Type": "application/json;charset=UTF-8",
    },
    payload,
    errors,
    warnings,
  };
}
