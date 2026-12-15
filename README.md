# aeat-modelos-mcp — Servidor MCP de Modelos Fiscales, SII y Pago REST IBAN de la AEAT (`fenix.ninja`)

Servidor **MCP** 100% local (`stdio`) y determinista diseñado como complemento de [`verifactu-mcp`](https://github.com/fenixninja/verifactu-mcp) para construir **software de facturación y contabilidad en España** sin errores de cálculo ni alucinaciones fiscales.

### ¿Qué cubre este MCP?
- **Modelos fiscales troncales de pymes y autónomos:** cálculo determinista de casillas clave para **303** (IVA), **111** (retenciones IRPF), **115** (alquileres), **130** (pago fraccionado autónomos) y **202** (pagos fraccionados IS), más reglas y calendario de **390, 190, 180, 347 y 349**.
- **Pago de Tributos REST oficial (AEAT):** especificación **OpenAPI 3** oficial (`PagoAutoliquidacionesIBAN.yaml`) y los **34 códigos de error oficiales** (`ErroresServicioPago.xlsx`) para cargo en cuenta IBAN.
- **Presentación Directa y Validación previa (v30):** endpoints oficiales `PresBasicaDos` y `ServValiDos` (mTLS "Firma No Criptográfica"), flujo `NRC → Presentación Directa → CSV`, modelos soportados vs. TGVI y constructor determinista del payload JSON `F01`.
- **SII (*Suministro Inmediato de Información*):** reglas de obligatoriedad (>6M € / REDEME), plazos de 4 días naturales y exclusión automática frente a VERI\*FACTU.
- **Validadores deterministas reales:** **DNI/NIF, NIE, CIF** (con dígito/letra de control), **VAT UE** e **IBAN español** (ISO 13616 MOD-97 + dígitos CCC).

---

## Guía rápida paso a paso

### Paso 1 — Instala el MCP (10 segundos)
```json
{
  "mcpServers": {
    "aeat-modelos": {
      "command": "npx",
      "args": ["-y", "github:fenixninja/aeat-modelos-mcp"]
    }
  }
}
```
*(Consejo: añádelo junto a `verifactu-mcp` para cubrir VERI\*FACTU + SPFE + Modelos AEAT + Pago REST en el mismo IDE.)*

### Paso 2 — Lanza el Onboarding
Escribe a tu agente (o usa el prompt **`empezar-con-aeat-modelos`**):
> *"Ejecuta `onboarding_aeat_modelos` para mi SaaS de facturación y dime qué modelos y endpoints REST necesito."*

### Paso 3 — Casos de uso habituales

| Qué quieres hacer | Qué le pides a tu agente | Tools que usa el MCP |
|---|---|---|
| **Saber qué modelos aplica a un cliente** | *"SL con 250k €, 3 empleados, oficina alquilada y clientes en Francia: ¿qué modelos presenta?"* | `determine_required_models` |
| **Calendario fiscal y cierre IBAN** | *"Dame las fechas límite y cierre de domiciliación bancaria de 2026."* | `get_fiscal_calendar` |
| **Validar NIF/CIF e IBAN antes de enviar** | *"Valida el CIF `B12345674` y el IBAN `ES91 2100 0418 4502 0005 1332`."* | `validate_spanish_tax_id`, `validate_spanish_iban` |
| **Calcular autoliquidaciones** | *"Calcula el Modelo 303 con 2.100 € IVA devengado y 600 € deducible."* | `calculate_tax_model` |
| **Integrar Pago de Tributos REST IBAN** | *"Muéstrame los endpoints de `PagoAutoliquidacionesIBAN.yaml` y qué significa el error `405`."* | `lookup_pago_rest_spec`, `lookup_pago_error` |
| **Presentar o validar modelo en AEAT** | *"Construye el payload JSON de `ServValiDos` en preproducción para mi fichero BOE del Modelo 303."* | `get_presentacion_directa_spec`, `build_presentacion_directa_payload` |
| **Auditar borrador antes de presentar** | *"Comprueba si este Modelo 303 de 1.300 € está listo para presentar con cargo en cuenta."* | `check_aeat_filing_readiness` |

---

## Referencia rápida (12 tools · 6 resources · 2 prompts)

<details>
<summary>Ver listado completo de Tools, Resources y Prompts</summary>

### 12 Tools Deterministas
1. **`onboarding_aeat_modelos`** — Roadmap paso a paso según perfil (`autonomos_pymes`, `asesorias`, `grandes_empresas_sii`).
2. **`determine_required_models`** — Determina modelos periódicos/anuales aplicables y si el sujeto va por VERI\*FACTU o SII.
3. **`get_fiscal_calendar`** — Calendario fiscal AEAT por año (trimestres, domiciliación bancaria, 202 y resúmenes anuales).
4. **`validate_spanish_tax_id`** — Valida DNI/NIF, NIE, CIF (algoritmo oficial + tipo de entidad) y formato VAT UE.
5. **`validate_spanish_iban`** — Valida IBAN español (ISO 13616 MOD-97 + dígitos de control CCC).
6. **`calculate_tax_model`** — Cálculo determinista de casillas clave de **303, 111, 115, 130 y 202**.
7. **`lookup_pago_rest_spec`** — Consulta la spec OpenAPI 3 oficial (`PagoAutoliquidacionesIBAN.yaml`).
8. **`lookup_pago_error`** — Busca en los **34 códigos de error oficiales** de `ErroresServicioPago.xlsx`.
9. **`get_sii_rules`** — Reglas del SII (obligados, plazos 4 días, exoneraciones 390/347 y exclusión VERI\*FACTU).
10. **`check_aeat_filing_readiness`** — Auditoría pre-envío (NIF, IBAN, importe y siguiente paso).
11. **`get_presentacion_directa_spec`** — Especificación oficial AEAT v30 (`PresBasicaDos`, `ServValiDos`, `ConsultaExt`, modelos soportados vs. TGVI y arquitecturas de certificado).
12. **`build_presentacion_directa_payload`** — Construye y valida el payload JSON oficial (`MODELO`, `EJERCICIO`, `PERIODO`, `NRC`, `F01` sin CRLF).

### 6 MCP Resources (`aeat://...`)
- `aeat://onboarding` · `aeat://calendar/2026` · `aeat://pago/openapi` · `aeat://pago/errors` · `aeat://sii/overview` · `aeat://presentacion-directa/spec`

### 2 Prompts listos para usar
- **`empezar-con-aeat-modelos`** — Onboarding paso a paso.
- **`auditar-modelos-saas`** — Mapa fiscal completo para un cliente del SaaS.

</details>

---

## Desarrollo local, vigilancia AEAT y Licencia
```bash
npm install && npm run build && npm test
npm run check-updates   # Comprueba SHA-256 contra las 3 fuentes oficiales AEAT Pago REST
```
- **100% Local (`stdio`):** ningún dato fiscal, NIF ni IBAN sale de tu máquina.
- Código bajo licencia **MIT**. Especificaciones OpenAPI y errores derivados de documentación pública oficial de la **AEAT**.
