import {
  esc, money, numero, fmtDate, hoyIso, periodoTexto, periodoTitulo, sumarMeses, mesesEntre, mesDeContrato, vencimientoDe, diasEntre,
  montoEnLetras, telefonoWhatsapp, enlaceWhatsapp, completarPlantilla, primerNombre, serieIpcCompleta, calcularIpc,
} from "./util.js";
import { leerCodigoDni, interpretarCodigoDni, leerMrzDni, comprimirFoto, calcularCuil } from "./dni.js";
import { htmlRecibo, htmlLiquidacion, htmlActaFotos, totalesRecibo, totalesLiquidacion, pagoCombinado, periodosDeRecibo, htmlConstanciaServicio, htmlResumenAlquileres, htmlReciboHonorario } from "./documentos.js";
import { VARIABLES as VARIABLES_MODELO, MODELOS_BASE, valoresContrato, completarModelo, htmlParaWord } from "./modelos.js";
import { MODELO_VIVIENDA_CARRANZA } from "./modelo-vivienda-carranza.js";
import { MODELO_COMERCIAL_CARRANZA } from "./modelo-comercial-carranza.js";

const invoke = window.__TAURI__.core.invoke;

document.getElementById("titlebar-minimize").addEventListener("click", () => invoke("minimizar_ventana").catch(console.error));
document.getElementById("titlebar-close").addEventListener("click", () => invoke("cerrar_ventana").catch(console.error));

const state = {
  usuarioActual: null,
  usuarios: [],
  propietarios: [],
  inquilinos: [],
  garantes: [],
  inmuebles: [],
  contratos: [],
  pagos: [],
  liquidaciones: [],
  config: {},
  recordatorios: [],
  dashboard: null,
  ipc: null,
  aumentos: [],
  servicios: [],
};

// ---------- configuración por defecto ----------

const CONFIG_DEFECTO = {
  inmobiliaria_nombre: "CARRANZA Inmobiliaria",
  inmobiliaria_matricula: "C.P.I. N° 6545",
  inmobiliaria_direccion: "Montevideo 115",
  inmobiliaria_localidad: "Corral de Bustos",
  inmobiliaria_telefono: "3468563371",
  inmobiliaria_email: "carranzainmobiliariacdb@gmail.com",
  inmobiliaria_cuit: "",
  recibo_numero_desde: "",
  recibo_leyenda: "",
  recibo_logo: "",
  aumento_redondeo: "1",
  contrato_jurisdiccion: "los Tribunales Ordinarios de la ciudad de Corral de Bustos - Ifflinger, Provincia de Córdoba",
  wa_codigo_area: "3468",
  wa_inmobiliaria: "3468563371",
  wa_modo: "app",
  wa_pdf_auto: "enviar",
  honorarios_porcentaje: "5",
  plantilla_honorarios_cuota: "Hola {nombre}! Te recordamos que el {vencimiento} vence la cuota {cuota} de {concepto}: {monto}.\n{datos_pago}\nMuchas gracias. {inmobiliaria}",
  plantilla_honorarios: "Hola {nombre}! Te enviamos el recibo N° {recibo} de {concepto} por {monto}. ¡Muchas gracias! {inmobiliaria}",
  portal_url: "https://carranzainmobiliariacdb-jpg.github.io/gestion-inmobiliaria/",
  plantilla_portal:
    "Hola {nombre}! Desde {inmobiliaria} te compartimos tu acceso personal al Portal del inquilino: ahí ves tu estado de cuenta, descargás tus recibos, informás pagos y hacés reclamos desde el celular.\n{link}\nEs personal: no lo compartas.",
  plantilla_portal_propietario:
    "Hola {nombre}! Desde {inmobiliaria} te compartimos tu acceso personal al Portal del propietario: ahí ves tus propiedades, los cobros y liquidaciones, los reclamos y fotos que envían los inquilinos, y podés dejarnos tu comentario.\n{link}\nEs personal: no lo compartas.",
  wa_datos_pago: "",
  aviso_dias_antes: "5",
  plantilla_recordatorio:
    "Hola {nombre}! Te recordamos que el alquiler de {inmueble} correspondiente a {periodo} vence el {vencimiento}. Importe: {monto}.\n{datos_pago}\nMuchas gracias. {inmobiliaria}",
  plantilla_deuda:
    "Hola {nombre}. Te escribimos de {inmobiliaria}: figura pendiente el alquiler de {inmueble} ({periodos}). Total a hoy con intereses: {monto}. Por favor comunicate con nosotros para regularizarlo. Gracias.",
  plantilla_aumento:
    "Hola {nombre}! Te informamos que, según el contrato, desde el {fecha} el alquiler de {inmueble} se actualiza por {indice} ({porcentaje}). El nuevo importe es {monto}. Cualquier consulta estamos a disposición. {inmobiliaria}",
  plantilla_vencimiento:
    "Hola {nombre}! Te recordamos que el contrato de alquiler de {inmueble} vence el {fecha}. Queremos saber si tenés intención de renovarlo para coordinar. Saludos, {inmobiliaria}",
  plantilla_recibo:
    "Hola {nombre}! Recibimos tu pago de {monto} correspondiente a {periodo} ({inmueble}). Recibo N° {recibo}. ¡Muchas gracias! {inmobiliaria}",
  plantilla_liquidacion:
    "Hola {nombre}! Te enviamos la liquidación N° {numero} de los alquileres cobrados. Neto a liquidar: {monto}. Saludos, {inmobiliaria}",
  plantilla_cumple: "¡Feliz cumpleaños {nombre}! Te desea todo el equipo de {inmobiliaria} 🎂",
  plantilla_servicio:
    "Hola {nombre}. Te escribimos de {inmobiliaria}: figura impaga la factura de {servicio} de {inmueble} ({periodos}), vencida el {vencimiento}. Total: {monto}. Por favor regularizala para evitar recargos o el corte del servicio. Gracias.",
};

const cfg = (k) => {
  const v = state.config[k];
  return v === undefined || v === null || v === "" ? CONFIG_DEFECTO[k] ?? "" : v;
};
const configCompleta = () => {
  const out = {};
  for (const k of Object.keys(CONFIG_DEFECTO)) out[k] = cfg(k);
  return { ...state.config, ...out };
};

// ---------- utilidades de interfaz ----------

function toast(msg, isError = false) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  el.classList.toggle("error", isError);
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), isError ? 6000 : 3500);
}

async function call(cmd, args) {
  try {
    return await invoke(cmd, args);
  } catch (e) {
    toast(typeof e === "string" ? e : "Ocurrió un error", true);
    throw e;
  }
}

const byId = (list, id) => list.find((x) => x.id === id);
/** Cobro registrado en la carga inicial (pagado antes de usar la app): no tiene recibo ni se liquida desde acá. */
const esCargaInicial = (p) => Number(p?.numero_recibo) === 0;
const usuarioNombre = () => state.usuarioActual?.nombre_completo || "";
const $ = (id) => document.getElementById(id);
const vacio = (cols, txt) => `<tr class="empty-row"><td colspan="${cols}">${txt}</td></tr>`;
/** "Octubre 2026" o, si son muchos, "12 meses (nov 2025 a oct 2026)". */
function periodosTexto(lista) {
  if (lista.length <= 3) return lista.map(periodoTitulo).join(", ");
  const corto = (p) => periodoTitulo(p).slice(0, 3).toLowerCase() + " " + p.slice(0, 4);
  return `${lista.length} meses (${corto(lista[0])} a ${corto(lista[lista.length - 1])})`;
}
const codHtml = (cod) => (cod != null && cod !== "" ? `<span class="cod">${esc(cod)}</span> ` : "");

function diasTexto(d) {
  if (d === 0) return "hoy";
  if (d === 1) return "mañana";
  if (d === -1) return "ayer";
  return d > 0 ? `en ${d} días` : `hace ${-d} días`;
}

const ICONO_WA = `<svg class="icon icon-sm" viewBox="0 0 24 24"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>`;

// ---------- navegación ----------

document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", () => switchView(btn.dataset.view)));
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-goto]");
  if (g && !g.classList.contains("nav-btn")) {
    switchView(g.dataset.goto);
    if (g.dataset.tab) abrirTabConfig(g.dataset.tab);
  }
});

function switchView(view) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
  $("content").scrollTop = 0;
  if (view === "aumentos") renderAumentos();
  if (view === "avisos") {
    // Abrir en la primera pestaña que tenga algo pendiente
    const g = calcularAvisos();
    if (!g[avisosTab].some((a) => !a.enviado)) {
      const conPend = TABS_AVISOS.find(([k]) => g[k].some((a) => !a.enviado));
      if (conPend) avisosTab = conPend[0];
    }
    renderAvisos();
  }
  if (view === "configuracion") renderConfig();
  if (view === "documentos") renderDocumentos();
  if (view === "servicios") renderServicios();
  if (view === "portal") renderPortal();
  if (view === "honorarios") renderHonorarios();
}

// Buscadores de las tablas
document.querySelectorAll("input.search").forEach((inp) => inp.addEventListener("input", () => aplicarBusqueda(inp.dataset.search)));
function aplicarBusqueda(tablaId) {
  const inp = document.querySelector(`input.search[data-search="${tablaId}"]`);
  if (!inp) return;
  const q = inp.value.trim().toLowerCase();
  document.querySelectorAll(`#${tablaId} tr`).forEach((tr) => {
    if (tr.classList.contains("empty-row")) return;
    tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? "" : "none";
  });
}

// ---------- modal genérico ----------

const modalOverlay = $("modal-overlay");
const modalEl = $("modal");
const modalTitle = $("modal-title");
const modalBody = $("modal-body");
const modalSave = $("modal-save");
const modalInfo = $("modal-footer-info");
let modalCleanup = null;

function closeModal() {
  modalOverlay.classList.add("hidden");
  modalBody.innerHTML = "";
  modalInfo.innerHTML = "";
  if (modalCleanup) modalCleanup();
  modalCleanup = null;
}
$("modal-close").addEventListener("click", closeModal);
$("modal-cancel").addEventListener("click", closeModal);

function fieldHtml(f, value) {
  const v = value ?? f.default ?? "";
  const id = `f-${f.name}`;
  const ph = f.placeholder ? `placeholder="${esc(f.placeholder)}"` : "";
  if (f.type === "select") {
    const opts = (f.blank ? `<option value="">${esc(f.blank)}</option>` : "") +
      f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(v) ? "selected" : ""}>${esc(o.label)}</option>`).join("");
    return `<select id="${id}">${opts}</select>`;
  }
  if (f.type === "textarea") return `<textarea id="${id}" ${ph}>${esc(v)}</textarea>`;
  if (f.type === "checkbox") return `<input type="checkbox" id="${id}" ${v === true || v === "true" ? "checked" : ""} />`;
  if (f.type === "checkbox-group") {
    const sel = new Set(value ?? []);
    const items = f.options.map((o) => `<label><input type="checkbox" value="${o.value}" ${sel.has(o.value) ? "checked" : ""}/> ${esc(o.label)}</label>`).join("");
    return `<div class="checkbox-list" id="${id}">${items || '<span class="muted">No hay registros cargados</span>'}</div>`;
  }
  if (f.type === "lineas") return lineasHtml(id, value ?? [], f.tipos);
  const step = f.type === "number" ? `step="${f.step ?? "any"}"` : "";
  return `<input type="${f.type ?? "text"}" id="${id}" value="${esc(v)}" ${step} ${ph} ${f.readonly ? "readonly" : ""} />`;
}

function formHtml(fields, values, cols = "") {
  return `<div class="form-grid ${cols}">${fields
    .map((f) => {
      if (f.type === "section") return `<div class="form-section">${esc(f.label)}</div>`;
      if (f.type === "html") return f.html;
      const cls = [f.full || f.type === "lineas" ? "full" : "", f.doble ? "doble" : "", f.type === "checkbox" ? "form-check" : ""].join(" ");
      const label = `<label for="f-${f.name}">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ""}</label>`;
      const ctrl = fieldHtml(f, values?.[f.name]);
      return `<div class="form-field ${cls}">${f.type === "checkbox" ? ctrl + label : label + ctrl}${f.hint ? `<small class="field-hint">${esc(f.hint)}</small>` : ""}</div>`;
    })
    .join("")}</div>`;
}

function leerCampos(fields) {
  const result = {};
  for (const f of fields) {
    if (["section", "html"].includes(f.type)) continue;
    if (f.type === "checkbox-group") {
      result[f.name] = Array.from(document.querySelectorAll(`#f-${f.name} input:checked`)).map((c) => Number(c.value));
      continue;
    }
    if (f.type === "lineas") {
      result[f.name] = leerLineas(`f-${f.name}`);
      continue;
    }
    const el = $(`f-${f.name}`);
    if (!el) continue;
    if (f.type === "checkbox") {
      result[f.name] = el.checked;
      continue;
    }
    let val = el.value;
    if (typeof val === "string") val = val.trim();
    if (f.required && val === "") {
      el.focus();
      throw new Error(`Completá "${f.label}"`);
    }
    if (f.type === "number" || f.numeric) val = val === "" ? (f.nullable ? null : 0) : Number(val);
    result[f.name] = val === "" ? null : val;
  }
  return result;
}

/**
 * Abre el modal. opts: { title, size: ""|"wide"|"xl", fields, values, html,
 * cols, saveLabel, onMount(), onSave(values) }.
 */
function openModal(opts) {
  if (modalCleanup) modalCleanup();
  modalCleanup = null;
  modalTitle.textContent = opts.title;
  modalEl.className = `modal ${opts.size ? "modal-" + opts.size : ""}`;
  modalBody.innerHTML = (opts.before || "") + (opts.fields ? formHtml(opts.fields, opts.values, opts.cols) : "") + (opts.html || "");
  modalInfo.innerHTML = "";
  modalSave.textContent = opts.saveLabel || "Guardar";
  modalSave.classList.toggle("hidden", opts.sinGuardar === true);
  modalSave.disabled = false;
  modalOverlay.classList.remove("hidden");
  modalBody.scrollTop = 0;
  if (opts.onMount) opts.onMount();
  modalSave.onclick = async () => {
    let values = {};
    try {
      if (opts.fields) values = leerCampos(opts.fields);
    } catch (e) {
      toast(e.message, true);
      return;
    }
    modalSave.disabled = true;
    try {
      const r = await opts.onSave(values);
      if (r !== false) closeModal();
    } catch (e) {
      if (e && e.message && typeof e !== "string") toast(e.message, true);
    } finally {
      modalSave.disabled = false;
    }
  };
}

// ---------- editor de líneas (conceptos / gastos) ----------

const TIPOS_CONCEPTO = [
  { value: "servicios", label: "Servicios" },
  { value: "otros", label: "Otros" },
];

function lineaHtml(l, tipos) {
  return `<div class="linea">
    <input type="text" class="l-concepto" value="${esc(l.concepto || "")}" placeholder="Concepto (ej. Expensas, Agua, Luz)" />
    <select class="l-tipo">${tipos.map((t) => `<option value="${t.value}" ${t.value === l.tipo ? "selected" : ""}>${t.label}</option>`).join("")}</select>
    <input type="number" step="any" class="l-monto" value="${l.monto ?? ""}" placeholder="Importe" />
    <button type="button" class="btn-icon l-quitar" title="Quitar">✕</button>
  </div>`;
}

function lineasHtml(id, lineas, tipos = TIPOS_CONCEPTO) {
  return `<div class="lineas" id="${id}" data-tipos='${esc(JSON.stringify(tipos))}'>
    <div class="lineas-filas">${lineas.map((l) => lineaHtml(l, tipos)).join("")}</div>
    <button type="button" class="btn-secondary btn-sm lineas-add">+ Agregar concepto</button>
  </div>`;
}

modalBody.addEventListener("click", (e) => {
  const add = e.target.closest(".lineas-add");
  if (add) {
    const cont = add.closest(".lineas");
    const tipos = JSON.parse(cont.dataset.tipos);
    cont.querySelector(".lineas-filas").insertAdjacentHTML("beforeend", lineaHtml({ tipo: tipos[0].value }, tipos));
    cont.querySelector(".lineas-filas .linea:last-child .l-concepto").focus();
    cont.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const q = e.target.closest(".l-quitar");
  if (q) {
    const cont = q.closest(".lineas");
    q.closest(".linea").remove();
    cont.dispatchEvent(new Event("input", { bubbles: true }));
  }
});

function leerLineas(id) {
  return Array.from(document.querySelectorAll(`#${id} .linea`))
    .map((row) => ({
      concepto: row.querySelector(".l-concepto").value.trim(),
      tipo: row.querySelector(".l-tipo").value,
      monto: Number(row.querySelector(".l-monto").value || 0),
    }))
    .filter((l) => l.concepto || l.monto);
}

// ---------- vista previa / impresión ----------

const printOverlay = $("print-overlay");
let printWhatsapp = null;
function cerrarPrint() {
  printOverlay.classList.add("hidden");
}
$("print-close").addEventListener("click", cerrarPrint);
$("print-close-2").addEventListener("click", cerrarPrint);
$("print-now").addEventListener("click", () => window.print());
$("print-whatsapp").addEventListener("click", () => printWhatsapp && printWhatsapp());

// ---------- PDF en la carpeta de la inmobiliaria ----------

/** Carpeta elegida en esta PC (vacío = Documentos\Carranza Inmobiliaria). */
const carpetaPdfs = () => {
  try {
    return localStorage.getItem("carpeta_pdfs") || "";
  } catch {
    return "";
  }
};
let printPdf = null; // { htmlDoc, apaisado, nombre, subcarpeta }
const PRINT_INFO_DEFECTO = 'Para imprimir en papel usá <b>Imprimir</b>. <b>Guardar PDF</b> lo deja en tu carpeta de documentos.';

/** Genera el PDF y lo guarda en carpeta/subcarpeta. Devuelve la ruta. */
async function guardarPdfDocumento({ htmlDoc, apaisado, nombre, subcarpeta }) {
  const html = await htmlAutocontenido(htmlDoc, !!apaisado);
  return call("guardar_pdf", { html, nombre, carpeta: carpetaPdfs() || null, subcarpeta: subcarpeta || null });
}

function botonesArchivo(ruta) {
  return `<button class="btn-link" data-pdf-abrir="${esc(ruta)}">Abrir</button> · <button class="btn-link" data-pdf-carpeta="${esc(ruta)}">Ver en la carpeta</button>`;
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pdf-abrir], [data-pdf-carpeta]");
  if (!b) return;
  if (b.dataset.pdfAbrir) invoke("abrir_pdf", { ruta: b.dataset.pdfAbrir }).catch((err) => toast(String(err), true));
  if (b.dataset.pdfCarpeta) invoke("mostrar_en_carpeta", { ruta: b.dataset.pdfCarpeta }).catch((err) => toast(String(err), true));
});

$("print-pdf").addEventListener("click", async () => {
  if (!printPdf) return;
  const btn = $("print-pdf");
  btn.disabled = true;
  $("print-info").innerHTML = "Generando el PDF…";
  try {
    const ruta = await guardarPdfDocumento(printPdf);
    $("print-info").innerHTML = `✓ Guardado: <b>${esc(ruta)}</b><br/>${botonesArchivo(ruta)}`;
    toast("PDF guardado");
  } catch (e) {
    $("print-info").innerHTML = `⚠ ${esc(String(e))}`;
  } finally {
    btn.disabled = false;
  }
});

function openPrint(html, { titulo = "Vista previa", apaisado = false, whatsapp = null, pdf = null } = {}) {
  $("page-style").textContent = `@page { size: A4 ${apaisado ? "landscape" : "portrait"}; margin: ${apaisado ? "8mm" : "10mm"}; }`;
  $("print-title").textContent = titulo;
  $("print-body").innerHTML = html;
  printWhatsapp = whatsapp;
  printPdf = pdf ? { htmlDoc: html, apaisado, ...pdf } : null;
  $("print-pdf").classList.toggle("hidden", !pdf);
  $("print-info").innerHTML = pdf ? PRINT_INFO_DEFECTO : 'Para PDF elegí la impresora <b>"Microsoft Print to PDF"</b>.';
  $("print-whatsapp").classList.toggle("hidden", !whatsapp);
  $("print-now").classList.toggle("hidden", titulo.startsWith("DNI"));
  printOverlay.classList.remove("hidden");
}

// ---------- WhatsApp ----------

function datosBaseMensaje() {
  const pago = cfg("wa_datos_pago");
  return { inmobiliaria: cfg("inmobiliaria_nombre"), datos_pago: pago ? `Datos para transferir: ${pago}` : "" };
}

/**
 * Enlace para abrir el chat. "app" abre WhatsApp de escritorio instalado en
 * la PC (vinculado con el número de la inmobiliaria); "web" usa WhatsApp Web.
 */
function urlWhatsapp(tel, mensaje = "") {
  const texto = mensaje ? `&text=${encodeURIComponent(mensaje)}` : "";
  if (cfg("wa_modo") === "web") return `https://web.whatsapp.com/send?phone=${tel}${texto}`;
  if (cfg("wa_modo") === "wame") return enlaceWhatsapp(tel, mensaje);
  return `whatsapp://send?phone=${tel}${texto}`;
}

/** Abre WhatsApp con el mensaje y lo registra. Devuelve true si se pudo abrir. */
async function enviarWhatsapp({ telefono, mensaje, contrato_id = null, tipo, referencia = null, nombre = "" }) {
  const tel = telefonoWhatsapp(telefono, cfg("wa_codigo_area"));
  if (!tel) {
    toast(`${nombre || "La persona"} no tiene un teléfono válido cargado`, true);
    return false;
  }
  const limpio = mensaje.replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "");
  await call("abrir_enlace", { url: urlWhatsapp(tel, limpio) });
  try {
    const reg = { contrato_id, tipo, referencia, telefono: tel, mensaje: limpio, fecha: hoyIso(), usuario: usuarioNombre() };
    await invoke("registrar_recordatorio", { recordatorio: reg });
    state.recordatorios.unshift({ ...reg, id: Date.now() });
  } catch (e) {
    console.error(e);
  }
  return true;
}

// ---------- PDF (recibo / liquidación) adjunto por WhatsApp ----------

/** Devuelve una data URI (base64) con el contenido de una URL local
 *  — logos, estilos, lo que la app empaqueta junto al index.html. */
async function fetchDataUri(url) {
  const r = await fetch(url);
  const b = await r.blob();
  return await new Promise((ok, err) => {
    const fr = new FileReader();
    fr.onload = () => ok(fr.result);
    fr.onerror = () => err(fr.error);
    fr.readAsDataURL(b);
  });
}
async function fetchTexto(url) {
  const r = await fetch(url);
  return await r.text();
}

let estilosPdfCache = null;
let logoDefaultCache = null;

/** Arma un HTML autocontenido (estilos y logo embebidos) listo para que
 *  Edge headless lo convierta en PDF idéntico a la vista previa. */
async function htmlAutocontenido(cuerpo, apaisado) {
  if (!estilosPdfCache) estilosPdfCache = await fetchTexto("styles.css");
  if (!logoDefaultCache) {
    try {
      logoDefaultCache = await fetchDataUri("logo-carranza.png");
    } catch {
      logoDefaultCache = "";
    }
  }
  // El HTML interno puede referirse a "logo-carranza.png" cuando no hay
  // logo personalizado cargado: lo reemplazamos por el data URI para que
  // el PDF salga con el logo correcto aunque Edge corra fuera del app.
  const html = logoDefaultCache ? cuerpo.replaceAll('src="logo-carranza.png"', `src="${logoDefaultCache}"`) : cuerpo;
  const pageRule = `@page { size: A4 ${apaisado ? "landscape" : "portrait"}; margin: ${apaisado ? "8mm" : "10mm"}; }`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" />
<title>${esc("documento")}</title>
<style>${estilosPdfCache}
${pageRule}
body { background:#fff; margin:0; }
.print-body { box-shadow:none; margin:0; width:auto; }
</style></head><body><div id="print-overlay"><div class="print-body">${html}</div></div></body></html>`;
}

/** Genera el PDF del documento que está en la vista previa, lo copia al
 *  portapapeles y abre el chat de WhatsApp con el mensaje. El usuario
 *  después aprieta Ctrl+V en el chat para adjuntar el PDF. */
async function enviarWhatsappConPdf({ htmlDoc, apaisado, nombrePdf, subcarpeta = null, telefono, nombre, contrato_id = null, tipo, referencia = null, mensaje }) {
  const tel = telefonoWhatsapp(telefono, cfg("wa_codigo_area"));
  if (!tel) {
    toast(`${nombre || "La persona"} no tiene un teléfono válido cargado`, true);
    return false;
  }
  let ruta = null;
  const info = $("print-info");
  if (info) info.innerHTML = "Generando el PDF para WhatsApp…";
  try {
    ruta = subcarpeta
      ? await guardarPdfDocumento({ htmlDoc, apaisado, nombre: nombrePdf, subcarpeta })
      : await call("generar_pdf", { html: await htmlAutocontenido(htmlDoc, !!apaisado), nombre: nombrePdf });
    await call("copiar_pdf_portapapeles", { ruta });
  } catch (e) {
    console.error("No se pudo generar / copiar el PDF:", e);
    toast(`No se pudo generar el PDF (${String(e).slice(0, 120)}). Igual abro WhatsApp con el mensaje.`, true);
  }
  const limpio = mensaje.replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "");
  await call("abrir_enlace", { url: urlWhatsapp(tel, limpio) });
  try {
    const reg = { contrato_id, tipo, referencia, telefono: tel, mensaje: limpio, fecha: hoyIso(), usuario: usuarioNombre() };
    await invoke("registrar_recordatorio", { recordatorio: reg });
    state.recordatorios.unshift({ ...reg, id: Date.now() });
  } catch (e) {
    console.error(e);
  }
  // App de WhatsApp de la PC: pega el PDF en el chat y lo envía sola.
  const auto = cfg("wa_pdf_auto") || "enviar";
  if (ruta && (cfg("wa_modo") || "app") === "app" && auto !== "no") {
    if (info) info.innerHTML = "📎 Adjuntando el PDF en el chat de WhatsApp… no toques el teclado unos segundos.";
    try {
      const r = await call("pegar_pdf_whatsapp", { enviar: auto === "enviar" });
      const texto = r === "enviado" ? `✓ PDF enviado por WhatsApp a ${esc(nombre || "")}. Revisá el chat por las dudas.` : `📎 PDF pegado en el chat de ${esc(nombre || "")}: revisalo y tocá <b>Enviar</b> en WhatsApp.`;
      if (info && !$("print-overlay").classList.contains("hidden")) info.innerHTML = `${texto}<br/>${botonesArchivo(ruta)}`;
      else toast(r === "enviado" ? "PDF enviado por WhatsApp" : "PDF pegado en el chat: tocá Enviar en WhatsApp");
      return true;
    } catch (e) {
      console.error(e);
    }
  }
  if (ruta) {
    const web = cfg("wa_modo") === "web";
    if (web) invoke("mostrar_en_carpeta", { ruta }).catch(() => {});
    const guia = web
      ? `📎 <b>Para adjuntar el PDF:</b> arrastrá el archivo desde la carpeta que se abrió al chat de WhatsApp Web y tocá Enviar.`
      : `📎 <b>Para adjuntar el PDF:</b> en el chat de WhatsApp hacé clic en el cuadro de mensaje, apretá <b>Ctrl+V</b> y después <b>Enter</b>. El PDF se envía con el mensaje como texto.`;
    if (info && !$("print-overlay").classList.contains("hidden")) info.innerHTML = `${guia}<br/>Si no se pega: ${botonesArchivo(ruta)} y arrastralo al chat.`;
    else toast(web ? "Arrastrá el PDF de la carpeta al chat de WhatsApp Web." : "PDF copiado: en el chat de WhatsApp apretá Ctrl+V y Enter para adjuntarlo.");
  } else if (info) info.innerHTML = "";
  return true;
}

function ultimoAviso(contratoId, tipo, referencia) {
  return state.recordatorios.find((r) => r.tipo === tipo && (contratoId == null || r.contrato_id === contratoId) && (referencia == null || r.referencia === referencia));
}

// ---------- carga de datos ----------

async function loadAll() {
  const desde = sumarMeses(hoyIso().slice(0, 7), -4) + "-01";
  const [usuarios, propietarios, inquilinos, garantes, inmuebles, contratos, pagos, liquidaciones, config, recordatorios] = await Promise.all([
    call("get_usuarios"),
    call("get_propietarios"),
    call("get_inquilinos"),
    call("get_garantes"),
    call("get_inmuebles"),
    call("get_contratos"),
    call("get_pagos"),
    call("get_liquidaciones"),
    call("get_configuracion"),
    call("get_recordatorios", { desde }),
  ]);
  const servicios = await invoke("get_servicios_estado").catch(() => []);
  Object.assign(state, { usuarios, propietarios, inquilinos, garantes, inmuebles, contratos, pagos, liquidaciones, config, recordatorios, servicios });
  renderTodo();
  await renderDashboard();
  actualizarBadges();
  cargarPortal().catch(() => {});
  cargarHonorarios().catch(() => {});
}

function renderTodo() {
  if ($("view-servicios").classList.contains("active")) renderServicios();
  renderUsuarios();
  renderPersonas("propietarios");
  renderPersonas("inquilinos");
  renderPersonas("garantes");
  renderInmuebles();
  renderContratos();
  renderPagos();
  renderLiquidaciones();
  const activa = document.querySelector(".view.active")?.id;
  if (activa === "view-avisos") renderAvisos();
}

// ---------- helpers de negocio ----------

const contratosActivos = () => state.contratos.filter((c) => c.estado === "activo");
const pagosDe = (contratoId) => state.pagos.filter((p) => p.contrato_id === contratoId);
const pagoDelPeriodo = (contratoId, periodo) => state.pagos.find((p) => p.contrato_id === contratoId && p.periodo === periodo);
const inquilinoDe = (c) => byId(state.inquilinos, c.inquilino_id) || {};
const propietarioDe = (c) => byId(state.propietarios, c.propietario_id) || {};
const etiquetaInmueble = (c) => `${c.inmueble_codigo != null ? c.inmueble_codigo + " - " : ""}${c.inmueble_direccion}`;

/** Primer período sin pagar del contrato (o el mes siguiente al último pagado).
 *  Si el contrato tiene "liquidado_hasta", arranca desde el mes siguiente. */
function periodoSugerido(c) {
  const hoyP = hoyIso().slice(0, 7);
  const desdeLiq = c.liquidado_hasta ? sumarMeses(c.liquidado_hasta, 1) : null;
  let p = c.fecha_inicio.slice(0, 7);
  if (desdeLiq && desdeLiq > p) p = desdeLiq;
  const fin = c.fecha_fin.slice(0, 7);
  while (p <= hoyP && p <= fin) {
    if (!pagoDelPeriodo(c.id, p)) return p;
    p = sumarMeses(p, 1);
  }
  return p <= fin ? p : hoyP;
}

// ---------- TABLERO ----------

$("dash-btn-cobrar").addEventListener("click", () => abrirCobro());
$("dash-dias-venc").addEventListener("change", renderDashboard);
$("dash-dias-cumple").addEventListener("change", renderDashboard);

// ---------- Cotización del dólar (Banco Nación y blue) ----------

let dolarCache = null;
let dolarHora = 0;
const pesos0 = (n) => "$ " + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 });
function horaCotizacion(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
function pintarDolar(estado = "") {
  const el = $("dash-dolar");
  if (!el) return;
  const d = dolarCache;
  if (!d) {
    el.innerHTML = `<span class="dolar-tit">💵 Dólar</span><span class="dolar-sub">${estado || "Consultando…"}</span>`;
    return;
  }
  const fila = (nombre, x) =>
    x ? `<span class="dolar-fila"><b>${nombre}</b><span>Compra <b>${pesos0(x.compra)}</b></span><span>Venta <b>${pesos0(x.venta)}</b></span></span>` : "";
  el.innerHTML = `${fila("Banco Nación", d.oficial)}${fila("Blue", d.blue)}
    <span class="dolar-sub">${estado || `Actualizado ${horaCotizacion(d.blue?.fecha || d.oficial?.fecha)} · ${esc(d.fuente)} · ↻`}</span>`;
}
async function cargarDolar(forzar = false) {
  if (!forzar && dolarCache && Date.now() - dolarHora < 15 * 60 * 1000) return pintarDolar();
  pintarDolar(dolarCache ? "Actualizando…" : "");
  try {
    dolarCache = await invoke("cotizacion_dolar");
    dolarHora = Date.now();
    pintarDolar();
  } catch (e) {
    pintarDolar(dolarCache ? "Sin conexión: muestra la última cotización" : "Sin conexión para consultar la cotización");
  }
}
$("dash-dolar").addEventListener("click", () => cargarDolar(true));
setInterval(() => {
  if ($("view-dashboard").classList.contains("active")) cargarDolar(true);
}, 30 * 60 * 1000);

async function renderDashboard() {
  cargarDolar();
  const d = await call("get_dashboard", {
    diasVencimiento: Number($("dash-dias-venc").value || 60),
    diasActualizacion: 45,
    diasCumpleanos: Number($("dash-dias-cumple").value || 30),
  });
  state.dashboard = d;
  const hoy = hoyIso();
  const mes = hoy.slice(0, 7);
  $("dash-fecha").textContent = new Date().toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("dash-mes-label").textContent = periodoTitulo(mes);

  const activos = contratosActivos();
  const delMes = activos.filter((c) => c.fecha_inicio.slice(0, 7) <= mes && c.fecha_fin.slice(0, 7) >= mes);
  const cobrados = delMes.filter((c) => pagoDelPeriodo(c.id, mes));
  const pendientes = delMes.filter((c) => !pagoDelPeriodo(c.id, mes));
  const cobradoMes = state.pagos.filter((p) => p.periodo === mes).reduce((a, p) => a + p.monto_total, 0);
  const pendienteMes = pendientes.reduce((a, c) => a + c.monto_vigente, 0);
  const liquidados = new Set(state.liquidaciones.map((l) => l.pago_id));
  const sinLiquidar = state.pagos.filter((p) => !liquidados.has(p.id) && !esCargaInicial(p));
  const aLiquidar = sinLiquidar.reduce((a, p) => {
    const c = byId(state.contratos, p.contrato_id);
    return a + (p.monto_alquiler + p.monto_mora + (p.monto_multa || 0)) - p.monto_alquiler * ((c?.comision_porcentaje || 0) / 100);
  }, 0);

  $("dash-cards").innerHTML = `
    <div class="card card-metric" data-goto="contratos"><span class="metric-label"><i style="background:var(--gold)"></i>Contratos activos</span><span class="metric-value">${d.total_contratos_activos}</span><span class="metric-foot">${state.inmuebles.length} inmuebles en cartera</span></div>
    <div class="card card-metric" data-goto="cobros"><span class="metric-label"><i style="background:var(--success)"></i>Cobrado ${periodoTitulo(mes).split(" ")[0].toLowerCase()}</span><span class="metric-value">${money(cobradoMes)}</span><span class="metric-foot">${cobrados.length} de ${delMes.length} alquileres</span></div>
    <div class="card card-metric"><span class="metric-label"><i style="background:var(--warning)"></i>Falta cobrar del mes</span><span class="metric-value">${money(pendienteMes)}</span><span class="metric-foot">${pendientes.length} alquileres</span></div>
    <div class="card card-metric" data-goto="avisos"><span class="metric-label"><i style="background:var(--danger)"></i>Deuda vencida</span><span class="metric-value">${money(d.total_adeudado)}</span><span class="metric-foot">${d.deudas.length} contratos con atraso</span></div>
    <div class="card card-metric" data-goto="liquidaciones"><span class="metric-label"><i style="background:var(--info)"></i>A liquidar</span><span class="metric-value">${money(aLiquidar)}</span><span class="metric-foot">${sinLiquidar.length} recibos sin liquidar</span></div>`;

  // cobros del mes
  const filasMes = delMes
    .map((c) => {
      const pago = pagoDelPeriodo(c.id, mes);
      const venc = vencimientoDe(mes, c.dia_pago);
      const dd = diasEntre(hoy, venc);
      let estado;
      if (pago) estado = `<span class="pill pill-ok">Cobrado · ${esCargaInicial(pago) ? "sin recibo" : "N° " + pago.numero_recibo}</span>`;
      else if (dd < 0) estado = `<span class="pill pill-danger">Vencido ${diasTexto(dd)}</span>`;
      else if (dd <= 5) estado = `<span class="pill pill-warning">Vence ${diasTexto(dd)}</span>`;
      else estado = `<span class="pill pill-gris">Vence ${diasTexto(dd)}</span>`;
      const acc = pago
        ? `<button class="btn-link" data-recibo="${pago.id}">Recibo</button>`
        : `<button class="btn-icon wa" title="Recordar por WhatsApp" data-wa-recordar="${c.id}">${ICONO_WA}</button><button class="btn-link" data-cobrar="${c.id}" data-periodo="${mes}">Cobrar</button>`;
      return { orden: pago ? 1 : 0, venc, html: `<tr><td>${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">${esc(c.inquilino_nombre)}</span></td><td class="num">${money(c.monto_vigente)}<span class="sub-line">vence ${fmtDate(venc).slice(0, 5)}</span></td><td>${estado}</td><td class="actions">${acc}</td></tr>` };
    })
    .sort((a, b) => a.orden - b.orden || a.venc.localeCompare(b.venc))
    .map((x) => x.html)
    .join("");
  $("tbl-mes").innerHTML = filasMes || vacio(4, "No hay contratos activos este mes");

  $("tbl-deudas").innerHTML = d.deudas.length
    ? d.deudas
        .map((x) => {
          const c = byId(state.contratos, x.contrato_id);
          return `<tr><td>${codHtml(c?.inmueble_codigo)}${esc(x.inmueble_direccion)}<span class="sub-line">${esc(x.inquilino_nombre)}</span></td>
          <td>${periodosTexto(x.periodos_impagos)}</td><td class="num"><b>${money(x.monto_adeudado)}</b></td>
          <td class="actions"><button class="btn-icon wa" title="Reclamar por WhatsApp" data-wa-deuda="${x.contrato_id}">${ICONO_WA}</button><button class="btn-link" data-cobrar="${x.contrato_id}" data-periodo="${x.periodos_impagos[0]}">Cobrar</button></td></tr>`;
        })
        .join("")
    : vacio(4, "No hay deudas vencidas");

  $("tbl-vencimientos").innerHTML = d.vencimientos.length
    ? d.vencimientos
        .map((x) => {
          const pill = x.dias_restantes < 0 ? "pill-danger" : x.dias_restantes <= 30 ? "pill-warning" : "pill-gris";
          return `<tr><td>${esc(x.inmueble_direccion)}</td><td>${esc(x.inquilino_nombre)}</td>
          <td>${fmtDate(x.fecha_fin)} <span class="pill ${pill}">${diasTexto(x.dias_restantes)}</span></td>
          <td class="actions"><button class="btn-icon wa" title="Avisar al inquilino" data-wa-fin="${x.contrato_id}">${ICONO_WA}</button></td></tr>`;
        })
        .join("")
    : vacio(4, "Sin vencimientos próximos");

  $("tbl-cumpleanos").innerHTML = d.cumpleanos_proximos.length
    ? d.cumpleanos_proximos
        .map((x) => {
          const pill = x.dias_restantes === 0 ? "pill-gold" : "pill-gris";
          return `<tr><td>${esc(x.nombre)}</td><td>${esc(x.tipo)}</td><td>${fmtDate(x.proximo_cumple)} <span class="pill ${pill}">${x.dias_restantes === 0 ? "¡hoy!" : diasTexto(x.dias_restantes)}</span></td>
          <td class="actions"><button class="btn-icon wa" title="Saludar" data-wa-cumple="${esc(x.tipo)}|${esc(x.nombre)}">${ICONO_WA}</button></td></tr>`;
        })
        .join("")
    : vacio(4, "Sin cumpleaños próximos");
}

// Acciones compartidas (tablero, avisos, etc.)
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.cobrar) abrirCobro(Number(b.dataset.cobrar), b.dataset.periodo);
  if (b.dataset.recibo) verRecibo(Number(b.dataset.recibo));
  if (b.dataset.waRecordar) await avisoRecordatorio(Number(b.dataset.waRecordar));
  if (b.dataset.waDeuda) await avisoDeuda(Number(b.dataset.waDeuda));
  if (b.dataset.waFin) await avisoFinContrato(Number(b.dataset.waFin));
  if (b.dataset.waCumple) await avisoCumple(b.dataset.waCumple);
  if (b.dataset.waEnviar) {
    const a = avisosCache[Number(b.dataset.waEnviar)];
    if (a && (await enviarWhatsapp(a))) renderAvisos();
  }
});

// ---------- mensajes de aviso ----------

function datosRecordatorio(c) {
  const mes = periodoSugerido(c);
  const venc = vencimientoDe(mes, c.dia_pago);
  return {
    ...datosBaseMensaje(),
    nombre: primerNombre(c.inquilino_nombre),
    inmueble: c.inmueble_direccion,
    periodo: periodoTitulo(mes).toLowerCase(),
    vencimiento: fmtDate(venc),
    monto: money(c.monto_vigente),
    _periodo: mes,
  };
}

async function avisoRecordatorio(contratoId) {
  const c = byId(state.contratos, contratoId);
  const datos = datosRecordatorio(c);
  await enviarWhatsapp({ telefono: c.inquilino_telefono, nombre: c.inquilino_nombre, contrato_id: c.id, tipo: "recordatorio", referencia: datos._periodo, mensaje: completarPlantilla(cfg("plantilla_recordatorio"), datos) });
}

function datosDeuda(contratoId) {
  const c = byId(state.contratos, contratoId);
  const d = state.dashboard?.deudas.find((x) => x.contrato_id === contratoId);
  if (!c || !d) return null;
  return {
    c,
    d,
    datos: { ...datosBaseMensaje(), nombre: primerNombre(c.inquilino_nombre), inmueble: c.inmueble_direccion, periodos: periodosTexto(d.periodos_impagos).toLowerCase(), monto: money(d.monto_adeudado) },
  };
}

async function avisoDeuda(contratoId) {
  const x = datosDeuda(contratoId);
  if (!x) return;
  await enviarWhatsapp({ telefono: x.c.inquilino_telefono, nombre: x.c.inquilino_nombre, contrato_id: x.c.id, tipo: "deuda", referencia: x.d.periodos_impagos.join(","), mensaje: completarPlantilla(cfg("plantilla_deuda"), x.datos) });
}

async function avisoFinContrato(contratoId) {
  const c = byId(state.contratos, contratoId);
  const datos = { ...datosBaseMensaje(), nombre: primerNombre(c.inquilino_nombre), inmueble: c.inmueble_direccion, fecha: fmtDate(c.fecha_fin) };
  await enviarWhatsapp({ telefono: c.inquilino_telefono, nombre: c.inquilino_nombre, contrato_id: c.id, tipo: "vencimiento", referencia: c.fecha_fin, mensaje: completarPlantilla(cfg("plantilla_vencimiento"), datos) });
}

function personaPorTipoNombre(tipo, nombre) {
  const lista = { Propietario: state.propietarios, Inquilino: state.inquilinos, Garante: state.garantes }[tipo] || [];
  return lista.find((p) => p.nombre === nombre);
}

async function avisoCumple(clave) {
  const [tipo, nombre] = clave.split("|");
  const p = personaPorTipoNombre(tipo, nombre);
  await enviarWhatsapp({ telefono: p?.telefono, nombre, tipo: "cumple", referencia: `${tipo}:${nombre}:${hoyIso().slice(0, 4)}`, mensaje: completarPlantilla(cfg("plantilla_cumple"), { ...datosBaseMensaje(), nombre: primerNombre(nombre) }) });
}

// ---------- SERVICIOS: luz (EPEC) y gas (Emprendimientos 2001) ----------
//
// Para cada empresa la app abre una ventana propia con su página (la sesión
// queda iniciada en esa ventana; la app no guarda la contraseña), recorre las
// cuentas del usuario y guarda en Supabase las facturas a pagar de cada una.
// Cada cuenta se vincula a un inmueble por el campo del servicio; el aviso va
// al inquilino con contrato activo ahí.

const FUENTES = {
  luz: {
    nombre: "Luz", empresa: "EPEC", icono: "⚡", campo: "servicio_luz_contrato", etiqueta: "contrato",
    cfgUltima: "servicios_luz_ultima", cfgActivo: "epec_activo", fuente: "la Oficina Virtual de EPEC (epec.com.ar)",
    login: "Iniciá sesión en la ventana de EPEC (tildá «Recordar»). La revisión sigue sola después.",
  },
  gas: {
    nombre: "Gas", empresa: "Emprendimientos 2001", icono: "🔥", campo: "servicio_gas", etiqueta: "cuenta",
    cfgUltima: "servicios_gas_ultima", cfgActivo: "gas2001_activo", fuente: "la oficina virtual de Emprendimientos 2001 (cooponlineweb.com.ar)",
    login: "Iniciá sesión en la ventana de Emprendimientos 2001 (tildá «Recordarme en este equipo»). La revisión sigue sola después.",
  },
  agua: {
    nombre: "Agua", empresa: "Municipalidad", icono: "💧", campo: "servicio_agua", etiqueta: "cuenta",
    cfgUltima: "servicios_agua_ultima", cfgActivo: "agua_muni_activo", manual: true, fuente: "la página de deuda de la Municipalidad (municipalidad.com/cbus)",
    login: "En la ventana de la Municipalidad hacé la verificación y tocá «Aceptar». La app lee la deuda sola.",
  },
};
const NOMBRE_SERVICIO = { luz: "luz", gas: "gas", agua: "agua" };
const estadosServicio = { luz: { estado: "inactivo" }, gas: { estado: "inactivo" }, agua: { estado: "inactivo" } };
const pollsServicio = {};

/** "0013934301" y "13934301" son la misma cuenta; "3139 (Tomatis)" → "3139". */
function normCuenta(v) {
  // Solo el primer número: "30382 (compartido con Dorrego 806)" → "30382".
  return ((String(v ?? "").match(/\d+/) || [""])[0]).replace(/^0+/, "");
}

/** "01/10/2026" → "2026-10-01". */
function fechaDmyAIso(txt) {
  const m = String(txt || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
}

/** "09/2026" → "2026-09" (para periodoTitulo). */
function periodoMmAaaa(txt) {
  const m = String(txt || "").match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[2]}-${m[1].padStart(2, "0")}`;
  const m2 = String(txt || "").match(/^(\d{4})\/0*(\d{1,2})$/); // "2026/006" (Municipalidad)
  return m2 ? `${m2[1]}-${m2[2].padStart(2, "0")}` : txt;
}

function inmueblePorCuenta(servicio, cuenta) {
  const n = normCuenta(cuenta);
  const campo = FUENTES[servicio]?.campo;
  if (!n || !campo) return null;
  return state.inmuebles.find((i) => normCuenta(i[campo]) === n) || null;
}

function docsVencidos(fila, hoy = hoyIso()) {
  return (fila.documentos || []).filter((d) => {
    const v = fechaDmyAIso(d.vencimiento);
    return d.estado === "vencido" || (v && v < hoy);
  });
}

function avisosServicios() {
  const hoy = hoyIso();
  const out = [];
  for (const f of state.servicios || []) {
    const venc = docsVencidos(f, hoy);
    if (!venc.length) continue;
    const fu = FUENTES[f.servicio] || { icono: "", empresa: f.servicio, etiqueta: "cuenta" };
    const inm = inmueblePorCuenta(f.servicio, f.cuenta);
    const c = inm ? contratoActivoDe(inm.id) : null;
    const total = venc.reduce((a, d) => a + Number(d.importe || 0), 0);
    const periodos = venc.map((d) => periodoMmAaaa(d.periodo));
    const primerVenc = venc.map((d) => fechaDmyAIso(d.vencimiento)).filter(Boolean).sort()[0] || "";
    const lugar = inm ? inm.direccion : `${f.direccion || ""}${f.referencia ? " · " + f.referencia : ""}`;
    const datos = {
      ...datosBaseMensaje(),
      nombre: primerNombre(c?.inquilino_nombre || ""),
      inmueble: inm?.direccion || f.direccion || "",
      servicio: NOMBRE_SERVICIO[f.servicio] || f.servicio,
      periodos: periodosTexto(periodos),
      vencimiento: primerVenc ? fmtDate(primerVenc) : "",
      monto: money(total),
    };
    out.push({
      contrato_id: c?.id ?? null,
      tipo: "servicio",
      servicio: f.servicio,
      cuenta: f.cuenta,
      referencia: `${f.servicio}:${normCuenta(f.cuenta)}:${venc.map((d) => d.periodo).join(",")}`,
      telefono: c?.inquilino_telefono,
      nombre: c?.inquilino_nombre || (inm ? "Sin inquilino activo" : "Sin vincular"),
      motivo: !inm ? "Vincular a un inmueble" : !c ? "Sin contrato activo" : "",
      detalle: `${inm ? codHtml(inm.codigo) : ""}${esc(lugar)}<span class="sub-line">${fu.icono} ${esc(fu.nombre || "")} ${esc(fu.empresa)} · ${fu.etiqueta} ${esc(f.cuenta)} · ${f.referencia === "Carga manual" ? "deuda cargada a mano" : esc(periodosTexto(periodos))} · <b>${money(total)}</b>${primerVenc ? ` · ${f.referencia === "Carga manual" ? "revisado" : "venció"} ${fmtDate(primerVenc)}` : ""}</span>`,
      mensaje:
        f.referencia === "Carga manual"
          ? `Hola ${datos.nombre}. Te escribimos de ${datos.inmobiliaria}: según la Municipalidad, el servicio de ${datos.servicio} de ${datos.inmueble} tiene deuda vencida por ${datos.monto} (consultado el ${datos.vencimiento}). Por favor regularizala para evitar recargos o el corte del servicio. Gracias.`
          : completarPlantilla(cfg("plantilla_servicio"), datos),
    });
  }
  return out;
}

function textoEstadoServicio(servicio) {
  const e = estadosServicio[servicio] || {};
  const emp = FUENTES[servicio].empresa;
  switch (e.estado) {
    case "abriendo":
      return `Abriendo la página de ${emp}…`;
    case "login":
      return FUENTES[servicio].login;
    case "revisando":
      return e.total ? `Revisando cuentas de ${emp}… ${e.hechos} de ${e.total}` : `Revisando cuentas de ${emp}…`;
    case "esperando":
      return `Esperando en la ventana de ${emp}…`;
    case "error":
      return `No se pudo revisar ${emp}: ${e.mensaje || "error"}`;
    default:
      return "";
  }
}

function panelServiciosHtml() {
  const bloques = Object.entries(FUENTES).map(([s, fu]) => {
    const filas = (state.servicios || []).filter((f) => f.servicio === s);
    const ultima = cfg(fu.cfgUltima);
    const sinVincular = filas.filter((f) => !inmueblePorCuenta(s, f.cuenta)).length;
    const corriendo = !!pollsServicio[s];
    if (fu.manual) {
      const conCuenta = new Set(state.inmuebles.map((i) => normCuenta(i[fu.campo])).filter(Boolean)).size;
      return `<div class="servicios-panel-fila">
      <div><b>${fu.icono} ${fu.nombre} — ${esc(fu.empresa)}</b>
        <span class="sub-line">Se revisa en tu navegador cuenta por cuenta (la Municipalidad pide una verificación) y el resultado se carga acá con un clic. ${conCuenta} cuentas cargadas en inmuebles${filas.length ? ` · ${filas.length} consultadas` : ""}.</span>
        <span class="sub-line" id="srv-estado-${s}">${esc(textoEstadoServicio(s))}</span>
      </div>
      <div class="header-actions"><button class="btn-primary btn-sm" data-srv-agua="1">Revisar agua…</button></div>
    </div>`;
    }
    return `<div class="servicios-panel-fila">
      <div><b>${fu.icono} ${fu.nombre} — ${esc(fu.empresa)}</b>
        <span class="sub-line">${filas.length ? `${filas.length} cuentas · última revisión ${esc(ultima || "—")}${sinVincular ? ` · <b>${sinVincular} sin vincular a un inmueble</b>` : ""}` : `Todavía no se revisó. La primera vez hay que iniciar sesión en ${esc(fu.empresa)}.`}</span>
        <span class="sub-line" id="srv-estado-${s}">${esc(textoEstadoServicio(s))}</span>
      </div>
      <div class="header-actions">
        ${filas.length ? `<button class="btn-secondary btn-sm" data-srv-vincular="${s}">Vincular cuentas</button>` : ""}
        ${corriendo ? `<button class="btn-secondary btn-sm" data-srv-ver="${s}">Ver ventana</button>` : ""}
        <button class="btn-primary btn-sm" data-srv-revisar="${s}" ${corriendo ? "disabled" : ""}>${corriendo ? "Revisando…" : `Revisar ${esc(fu.empresa)}`}</button>
      </div>
    </div>`;
  });
  return `<div class="panel servicios-panel">${bloques.join('<hr class="servicios-sep" />')}</div>`;
}

function refrescarPanelServicios() {
  if (avisosTab === "servicios" && $("view-avisos")?.classList.contains("active")) renderAvisos();
  if ($("view-servicios")?.classList.contains("active")) renderServicios();
}

// ---------- Vista «Servicios» ----------

let serviciosAvisos = [];

function renderServicios() {
  $("servicios-panel").innerHTML = panelServiciosHtml();
  const hoy = hoyIso();
  const filtro = $("servicios-filtro").value;
  const q = $("servicios-buscar").value.trim().toLowerCase();
  const avisos = avisosServicios();
  for (const a of avisos) {
    a.enviado = ultimoAviso(a.contrato_id, a.tipo, a.referencia);
    a.telValido = !!telefonoWhatsapp(a.telefono, cfg("wa_codigo_area"));
  }
  serviciosAvisos = avisos;
  const filas = (state.servicios || [])
    .filter((f) => FUENTES[f.servicio])
    .map((f) => {
      const inm = inmueblePorCuenta(f.servicio, f.cuenta);
      const c = inm ? contratoActivoDe(inm.id) : null;
      const venc = docsVencidos(f, hoy);
      const total = venc.reduce((a, d) => a + Number(d.importe || 0), 0);
      const ai = avisos.findIndex((a) => a.servicio === f.servicio && normCuenta(a.cuenta) === normCuenta(f.cuenta));
      return { f, inm, c, venc, total, ai };
    })
    .filter((x) => filtro !== "vencidos" || x.venc.length)
    .filter((x) => filtro !== "sinvincular" || !x.inm)
    .filter((x) => !["luz", "gas", "agua"].includes(filtro) || x.f.servicio === filtro)
    .sort((a, b) => b.total - a.total || String(a.inm?.direccion || a.f.direccion).localeCompare(String(b.inm?.direccion || b.f.direccion)));
  const html = filas.map(({ f, inm, c, venc, total, ai }) => {
    const fu = FUENTES[f.servicio];
    const docs = (f.documentos || [])
      .map((d) => {
        const v = venc.includes(d);
        return d.periodo
          ? `<span class="sub-line">${v ? "🔴" : "🟢"} ${esc(periodoTitulo(periodoMmAaaa(d.periodo)))} · ${money(d.importe)} · vence ${esc(d.vencimiento)}</span>`
          : `<span class="sub-line">${v ? "🔴" : "🟢"} ${esc(d.tipo || "Deuda")} · ${money(d.importe)} · revisado ${esc(d.vencimiento)}</span>`;
      })
      .join("");
    const a = ai >= 0 ? avisos[ai] : null;
    let accion = "";
    if (a) {
      if (a.motivo) accion = `<span class="pill pill-warning">${esc(a.motivo)}</span>`;
      else if (!a.telValido) accion = `<span class="pill pill-danger">Falta teléfono</span>`;
      else
        accion = `${a.enviado ? `<div class="aviso-enviado">✓ Avisado ${fmtDate(a.enviado.fecha)}</div>` : ""}<button class="btn-whatsapp btn-sm" data-serv-wa="${ai}">${ICONO_WA} ${a.enviado ? "Reenviar" : "Avisar"}</button>`;
    }
    const l = lecturaGuardada(f.servicio, f.cuenta);
    const medidor = l ? `<span class="sub-line">📟 Lectura ${esc(l.actual)} (${esc(l.fecha_actual)}) · consumo ${esc(l.consumo)} ${esc(l.unidad)}${l.factura ? ` · factura ${money(l.factura.total)}` : ""}</span>` : "";
    const fila = `<tr>
      <td>${inm ? `${codHtml(inm.codigo)}${esc(inm.direccion)}` : `${esc(f.direccion || "")} <span class="pill pill-warning">sin vincular</span>`}
        <span class="sub-line">${fu.icono} ${esc(fu.empresa)} ${fu.etiqueta} ${esc(f.cuenta)} · ${esc(f.referencia || f.titular || "")}</span></td>
      <td>${c ? `${esc(c.inquilino_nombre)}<span class="sub-line">${esc(c.inquilino_telefono || "sin teléfono")}</span>` : `<span class="sub-line">${inm ? "Sin contrato activo" : "—"}</span>`}</td>
      <td>${docs || `<span class="sub-line">Nada a pagar</span>`}${medidor}${f.error ? `<span class="sub-line">⚠ ${esc(f.error)}</span>` : ""}</td>
      <td>${venc.length ? `<span class="pill pill-danger">${money(total)}</span>` : `<span class="pill pill-ok">Al día</span>`}</td>
      <td class="actions"><button class="btn-link" data-constancia="${f.servicio}|${esc(normCuenta(f.cuenta))}">PDF</button>${accion}</td></tr>`;
    return !q || fila.toLowerCase().replace(/<[^>]+>/g, " ").includes(q) ? fila : "";
  });
  const visibles = html.filter(Boolean);
  $("tbl-servicios").innerHTML = visibles.length
    ? visibles.join("")
    : vacio(5, (state.servicios || []).length ? "No hay servicios con ese filtro" : "Todavía no se revisó ninguna empresa. Usá los botones de arriba.");
}

$("servicios-filtro").addEventListener("change", renderServicios);
$("servicios-buscar").addEventListener("input", renderServicios);
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-serv-wa]");
  if (!b) return;
  const a = serviciosAvisos[Number(b.dataset.servWa)];
  if (a && (await enviarWhatsapp(a))) renderServicios();
});

async function revisarServicio(servicio, { visible = false, cuenta = null } = {}) {
  const fu = FUENTES[servicio];
  if (pollsServicio[servicio] && !cuenta) return toast(`La revisión de ${fu.empresa} ya está en curso`);
  if (pollsServicio[servicio]) {
    clearInterval(pollsServicio[servicio]);
    delete pollsServicio[servicio];
  }
  await call("servicio_revisar", { servicio, visible, cuenta });
  estadosServicio[servicio] = { estado: "abriendo" };
  let mostrada = visible;
  let ultimoCambio = Date.now();
  let firma = "";
  const mostrar = () => {
    if (mostrada) return;
    mostrada = true;
    invoke("servicio_mostrar", { servicio }).catch(console.error);
  };
  const terminar = () => {
    clearInterval(pollsServicio[servicio]);
    delete pollsServicio[servicio];
  };
  pollsServicio[servicio] = setInterval(async () => {
    let e;
    try {
      e = await invoke("servicio_estado", { servicio });
    } catch {
      return;
    }
    estadosServicio[servicio] = e;
    const f = `${e.estado}:${e.hechos ?? ""}:${e.ruta ?? ""}`;
    if (f !== firma) {
      firma = f;
      ultimoCambio = Date.now();
    }
    if (e.estado === "login") mostrar();
    // Si en 45 s no avanza nada (otra página, un aviso de la empresa, etc.), se muestra la ventana.
    if (e.estado !== "fin" && Date.now() - ultimoCambio > 45000) mostrar();
    if (e.estado === "fin") {
      terminar();
      // El agua deja abierta la página de la Municipalidad (para guardarla en PDF si se quiere).
      if (!fu.manual) invoke("servicio_cerrar", { servicio }).catch(console.error);
      // Agua: si la Municipalidad no devolvió la deuda, no se pisa la última consulta buena.
      const fallidas = (e.contratos || []).filter((x) => x.error);
      if (fu.manual && fallidas.length && fallidas.length === (e.contratos || []).length) {
        estadosServicio[servicio] = { estado: "inactivo" };
        toast(`${fallidas[0].error} No se guardó nada; probá de nuevo más tarde.`, true);
        refrescarPanelServicios();
        return;
      }
      try {
        await call("guardar_servicios_estado", { servicio, filas: e.contratos || [] });
        const ahora = new Date();
        const marca = `${hoyIso()} ${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`;
        // Lecturas del medidor: se guarda la última leída de cada cuenta (si esta
        // vez no se pudo leer, queda la anterior con su fecha de consulta).
        const valores = { [fu.cfgUltima]: marca, [fu.cfgActivo]: "1" };
        for (const x of e.contratos || []) {
          if (x.lectura) valores[claveLectura(servicio, x.cuenta)] = JSON.stringify({ ...x.lectura, consultado: marca });
        }
        await call("guardar_configuracion", { valores });
        Object.assign(state.config, valores);
        state.config[fu.cfgUltima] = marca;
        state.config[fu.cfgActivo] = "1";
        state.servicios = await call("get_servicios_estado");
        const conDeuda = (e.contratos || []).filter((x) => docsVencidos(x).length).length;
        const leidas = (e.contratos || []).filter((x) => x.lectura).length;
        const fallo = (e.contratos || []).find((x) => x.lecturaError)?.lecturaError;
        toast(`${fu.empresa} revisado: ${(e.contratos || []).length} cuentas, ${conDeuda} con facturas vencidas${fu.manual ? "" : `, ${leidas} lecturas de medidor${!leidas && fallo ? ` (${fallo})` : ""}`}`);
        if (fu.manual && cuenta) verConstanciaServicio(servicio, cuenta);
      } catch (err) {
        console.error(err);
      }
      estadosServicio[servicio] = { estado: "inactivo" };
      actualizarBadges();
    } else if (e.estado === "error") {
      terminar();
      mostrar();
      toast(textoEstadoServicio(servicio), true);
    } else if (!e.ventana_abierta && e.estado !== "abriendo") {
      terminar();
      estadosServicio[servicio] = { estado: "inactivo" };
      toast(`Se cerró la ventana de ${fu.empresa} antes de terminar la revisión`, true);
    }
    const t = $(`srv-estado-${servicio}`);
    if (t) t.textContent = textoEstadoServicio(servicio);
    if (!pollsServicio[servicio]) refrescarPanelServicios();
  }, 1000);
  refrescarPanelServicios();
}

/** Una vez por día, al entrar, para cada empresa que ya se usó (sesión iniciada). */
function revisionAutomaticaServicios() {
  let demora = 8000;
  for (const [s, fu] of Object.entries(FUENTES)) {
    if (fu.manual || cfg(fu.cfgActivo) !== "1") continue;
    const ultima = cfg(fu.cfgUltima);
    if (ultima && ultima.slice(0, 10) === hoyIso()) continue;
    setTimeout(() => revisarServicio(s, { visible: false }).catch(console.error), demora);
    demora += 15000;
  }
}

/** Clave para comparar direcciones: número de puerta + palabras de la calle. */
function claveDireccion(txt) {
  const t = String(txt || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/n\s*°|nro\.?|av\.?|avenida|calle|pje\.?|pasaje|esq\.?|esquina/g, " ")
    .replace(/[^a-z0-9 ]/g, " ");
  const num = (t.match(/\b\d{1,5}\b/) || [""])[0];
  const palabras = t.split(/\s+/).filter((w) => w.length >= 4 && !/\d/.test(w));
  return { num, palabras };
}

function sugerirInmueble(f) {
  const a = claveDireccion(f.direccion);
  if (!a.num) return null;
  const cands = state.inmuebles.filter((i) => {
    const b = claveDireccion(i.direccion);
    return b.num === a.num && b.palabras.some((w) => a.palabras.includes(w));
  });
  return cands.length === 1 ? cands[0] : null;
}

function abrirVincularServicio(servicio) {
  const fu = FUENTES[servicio];
  const lista = (state.servicios || []).filter((f) => f.servicio === servicio);
  const inmOrden = [...state.inmuebles].sort((a, b) => String(a.direccion).localeCompare(String(b.direccion)));
  const filas = lista.map((f, i) => {
    const actual = inmueblePorCuenta(servicio, f.cuenta);
    const sug = actual ? null : sugerirInmueble(f);
    const elegido = actual || sug;
    const venc = docsVencidos(f);
    const deuda = venc.reduce((a, d) => a + Number(d.importe || 0), 0);
    const pend = (f.documentos || []).length - venc.length;
    return `<tr>
      <td><b>${esc(f.cuenta)}</b>${f.cliente && f.cliente !== f.cuenta ? `<span class="sub-line">Cliente ${esc(f.cliente)}</span>` : ""}</td>
      <td>${esc(f.direccion || "")}<span class="sub-line">${esc(f.referencia || "")}${f.titular ? " · " + esc(f.titular) : ""}</span></td>
      <td>${venc.length ? `<span class="pill pill-danger">${money(deuda)} vencido</span>` : `<span class="pill pill-ok">Al día</span>`}${pend > 0 ? `<span class="sub-line">${pend} por vencer</span>` : ""}${f.error ? `<span class="sub-line">⚠ ${esc(f.error)}</span>` : ""}</td>
      <td><select data-vinc="${i}">
        <option value="">— sin vincular —</option>
        ${inmOrden.map((x) => `<option value="${x.id}" ${elegido && elegido.id === x.id ? "selected" : ""}>${x.codigo != null && x.codigo !== "" ? esc(x.codigo) + " · " : ""}${esc(x.direccion)}${x.piso_depto ? " " + esc(x.piso_depto) : ""}${sug && sug.id === x.id ? " (sugerido)" : ""}</option>`).join("")}
      </select></td></tr>`;
  });
  openModal({
    title: `Cuentas de ${fu.nombre.toLowerCase()} (${fu.empresa})`,
    size: "xl",
    saveLabel: "Guardar vínculos",
    html: `<p class="hint">Elegí a qué inmueble corresponde cada cuenta. Se completa el campo de ${fu.nombre.toLowerCase()} del inmueble y los avisos van al inquilino con contrato activo ahí. Los marcados «(sugerido)» se eligieron por la dirección: revisalos antes de guardar.</p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>${fu.etiqueta === "contrato" ? "Contrato" : "Cuenta"}</th><th>Dirección / referencia</th><th>Estado</th><th>Inmueble</th></tr></thead><tbody>${filas.join("") || vacio(4, "Sin cuentas")}</tbody></table></div>`,
    onSave: async () => {
      const cambios = [];
      document.querySelectorAll("[data-vinc]").forEach((sel) => {
        const f = lista[Number(sel.dataset.vinc)];
        const actual = inmueblePorCuenta(servicio, f.cuenta);
        const nuevo = sel.value ? Number(sel.value) : null;
        if ((actual?.id ?? null) === nuevo) return;
        if (actual) cambios.push({ id: actual.id, [fu.campo]: null });
        if (nuevo) {
          const inm = byId(state.inmuebles, nuevo);
          const c = { id: nuevo, [fu.campo]: f.cuenta };
          if (servicio === "luz" && inm && !inm.servicio_luz && f.cliente) c.servicio_luz = f.cliente;
          cambios.push(c);
        }
      });
      // Primero se desvinculan, después se vinculan (por si un inmueble cambia de cuenta).
      cambios.sort((a, b) => (a[fu.campo] === null ? 0 : 1) - (b[fu.campo] === null ? 0 : 1));
      for (const c of cambios) await call("guardar_inmueble", { inmueble: c });
      toast(cambios.length ? "Vínculos guardados" : "Sin cambios");
      if (cambios.length) await loadAll();
      refrescarPanelServicios();
    },
  });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const s = b.dataset.srvRevisar || b.dataset.srvVer || b.dataset.srvVincular;
  if (!s || !FUENTES[s]) return;
  if (b.dataset.srvRevisar) revisarServicio(s, { visible: cfg(FUENTES[s].cfgActivo) !== "1" }).catch(console.error);
  if (b.dataset.srvVer) invoke("servicio_mostrar", { servicio: s }).catch((err) => toast(String(err), true));
  if (b.dataset.srvVincular) abrirVincularServicio(s);
});

// ---------- Constancia en PDF del estado de una cuenta de servicio ----------

const claveLectura = (servicio, cuenta) => `lectura_${servicio}_${normCuenta(cuenta)}`;

function lecturaGuardada(servicio, cuenta) {
  try {
    return JSON.parse(state.config[claveLectura(servicio, cuenta)] || "null");
  } catch {
    return null;
  }
}

function verConstanciaServicio(servicio, cuenta) {
  const fu = FUENTES[servicio];
  const n = normCuenta(cuenta);
  const f = (state.servicios || []).find((x) => x.servicio === servicio && normCuenta(x.cuenta) === n);
  if (!f) return toast("Esa cuenta todavía no se consultó", true);
  const inmuebles = state.inmuebles.filter((i) => normCuenta(i[fu.campo]) === n);
  const contrato = inmuebles.map((i) => contratoActivoDe(i.id)).find(Boolean) || null;
  const vencidos = docsVencidos(f);
  const htmlDoc = htmlConstanciaServicio(
    { f, servicio: fu.nombre, empresa: fu.empresa, fuente: fu.fuente, inmuebles, contrato, vencidos, hoy: hoyIso(), lectura: lecturaGuardada(servicio, cuenta) },
    configCompleta()
  );
  const lugar = inmuebles[0]?.direccion || f.direccion || "";
  const nombreConst = `Constancia_${fu.nombre}_${n}_${(f.actualizado || hoyIso()).slice(0, 10)}`;
  const subConst = `Constancias servicios/${(f.actualizado || hoyIso()).slice(0, 7)}`;
  openPrint(htmlDoc, {
    titulo: `Constancia ${fu.nombre.toLowerCase()} — cuenta ${f.cuenta}`,
    pdf: { nombre: nombreConst, subcarpeta: subConst },
    whatsapp: contrato
      ? async () => {
          const deuda = vencidos.reduce((a, d) => a + Number(d.importe || 0), 0);
          await enviarWhatsappConPdf({
            htmlDoc, apaisado: false,
            nombrePdf: nombreConst, subcarpeta: subConst,
            telefono: contrato.inquilino_telefono, nombre: contrato.inquilino_nombre, contrato_id: contrato.id,
            tipo: "servicio", referencia: `constancia:${servicio}:${n}:${(f.actualizado || "").slice(0, 10)}`,
            mensaje: `Hola ${primerNombre(contrato.inquilino_nombre)}, te enviamos el estado del servicio de ${NOMBRE_SERVICIO[servicio]} de ${lugar} (cuenta ${f.cuenta}) consultado el ${f.actualizado}: ${vencidos.length ? `registra deuda vencida por ${money(deuda)}.` : "está al día."} ${cfg("inmobiliaria_nombre") || ""}`.trim(),
          });
        }
      : null,
  });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-constancia]");
  if (!b) return;
  const [servicio, cuenta] = b.dataset.constancia.split("|");
  closeModal();
  verConstanciaServicio(servicio, cuenta);
});

// ---------- Agua (Municipalidad): consulta cuenta por cuenta ----------

/** Copia un texto al portapapeles (con alternativa si el navegador no deja). */
async function copiarTexto(t) {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = t;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** "20/10/2026" de hoy (formato de vencimiento de los servicios). */
const hoyDmy = () => hoyIso().split("-").reverse().join("/");

/** Agua: la Municipalidad bloquea la lectura automática (verificación de Cloudflare),
 *  así que se revisa en el navegador común y el resultado se carga acá con dos clics. */
function abrirConsultaAgua() {
  const porCuenta = new Map();
  for (const i of [...state.inmuebles].sort((a, b) => String(a.direccion).localeCompare(String(b.direccion)))) {
    const n = normCuenta(i.servicio_agua);
    if (!n) continue;
    if (!porCuenta.has(n)) porCuenta.set(n, []);
    porCuenta.get(n).push(i);
  }
  const estadoHtml = (n) => {
    const f = (state.servicios || []).find((x) => x.servicio === "agua" && normCuenta(x.cuenta) === n);
    if (!f) return '<span class="muted">Sin revisar</span>';
    const venc = docsVencidos(f);
    const deuda = venc.reduce((a, d) => a + Number(d.importe || 0), 0);
    return `${venc.length ? `<span class="pill pill-danger">${money(deuda)} vencido</span>` : f.error ? `<span class="pill pill-warning">Sin dato</span>` : '<span class="pill pill-ok">Al día</span>'}<span class="sub-line">Revisado ${esc(f.actualizado || "")}</span>`;
  };
  const filas = [...porCuenta.entries()].map(([n, inms]) => {
    const tieneDato = (state.servicios || []).some((x) => x.servicio === "agua" && normCuenta(x.cuenta) === n);
    return `<tr data-fila-agua="${esc(n)}">
      <td><b>${esc(n)}</b></td>
      <td>${inms.map((i) => `${codHtml(i.codigo)}${esc(i.direccion)}${i.piso_depto ? " " + esc(i.piso_depto) : ""}`).join("<br/>")}</td>
      <td class="agua-estado">${estadoHtml(n)}</td>
      <td class="agua-acciones">
        <button class="btn-secondary btn-sm" data-agua-abrir="${esc(n)}" title="Abre la página en tu navegador y copia el N° de cuenta">🌐 Abrir y copiar</button>
        <button class="btn-sm agua-ok" data-agua-aldia="${esc(n)}">✓ Al día</button>
        <span class="agua-deuda"><input type="number" step="any" min="0" placeholder="Deuda $" data-agua-monto="${esc(n)}" /><button class="btn-sm agua-mal" data-agua-condeuda="${esc(n)}">Con deuda</button></span>
        <button class="btn-link" data-constancia="agua|${esc(n)}" ${tieneDato ? "" : "hidden"}>PDF</button>
      </td></tr>`;
  });
  openModal({
    title: "Agua — Municipalidad",
    size: "xl",
    sinGuardar: true,
    html: `<div id="agua-cuerpo">
      <ol class="hint agua-pasos">
        <li><b>🌐 Abrir y copiar</b>: se abre la página de la Municipalidad en tu navegador y el N° de cuenta queda copiado.</li>
        <li>Ahí tocás <b>Servicio de Agua</b>, pegás la cuenta con <b>Ctrl+V</b>, hacés la verificación y <b>Aceptar</b>. Si querés guardar la página oficial: <b>Ctrl+P → Guardar como PDF</b>.</li>
        <li>Volvés acá y marcás <b>✓ Al día</b>, o escribís el importe vencido y tocás <b>Con deuda</b>. Queda guardado, con constancia en <b>PDF</b> y aviso al inquilino.</li>
      </ol>
      <div class="toolbar"><input class="search" id="agua-buscar" placeholder="Buscar cuenta o dirección…" style="max-width:260px" /><input class="search" id="agua-otra" placeholder="Otra cuenta (N°)" style="max-width:160px" /><button class="btn-secondary btn-sm" id="agua-otra-btn">🌐 Abrir y copiar</button></div>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Cuenta</th><th>Inmueble(s)</th><th>Último estado</th><th>Revisar y cargar</th></tr></thead><tbody>${filas.join("") || vacio(4, "Ningún inmueble tiene cargado el N° de cuenta de agua (campo «Agua» del inmueble).")}</tbody></table></div></div>`,
    onMount: () => {
      const cuerpo = $("agua-cuerpo");
      const guardar = async (n, deuda) => {
        const doc = deuda > 0 ? [{ periodo: "", tipo: "Deuda vencida (cargada a mano)", numero: "", importe: deuda, vencimiento: hoyDmy(), estado: "vencido" }] : [];
        await call("guardar_servicios_estado", { servicio: "agua", filas: [{ cuenta: n, cliente: n, referencia: "Carga manual", titular: usuarioNombre() || "", documentos: doc }] });
        state.servicios = await call("get_servicios_estado");
        const tr = cuerpo.querySelector(`[data-fila-agua="${CSS.escape(n)}"]`);
        if (tr) {
          tr.querySelector(".agua-estado").innerHTML = estadoHtml(n);
          tr.querySelector("[data-constancia]")?.removeAttribute("hidden");
          tr.classList.add("agua-hecha");
          const sig = tr.nextElementSibling?.querySelector("[data-agua-abrir]");
          if (sig) sig.focus();
        }
        toast(deuda > 0 ? `Cuenta ${n}: deuda de ${money(deuda)} guardada` : `Cuenta ${n}: al día`);
        actualizarBadges();
        refrescarPanelServicios();
      };
      cuerpo.addEventListener("click", async (e) => {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.aguaAbrir || b.id === "agua-otra-btn") {
          const n = normCuenta(b.id === "agua-otra-btn" ? $("agua-otra").value : b.dataset.aguaAbrir);
          if (!n) return toast("Escribí el N° de cuenta", true);
          await copiarTexto(n);
          await call("abrir_enlace", { url: "https://www.municipalidad.com/cbus/deuda" });
          toast(`Cuenta ${n} copiada: en la página tocá «Servicio de Agua» y pegá con Ctrl+V`);
          b.closest("tr")?.classList.add("agua-abierta");
          if (b.id === "agua-otra-btn" && !cuerpo.querySelector(`[data-fila-agua="${CSS.escape(n)}"]`)) {
            cuerpo.querySelector("tbody").insertAdjacentHTML("afterbegin", `<tr data-fila-agua="${esc(n)}" class="agua-abierta"><td><b>${esc(n)}</b></td><td><span class="sub-line">Cuenta sin inmueble</span></td><td class="agua-estado">${estadoHtml(n)}</td>
              <td class="agua-acciones"><button class="btn-sm agua-ok" data-agua-aldia="${esc(n)}">✓ Al día</button><span class="agua-deuda"><input type="number" step="any" min="0" placeholder="Deuda $" data-agua-monto="${esc(n)}" /><button class="btn-sm agua-mal" data-agua-condeuda="${esc(n)}">Con deuda</button></span><button class="btn-link" data-constancia="agua|${esc(n)}" hidden>PDF</button></td></tr>`);
          }
        }
        if (b.dataset.aguaAldia) await guardar(b.dataset.aguaAldia, 0);
        if (b.dataset.aguaCondeuda) {
          const n = b.dataset.aguaCondeuda;
          const inp = cuerpo.querySelector(`[data-agua-monto="${CSS.escape(n)}"]`);
          const monto = Number(inp?.value || 0);
          if (!(monto > 0)) {
            inp?.focus();
            return toast("Escribí el importe vencido que muestra la Municipalidad", true);
          }
          await guardar(n, monto);
        }
      });
      cuerpo.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && e.target.dataset.aguaMonto) cuerpo.querySelector(`[data-agua-condeuda="${CSS.escape(e.target.dataset.aguaMonto)}"]`)?.click();
      });
      $("agua-buscar").addEventListener("input", (e) => {
        const q = e.target.value.trim().toLowerCase();
        cuerpo.querySelectorAll("tr[data-fila-agua]").forEach((tr) => (tr.hidden = !!q && !tr.textContent.toLowerCase().includes(q)));
      });
    },
  });
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-srv-agua]")) abrirConsultaAgua();
});

// ---------- AVISOS (vista) ----------

let avisosTab = "recordatorio";
let avisosCache = [];

function calcularAvisos() {
  const hoy = hoyIso();
  const diasAntes = Number(cfg("aviso_dias_antes")) || 5;
  const grupos = { recordatorio: [], deuda: [], aumento: [], vencimiento: [], cumple: [], servicios: avisosServicios() };

  // Recordatorio de pago: el período del mes todavía sin pagar y por vencer
  for (const c of contratosActivos()) {
    const mes = hoy.slice(0, 7);
    if (c.fecha_inicio.slice(0, 7) > mes || c.fecha_fin.slice(0, 7) < mes) continue;
    if (pagoDelPeriodo(c.id, mes)) continue;
    const venc = vencimientoDe(mes, c.dia_pago);
    const dd = diasEntre(hoy, venc);
    if (dd < 0 || dd > diasAntes) continue;
    const datos = datosRecordatorio(c);
    grupos.recordatorio.push({
      contrato_id: c.id, tipo: "recordatorio", referencia: mes, telefono: c.inquilino_telefono, nombre: c.inquilino_nombre,
      detalle: `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">Vence ${fmtDate(venc)} (${diasTexto(dd)}) · ${money(c.monto_vigente)}</span>`,
      mensaje: completarPlantilla(cfg("plantilla_recordatorio"), datos),
    });
  }
  // Deudas
  for (const d of state.dashboard?.deudas || []) {
    const x = datosDeuda(d.contrato_id);
    if (!x) continue;
    grupos.deuda.push({
      contrato_id: x.c.id, tipo: "deuda", referencia: d.periodos_impagos.join(","), telefono: x.c.inquilino_telefono, nombre: x.c.inquilino_nombre,
      detalle: `${codHtml(x.c.inmueble_codigo)}${esc(x.c.inmueble_direccion)}<span class="sub-line">${periodosTexto(d.periodos_impagos)} · <b>${money(d.monto_adeudado)}</b></span>`,
      mensaje: completarPlantilla(cfg("plantilla_deuda"), x.datos),
    });
  }
  // Aumentos ya cargados que rigen desde hace poco o en breve
  for (const c of contratosActivos()) {
    if (!c.ultima_actualizacion_fecha || c.monto_anterior == null) continue;
    const dd = diasEntre(hoy, c.ultima_actualizacion_fecha);
    if (dd < -25 || dd > 40) continue;
    const nuevo = c.ultima_actualizacion_monto;
    const pct = c.monto_anterior ? (nuevo / c.monto_anterior - 1) * 100 : 0;
    const datos = {
      ...datosBaseMensaje(), nombre: primerNombre(c.inquilino_nombre), inmueble: c.inmueble_direccion, fecha: fmtDate(c.ultima_actualizacion_fecha),
      indice: nombreIndice(c.tipo_actualizacion), porcentaje: `${pct >= 0 ? "+" : ""}${numero(pct)}%`, monto: money(nuevo),
    };
    grupos.aumento.push({
      contrato_id: c.id, tipo: "aumento", referencia: c.ultima_actualizacion_fecha, telefono: c.inquilino_telefono, nombre: c.inquilino_nombre,
      detalle: `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">Desde ${fmtDate(c.ultima_actualizacion_fecha)}: ${money(c.monto_anterior)} → <b>${datos.monto}</b> (${datos.porcentaje})</span>`,
      mensaje: completarPlantilla(cfg("plantilla_aumento"), datos),
    });
  }
  // Fin de contrato (60 días)
  for (const v of state.dashboard?.vencimientos || []) {
    if (v.dias_restantes > 60) continue;
    const c = byId(state.contratos, v.contrato_id);
    grupos.vencimiento.push({
      contrato_id: c.id, tipo: "vencimiento", referencia: c.fecha_fin, telefono: c.inquilino_telefono, nombre: c.inquilino_nombre,
      detalle: `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">Vence ${fmtDate(c.fecha_fin)} (${diasTexto(v.dias_restantes)})</span>`,
      mensaje: completarPlantilla(cfg("plantilla_vencimiento"), { ...datosBaseMensaje(), nombre: primerNombre(c.inquilino_nombre), inmueble: c.inmueble_direccion, fecha: fmtDate(c.fecha_fin) }),
    });
  }
  // Cumpleaños (hoy y mañana)
  for (const x of state.dashboard?.cumpleanos_proximos || []) {
    if (x.dias_restantes > 1) continue;
    const p = personaPorTipoNombre(x.tipo, x.nombre);
    grupos.cumple.push({
      contrato_id: null, tipo: "cumple", referencia: `${x.tipo}:${x.nombre}:${x.proximo_cumple.slice(0, 4)}`, telefono: p?.telefono, nombre: x.nombre,
      detalle: `${esc(x.tipo)}<span class="sub-line">Cumple ${x.edad_cumple} años ${diasTexto(x.dias_restantes)}</span>`,
      mensaje: completarPlantilla(cfg("plantilla_cumple"), { ...datosBaseMensaje(), nombre: primerNombre(x.nombre) }),
    });
  }
  for (const lista of Object.values(grupos)) {
    for (const a of lista) {
      a.enviado = ultimoAviso(a.contrato_id, a.tipo, a.referencia);
      a.telValido = !!telefonoWhatsapp(a.telefono, cfg("wa_codigo_area"));
    }
  }
  return grupos;
}

function nombreIndice(t) {
  return { ICL: "ICL (BCRA)", IPC: "IPC (INDEC)", porcentaje_fijo: "porcentaje fijo", casa_propia: "índice Casa Propia", otro: "lo pactado" }[t] || t;
}

const TABS_AVISOS = [
  ["recordatorio", "Recordatorio de pago"],
  ["deuda", "Pagos atrasados"],
  ["aumento", "Aumentos"],
  ["vencimiento", "Fin de contrato"],
  ["cumple", "Cumpleaños"],
  ["servicios", "Servicios"],
  ["historial", "Historial de mensajes"],
];

function renderAvisos() {
  const grupos = calcularAvisos();
  $("avisos-tabs").innerHTML = TABS_AVISOS.map(([k, label]) => {
    if (k === "historial") return `<button class="tab ${k === avisosTab ? "active" : ""}" data-avisos-tab="${k}">🕘 ${label}</button>`;
    const pend = grupos[k].filter((a) => !a.enviado).length;
    return `<button class="tab ${k === avisosTab ? "active" : ""}" data-avisos-tab="${k}">${label} <span class="cnt">${pend}/${grupos[k].length}</span></button>`;
  }).join("");
  if (avisosTab === "historial") return renderHistorialMensajes();
  const lista = grupos[avisosTab];
  avisosCache = lista;
  const ayuda = {
    recordatorio: `Inquilinos con el alquiler de este mes sin pagar que vence en los próximos ${cfg("aviso_dias_antes")} días.`,
    deuda: "Inquilinos con meses vencidos sin pagar (con los intereses calculados a hoy).",
    aumento: "Contratos con un aumento cargado recientemente o que rige en los próximos días. Cargá los aumentos desde «Aumentos IPC / ICL».",
    vencimiento: "Contratos que vencen en los próximos 60 días.",
    cumple: "Cumpleaños de hoy y mañana de propietarios, inquilinos y garantes.",
    servicios: "Facturas de luz (EPEC), gas (Emprendimientos 2001) y agua (Municipalidad) vencidas e impagas en las propiedades. El mensaje va al inquilino con contrato activo en esa propiedad.",
  }[avisosTab];
  $("avisos-lista").innerHTML = `${avisosTab === "servicios" ? panelServiciosHtml() : ""}<p class="hint">${ayuda}</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Destinatario</th><th>Detalle</th><th>Mensaje</th><th></th></tr></thead><tbody>${
      lista.length
        ? lista
            .map(
              (a, i) => `<tr><td><b>${esc(a.nombre)}</b><span class="sub-line">${esc(a.telefono || "sin teléfono")}</span></td>
          <td>${a.detalle}</td>
          <td><div class="aviso-row-msg">${esc(a.mensaje)}</div></td>
          <td class="actions">${a.enviado ? `<div class="aviso-enviado">✓ Enviado ${fmtDate(a.enviado.fecha)}${a.enviado.usuario ? " · " + esc(a.enviado.usuario.split(" ")[0]) : ""}</div>` : ""}
            ${a.motivo ? `<span class="pill pill-warning">${esc(a.motivo)}</span>` : a.telValido ? `<button class="btn-whatsapp btn-sm" data-wa-enviar="${i}">${ICONO_WA} ${a.enviado ? "Reenviar" : "Enviar"}</button>` : `<span class="pill pill-danger">Falta teléfono</span>`}</td></tr>`
            )
            .join("")
        : vacio(4, "No hay avisos para enviar 🎉")
    }</tbody></table></div>`;
}

$("avisos-tabs").addEventListener("click", (e) => {
  const t = e.target.closest("[data-avisos-tab]");
  if (!t) return;
  avisosTab = t.dataset.avisosTab;
  renderAvisos();
});

function actualizarBadges() {
  try {
    const g = calcularAvisos();
    const pend = g.recordatorio.filter((a) => !a.enviado).length + g.deuda.filter((a) => !a.enviado).length + g.servicios.filter((a) => !a.enviado && !a.motivo).length;
    $("badge-avisos").textContent = pend;
    $("badge-avisos").classList.toggle("hidden", !pend);
    const hoy = hoyIso();
    const aum = contratosActivos().filter((c) => c.proxima_actualizacion && diasEntre(hoy, c.proxima_actualizacion) <= 15 && c.proxima_actualizacion <= c.fecha_fin).length;
    $("badge-aumentos").textContent = aum;
    $("badge-aumentos").classList.toggle("hidden", !aum);
    const serv = g.servicios.filter((a) => !a.motivo && !a.enviado).length;
    $("badge-servicios").textContent = serv;
    $("badge-servicios").classList.toggle("hidden", !serv);
  } catch (e) {
    console.error(e);
  }
}

// ---------- Mensajes libres por WhatsApp ----------

const TIPO_AVISO_TXT = { recordatorio: "Recordatorio", deuda: "Atraso", aumento: "Aumento", vencimiento: "Fin de contrato", cumple: "Cumpleaños", recibo: "Recibo", liquidacion: "Liquidación", mensaje: "Mensaje", servicio: "Servicio impago", honorarios: "Honorarios" };

function destinatarioDe(tabla, p) {
  const rol = { propietarios: "Propietario", inquilinos: "Inquilino", garantes: "Garante" }[tabla];
  const c = tabla === "inquilinos" ? state.contratos.find((x) => x.inquilino_id === p.id && x.estado === "activo") : null;
  return { nombre: p.nombre, telefono: p.telefono, rol, contrato_id: c?.id ?? null, inmueble: c?.inmueble_direccion || "" };
}

function quienEs(telNormalizado) {
  for (const [tabla, rol] of [["inquilinos", "Inquilino"], ["propietarios", "Propietario"], ["garantes", "Garante"]]) {
    const p = state[tabla].find((x) => telefonoWhatsapp(x.telefono, cfg("wa_codigo_area")) === telNormalizado);
    if (p) return `${p.nombre} (${rol})`;
  }
  return telNormalizado || "-";
}

function renderHistorialMensajes() {
  const lista = state.recordatorios;
  $("avisos-lista").innerHTML = `<p class="hint">Mensajes enviados desde la app en los últimos meses, desde todas las PCs.</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha</th><th>Para</th><th>Tipo</th><th>Mensaje</th><th>Envió</th></tr></thead><tbody>${
      lista.length
        ? lista
            .map(
              (r) => `<tr><td>${fmtDate(r.fecha)}</td><td>${esc(quienEs(r.telefono))}</td><td><span class="pill pill-gris">${esc(TIPO_AVISO_TXT[r.tipo] || r.tipo)}</span></td>
          <td><div class="aviso-row-msg">${esc((r.mensaje || "").slice(0, 220))}${(r.mensaje || "").length > 220 ? "…" : ""}</div></td><td>${esc(r.usuario || "")}</td></tr>`
            )
            .join("")
        : vacio(5, "Todavía no se enviaron mensajes")
    }</tbody></table></div>`;
}

const MENSAJES_RAPIDOS = [
  ["Saludo", "Hola {nombre}! Te escribimos de {inmobiliaria}. "],
  ["Recordatorio de pago", "Hola {nombre}! Te recordamos que el alquiler de {inmueble} vence en estos días. ¡Gracias!"],
  ["Visita / reparación", "Hola {nombre}! Te escribimos de {inmobiliaria} para coordinar una visita a {inmueble}. ¿Qué día y horario te queda cómodo?"],
  ["Pasar por la oficina", "Hola {nombre}! Cuando puedas, acercate por nuestra oficina en {direccion}. ¡Muchas gracias!"],
];

$("btn-mensaje-varios").addEventListener("click", () => abrirMensajeVarios());

function abrirMensajeVarios() {
  const grupos = {
    inquilinos_activos: ["Inquilinos con contrato activo", contratosActivos().map((c) => destinatarioDe("inquilinos", inquilinoDe(c))).filter((d) => d.nombre)],
    propietarios: ["Todos los propietarios", state.propietarios.map((p) => destinatarioDe("propietarios", p))],
    garantes: ["Garantes de contratos activos", [...new Set(contratosActivos().flatMap((c) => c.garante_ids))].map((id) => byId(state.garantes, id)).filter(Boolean).map((g) => destinatarioDe("garantes", g))],
  };
  openModal({
    title: "Mensaje a varios",
    html: `<p class="hint">Elegí a quiénes. Después se abre WhatsApp con cada chat de a uno, con el mensaje listo; vos tocás enviar y seguís con el siguiente.</p>
      <div class="form-grid">${Object.entries(grupos)
        .map(([k, [label, lista]]) => `<label class="pago-op" style="text-align:left;display:flex;gap:8px;align-items:center"><input type="radio" name="grupo-msg" value="${k}" ${k === "inquilinos_activos" ? "checked" : ""}/> ${esc(label)} <span class="pill pill-gris">${lista.length}</span></label>`)
        .join("")}</div>`,
    saveLabel: "Continuar",
    onSave: async () => {
      const k = document.querySelector('input[name="grupo-msg"]:checked')?.value;
      const lista = grupos[k][1].filter((d) => telefonoWhatsapp(d.telefono, cfg("wa_codigo_area")));
      if (!lista.length) throw new Error("Ninguno tiene teléfono cargado");
      setTimeout(() => abrirMensaje(lista), 0);
    },
  });
}

/** Mensaje libre a uno o varios destinatarios [{nombre, telefono, rol, contrato_id, inmueble}]. */
function abrirMensaje(destinatarios, textoInicial = "") {
  const varios = destinatarios.length > 1;
  let indice = 0;
  const html = `
    ${varios ? `<div class="aviso-info" id="msg-progreso"></div>` : `<p class="hint">Para <b>${esc(destinatarios[0].nombre)}</b> (${esc(destinatarios[0].rol || "")}) · ${esc(destinatarios[0].telefono)}</p>`}
    <div class="chips" style="margin-bottom:8px">${MENSAJES_RAPIDOS.map(([t], i) => `<button type="button" class="chip" data-rapido="${i}">${esc(t)}</button>`).join("")}</div>
    <div class="form-field"><label>Mensaje ${varios ? "(<code>{nombre}</code> se reemplaza por el nombre de cada uno)" : ""}</label>
      <textarea id="msg-texto" rows="6" placeholder="Escribí el mensaje…">${esc(textoInicial)}</textarea></div>
    <p class="hint" style="margin-top:8px">Se abre en ${cfg("wa_modo") === "web" ? "WhatsApp Web" : "la app de WhatsApp de esta PC"}, que tiene que estar vinculada con el número de la inmobiliaria (${esc(cfg("wa_inmobiliaria"))}).</p>`;
  const datos = (d) => ({
    ...datosBaseMensaje(),
    nombre: primerNombre(d.nombre),
    inmueble: d.inmueble || "la propiedad",
    direccion: `${cfg("inmobiliaria_direccion")}, ${cfg("inmobiliaria_localidad")}`,
  });
  const pintarProgreso = () => {
    if (!varios) return;
    const d = destinatarios[indice];
    $("msg-progreso").innerHTML = indice < destinatarios.length ? `Siguiente: <b>${esc(d.nombre)}</b> (${indice + 1} de ${destinatarios.length})` : "✓ Listo, se abrieron todos los chats.";
    modalSave.textContent = indice < destinatarios.length ? `Abrir chat ${indice + 1} de ${destinatarios.length}` : "Terminar";
  };
  openModal({
    title: varios ? `Mensaje a ${destinatarios.length} personas` : "Mensaje por WhatsApp",
    html,
    saveLabel: "Abrir en WhatsApp",
    onMount: () => {
      pintarProgreso();
      modalBody.querySelectorAll("[data-rapido]").forEach((b) =>
        b.addEventListener("click", () => {
          $("msg-texto").value = MENSAJES_RAPIDOS[Number(b.dataset.rapido)][1];
          $("msg-texto").focus();
        })
      );
      setTimeout(() => $("msg-texto").focus(), 50);
    },
    onSave: async () => {
      if (varios && indice >= destinatarios.length) return;
      const texto = $("msg-texto").value.trim();
      if (!texto) throw new Error("Escribí el mensaje");
      const d = destinatarios[indice];
      await enviarWhatsapp({ telefono: d.telefono, nombre: d.nombre, contrato_id: d.contrato_id, tipo: "mensaje", referencia: hoyIso(), mensaje: completarPlantilla(texto, datos(d)) });
      if (!varios) return;
      indice++;
      pintarProgreso();
      return false; // el modal queda abierto para el siguiente
    },
  });
}

// ---------- Central de Deudores (BCRA) ----------

const SITUACIONES_BCRA = {
  0: ["Sin deudas informadas", "pill-ok"],
  1: ["1 · Normal", "pill-ok"],
  2: ["2 · Riesgo bajo / seguimiento", "pill-warning"],
  3: ["3 · Riesgo medio / con problemas", "pill-danger"],
  4: ["4 · Riesgo alto", "pill-danger"],
  5: ["5 · Irrecuperable", "pill-danger"],
  6: ["6 · Irrecuperable por disposición técnica", "pill-danger"],
};

function pillBcra(sit, corto = false) {
  if (sit == null) return "";
  const [txt, cls] = SITUACIONES_BCRA[sit] || [`Situación ${sit}`, "pill-gris"];
  return `<span class="pill ${cls}" title="Central de Deudores BCRA">${corto ? (sit === 0 ? "BCRA ✓" : "BCRA " + sit) : txt}</span>`;
}

function htmlBcra(r, fecha) {
  const ents = r.deudas?.periodos?.[0]?.entidades || [];
  const periodo = r.deudas?.periodos?.[0]?.periodo;
  const total = ents.reduce((a, e) => a + Number(e.monto || 0), 0);
  const filas = ents
    .map(
      (e) => `<tr><td>${esc(e.entidad)}</td><td>${pillBcra(e.situacion)}</td><td class="num">${money(Number(e.monto || 0) * 1000)}</td>
      <td>${e.diasAtrasoPago ? e.diasAtrasoPago + " días" : "-"}</td><td>${[e.refinanciaciones && "refinanciada", e.procesoJud && "proceso judicial", e.situacionJuridica && "sit. jurídica"].filter(Boolean).join(", ") || "-"}</td></tr>`
    )
    .join("");
  return `<div class="bcra-resumen">
      <div>${pillBcra(r.situacion)} ${r.deudas?.denominacion ? `<b>${esc(r.deudas.denominacion)}</b>` : ""} <span class="muted">CUIL ${esc(String(r.cuit).replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3"))} · consultado ${fmtDate(fecha)}</span></div>
      <div class="muted">${periodo ? `Período informado: ${periodoTitulo(periodo.slice(0, 4) + "-" + periodo.slice(4, 6))} · ` : ""}Deuda total: <b>${money(total * 1000)}</b> ·
        Peor situación en 24 meses: <b>${r.peor_historica || "-"}</b> · Cheques rechazados: <b style="color:${r.cantidad_cheques ? "var(--danger)" : "inherit"}">${r.cantidad_cheques}</b></div>
    </div>
    ${filas ? `<table class="mini-tabla" style="margin-top:8px"><thead><tr><th>Entidad</th><th>Situación</th><th class="num">Deuda</th><th>Atraso</th><th>Observaciones</th></tr></thead><tbody>${filas}</tbody></table>` : ""}`;
}

// ---------- PERSONAS (propietarios, inquilinos, garantes) ----------

const PERSONA = {
  propietarios: { singular: "propietario", cmd: "guardar_propietario", arg: "propietario", del: "eliminar_propietario" },
  inquilinos: { singular: "inquilino", cmd: "guardar_inquilino", arg: "inquilino", del: "eliminar_inquilino" },
  garantes: { singular: "garante", cmd: "guardar_garante", arg: "garante", del: "eliminar_garante" },
};

function personaFields(tabla) {
  const f = [
    { type: "section", label: "Datos personales" },
    { name: "nombre", label: "Apellido y nombres", required: true, full: true, placeholder: "Ej: VILLALBA ENZO SANTIAGO" },
    { name: "dni_cuit", label: "DNI" },
    { name: "cuit_cuil", label: "CUIT / CUIL" },
    { name: "sexo", label: "Sexo", type: "select", blank: "—", options: [{ value: "M", label: "Masculino" }, { value: "F", label: "Femenino" }, { value: "X", label: "X" }] },
    { name: "fecha_nacimiento", label: "Fecha de nacimiento", type: "date" },
    { name: "nacionalidad", label: "Nacionalidad", default: "ARGENTINA" },
    { name: "estado_civil", label: "Estado civil", type: "select", blank: "—", options: ["Soltero/a", "Casado/a", "Divorciado/a", "Viudo/a", "Unión convivencial"].map((x) => ({ value: x, label: x })) },
    { name: "profesion", label: tabla === "propietarios" ? "Profesión" : "Profesión / lugar de trabajo", full: true },
    { type: "section", label: "Contacto" },
    { name: "telefono", label: "Teléfono / WhatsApp", hint: "Con característica, ej: 3468 563371" },
    { name: "email", label: "Email", type: "email" },
    { name: "direccion", label: "Domicilio" },
    { name: "localidad", label: "Localidad", default: cfg("inmobiliaria_localidad") },
  ];
  if (tabla === "propietarios") {
    f.push({ type: "section", label: "Para transferirle" }, { name: "datos_bancarios", label: "Datos bancarios", type: "textarea", full: true, placeholder: "Banco, titular, CBU, alias" });
  }
  if (tabla === "garantes") {
    f.push(
      { type: "section", label: "Garantía" },
      { name: "tipo_garantia", label: "Tipo de garantía", type: "select", blank: "—", options: ["Propietaria (inmueble)", "Recibo de sueldo", "Seguro de caución", "Otra"].map((x) => ({ value: x, label: x })) },
      { name: "detalle_garantia", label: "Detalle", type: "textarea", placeholder: "Inmueble y matrícula, empleador, póliza…" }
    );
  }
  f.push({ name: "notas", label: "Notas", type: "textarea", full: true });
  return f;
}

function renderPersonas(tabla) {
  const tbody = $(`tbl-${tabla}`);
  const lista = state[tabla];
  if (!lista.length) {
    tbody.innerHTML = vacio(6, `No hay ${tabla} cargados`);
    return;
  }
  tbody.innerHTML = lista
    .map((p) => {
      let vinc = "";
      if (tabla === "propietarios") {
        const inm = state.inmuebles.filter((i) => i.propietario_id === p.id);
        vinc = inm.length ? inm.map((i) => `${codHtml(i.codigo)}${esc(i.direccion)}`).join("<br/>") : '<span class="muted">—</span>';
      } else if (tabla === "inquilinos") {
        const cs = state.contratos.filter((c) => c.inquilino_id === p.id && c.estado === "activo");
        vinc = cs.length ? cs.map((c) => `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}`).join("<br/>") : '<span class="muted">sin contrato activo</span>';
      } else {
        const cs = state.contratos.filter((c) => c.garante_ids.includes(p.id) && c.estado === "activo");
        vinc = cs.length ? cs.map((c) => esc(c.inquilino_nombre)).join("<br/>") : '<span class="muted">—</span>';
      }
      const doc = [p.dni_cuit, p.cuit_cuil].filter(Boolean).map(esc).join("<span class='sub-line'>") + (p.dni_cuit && p.cuit_cuil ? "</span>" : "");
      const extraBcra = p.bcra_situacion != null ? " " + pillBcra(p.bcra_situacion, true) : "";
      const cols =
        tabla === "garantes"
          ? `<td>${esc(p.nombre)}${p.tiene_fotos_dni ? ' <span class="pill pill-gold" title="DNI escaneado">DNI</span>' : ""}${extraBcra}</td><td>${doc}</td><td>${esc(p.telefono)}</td><td>${esc(p.tipo_garantia || "-")}</td><td>${vinc}</td>`
          : `<td>${esc(p.nombre)}${p.tiene_fotos_dni ? ' <span class="pill pill-gold" title="DNI escaneado">DNI</span>' : ""}${extraBcra}</td><td>${doc}</td><td>${esc(p.telefono)}</td><td>${esc(p.email)}</td><td>${vinc}</td>`;
      return `<tr>${cols}<td class="actions">
        ${p.telefono ? `<button class="btn-icon wa" title="Enviar mensaje por WhatsApp" data-chat="${tabla}:${p.id}">${ICONO_WA}</button>` : ""}
        <button class="btn-link" data-edit-persona="${tabla}:${p.id}">Editar</button>
        <button class="btn-link peligro" data-del-persona="${tabla}:${p.id}">Eliminar</button></td></tr>`;
    })
    .join("");
  aplicarBusqueda(`tbl-${tabla}`);
}

document.querySelectorAll("[data-nueva-persona]").forEach((b) => b.addEventListener("click", () => abrirPersona(b.dataset.nuevaPersona)));
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.editPersona) {
    const [tabla, id] = b.dataset.editPersona.split(":");
    abrirPersona(tabla, Number(id));
  }
  if (b.dataset.delPersona) {
    const [tabla, id] = b.dataset.delPersona.split(":");
    if (!confirm(`¿Eliminar este ${PERSONA[tabla].singular}? No se puede si tiene contratos o inmuebles asociados.`)) return;
    await call(PERSONA[tabla].del, { id: Number(id) });
    toast("Eliminado");
    await loadAll();
  }
  if (b.dataset.chat) {
    const [tabla, id] = b.dataset.chat.split(":");
    const p = byId(state[tabla], Number(id));
    if (!telefonoWhatsapp(p?.telefono, cfg("wa_codigo_area"))) return toast("El teléfono cargado no parece válido", true);
    abrirMensaje([destinatarioDe(tabla, p)]);
  }
});

/** Abre la ficha de una persona. Devuelve una promesa con el id guardado (o null). */
function abrirPersona(tabla, id = null, valoresIniciales = {}) {
  return new Promise((resolve) => {
    const meta = PERSONA[tabla];
    const actual = id ? byId(state[tabla], id) : null;
    const fotos = { frente: undefined, dorso: undefined }; // undefined = sin cambios
    const dniBox = `
      <div class="dni-box">
        <div class="dni-box-top"><b>📷 Cargar desde el DNI</b><small class="muted">Arrastrá, hacé clic o pegá (Ctrl+V) las fotos de las dos caras. Los datos se completan solos abajo.</small></div>
        <div class="dni-fotos">
          <div class="dni-slot" data-lado="frente"><span>Frente del DNI</span></div>
          <div class="dni-slot" data-lado="dorso"><span>Dorso del DNI</span></div>
        </div>
        <div class="dni-codigo"><input type="text" id="dni-texto" placeholder="…o pegá acá el texto leído con un lector de códigos (ej. 00123456789@PEREZ@JUAN@M@…)" /><button type="button" class="btn-secondary btn-sm" id="dni-interpretar">Usar texto</button></div>
        <div class="dni-estado" id="dni-estado"></div>
        <input type="file" id="dni-file" accept="image/*" multiple class="hidden" />
      </div>`;
    const fields = personaFields(tabla);
    let ladoPendiente = "frente";
    const conBcra = tabla === "inquilinos" || tabla === "garantes";
    let bcraNuevo = null; // resultado de una consulta hecha antes de guardar una ficha nueva
    const bcraBox = conBcra
      ? `<div class="bcra-box form-field full" id="bcra-box">
          <div class="bcra-top"><b>🏦 Situación crediticia — Central de Deudores (BCRA)</b>
            <div class="bcra-botones"><button type="button" class="btn-primary btn-sm" id="bcra-consultar">Consultar ahora</button>
            <button type="button" class="btn-link" id="bcra-web" title="Abre la página oficial y copia el CUIL">Abrir página del BCRA</button></div></div>
          <div id="bcra-resultado">${actual?.bcra_detalle ? htmlBcra(actual.bcra_detalle, actual.bcra_fecha) : '<span class="muted">Sin consultar. Se usa el CUIT/CUIL (si falta, se calcula con el DNI y el sexo).</span>'}</div>
        </div>`
      : "";
    openModal({
      title: id ? `Editar ${meta.singular}` : `Nuevo ${meta.singular}`,
      size: "wide",
      cols: "cuatro",
      before: dniBox,
      fields: fields.map((f) => ({ ...f, full: f.full || f.type === "textarea" })),
      values: { ...(actual || {}), ...valoresIniciales },
      html: bcraBox ? `<div class="form-grid" style="margin-top:14px">${bcraBox}</div>` : "",
      onMount: () => {
        const estado = $("dni-estado");
        if (conBcra) {
          const cuitActual = () => {
            const c = ($("f-cuit_cuil").value || "").replace(/\D/g, "");
            if (c.length === 11) return c;
            return (calcularCuil($("f-dni_cuit").value, $("f-sexo").value) || "").replace(/\D/g, "");
          };
          $("bcra-consultar").addEventListener("click", async () => {
            const cuit = cuitActual();
            if (cuit.length !== 11) return toast("Cargá el CUIT/CUIL, o el DNI y el sexo para calcularlo", true);
            if (!$("f-cuit_cuil").value) $("f-cuit_cuil").value = `${cuit.slice(0, 2)}-${cuit.slice(2, 10)}-${cuit.slice(10)}`;
            $("bcra-resultado").innerHTML = '<span class="muted">Consultando al BCRA…</span>';
            try {
              let r;
              try {
                r = await invoke("consultar_bcra", { cuit, tabla: id ? tabla : null, id });
              } catch (errDirecto) {
                // Respaldo: consultar desde la ventana de la app (usa la conexión del navegador de Windows).
                $("bcra-resultado").innerHTML = '<span class="muted">Reintentando la consulta por otra vía…</span>';
                try {
                  r = await consultarBcraWeb(cuit);
                } catch (errWeb) {
                  throw `${typeof errDirecto === "string" ? errDirecto : "No se pudo consultar"} · Segundo intento: ${errWeb?.message || errWeb}. Probá con «Ver en la web del BCRA».`;
                }
                if (id) await invoke("guardar_bcra", { tabla, id, resultado: r }).catch(console.error);
              }
              bcraNuevo = r;
              $("bcra-resultado").innerHTML = htmlBcra(r, hoyIso());
              if (id) {
                const p = byId(state[tabla], id);
                if (p) Object.assign(p, { bcra_situacion: r.situacion, bcra_fecha: hoyIso(), bcra_detalle: r });
                renderPersonas(tabla);
              }
            } catch (e) {
              $("bcra-resultado").innerHTML = `<span class="dni-estado err">${esc(typeof e === "string" ? e : "No se pudo consultar")}</span>`;
            }
          });
          $("bcra-web").addEventListener("click", async () => {
            const cuit = cuitActual();
            if (cuit) {
              try {
                await navigator.clipboard.writeText(cuit);
                toast(`CUIL ${cuit} copiado: pegalo en la página del BCRA`);
              } catch {
                /* sin portapapeles */
              }
            }
            await call("abrir_enlace", { url: "https://www.bcra.gob.ar/situacion-crediticia/" });
          });
        }
        const pintarSlot = (lado, src) => {
          const slot = modalBody.querySelector(`.dni-slot[data-lado="${lado}"]`);
          slot.innerHTML = src
            ? `<img src="${src}" alt=""/><button type="button" class="dni-slot-quitar" data-quitar="${lado}">Quitar</button><button type="button" class="dni-slot-ver" data-ver="${lado}">Ver</button>`
            : `<span>${lado === "frente" ? "Frente" : "Dorso"} del DNI</span>`;
        };
        const aplicar = (d) => {
          const set = (name, val) => {
            const el = $(`f-${name}`);
            if (el && val) {
              el.value = val;
              el.classList.remove("autocompletado");
              void el.offsetWidth;
              el.classList.add("autocompletado");
            }
          };
          set("nombre", d.nombre_completo);
          set("dni_cuit", d.dni);
          set("cuit_cuil", d.cuil);
          set("sexo", d.sexo);
          set("fecha_nacimiento", d.fecha_nacimiento);
          set("nacionalidad", d.nacionalidad);
          estado.className = "dni-estado ok";
          estado.textContent = `✓ Datos leídos: ${d.nombre_completo} — DNI ${d.dni}${d.cuil ? " — CUIL " + d.cuil : ""}. Revisalos y completá el resto.`;
        };
        // Una vez que se leyeron datos confiables (código de barras o MRZ
        // verificada) no se vuelven a pisar con la otra foto.
        let datosSeguros = false;
        const procesar = async (lado, blob) => {
          estado.className = "dni-estado";
          estado.textContent = "Leyendo la foto…";
          try {
            fotos[lado] = await comprimirFoto(blob);
            pintarSlot(lado, fotos[lado]);
            if (datosSeguros) {
              estado.className = "dni-estado ok";
              estado.textContent = "✓ Foto guardada. Los datos ya se habían leído de la otra cara.";
              return;
            }
            // 1) Código de barras (PDF417): frente en el DNI nuevo, dorso en el 2009-2012
            const texto = await leerCodigoDni(blob);
            const d = interpretarCodigoDni(texto);
            if (d) {
              datosSeguros = true;
              aplicar(d);
              return;
            }
            // 2) Las 3 líneas con <<< del dorso (MRZ)
            estado.textContent = "No se encontró el código de barras. Buscando las líneas con «<<<» del dorso…";
            const m = await leerMrzDni(blob);
            if (m) {
              datosSeguros = m.verificado;
              aplicar(m);
              if (!m.verificado) {
                estado.className = "dni-estado err";
                estado.textContent = `Datos leídos del dorso: ${m.nombre_completo} — DNI ${m.dni}. ⚠ La foto no es del todo nítida: revisá que el nombre, el DNI y la fecha estén bien.`;
              } else {
                estado.textContent += " (leídos de las líneas del dorso)";
              }
              return;
            }
            estado.className = "dni-estado err";
            estado.textContent =
              lado === "frente"
                ? "Foto guardada. No se pudo leer el código de barras: sumá la foto del dorso (ahí también están los datos) o probá con una foto más nítida, de frente y sin reflejos."
                : "Foto guardada, pero no se pudieron leer los datos. Probá con una foto más nítida, derecha y sin reflejos, o cargalos a mano.";
          } catch (err) {
            console.error(err);
            estado.className = "dni-estado err";
            estado.textContent = "No se pudo procesar la imagen.";
          }
        };
        // Varias fotos a la vez: la primera va al frente y la segunda al dorso.
        const procesarVarias = async (files, ladoInicial) => {
          const lista = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, 2);
          if (lista.length === 2) {
            await procesar("frente", lista[0]);
            await procesar("dorso", lista[1]);
          } else if (lista.length === 1) await procesar(ladoInicial, lista[0]);
        };
        const fileInput = $("dni-file");
        modalBody.querySelectorAll(".dni-slot").forEach((slot) => {
          slot.addEventListener("click", (ev) => {
            if (ev.target.dataset.quitar) {
              fotos[ev.target.dataset.quitar] = null;
              pintarSlot(ev.target.dataset.quitar, null);
              return;
            }
            if (ev.target.dataset.ver) {
              const src = fotos[ev.target.dataset.ver];
              if (src) openPrint(`<div style="padding:10px;max-width:900px"><img src="${src}" style="max-width:100%;display:block"></div>`, { titulo: "DNI" });
              return;
            }
            ladoPendiente = slot.dataset.lado;
            fileInput.click();
          });
          slot.addEventListener("dragover", (ev) => {
            ev.preventDefault();
            slot.classList.add("drag");
          });
          slot.addEventListener("dragleave", () => slot.classList.remove("drag"));
          slot.addEventListener("drop", (ev) => {
            ev.preventDefault();
            slot.classList.remove("drag");
            procesarVarias(ev.dataTransfer.files, slot.dataset.lado);
          });
        });
        fileInput.addEventListener("change", () => {
          if (fileInput.files.length) procesarVarias(fileInput.files, ladoPendiente);
          fileInput.value = "";
        });
        const onPaste = (ev) => {
          const item = Array.from(ev.clipboardData?.items || []).find((i) => i.type.startsWith("image/"));
          if (!item) return;
          ev.preventDefault();
          const lado = !fotos.frente && !modalBody.querySelector('.dni-slot[data-lado="frente"] img') ? "frente" : "dorso";
          procesar(lado, item.getAsFile());
        };
        document.addEventListener("paste", onPaste);
        modalCleanup = () => document.removeEventListener("paste", onPaste);
        $("dni-interpretar").addEventListener("click", () => {
          const d = interpretarCodigoDni($("dni-texto").value);
          if (d) aplicar(d);
          else {
            estado.className = "dni-estado err";
            estado.textContent = "El texto no tiene el formato del código del DNI.";
          }
        });
        $("dni-texto").addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") {
            ev.preventDefault();
            $("dni-interpretar").click();
          }
        });
        if (actual?.tiene_fotos_dni) {
          invoke("get_fotos_dni", { tabla, id }).then((f) => {
            if (f?.dni_frente && fotos.frente === undefined) pintarSlot("frente", f.dni_frente);
            if (f?.dni_dorso && fotos.dorso === undefined) pintarSlot("dorso", f.dni_dorso);
            if (f) {
              fotos._frenteOriginal = f.dni_frente;
              fotos._dorsoOriginal = f.dni_dorso;
            }
          });
        }
      },
      onSave: async (values) => {
        const datos = { id, ...values };
        if (fotos.frente !== undefined) datos.dni_frente = fotos.frente;
        if (fotos.dorso !== undefined) datos.dni_dorso = fotos.dorso;
        if (bcraNuevo && !id) Object.assign(datos, { bcra_situacion: bcraNuevo.situacion, bcra_fecha: hoyIso(), bcra_detalle: bcraNuevo });
        const nuevoId = await call(meta.cmd, { [meta.arg]: datos });
        toast(`${meta.singular.charAt(0).toUpperCase() + meta.singular.slice(1)} guardado`);
        await loadAll();
        resolve(nuevoId);
      },
    });
    const prevCleanup = modalCleanup;
    modalCleanup = () => {
      if (prevCleanup) prevCleanup();
      resolve(null);
    };
  });
}

// ---------- INMUEBLES ----------

function inmuebleFields() {
  const siguienteCodigo = Math.max(0, ...state.inmuebles.map((i) => Number(i.codigo) || 0)) + 1;
  return [
    { type: "section", label: "Ubicación" },
    { name: "codigo", label: "Código de propiedad", type: "number", nullable: true, default: siguienteCodigo, hint: "Número que aparece en el recibo" },
    { name: "propietario_id", label: "Propietario", type: "select", required: true, numeric: true, doble: true, blank: "Elegí…", options: state.propietarios.map((p) => ({ value: p.id, label: p.nombre })) },
    { name: "estado", label: "Estado (si no está alquilado)", type: "select", options: ["Disponible", "En refacción", "Reservado", "No disponible"].map((x) => ({ value: x, label: x })) },
    { name: "direccion", label: "Calle y número", required: true, doble: true, placeholder: "Ej: DORREGO N°806" },
    { name: "piso_depto", label: "Piso / Depto / Lote", placeholder: "Ej: PB A" },
    { name: "codigo_postal", label: "Código postal", default: "2645" },
    { name: "localidad", label: "Localidad", default: cfg("inmobiliaria_localidad"), doble: true },
    { name: "provincia", label: "Provincia", default: "Córdoba", doble: true },
    { type: "section", label: "Características" },
    { name: "tipo", label: "Tipo", type: "select", options: ["Casa", "Departamento", "Dúplex", "Local comercial", "Oficina", "Galpón / depósito", "Cochera", "Terreno", "Campo", "Otro"].map((x) => ({ value: x, label: x })) },
    { name: "destino", label: "Destino", type: "select", options: ["Vivienda", "Comercial", "Mixto", "Rural"].map((x) => ({ value: x, label: x })) },
    { name: "superficie", label: "Sup. terreno (m²)", type: "number", nullable: true },
    { name: "superficie_cubierta", label: "Sup. cubierta (m²)", type: "number", nullable: true },
    { name: "ambientes", label: "Ambientes", type: "number", nullable: true },
    { name: "dormitorios", label: "Dormitorios", type: "number", nullable: true },
    { name: "banos", label: "Baños", type: "number", nullable: true },
    { type: "html", html: "<div></div>" },
    { name: "cochera", label: "Cochera", type: "checkbox" },
    { name: "patio", label: "Patio", type: "checkbox" },
    { name: "amoblado", label: "Amoblado", type: "checkbox" },
    { type: "html", html: "<div></div>" },
    { type: "section", label: "Datos catastrales e impuestos" },
    { name: "nomenclatura_catastral", label: "Nomenclatura catastral", doble: true },
    { name: "cuenta_rentas", label: "N° cuenta Rentas", hint: "Impuesto inmobiliario" },
    { name: "cuenta_municipal", label: "N° cuenta municipal", hint: "Tasa municipal" },
    { name: "matricula", label: "Matrícula / Folio", doble: true },
    { type: "html", html: "<div></div><div></div>" },
    { type: "section", label: "Servicios" },
    { name: "servicio_luz", label: "Luz (N° de cliente)" },
    { name: "servicio_luz_contrato", label: "Luz (N° de contrato)", hint: "EPEC" },
    { name: "servicio_agua", label: "Agua (N° de cuenta)" },
    { name: "servicio_gas", label: "Gas (N° de cuenta)" },
    { name: "llaves", label: "Llaves", placeholder: "¿Dónde están? ¿cuántas copias?" },
    { name: "notas", label: "Notas", type: "textarea", full: true },
  ];
}

function contratoActivoDe(inmuebleId) {
  return state.contratos.find((c) => c.inmueble_id === inmuebleId && c.estado === "activo");
}

function renderInmuebles() {
  const tbody = $("tbl-inmuebles");
  if (!state.inmuebles.length) {
    tbody.innerHTML = vacio(7, "No hay inmuebles cargados");
    return;
  }
  tbody.innerHTML = [...state.inmuebles]
    .sort((a, b) => (Number(a.codigo) || 1e9) - (Number(b.codigo) || 1e9) || a.direccion.localeCompare(b.direccion))
    .map((i) => {
      const c = contratoActivoDe(i.id);
      const estado = c ? `<span class="pill pill-ok">Alquilado</span><span class="sub-line">${esc(c.inquilino_nombre)}</span>` : `<span class="pill ${i.estado === "Disponible" || !i.estado ? "pill-info" : "pill-gris"}">${esc(i.estado || "Disponible")}</span>`;
      const det = [i.dormitorios ? `${i.dormitorios} dorm.` : "", i.banos ? `${i.banos} baño${i.banos > 1 ? "s" : ""}` : "", i.superficie_cubierta ? `${i.superficie_cubierta} m² cub.` : i.superficie ? `${i.superficie} m²` : "", i.cochera ? "cochera" : ""].filter(Boolean).join(" · ");
      return `<tr><td>${codHtml(i.codigo)}</td><td>${esc(i.direccion)}${i.piso_depto ? " " + esc(i.piso_depto) : ""}<span class="sub-line">${esc(i.localidad || "")}</span></td>
      <td>${esc(i.tipo || "-")}<span class="sub-line">${esc(i.destino || "")}</span></td><td>${det || '<span class="muted">-</span>'}</td>
      <td>${esc(i.propietario_nombre)}</td><td>${estado}</td>
      <td class="actions"><button class="btn-link" data-action="fotos-inmueble" data-id="${i.id}">📷 Fotos</button><button class="btn-link" data-action="edit-inmueble" data-id="${i.id}">Editar</button><button class="btn-link peligro" data-action="del-inmueble" data-id="${i.id}">Eliminar</button></td></tr>`;
    })
    .join("");
  aplicarBusqueda("tbl-inmuebles");
}

function abrirInmueble(id = null) {
  const actual = id ? byId(state.inmuebles, id) : null;
  return new Promise((resolve) => {
    openModal({
      title: id ? "Editar inmueble" : "Nuevo inmueble",
      size: "wide",
      cols: "cuatro",
      fields: inmuebleFields(),
      values: actual || {},
      onMount: () => {
        if (!state.propietarios.length) modalInfo.innerHTML = "Primero cargá al menos un propietario.";
        else if (id) {
          modalInfo.innerHTML = `<button type="button" class="btn-secondary btn-sm" id="inm-ir-fotos">📷 Fotos del estado de la propiedad</button>`;
          $("inm-ir-fotos").addEventListener("click", () => abrirFotosInmueble(id));
        } else modalInfo.textContent = "Después de guardarlo vas a poder cargarle fotos.";
      },
      onSave: async (values) => {
        const nuevoId = await call("guardar_inmueble", { inmueble: { id, ...values } });
        toast("Inmueble guardado");
        await loadAll();
        resolve(nuevoId);
      },
    });
  });
}

$("btn-nuevo-inmueble").addEventListener("click", () => {
  if (!state.propietarios.length) return toast("Primero cargá al menos un propietario", true);
  abrirInmueble();
});
$("tbl-inmuebles").addEventListener("click", async (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === "edit-inmueble") abrirInmueble(id);
  if (btn.dataset.action === "fotos-inmueble") abrirFotosInmueble(id);
  if (btn.dataset.action === "del-inmueble" && confirm("¿Eliminar este inmueble? No se puede si tiene contratos.")) {
    await call("eliminar_inmueble", { id });
    toast("Inmueble eliminado");
    await loadAll();
  }
});

// ---------- FOTOS DEL INMUEBLE ----------

const TIPOS_FOTO = ["Entrega", "Devolución", "Inspección", "Publicación", "General"];

async function abrirFotosInmueble(inmuebleId) {
  const inm = byId(state.inmuebles, inmuebleId);
  if (!inm) return;
  const contratos = state.contratos.filter((c) => c.inmueble_id === inmuebleId);
  const activo = contratos.find((c) => c.estado === "activo");
  let fotos = [];
  let filtro = "";
  const html = `
    <div class="galeria-barra">
      <label class="inline-field">Las fotos nuevas son de <select id="gf-tipo">${TIPOS_FOTO.map((t) => `<option>${t}</option>`).join("")}</select></label>
      <label class="inline-field">fecha <input type="date" id="gf-fecha" value="${hoyIso()}" /></label>
      <label class="inline-field">contrato <select id="gf-contrato"><option value="">—</option>${contratos
        .map((c) => `<option value="${c.id}" ${c.id === activo?.id ? "selected" : ""}>N° ${esc(c.numero ?? c.id)} · ${esc(c.inquilino_nombre)}</option>`)
        .join("")}</select></label>
      <span style="flex:1"></span>
      <label class="inline-field">Ver <select id="gf-filtro"><option value="">Todas</option>${TIPOS_FOTO.map((t) => `<option>${t}</option>`).join("")}</select></label>
      <button type="button" class="btn-secondary btn-sm" id="gf-acta">🖨 Imprimir acta</button>
    </div>
    <p class="hint" id="gf-estado">Arrastrá fotos acá, hacé clic en el recuadro o pegá con Ctrl+V. Podés elegir varias a la vez.</p>
    <div class="galeria" id="gf-galeria"></div>
    <input type="file" id="gf-file" accept="image/*" multiple class="hidden" />`;

  const pintar = () => {
    const lista = fotos.filter((f) => !filtro || f.tipo === filtro);
    $("gf-galeria").innerHTML =
      `<div class="galeria-subir" id="gf-subir"><span style="font-size:26px">＋</span><b>Agregar fotos</b><small>como se entrega la propiedad</small></div>` +
      lista
        .map(
          (f) => `<div class="galeria-item"><img src="${f.miniatura || ""}" data-ver="${f.id}" alt="" />
          <div class="gi-pie"><input type="text" value="${esc(f.descripcion || "")}" data-desc="${f.id}" placeholder="Descripción (ej. cocina, pared con humedad)" />
          <div class="gi-meta"><span class="pill pill-gold">${esc(f.tipo)}</span><span>${fmtDate(f.fecha)}</span><button type="button" class="btn-icon" data-borrar="${f.id}" title="Eliminar">✕</button></div></div></div>`
        )
        .join("");
    modalInfo.textContent = `${fotos.length} foto${fotos.length === 1 ? "" : "s"} cargada${fotos.length === 1 ? "" : "s"}`;
  };

  const cargar = async () => {
    fotos = await call("get_fotos_inmueble", { inmuebleId });
    pintar();
  };

  const subir = async (files) => {
    const lista = Array.from(files).filter((f) => f.type.startsWith("image/"));
    if (!lista.length) return;
    const est = $("gf-estado");
    let n = 0;
    for (const f of lista) {
      n++;
      est.textContent = `Subiendo foto ${n} de ${lista.length}…`;
      try {
        const [foto, miniatura] = await Promise.all([comprimirFoto(f, 1600), comprimirFoto(f, 360)]);
        await call("guardar_foto_inmueble", {
          foto: {
            inmueble_id: inmuebleId,
            contrato_id: $("gf-contrato").value ? Number($("gf-contrato").value) : null,
            tipo: $("gf-tipo").value,
            fecha: $("gf-fecha").value || hoyIso(),
            descripcion: "",
            foto,
            miniatura,
            usuario: usuarioNombre(),
          },
        });
      } catch (e) {
        console.error(e);
      }
    }
    est.textContent = `✓ ${lista.length} foto${lista.length === 1 ? "" : "s"} guardada${lista.length === 1 ? "" : "s"}. Escribí debajo de cada una qué muestra.`;
    await cargar();
  };

  openModal({
    title: `Fotos — ${inm.codigo != null ? inm.codigo + " - " : ""}${inm.direccion}`,
    size: "xl",
    html,
    sinGuardar: true,
    onMount: () => {
      $("modal-cancel").textContent = "Cerrar";
      const fileInput = $("gf-file");
      const galeria = $("gf-galeria");
      galeria.addEventListener("click", async (e) => {
        if (e.target.closest("#gf-subir")) return fileInput.click();
        const ver = e.target.closest("[data-ver]");
        if (ver) {
          const f = await call("get_foto_inmueble", { id: Number(ver.dataset.ver) });
          openPrint(`<div style="padding:10px;max-width:1000px"><img src="${f.foto}" style="max-width:100%;display:block"><p>${esc(f.descripcion || "")} · ${esc(f.tipo)} · ${fmtDate(f.fecha)}</p></div>`, { titulo: "Foto" });
          return;
        }
        const b = e.target.closest("[data-borrar]");
        if (b && confirm("¿Eliminar esta foto?")) {
          await call("eliminar_foto_inmueble", { id: Number(b.dataset.borrar) });
          await cargar();
        }
      });
      galeria.addEventListener("change", async (e) => {
        const inp = e.target.closest("[data-desc]");
        if (!inp) return;
        await call("guardar_foto_inmueble", { foto: { id: Number(inp.dataset.desc), descripcion: inp.value.trim() } });
        const f = fotos.find((x) => x.id === Number(inp.dataset.desc));
        if (f) f.descripcion = inp.value.trim();
        toast("Descripción guardada");
      });
      galeria.addEventListener("dragover", (e) => {
        e.preventDefault();
        $("gf-subir")?.classList.add("drag");
      });
      galeria.addEventListener("dragleave", () => $("gf-subir")?.classList.remove("drag"));
      galeria.addEventListener("drop", (e) => {
        e.preventDefault();
        $("gf-subir")?.classList.remove("drag");
        subir(e.dataTransfer.files);
      });
      fileInput.addEventListener("change", () => {
        subir(fileInput.files);
        fileInput.value = "";
      });
      const onPaste = (ev) => {
        const files = Array.from(ev.clipboardData?.items || []).filter((i) => i.type.startsWith("image/")).map((i) => i.getAsFile());
        if (files.length) {
          ev.preventDefault();
          subir(files);
        }
      };
      document.addEventListener("paste", onPaste);
      modalCleanup = () => {
        document.removeEventListener("paste", onPaste);
        $("modal-cancel").textContent = "Cancelar";
      };
      $("gf-filtro").addEventListener("change", (e) => {
        filtro = e.target.value;
        pintar();
      });
      $("gf-acta").addEventListener("click", async () => {
        const tipo = filtro || $("gf-tipo").value;
        const completas = await call("get_fotos_inmueble_completas", { inmuebleId, tipo });
        if (!completas.length) return toast(`No hay fotos de tipo "${tipo}" para el acta`, true);
        const cId = completas.find((f) => f.contrato_id)?.contrato_id;
        const contrato = (cId && byId(state.contratos, cId)) || activo;
        openPrint(htmlActaFotos({ inmueble: inm, contrato, fotos: completas, tipo, fecha: completas[completas.length - 1].fecha }, configCompleta()), {
          titulo: `Acta de estado — ${tipo}`,
          pdf: { nombre: `Acta_${tipo}_${inm.direccion || ""}_${hoyIso()}`, subcarpeta: "Actas de estado" },
        });
      });
      cargar();
    },
    onSave: async () => {},
  });
}

// ---------- CONTRATOS ----------

const TIPOS_ACTUALIZACION = [
  { value: "IPC", label: "IPC (INDEC)" },
  { value: "ICL", label: "ICL (BCRA)" },
  { value: "porcentaje_fijo", label: "Porcentaje fijo" },
  { value: "casa_propia", label: "Índice Casa Propia (a mano)" },
  { value: "otro", label: "Otro / a convenir (a mano)" },
];

function contratoFields() {
  return [
    { type: "section", label: "Partes" },
    { name: "numero", label: "N° de contrato", type: "number", nullable: true, hint: "Vacío = el siguiente automático" },
    { name: "inmueble_id", label: "Propiedad", type: "select", required: true, numeric: true, doble: true, blank: "Elegí…", options: [...state.inmuebles].sort((a, b) => (a.codigo || 1e9) - (b.codigo || 1e9)).map((i) => ({ value: i.id, label: `${i.codigo != null ? i.codigo + " - " : ""}${i.direccion} (${i.propietario_nombre})` })) },
    { name: "estado", label: "Estado", type: "select", options: [{ value: "activo", label: "Activo" }, { value: "finalizado", label: "Finalizado" }, { value: "rescindido", label: "Rescindido" }] },
    { name: "inquilino_id", label: "Inquilino", type: "select", required: true, numeric: true, doble: true, blank: "Elegí…", options: state.inquilinos.map((i) => ({ value: i.id, label: i.nombre })) },
    { type: "html", html: `<div class="form-field doble" style="justify-content:flex-end"><div style="display:flex;gap:8px"><button type="button" class="btn-secondary btn-sm" id="c-nuevo-inq">+ Nuevo inquilino</button><button type="button" class="btn-secondary btn-sm" id="c-nuevo-gar">+ Nuevo garante</button></div></div>` },
    { name: "garante_ids", label: "Garantes", type: "checkbox-group", full: true, options: state.garantes.map((g) => ({ value: g.id, label: `${g.nombre}${g.tipo_garantia ? " — " + g.tipo_garantia : ""}` })) },
    { type: "section", label: "Plazo y precio" },
    { name: "fecha_inicio", label: "Inicio", type: "date", required: true },
    { name: "fecha_fin", label: "Vencimiento", type: "date", required: true, hint: "Tip: elegí duración ↓" },
    { type: "html", html: `<div class="form-field"><label>Duración</label><select id="c-duracion"><option value="">—</option><option value="12">12 meses</option><option value="24">24 meses</option><option value="36">36 meses</option></select></div>` },
    { name: "destino", label: "Destino", type: "select", options: ["Vivienda", "Comercial", "Mixto"].map((x) => ({ value: x, label: x })) },
    { name: "monto_inicial", label: "Alquiler inicial ($)", type: "number", required: true },
    { name: "dia_pago", label: "Paga hasta el día", type: "number", default: 10, required: true, hint: "Desde el día siguiente corren intereses" },
    { name: "deposito_garantia", label: "Depósito en garantía ($)", type: "number" },
    { name: "comision_porcentaje", label: "Honorarios administración (%)", type: "number", hint: "Se descuenta al liquidar al propietario" },
    { type: "section", label: "Actualización del alquiler" },
    { name: "tipo_actualizacion", label: "Índice", type: "select", options: TIPOS_ACTUALIZACION },
    { name: "frecuencia_actualizacion_meses", label: "Cada (meses)", type: "select", numeric: true, options: [1, 2, 3, 4, 6, 12].map((x) => ({ value: x, label: `${x} ${x === 1 ? "mes" : "meses"}` })) },
    { name: "porcentaje_actualizacion", label: "% fijo (si corresponde)", type: "number" },
    { type: "html", html: "<div></div>" },
    { type: "section", label: "Atrasos" },
    { name: "tasa_mora_diaria", label: "Interés por día de atraso (%)", type: "number", hint: "Ej: 0,5 = medio por ciento diario" },
    { name: "multa_diaria", label: "Multa por día de atraso ($)", type: "number", hint: "Monto fijo por día (opcional)" },
    { type: "html", html: "<div></div><div></div>" },
    { type: "section", label: "Conceptos que se cobran todos los meses además del alquiler" },
    { name: "conceptos_fijos", label: "", type: "lineas" },
    { type: "section", label: "Arrastre de la carga inicial" },
    { name: "liquidado_hasta", label: "Cerrado hasta (período)", type: "month", nullable: true, hint: "Todo lo anterior o igual a este mes queda como saldado y no cuenta como deuda. En blanco = sin arrastre." },
    { name: "notas", label: "Notas", type: "textarea", full: true },
  ];
}

function renderContratos() {
  const tbody = $("tbl-contratos");
  const filtro = $("filtro-contratos").value;
  const lista = state.contratos.filter((c) => !filtro || c.estado === filtro).sort((a, b) => (b.numero || 0) - (a.numero || 0));
  if (!lista.length) {
    tbody.innerHTML = vacio(8, "No hay contratos");
    return;
  }
  const hoy = hoyIso();
  tbody.innerHTML = lista
    .map((c) => {
      const dFin = diasEntre(hoy, c.fecha_fin);
      const pill = c.estado !== "activo" ? `<span class="pill pill-finalizado">${esc(c.estado)}</span>` : dFin < 0 ? `<span class="pill pill-danger">Vencido</span>` : dFin <= 60 ? `<span class="pill pill-warning">Vence ${diasTexto(dFin)}</span>` : `<span class="pill pill-ok">Activo</span>`;
      const dAct = c.proxima_actualizacion ? diasEntre(hoy, c.proxima_actualizacion) : null;
      return `<tr>
      <td><b>${esc(c.numero ?? "-")}</b></td>
      <td>${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}</td>
      <td>${esc(c.inquilino_nombre)}<span class="sub-line">Prop.: ${esc(c.propietario_nombre)}${c.garantes.length ? " · Gar.: " + c.garantes.map(esc).join(", ") : ""}</span></td>
      <td>${fmtDate(c.fecha_inicio)} → ${fmtDate(c.fecha_fin)}</td>
      <td class="num"><b>${money(c.monto_vigente)}</b></td>
      <td>${esc(nombreIndice(c.tipo_actualizacion))} c/${c.frecuencia_actualizacion_meses}m${c.estado === "activo" && c.proxima_actualizacion && c.proxima_actualizacion <= c.fecha_fin ? `<span class="sub-line">próx. ${fmtDate(c.proxima_actualizacion)}${dAct != null && dAct <= 15 ? " ⚠" : ""}</span>` : ""}</td>
      <td>${pill}</td>
      <td class="actions">
        <button class="btn-link" data-action="generar-doc" data-id="${c.id}">📝 Documento</button>
        <button class="btn-link" data-action="ver-actualizaciones" data-id="${c.id}">Aumentos</button>
        <button class="btn-link" data-action="edit-contrato" data-id="${c.id}">Editar</button>
        <button class="btn-link peligro" data-action="del-contrato" data-id="${c.id}">Eliminar</button>
      </td></tr>`;
    })
    .join("");
  aplicarBusqueda("tbl-contratos");
}
$("filtro-contratos").addEventListener("change", renderContratos);

function abrirContrato(id = null) {
  const c = id ? byId(state.contratos, id) : null;
  const valores = c
    ? { ...c, garante_ids: c.garante_ids ?? [] }
    : { dia_pago: 10, tipo_actualizacion: "IPC", frecuencia_actualizacion_meses: 3, estado: "activo", destino: "Vivienda", comision_porcentaje: 10, conceptos_fijos: [] };
  openModal({
    title: id ? `Editar contrato N° ${c.numero ?? c.id}` : "Nuevo contrato",
    size: "wide",
    cols: "cuatro",
    fields: contratoFields(),
    values: valores,
    onMount: () => {
      $("c-duracion").addEventListener("change", (e) => {
        const ini = $("f-fecha_inicio").value;
        const m = Number(e.target.value);
        if (!ini || !m) return;
        const [y, mo, d] = ini.split("-").map(Number);
        const fin = new Date(y, mo - 1 + m, d - 1);
        $("f-fecha_fin").value = `${fin.getFullYear()}-${String(fin.getMonth() + 1).padStart(2, "0")}-${String(fin.getDate()).padStart(2, "0")}`;
      });
      // Alta rápida de inquilino / garante sin cerrar el contrato: se guarda
      // lo cargado hasta ahora y se vuelve a abrir el contrato al terminar.
      const altaRapida = async (tabla) => {
        let borrador;
        try {
          borrador = leerCamposSinValidar(contratoFields());
        } catch {
          borrador = {};
        }
        const nuevoId = await abrirPersona(tabla);
        abrirContrato(id);
        setTimeout(() => {
          for (const [k, v] of Object.entries(borrador)) {
            const el = $(`f-${k}`);
            if (el && v != null && !Array.isArray(v) && el.type !== "checkbox") el.value = v;
          }
          if (nuevoId && tabla === "inquilinos") $("f-inquilino_id").value = nuevoId;
          const gar = new Set([...(borrador.garante_ids || []), ...(nuevoId && tabla === "garantes" ? [nuevoId] : [])]);
          document.querySelectorAll("#f-garante_ids input").forEach((i) => (i.checked = gar.has(Number(i.value))));
        }, 0);
      };
      $("c-nuevo-inq").addEventListener("click", () => altaRapida("inquilinos"));
      $("c-nuevo-gar").addEventListener("click", () => altaRapida("garantes"));
    },
    onSave: async (values) => {
      if (values.fecha_fin <= values.fecha_inicio) throw new Error("El vencimiento tiene que ser posterior al inicio");
      await call("guardar_contrato", { contrato: { id, ...values } });
      toast("Contrato guardado");
      await loadAll();
    },
  });
}

function leerCamposSinValidar(fields) {
  return leerCampos(fields.map((f) => ({ ...f, required: false })));
}

$("btn-nuevo-contrato").addEventListener("click", () => {
  if (!state.inmuebles.length) return toast("Primero cargá al menos un inmueble", true);
  abrirContrato();
});

$("tbl-contratos").addEventListener("click", async (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.action === "edit-contrato") abrirContrato(id);
  if (btn.dataset.action === "del-contrato" && confirm("¿Eliminar este contrato? No se puede si tiene pagos registrados.")) {
    await call("eliminar_contrato", { id });
    toast("Contrato eliminado");
    await loadAll();
  }
  if (btn.dataset.action === "ver-actualizaciones") abrirActualizaciones(id);
  if (btn.dataset.action === "generar-doc") {
    contratoParaDocumento = id;
    switchView("documentos");
  }
});

async function abrirActualizaciones(contratoId, sugerido = null) {
  const c = byId(state.contratos, contratoId);
  const actualizaciones = await call("get_actualizaciones", { contratoId });
  const render = () => {
    const filas = actualizaciones
      .map((a) => `<tr><td>${fmtDate(a.fecha_vigencia)}</td><td class="num">${money(a.monto_nuevo)}</td><td>${esc(a.motivo)}</td><td class="actions"><button class="btn-link peligro" data-del-act="${a.id}">Eliminar</button></td></tr>`)
      .join("");
    modalBody.innerHTML = `
      <p class="hint">Alquiler inicial: <b>${money(c.monto_inicial)}</b> · Vigente hoy: <b>${money(c.monto_vigente)}</b> · Índice: <b>${esc(nombreIndice(c.tipo_actualizacion))}</b> cada ${c.frecuencia_actualizacion_meses} meses</p>
      <div class="table-wrap" style="margin-bottom:16px"><table class="data-table compact"><thead><tr><th>Rige desde</th><th class="num">Nuevo alquiler</th><th>Motivo</th><th></th></tr></thead>
      <tbody>${filas || vacio(4, "Sin aumentos cargados")}</tbody></table></div>
      <div class="form-section" style="margin-bottom:12px">Cargar aumento</div>
      <div class="form-grid cuatro">
        <div class="form-field"><label>Rige desde</label><input type="date" id="act-fecha" value="${esc(sugerido?.fecha ?? c.proxima_actualizacion ?? "")}" /></div>
        <div class="form-field"><label>Aumento (%)</label><input type="number" id="act-porcentaje" step="any" value="${sugerido ? sugerido.porcentaje.toFixed(2) : ""}" /></div>
        <div class="form-field doble"><label>Nuevo alquiler ($)</label><input type="number" id="act-monto" step="any" value="${sugerido ? sugerido.monto : ""}" /></div>
        <div class="form-field full"><label>Motivo</label><input type="text" id="act-motivo" value="${esc(sugerido?.motivo ?? "")}" /></div>
      </div>`;
    $("act-porcentaje").addEventListener("input", (e) => {
      const pct = Number(e.target.value);
      if (e.target.value !== "" && !Number.isNaN(pct)) $("act-monto").value = redondearMonto(c.monto_vigente * (1 + pct / 100));
    });
    $("act-monto").addEventListener("input", (e) => {
      const m = Number(e.target.value);
      if (m && c.monto_vigente) $("act-porcentaje").value = ((m / c.monto_vigente - 1) * 100).toFixed(2);
    });
    modalBody.querySelectorAll("[data-del-act]").forEach((b) =>
      b.addEventListener("click", async () => {
        if (!confirm("¿Eliminar este aumento?")) return;
        await call("eliminar_actualizacion", { id: Number(b.dataset.delAct) });
        const idx = actualizaciones.findIndex((a) => a.id === Number(b.dataset.delAct));
        if (idx >= 0) actualizaciones.splice(idx, 1);
        render();
        loadAll();
      })
    );
  };
  openModal({
    title: `Aumentos — ${etiquetaInmueble(c)}`,
    size: "wide",
    saveLabel: "Guardar aumento",
    onMount: render,
    onSave: async () => {
      const fecha_vigencia = $("act-fecha").value;
      const monto_nuevo = Number($("act-monto").value);
      const motivo = $("act-motivo").value || null;
      if (!fecha_vigencia || !monto_nuevo) throw new Error("Completá la fecha y el nuevo alquiler");
      await call("agregar_actualizacion", { actualizacion: { id: null, contrato_id: contratoId, fecha_vigencia, monto_nuevo, motivo } });
      toast("Aumento cargado");
      await loadAll();
      if (document.querySelector("#view-aumentos.active")) renderAumentos();
    },
  });
}

function redondearMonto(m) {
  const r = Number(cfg("aumento_redondeo")) || 1;
  return Math.round(m / r) * r;
}

// ---------- AUMENTOS (IPC / ICL / fijo) ----------

$("aum-recalcular").addEventListener("click", () => {
  state.ipc = null;
  renderAumentos(true);
});
$("aum-dias").addEventListener("change", () => renderAumentos());

async function cargarIpc() {
  if (state.ipc) return state.ipc;
  const r = await call("get_ipc");
  state.ipc = { ...r, serieCompleta: serieIpcCompleta(r.serie, r.manual) };
  return state.ipc;
}

const iclCache = new Map();

async function renderAumentos(forzar = false) {
  const hoy = hoyIso();
  const dias = Number($("aum-dias").value || 45);
  const lista = contratosActivos()
    .filter((c) => c.proxima_actualizacion && c.proxima_actualizacion <= c.fecha_fin && diasEntre(hoy, c.proxima_actualizacion) <= dias)
    .sort((a, b) => a.proxima_actualizacion.localeCompare(b.proxima_actualizacion));
  const tbody = $("tbl-aumentos");
  if (!lista.length) {
    tbody.innerHTML = vacio(7, `No hay aumentos en los próximos ${dias} días`);
    $("aum-info").textContent = "";
    state.aumentos = [];
    return;
  }
  tbody.innerHTML = vacio(7, "Calculando…");
  let ipc = null;
  if (lista.some((c) => c.tipo_actualizacion === "IPC")) {
    try {
      ipc = await cargarIpc();
    } catch (e) {
      console.error(e);
    }
  }
  const info = [];
  if (ipc) {
    const u = ipc.serieCompleta.ultimo;
    if (u) info.push(`IPC: último mes disponible <b>${periodoTitulo(u)}</b>${ipc.error ? " (sin conexión con el INDEC: se usan los meses cargados a mano)" : ""}. Si el INDEC ya publicó un mes y acá no aparece, cargalo en Configuración → Índice IPC.`);
    else info.push(`IPC: no se pudo conectar con el INDEC y no hay meses cargados a mano. Revisá la conexión a internet o cargá los meses en Configuración → Índice IPC.`);
  }
  if (lista.some((c) => c.tipo_actualizacion === "ICL")) info.push("ICL: se consulta al BCRA el valor del día del aumento (si es futuro, es una estimación con el último valor publicado).");
  $("aum-info").innerHTML = info.join("<br/>");

  const resultados = [];
  for (const c of lista) {
    const r = { c, estado: "manual", porcentaje: null, detalle: "", confirmado: false };
    try {
      if (c.tipo_actualizacion === "porcentaje_fijo") {
        r.porcentaje = c.porcentaje_actualizacion;
        r.detalle = `${numero(c.porcentaje_actualizacion)}% fijo pactado`;
        r.confirmado = true;
      } else if (c.tipo_actualizacion === "IPC" && ipc) {
        const x = calcularIpc(ipc.serieCompleta, c.proxima_actualizacion, c.frecuencia_actualizacion_meses);
        if (x) {
          r.porcentaje = x.porcentaje;
          r.detalle = `IPC ${periodoTitulo(x.desde)} a ${periodoTitulo(x.hasta)}: ${x.meses.map((m) => numero(m.variacion, 1) + "%").join(" + ")}`;
          r.confirmado = x.completo;
          if (!x.completo) r.detalle += ` <span class="pill pill-warning">falta publicar ${periodoTitulo(sumarMeses(c.proxima_actualizacion.slice(0, 7), -1))}</span>`;
        } else r.detalle = "Faltan datos del IPC para este período (ver Configuración → Índice IPC)";
      } else if (c.tipo_actualizacion === "ICL") {
        const clave = `${c.id}:${c.proxima_actualizacion}`;
        let x = !forzar && iclCache.get(clave);
        const real = c.proxima_actualizacion <= hoy;
        if (!x) {
          x = await invoke(real ? "confirmar_actualizacion_icl" : "estimar_actualizacion_icl", { contratoId: c.id });
          iclCache.set(clave, x);
        }
        r.porcentaje = x.porcentaje_variacion;
        r.detalle = `ICL ${fmtDate(x.fecha_referencia)} (${numero(x.valor_icl_referencia, 2)}) → ${fmtDate(x.fecha_consulta)} (${numero(x.valor_icl_consulta, 2)})`;
        r.confirmado = real;
        if (!real) r.detalle += ' <span class="pill pill-warning">estimado</span>';
      } else {
        r.detalle = "Se carga a mano";
      }
    } catch (e) {
      r.detalle = `<span class="pill pill-danger">No se pudo calcular</span> <small class="muted">${esc(typeof e === "string" ? e.slice(0, 120) : "")}</small>`;
    }
    if (r.porcentaje != null) r.monto = redondearMonto(c.monto_vigente * (1 + r.porcentaje / 100));
    resultados.push(r);
  }
  state.aumentos = resultados;
  tbody.innerHTML = resultados
    .map((r, i) => {
      const c = r.c;
      const dd = diasEntre(hoy, c.proxima_actualizacion);
      return `<tr>
        <td>${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">${esc(c.inquilino_nombre)}</span></td>
        <td>${esc(nombreIndice(c.tipo_actualizacion))}<span class="sub-line">cada ${c.frecuencia_actualizacion_meses} meses</span></td>
        <td>${fmtDate(c.proxima_actualizacion)}<span class="sub-line">${dd < 0 ? `<b style="color:var(--danger)">atrasado ${-dd} días</b>` : diasTexto(dd)}</span></td>
        <td class="num">${money(c.monto_vigente)}</td>
        <td style="max-width:340px;font-size:12.5px">${r.detalle}</td>
        <td class="num">${r.monto != null ? `<b>${money(r.monto)}</b><span class="sub-line">${r.porcentaje >= 0 ? "+" : ""}${numero(r.porcentaje)}%</span>` : "-"}</td>
        <td class="actions">
          ${r.monto != null ? `<button class="btn-primary btn-sm" data-aum-aplicar="${i}" ${r.confirmado ? "" : 'title="Todavía es un estimado"'}>Aplicar</button>` : ""}
          <button class="btn-link" data-aum-manual="${i}">${r.monto != null ? "Ajustar" : "Cargar"}</button>
        </td></tr>`;
    })
    .join("");
}

function motivoAumento(r) {
  const c = r.c;
  const pct = `${r.porcentaje >= 0 ? "+" : ""}${numero(r.porcentaje)}%`;
  if (c.tipo_actualizacion === "IPC") return `Actualización IPC (INDEC) ${pct} — ${r.detalle.replace(/<[^>]+>/g, "").split(":")[0].replace("IPC ", "")}`;
  if (c.tipo_actualizacion === "ICL") return `Actualización ICL (BCRA) ${pct}`;
  return `Actualización ${nombreIndice(c.tipo_actualizacion)} ${pct}`;
}

async function aplicarAumento(r, avisar = true) {
  await call("agregar_actualizacion", {
    actualizacion: { id: null, contrato_id: r.c.id, fecha_vigencia: r.c.proxima_actualizacion, monto_nuevo: r.monto, motivo: motivoAumento(r) },
  });
  if (avisar && confirm(`Aumento aplicado: ${money(r.monto)} desde el ${fmtDate(r.c.proxima_actualizacion)}.\n\n¿Avisarle ahora al inquilino por WhatsApp?`)) {
    const c = r.c;
    const datos = {
      ...datosBaseMensaje(), nombre: primerNombre(c.inquilino_nombre), inmueble: c.inmueble_direccion, fecha: fmtDate(c.proxima_actualizacion),
      indice: nombreIndice(c.tipo_actualizacion), porcentaje: `${r.porcentaje >= 0 ? "+" : ""}${numero(r.porcentaje)}%`, monto: money(r.monto),
    };
    await enviarWhatsapp({ telefono: c.inquilino_telefono, nombre: c.inquilino_nombre, contrato_id: c.id, tipo: "aumento", referencia: c.proxima_actualizacion, mensaje: completarPlantilla(cfg("plantilla_aumento"), datos) });
  }
}

$("tbl-aumentos").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.aumAplicar) {
    const r = state.aumentos[Number(b.dataset.aumAplicar)];
    if (!r.confirmado && !confirm("Este cálculo todavía es un ESTIMADO (falta publicar el índice del último mes). ¿Aplicarlo igual?")) return;
    await aplicarAumento(r);
    toast("Aumento aplicado");
    await loadAll();
    renderAumentos();
  }
  if (b.dataset.aumManual) {
    const r = state.aumentos[Number(b.dataset.aumManual)];
    abrirActualizaciones(r.c.id, r.monto != null ? { fecha: r.c.proxima_actualizacion, porcentaje: r.porcentaje, monto: r.monto, motivo: motivoAumento(r) } : null);
  }
});

$("aum-aplicar-todos").addEventListener("click", async () => {
  const listos = state.aumentos.filter((r) => r.confirmado && r.monto != null);
  if (!listos.length) return toast("No hay aumentos confirmados para aplicar", true);
  if (!confirm(`Se van a aplicar ${listos.length} aumento(s) confirmados:\n\n${listos.map((r) => `• ${etiquetaInmueble(r.c)}: ${money(r.c.monto_vigente)} → ${money(r.monto)}`).join("\n")}\n\n¿Continuar?`)) return;
  for (const r of listos) await aplicarAumento(r, false);
  toast(`${listos.length} aumento(s) aplicados. Avisá a los inquilinos desde «Avisos WhatsApp → Aumentos».`);
  await loadAll();
  renderAumentos();
});

// ---------- COBROS (pagos / recibos) ----------

/** Agrupa los pagos por recibo: un cobro de varios meses es un solo recibo con varias filas. */
function recibosAgrupados(pagos) {
  const grupos = new Map();
  for (const p of pagos) {
    const k = esCargaInicial(p) ? `id-${p.id}` : `${p.contrato_id}-${p.numero_recibo}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(p);
  }
  return [...grupos.values()].map((filas) => filas.sort((a, b) => a.periodo.localeCompare(b.periodo)));
}

function renderPagos() {
  const tbody = $("tbl-pagos");
  const sel = $("filtro-pagos-mes");
  const meses = [...new Set(state.pagos.map((p) => p.fecha_pago.slice(0, 7)))].sort().reverse();
  const elegido = sel.value || "";
  sel.innerHTML = `<option value="">Todos los meses</option>` + meses.map((m) => `<option value="${m}" ${m === elegido ? "selected" : ""}>Cobrados en ${periodoTitulo(m)}</option>`).join("");
  const liquidados = new Map(state.liquidaciones.map((l) => [l.pago_id, l.numero_comprobante]));
  const lista = recibosAgrupados(state.pagos.filter((p) => !elegido || p.fecha_pago.startsWith(elegido))).sort((a, b) => b[0].numero_recibo - a[0].numero_recibo);
  if (!lista.length) {
    tbody.innerHTML = vacio(8, "No hay cobros registrados");
    return;
  }
  tbody.innerHTML = lista
    .map((filas) => {
      const p = filas[0];
      const c = byId(state.contratos, p.contrato_id);
      const liqs = [...new Set(filas.map((f) => liquidados.get(f.id)).filter(Boolean))];
      const todasLiq = filas.every((f) => liquidados.has(f.id));
      const total = filas.reduce((a, f) => a + Number(f.monto_total || 0), 0);
      const maxAtraso = Math.max(...filas.map((f) => f.dias_mora || 0));
      const periodos = filas.length > 1 ? `${filas.map((f) => periodoTitulo(f.periodo)).join("<br/>")}<span class="sub-line">${filas.length} meses en un recibo</span>` : periodoTitulo(p.periodo);
      const liqHtml = todasLiq
        ? `<span class="pill pill-ok">N° ${liqs.join(", ")}</span>`
        : esCargaInicial(p)
          ? '<span class="pill pill-gris">Fuera de la app</span>'
          : liqs.length
            ? `<span class="pill pill-warning">Parcial (N° ${liqs.join(", ")})</span>`
            : '<span class="pill pill-warning">Pendiente</span>';
      return `<tr>
      <td><b>${esCargaInicial(p) ? "—" : p.numero_recibo}</b></td><td>${fmtDate(p.fecha_pago)}</td>
      <td>${c ? `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">${esc(c.inquilino_nombre)}</span>` : "(contrato eliminado)"}</td>
      <td>${periodos}</td><td>${esc(p.metodo_pago || "-")}</td>
      <td class="num"><b>${money(total)}</b>${maxAtraso > 0 ? `<span class="sub-line">${maxAtraso} días de atraso</span>` : ""}</td>
      <td>${liqHtml}</td>
      <td class="actions">${esCargaInicial(p) ? '<span class="sub-line">Carga inicial</span>' : `<button class="btn-link" data-recibo="${p.id}">Ver recibo</button>`}<button class="btn-link peligro" data-del-pago="${filas.map((f) => f.id).join(",")}">Anular</button></td></tr>`;
    })
    .join("");
  aplicarBusqueda("tbl-pagos");
}
$("filtro-pagos-mes").addEventListener("change", renderPagos);
$("btn-nuevo-pago").addEventListener("click", () => abrirCobro());
$("tbl-pagos").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b?.dataset.delPago) return;
  const ids = b.dataset.delPago.split(",").map(Number);
  const msg = ids.length > 1 ? `¿Anular (eliminar) este recibo con ${ids.length} meses? Se borran todos sus meses, también de la liquidación si ya estaban liquidados.` : "¿Anular (eliminar) este cobro? También se borra de la liquidación si ya estaba liquidado.";
  if (!confirm(msg)) return;
  for (const id of ids) await call("eliminar_pago", { id });
  toast(ids.length > 1 ? `Recibo anulado (${ids.length} meses)` : "Cobro anulado");
  await loadAll();
});

/** Campos extra según la forma de pago. */
const DETALLE_PAGO = {
  Efectivo: [],
  Transferencia: [
    ["banco", "Banco / billetera de origen", "text", "Ej: Banco Nación, Mercado Pago"],
    ["operacion", "N° de operación / comprobante", "text", ""],
  ],
  Cheque: [
    ["banco", "Banco del cheque", "text", "Ej: Banco de Córdoba"],
    ["numero", "N° de cheque", "text", ""],
    ["fecha", "Fecha de cobro", "date", ""],
  ],
  Otro: [["detalle", "Detalle", "text", "Ej: depósito, Mercado Pago, tarjeta"]],
};

/** Texto de la forma de pago que se guarda y sale impreso en el recibo. */
function textoFormaPago(metodo, d) {
  if (metodo === "Transferencia") return ["Transferencia", d.banco && `— ${d.banco}`, d.operacion && `· Op. N° ${d.operacion}`].filter(Boolean).join(" ");
  if (metodo === "Cheque") return ["Cheque", d.banco && `${d.banco}`, d.numero && `N° ${d.numero}`, d.fecha && `· cobro ${fmtDate(d.fecha)}`].filter(Boolean).join(" ");
  if (metodo === "Otro") return d.detalle || "Otro";
  return "Efectivo";
}

/** Abre el formulario de cobro. contratoId/periodo opcionales (desde el tablero).
 *  Se pueden marcar varios períodos: se registra una fila por mes, todas con el
 *  mismo número de recibo, y sale un solo recibo con el detalle de cada mes. */
async function abrirCobro(contratoId = null, periodo = null, extra = {}) {
  const activos = contratosActivos().sort((a, b) => (a.inmueble_codigo || 1e9) - (b.inmueble_codigo || 1e9));
  if (!activos.length) return toast("No hay contratos activos", true);
  const hoy = hoyIso();
  const opciones = activos.map((c) => `<option value="${c.id}">${esc(etiquetaInmueble(c))} — ${esc(c.inquilino_nombre)}</option>`).join("");
  const html = `
    <div class="cobro-layout" id="cb-layout">
      <div>
        <div class="form-grid">
          <div class="form-field full"><label>Contrato <span class="req">*</span></label>
            <input type="text" id="cb-buscar" placeholder="Buscar por dirección, código o inquilino…" style="margin-bottom:6px" />
            <select id="cb-contrato" size="1">${opciones}</select></div>
          <div class="form-field full"><label>Períodos que paga <small class="field-hint">— marcá uno o varios meses (atrasados o adelantados)</small></label>
            <div class="cb-meses" id="cb-meses"></div>
            <div class="cb-otro-mes"><span>Otro mes:</span><input type="month" id="cb-otro" /><button type="button" class="btn-secondary btn-sm" id="cb-otro-add">+ Agregar</button></div></div>
          <div class="form-field"><label>Fecha de pago</label><input type="date" id="cb-fecha" value="${hoy}" /></div>
          <div class="form-field full"><label>Forma de pago</label>
            <div class="pago-opciones" id="cb-metodo-opc">
              <button type="button" class="pago-op activo" data-metodo="Efectivo">💵 Efectivo</button>
              <button type="button" class="pago-op" data-metodo="Transferencia">🏦 Transferencia</button>
              <button type="button" class="pago-op" data-metodo="Cheque">🧾 Cheque</button>
              <button type="button" class="pago-op" data-metodo="Otro">··· Otro</button>
            </div>
            <div class="form-grid tres pago-detalle" id="cb-metodo-detalle"></div></div>
          <div class="form-section">Alquiler de cada mes</div>
          <div class="form-field full" id="cb-tabla-meses"></div>
          <div class="form-section">Otros conceptos (expensas, servicios, etc.)</div>
          <div class="form-field full" id="cb-conceptos-wrap"></div>
          <div class="form-field"><label>Bonificación / descuento ($)</label><input type="number" step="any" id="cb-bonif" value="0" /></div>
          <div class="form-field"><label>Recargo ($)</label><input type="number" step="any" id="cb-recargo" value="0" /></div>
          <div class="form-field"><label>Saldo a favor que se descuenta ($)</label><input type="number" step="any" id="cb-afavor" value="0" /></div>
          <div class="form-field full"><label>Observaciones (salen en el recibo)</label><input type="text" id="cb-notas" /></div>
        </div>
      </div>
      <div class="cobro-resumen" id="cb-resumen"></div>
    </div>`;
  let actualizaciones = [];
  let c = null;
  let elegidos = []; // períodos marcados, ordenados
  const valores = new Map(); // período -> { alq, int, mul }
  let autoConceptos = new Set(); // líneas generadas solas a partir de conceptos_fijos

  const montoPara = (venc) => {
    const vig = actualizaciones.filter((a) => a.fecha_vigencia <= venc).sort((a, b) => b.fecha_vigencia.localeCompare(a.fecha_vigencia))[0];
    return vig ? vig.monto_nuevo : c.monto_inicial;
  };
  const calcular = (per) => {
    const venc = vencimientoDe(per, c.dia_pago);
    const dias = Math.max(0, diasEntre(venc, $("cb-fecha").value || hoy));
    const alq = montoPara(venc);
    return { alq, int: Math.round(alq * (c.tasa_mora_diaria / 100) * dias * 100) / 100, mul: Math.round((c.multa_diaria || 0) * dias * 100) / 100 };
  };

  /** Meses para elegir: los impagos desde el inicio (o desde "liquidado hasta") hasta 3 meses adelante. */
  const mesesCandidatos = () => {
    const desdeLiq = c.liquidado_hasta ? sumarMeses(c.liquidado_hasta, 1) : null;
    let p = c.fecha_inicio.slice(0, 7);
    if (desdeLiq && desdeLiq > p) p = desdeLiq;
    const fin = c.fecha_fin.slice(0, 7);
    const tope = sumarMeses(hoy.slice(0, 7), 3);
    const lista = [];
    while (p <= fin && p <= tope) {
      if (!pagoDelPeriodo(c.id, p)) lista.push(p);
      p = sumarMeses(p, 1);
    }
    return [...new Set([...lista, ...elegidos])].sort();
  };

  const pintarMeses = () => {
    const hoyP = hoy.slice(0, 7);
    $("cb-meses").innerHTML =
      mesesCandidatos()
        .map((p) => {
          const pagado = pagoDelPeriodo(c.id, p);
          const tipo = pagado ? "pagado" : p < hoyP ? "atrasado" : p === hoyP ? "actual" : "adelanto";
          return `<label class="cb-mes cb-mes-${tipo} ${elegidos.includes(p) ? "marcado" : ""}"><input type="checkbox" data-mes="${p}" ${elegidos.includes(p) ? "checked" : ""} />${periodoTitulo(p)}<small>${pagado ? "ya cobrado" : tipo === "atrasado" ? "atrasado" : tipo === "actual" ? "este mes" : "adelanto"}</small></label>`;
        })
        .join("") || '<span class="sub-line">No hay meses pendientes: usá "Otro mes".</span>';
  };

  const pintarTablaMeses = () => {
    $("cb-tabla-meses").innerHTML = elegidos.length
      ? `<table class="cb-tabla"><thead><tr><th>Período</th><th>Vence</th><th>Atraso</th><th>Alquiler ($)</th><th>Intereses ($)</th><th>Multa ($)</th></tr></thead><tbody>${elegidos
          .map((p) => {
            const v = valores.get(p);
            const venc = vencimientoDe(p, c.dia_pago);
            const dias = Math.max(0, diasEntre(venc, $("cb-fecha").value || hoy));
            const mes = mesDeContrato(c.fecha_inicio, c.fecha_fin, p);
            return `<tr data-fila="${p}"><td><b>${periodoTitulo(p)}</b><br/><small class="field-hint">mes ${mes.mes}/${mes.total}</small></td><td>${fmtDate(venc)}</td><td>${dias > 0 ? `<span class="pill pill-warning">${dias} días</span>` : "—"}</td>
              <td><input type="number" step="any" data-v="alq" value="${v.alq}" /></td><td><input type="number" step="any" data-v="int" value="${Number(v.int).toFixed(2)}" /></td><td><input type="number" step="any" data-v="mul" value="${Number(v.mul).toFixed(2)}" /></td></tr>`;
          })
          .join("")}</tbody></table><small class="field-hint">Intereses: ${numero(c.tasa_mora_diaria)}% diario sobre el alquiler, contando desde el vencimiento de cada mes hasta la fecha de pago.</small>`
      : '<span class="sub-line">Marcá al menos un período arriba.</span>';
  };

  /** Regenera las líneas de conceptos fijos (una por mes) sin perder las que agregó a mano. */
  const pintarConceptos = () => {
    const fijos = c.conceptos_fijos || [];
    const manuales = $("cb-conceptos") ? leerLineas("cb-conceptos").filter((l) => !autoConceptos.has(l.concepto)) : [];
    const auto = elegidos.length > 1 ? elegidos.flatMap((p) => fijos.map((f) => ({ ...f, concepto: `${f.concepto} ${periodoTitulo(p)}` }))) : fijos.map((f) => ({ ...f }));
    autoConceptos = new Set(auto.map((l) => l.concepto));
    $("cb-conceptos-wrap").innerHTML = lineasHtml("cb-conceptos", [...auto, ...manuales]);
  };

  const cambiarMeses = (nuevos) => {
    elegidos = [...new Set(nuevos)].sort();
    for (const p of elegidos) if (!valores.has(p)) valores.set(p, calcular(p));
    pintarMeses();
    pintarTablaMeses();
    pintarConceptos();
    recalcular();
  };

  const leerValores = () => {
    document.querySelectorAll("#cb-tabla-meses tr[data-fila]").forEach((tr) => {
      const v = valores.get(tr.dataset.fila);
      tr.querySelectorAll("[data-v]").forEach((i) => (v[i.dataset.v] = Number(i.value || 0)));
    });
  };

  /** Arma las filas a registrar: una por período; cada concepto va al mes que nombra
   *  (o al primero), y bonificación/recargo/a favor/observaciones van en el primero. */
  const armarPagos = () => {
    leerValores();
    const conceptos = leerLineas("cb-conceptos");
    const porMes = new Map(elegidos.map((p) => [p, []]));
    for (const l of conceptos) {
      const p = elegidos.length > 1 ? elegidos.find((x) => l.concepto.endsWith(` ${periodoTitulo(x)}`)) : null;
      if (p) porMes.get(p).push({ ...l, concepto: l.concepto.slice(0, -(periodoTitulo(p).length + 1)) });
      else porMes.get(elegidos[0]).push(l);
    }
    return elegidos.map((p, i) => {
      const v = valores.get(p);
      return {
        contrato_id: c.id, periodo: p, fecha_pago: $("cb-fecha").value || hoy, metodo_pago: leerFormaPago(),
        notas: i === 0 ? $("cb-notas").value.trim() || null : null,
        monto_alquiler: v.alq, monto_mora: v.int, monto_multa: v.mul, conceptos: porMes.get(p),
        bonificacion: i === 0 ? Number($("cb-bonif").value || 0) : 0,
        recargo: i === 0 ? Number($("cb-recargo").value || 0) : 0,
        a_favor: i === 0 ? Number($("cb-afavor").value || 0) : 0,
        usuario: usuarioNombre(),
      };
    });
  };

  const recalcular = () => {
    if (!c) return;
    if (!elegidos.length) {
      $("cb-resumen").innerHTML = "<h3>Resumen del recibo</h3><p class=\"sub-line\">Marcá al menos un período.</p>";
      modalInfo.innerHTML = "";
      return;
    }
    const pagos = armarPagos();
    const r = pagoCombinado({ filas: pagos });
    const t = totalesRecibo(r);
    const ult = pagosDe(c.id).sort((a, b) => b.periodo.localeCompare(a.periodo))[0];
    const yaCobrados = elegidos.map((p) => [p, pagoDelPeriodo(c.id, p)]).filter(([, x]) => x);
    $("cb-resumen").innerHTML = `
      <h3>Resumen del recibo</h3>
      <div class="res-ctx">
        <b>${esc(c.inquilino_nombre)}</b>${c.inquilino_dni ? ` · DNI ${esc(c.inquilino_dni)}` : ""}<br/>
        ${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<br/>
        Propietario: ${esc(c.propietario_nombre)}<br/>
        Contrato N° ${esc(c.numero ?? c.id)} · ${elegidos.length > 1 ? `<b>${elegidos.length} meses</b>: ${esc(periodosDeRecibo({ filas: pagos }))}` : periodoTitulo(elegidos[0])}<br/>
        Último pago: ${ult ? `${periodoTitulo(ult.periodo)} (${esCargaInicial(ult) ? "sin recibo" : "recibo " + ult.numero_recibo})` : "ninguno"}
        ${yaCobrados.map(([p, x]) => `<br/><span class="pill pill-danger">${periodoTitulo(p)} ya se cobró (recibo ${x.numero_recibo})</span>`).join("")}
      </div>
      ${pagos.map((p) => `<div class="res-fila"><span>Alquiler ${periodoTitulo(p.periodo).toLowerCase()}</span><span>${money(p.monto_alquiler)}</span></div>`).join("")}
      ${t.interes ? `<div class="res-fila"><span>Intereses</span><span>${money(t.interes)}</span></div>` : ""}
      ${t.multa ? `<div class="res-fila"><span>Multa</span><span>${money(t.multa)}</span></div>` : ""}
      ${t.conceptos.map((x) => `<div class="res-fila"><span>${esc(x.concepto || "Concepto")}</span><span>${money(x.monto)}</span></div>`).join("")}
      ${t.bonificacion ? `<div class="res-fila"><span>Bonificación</span><span>- ${money(t.bonificacion)}</span></div>` : ""}
      ${t.recargo ? `<div class="res-fila"><span>Recargo</span><span>${money(t.recargo)}</span></div>` : ""}
      ${t.aFavor ? `<div class="res-fila"><span>A favor</span><span>- ${money(t.aFavor)}</span></div>` : ""}
      <div class="res-fila total"><span>Total</span><span>${money(t.total)}</span></div>
      <div class="res-letras">Son pesos ${montoEnLetras(t.total).toLowerCase()}</div>`;
    modalInfo.innerHTML = `Total a cobrar${elegidos.length > 1 ? ` (${elegidos.length} meses)` : ""}: <b class="total">${money(t.total)}</b>`;
  };

  const elegirContrato = async (id, per = null) => {
    c = byId(state.contratos, Number(id));
    $("cb-contrato").value = c.id;
    actualizaciones = await invoke("get_actualizaciones", { contratoId: c.id }).catch(() => []);
    valores.clear();
    elegidos = [];
    autoConceptos = new Set();
    $("cb-conceptos-wrap").innerHTML = "";
    const lista = (Array.isArray(per) ? per : [per]).filter(Boolean);
    cambiarMeses(lista.length ? lista : [periodoSugerido(c)]);
  };

  openModal({
    title: "Cobrar alquiler",
    size: "xl",
    html,
    saveLabel: "Registrar cobro y ver recibo",
    onMount: () => {
      $("cb-contrato").addEventListener("change", (e) => elegirContrato(e.target.value));
      $("cb-buscar").addEventListener("input", (e) => {
        const q = e.target.value.toLowerCase();
        const sel = $("cb-contrato");
        let primero = null;
        Array.from(sel.options).forEach((o) => {
          const ok = !q || o.textContent.toLowerCase().includes(q);
          o.hidden = !ok;
          if (ok && !primero) primero = o;
        });
        if (primero && sel.selectedOptions[0]?.hidden) elegirContrato(primero.value);
      });
      const pintarDetallePago = (metodo) => {
        $("cb-metodo-detalle").innerHTML = DETALLE_PAGO[metodo]
          .map(([k, label, tipo, ph]) => `<div class="form-field"><label>${label}</label><input type="${tipo}" data-pago="${k}" placeholder="${esc(ph)}" /></div>`)
          .join("");
      };
      $("cb-metodo-opc").addEventListener("click", (e) => {
        const b = e.target.closest("[data-metodo]");
        if (!b) return;
        document.querySelectorAll("#cb-metodo-opc .pago-op").forEach((x) => x.classList.toggle("activo", x === b));
        pintarDetallePago(b.dataset.metodo);
        $("cb-metodo-detalle").querySelector("input")?.focus();
      });
      pintarDetallePago("Efectivo");
      if (extra.fecha) $("cb-fecha").value = extra.fecha;
      if (extra.notas) $("cb-notas").value = extra.notas;
      if (extra.metodo) {
        const m = ["Efectivo", "Transferencia", "Cheque"].includes(extra.metodo) ? extra.metodo : "Otro";
        document.querySelector(`#cb-metodo-opc [data-metodo="${m}"]`)?.click();
        if (m === "Otro") setTimeout(() => { const i = document.querySelector('#cb-metodo-detalle [data-pago="detalle"]'); if (i) i.value = extra.metodo; }, 0);
      }
      $("cb-meses").addEventListener("change", (e) => {
        const p = e.target.dataset.mes;
        if (!p) return;
        leerValores();
        cambiarMeses(e.target.checked ? [...elegidos, p] : elegidos.filter((x) => x !== p));
      });
      $("cb-otro-add").addEventListener("click", () => {
        const p = $("cb-otro").value;
        if (!p) return toast("Elegí el mes", true);
        leerValores();
        cambiarMeses([...elegidos, p]);
        $("cb-otro").value = "";
      });
      $("cb-fecha").addEventListener("change", () => {
        for (const p of elegidos) valores.set(p, calcular(p));
        pintarTablaMeses();
        recalcular();
      });
      $("cb-layout").addEventListener("input", (e) => {
        if (["cb-fecha", "cb-buscar", "cb-otro"].includes(e.target.id) || e.target.dataset.mes) return;
        recalcular();
      });
      elegirContrato(contratoId || activos[0].id, periodo);
      setTimeout(() => $("cb-buscar").focus(), 50);
    },
    onSave: async () => {
      if (!c || !elegidos.length) throw new Error("Elegí el contrato y al menos un período");
      const yaCobrados = elegidos.map((p) => [p, pagoDelPeriodo(c.id, p)]).filter(([, x]) => x);
      if (yaCobrados.length && !confirm(`${yaCobrados.map(([p, x]) => `${periodoTitulo(p)} ya tiene el recibo N° ${x.numero_recibo}`).join("\n")}.\n¿Registrar otro cobro igual (ej. pago parcial o servicios)?`)) return false;
      const nuevos = armarPagos();
      const ids = await call("registrar_pagos", { nuevos });
      toast(nuevos.length > 1 ? `Cobro de ${nuevos.length} meses registrado` : "Cobro registrado");
      if (extra.onRegistrado) await extra.onRegistrado(ids[0]).catch((e) => console.error(e));
      await loadAll();
      setTimeout(() => verRecibo(ids[0]), 0);
    },
  });
}

function leerFormaPago() {
  const metodo = document.querySelector("#cb-metodo-opc .pago-op.activo")?.dataset.metodo || "Efectivo";
  const d = {};
  document.querySelectorAll("#cb-metodo-detalle [data-pago]").forEach((i) => (d[i.dataset.pago] = i.value.trim()));
  return textoFormaPago(metodo, d);
}

async function verRecibo(pagoId) {
  const r = await call("get_recibo", { pagoId });
  const conf = configCompleta();
  const htmlDoc = htmlRecibo(r, conf);
  const inqR = r.contratos?.inquilinos || {};
  const nombreRecibo = `Recibo_N${String(r.numero_recibo).padStart(6, "0")}_${(inqR.nombre || "").split(" ").slice(0, 2).join("_")}`;
  const subRecibo = `Recibos/${String(r.fecha_pago || hoyIso()).slice(0, 7)}`;
  openPrint(htmlDoc, {
    titulo: `Recibo N° ${r.numero_recibo}`,
    apaisado: true,
    pdf: { nombre: nombreRecibo, subcarpeta: subRecibo },
    whatsapp: async () => {
      const inq = r.contratos?.inquilinos || {};
      const inm = r.contratos?.inmuebles || {};
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(inq.nombre), monto: money(totalesRecibo(pagoCombinado(r)).total), periodo: periodosDeRecibo(r).toLowerCase(), inmueble: inm.direccion, recibo: r.numero_recibo };
      await enviarWhatsappConPdf({
        htmlDoc, apaisado: true, nombrePdf: nombreRecibo, subcarpeta: subRecibo,
        telefono: inq.telefono, nombre: inq.nombre, contrato_id: r.contrato_id,
        tipo: "recibo", referencia: String(r.numero_recibo),
        mensaje: completarPlantilla(cfg("plantilla_recibo"), datos),
      });
    },
  });
}

// ---------- LIQUIDACIONES ----------

function pagosSinLiquidar() {
  const liquidados = new Set(state.liquidaciones.map((l) => l.pago_id));
  return state.pagos.filter((p) => !liquidados.has(p.id) && !esCargaInicial(p));
}

function propietarioDePago(p) {
  const c = byId(state.contratos, p.contrato_id);
  return c ? c.propietario_id : null;
}

function gruposLiquidacion() {
  const grupos = new Map();
  for (const l of state.liquidaciones) {
    if (!grupos.has(l.numero_comprobante)) grupos.set(l.numero_comprobante, []);
    grupos.get(l.numero_comprobante).push(l);
  }
  return [...grupos.entries()].map(([numero, filas]) => {
    const pago = byId(state.pagos, filas[0].pago_id);
    const c = pago ? byId(state.contratos, pago.contrato_id) : null;
    return {
      numero, filas, fecha: filas[0].fecha, propietario_id: c?.propietario_id, propietario: c?.propietario_nombre || "-",
      cobrado: filas.reduce((a, f) => a + Number(f.monto_cobrado ?? f.monto_alquiler), 0),
      comision: filas.reduce((a, f) => a + f.monto_comision, 0),
      neto: filas.reduce((a, f) => a + f.monto_neto, 0),
    };
  });
}

function renderLiquidaciones() {
  // pendientes por propietario
  const pend = new Map();
  for (const p of pagosSinLiquidar()) {
    const pid = propietarioDePago(p);
    if (pid == null) continue;
    const x = pend.get(pid) || { n: 0, total: 0 };
    x.n++;
    x.total += p.monto_alquiler + p.monto_mora + (p.monto_multa || 0);
    pend.set(pid, x);
  }
  $("liq-pendientes").innerHTML = `<div class="panel-header"><h2>Pendientes de liquidar</h2><span class="panel-sub">alquileres cobrados que todavía no se rindieron al propietario</span></div>
    <div class="pend-lista">${
      pend.size
        ? [...pend.entries()]
            .map(([pid, x]) => {
              const p = byId(state.propietarios, pid);
              return `<div class="pend-item"><div><b>${esc(p?.nombre || "-")}</b><small class="muted">${x.n} recibo${x.n > 1 ? "s" : ""} · ${money(x.total)}</small></div><button class="btn-gold btn-sm" data-liquidar="${pid}">Liquidar</button></div>`;
            })
            .join("")
        : '<span class="muted">No hay cobros pendientes de liquidar 👌</span>'
    }</div>`;

  const tbody = $("tbl-liquidaciones");
  const grupos = gruposLiquidacion().sort((a, b) => b.numero - a.numero);
  tbody.innerHTML = grupos.length
    ? grupos
        .map(
          (g) => `<tr><td><b>${g.numero}</b></td><td>${fmtDate(g.fecha)}</td><td>${esc(g.propietario)}</td><td>${g.filas.length}</td>
          <td class="num">${money(g.cobrado)}</td><td class="num">${money(g.comision)}</td><td class="num"><b>${money(g.neto)}</b></td>
          <td class="actions"><button class="btn-link" data-ver-liq="${g.numero}">Ver</button><button class="btn-link peligro" data-del-liq="${g.numero}">Eliminar</button></td></tr>`
        )
        .join("")
    : vacio(8, "Todavía no hay liquidaciones");
  aplicarBusqueda("tbl-liquidaciones");
}

$("btn-nueva-liquidacion").addEventListener("click", () => abrirLiquidacion());
$("liq-pendientes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-liquidar]");
  if (b) abrirLiquidacion(Number(b.dataset.liquidar));
});
$("tbl-liquidaciones").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.verLiq) verLiquidacion(Number(b.dataset.verLiq));
  if (b.dataset.delLiq && confirm("¿Eliminar esta liquidación? Los recibos vuelven a quedar pendientes de liquidar.")) {
    await call("eliminar_liquidacion", { numero: Number(b.dataset.delLiq) });
    toast("Liquidación eliminada");
    await loadAll();
  }
});

const TIPOS_GASTO = [
  { value: "descuento", label: "Descontar" },
  { value: "suma", label: "Sumar" },
];

function abrirLiquidacion(propietarioId = null) {
  const pend = pagosSinLiquidar();
  const props = [...new Set(pend.map(propietarioDePago).filter((x) => x != null))].map((id) => byId(state.propietarios, id)).filter(Boolean);
  if (!props.length) return toast("No hay cobros pendientes de liquidar", true);
  const pid = propietarioId || props[0].id;
  const html = `
    <div class="cobro-layout" id="lq-layout">
      <div>
        <div class="form-grid">
          <div class="form-field full"><label>Propietario</label><select id="lq-prop">${props.map((p) => `<option value="${p.id}" ${p.id === pid ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></div>
          <div class="form-field full"><label>Recibos a liquidar</label><div id="lq-recibos"></div></div>
          <div class="form-field"><label>Honorarios (%)</label><input type="number" step="any" id="lq-comision" placeholder="El de cada contrato" /><small class="field-hint">Vacío = el % pactado en cada contrato</small></div>
          <div class="form-field form-check"><input type="checkbox" id="lq-intereses" checked /><label for="lq-intereses">Rendir intereses y multas al propietario</label></div>
          <div class="form-section">Gastos o importes a descontar / sumar</div>
          <div class="form-field full">${lineasHtml("lq-items", [], TIPOS_GASTO).replace("+ Agregar concepto", "+ Agregar gasto o importe")}</div>
          <div class="form-field"><label>Fecha</label><input type="date" id="lq-fecha" value="${hoyIso()}" /></div>
          <div class="form-field full"><label>Observaciones</label><input type="text" id="lq-notas" /></div>
        </div>
      </div>
      <div class="cobro-resumen" id="lq-resumen"></div>
    </div>`;

  const leerItems = () =>
    leerLineas("lq-items").map((l) => ({ concepto: l.concepto, monto: l.tipo === "descuento" ? -Math.abs(l.monto) : Math.abs(l.monto) }));

  const pintarRecibos = () => {
    const prop = Number($("lq-prop").value);
    const lista = pend.filter((p) => propietarioDePago(p) === prop).sort((a, b) => a.periodo.localeCompare(b.periodo));
    $("lq-recibos").innerHTML = `<table class="mini-tabla"><thead><tr><th></th><th>Recibo</th><th>Propiedad</th><th>Período</th><th class="num">Alquiler</th><th class="num">Int./multa</th></tr></thead><tbody>${lista
      .map((p) => {
        const c = byId(state.contratos, p.contrato_id);
        return `<tr><td><input type="checkbox" class="lq-pago" value="${p.id}" checked /></td><td>${p.numero_recibo}</td><td>${codHtml(c?.inmueble_codigo)}${esc(c?.inmueble_direccion || "")}</td><td>${periodoTitulo(p.periodo)}</td><td class="num">${money(p.monto_alquiler)}</td><td class="num">${money(p.monto_mora + (p.monto_multa || 0))}</td></tr>`;
      })
      .join("")}</tbody></table>`;
    resumen();
  };

  const resumen = () => {
    const ids = Array.from(document.querySelectorAll(".lq-pago:checked")).map((i) => Number(i.value));
    const pctManual = $("lq-comision").value;
    const incl = $("lq-intereses").checked;
    let cobrado = 0;
    let comision = 0;
    for (const id of ids) {
      const p = byId(state.pagos, id);
      const c = byId(state.contratos, p.contrato_id);
      const pct = pctManual !== "" ? Number(pctManual) : c?.comision_porcentaje || 0;
      cobrado += p.monto_alquiler + (incl ? p.monto_mora + (p.monto_multa || 0) : 0);
      comision += Math.round(p.monto_alquiler * pct) / 100;
    }
    const items = leerItems();
    const totItems = items.reduce((a, i) => a + i.monto, 0);
    const neto = cobrado - comision + totItems;
    $("lq-resumen").innerHTML = `<h3>Resumen</h3>
      <div class="res-fila"><span>${ids.length} recibo(s) cobrados</span><span>${money(cobrado)}</span></div>
      <div class="res-fila"><span>Honorarios de administración</span><span>- ${money(comision)}</span></div>
      ${items.map((i) => `<div class="res-fila"><span>${esc(i.concepto || "Gasto")}</span><span>${i.monto < 0 ? "- " : ""}${money(Math.abs(i.monto))}</span></div>`).join("")}
      <div class="res-fila total"><span>Neto al propietario</span><span>${money(neto)}</span></div>
      <div class="res-letras">Son pesos ${montoEnLetras(neto).toLowerCase()}</div>`;
    modalInfo.innerHTML = `Neto a liquidar: <b class="total">${money(neto)}</b>`;
  };

  openModal({
    title: "Nueva liquidación al propietario",
    size: "xl",
    html,
    saveLabel: "Generar liquidación",
    onMount: () => {
      $("lq-prop").addEventListener("change", pintarRecibos);
      $("lq-layout").addEventListener("input", resumen);
      $("lq-layout").addEventListener("change", resumen);
      pintarRecibos();
    },
    onSave: async () => {
      const ids = Array.from(document.querySelectorAll(".lq-pago:checked")).map((i) => Number(i.value));
      if (!ids.length) throw new Error("Elegí al menos un recibo");
      const pct = $("lq-comision").value;
      const numeroLiq = await call("generar_liquidacion", {
        pagoIds: ids,
        comisionPorcentaje: pct === "" ? null : Number(pct),
        fecha: $("lq-fecha").value || hoyIso(),
        notas: $("lq-notas").value.trim() || null,
        items: leerItems(),
        incluirIntereses: $("lq-intereses").checked,
        usuario: usuarioNombre(),
      });
      toast("Liquidación generada");
      await loadAll();
      setTimeout(() => verLiquidacion(numeroLiq), 0);
    },
  });
}

async function verLiquidacion(numeroLiq) {
  const filas = await call("get_comprobante", { numero: numeroLiq });
  const prop = filas[0].pagos?.contratos?.inmuebles?.propietarios || {};
  const htmlDoc = htmlLiquidacion(filas, configCompleta());
  const nombreArchivo = `Liquidacion_N${String(numeroLiq).padStart(6, "0")}_${(prop.nombre || "").split(" ").slice(0, 2).join("_")}`;
  const subLiq = `Liquidaciones/${String(filas[0].fecha || hoyIso()).slice(0, 7)}`;
  openPrint(htmlDoc, {
    titulo: `Liquidación N° ${numeroLiq}`,
    pdf: { nombre: nombreArchivo, subcarpeta: subLiq },
    whatsapp: async () => {
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(prop.nombre), numero: numeroLiq, monto: money(totalesLiquidacion(filas).neto) };
      await enviarWhatsappConPdf({
        htmlDoc, apaisado: false, nombrePdf: nombreArchivo, subcarpeta: subLiq,
        telefono: prop.telefono, nombre: prop.nombre,
        tipo: "liquidacion", referencia: String(numeroLiq),
        mensaje: completarPlantilla(cfg("plantilla_liquidacion"), datos),
      });
    },
  });
}

// ---------- CONTRATOS DESDE MODELO ----------

let contratoParaDocumento = null;

async function cargarModelos() {
  let modelos = await call("get_modelos");
  if (!modelos.length) {
    // Primera vez: se cargan los modelos base para tener de dónde partir.
    for (const m of MODELOS_BASE) await call("guardar_modelo", { modelo: m });
    modelos = await call("get_modelos");
  }
  // Modelos de Carranza (v0.18.3): quedan como únicos de vivienda y comercial.
  if (cfg("modelos_carranza_v2") !== "1") {
    for (const viejo of ["Contrato de locación de vivienda", "Contrato de locación comercial"]) {
      for (const m of modelos.filter((x) => x.nombre === viejo)) await call("eliminar_modelo", { id: m.id });
    }
    for (const nuevo of [MODELO_VIVIENDA_CARRANZA, MODELO_COMERCIAL_CARRANZA]) {
      if (!modelos.some((m) => m.nombre === nuevo.nombre)) await call("guardar_modelo", { modelo: nuevo });
    }
    modelos = await call("get_modelos");
    await invoke("guardar_configuracion", { valores: { modelos_carranza_v2: "1", modelo_vivienda_carranza: "1" } }).catch(() => {});
    state.config.modelos_carranza_v2 = "1";
  }
  // v0.18.4: si se borraron los modelos de Carranza, se vuelven a cargar una vez.
  if (cfg("modelos_carranza_v3") !== "1") {
    for (const nuevo of [MODELO_VIVIENDA_CARRANZA, MODELO_COMERCIAL_CARRANZA]) {
      if (!modelos.some((m) => m.nombre === nuevo.nombre)) await call("guardar_modelo", { modelo: nuevo });
    }
    modelos = await call("get_modelos");
    await invoke("guardar_configuracion", { valores: { modelos_carranza_v3: "1" } }).catch(() => {});
    state.config.modelos_carranza_v3 = "1";
  }
  state.modelos = modelos;
  return modelos;
}

async function renderDocumentos() {
  const [modelos, documentos] = await Promise.all([cargarModelos(), call("get_documentos")]);
  state.documentos = documentos;
  const contratos = [...state.contratos].sort((a, b) => (a.estado === "activo" ? 0 : 1) - (b.estado === "activo" ? 0 : 1) || (b.numero || 0) - (a.numero || 0));
  const selC = $("gen-contrato");
  const previo = contratoParaDocumento ?? Number(selC.value || 0);
  selC.innerHTML = contratos.length
    ? contratos.map((c) => `<option value="${c.id}" ${c.id === previo ? "selected" : ""}>N° ${esc(c.numero ?? c.id)} · ${esc(etiquetaInmueble(c))} — ${esc(c.inquilino_nombre)}${c.estado !== "activo" ? ` (${esc(c.estado)})` : ""}</option>`).join("")
    : `<option value="">Primero cargá un contrato</option>`;
  contratoParaDocumento = null;
  const selM = $("gen-modelo");
  const previoM = Number(selM.value || 0);
  selM.innerHTML = modelos.map((m) => `<option value="${m.id}" ${m.id === previoM ? "selected" : ""}>${esc(m.nombre)}</option>`).join("");

  $("tbl-modelos").innerHTML = modelos
    .map(
      (m) => `<tr><td><b>${esc(m.nombre)}</b><span class="sub-line">${esc(m.tipo || "")}${m.actualizado ? ` · editado ${fmtDate(m.actualizado)}` : ""}</span></td>
      <td class="actions"><button class="btn-link" data-modelo-editar="${m.id}">Editar</button><button class="btn-link" data-modelo-duplicar="${m.id}">Duplicar</button><button class="btn-link peligro" data-modelo-borrar="${m.id}">Eliminar</button></td></tr>`
    )
    .join("") || vacio(2, "Sin modelos");
  $("tbl-documentos").innerHTML = documentos.length
    ? documentos
        .map((d) => {
          const c = byId(state.contratos, d.contrato_id);
          return `<tr><td><b>${esc(d.titulo)}</b><span class="sub-line">${fmtDate(d.fecha)}${c ? ` · ${esc(etiquetaInmueble(c))}` : ""}${d.usuario ? ` · ${esc(d.usuario)}` : ""}</span></td>
          <td class="actions"><button class="btn-link" data-doc-abrir="${d.id}">Abrir</button><button class="btn-link peligro" data-doc-borrar="${d.id}">Eliminar</button></td></tr>`;
        })
        .join("")
    : vacio(2, "Todavía no generaste documentos");
}

$("gen-generar").addEventListener("click", () => {
  const cId = Number($("gen-contrato").value);
  const mId = Number($("gen-modelo").value);
  if (!cId) return toast("Primero cargá un contrato en la sección Contratos", true);
  const modelo = state.modelos.find((m) => m.id === mId);
  if (!modelo) return toast("Elegí un modelo", true);
  generarDocumento(cId, modelo);
});

$("btn-nuevo-modelo").addEventListener("click", () => editarModelo(null));
$("btn-restaurar-modelos").addEventListener("click", async () => {
  const actuales = await call("get_modelos");
  const faltan = MODELOS_BASE.filter((m) => !actuales.some((x) => x.nombre === m.nombre));
  if (!faltan.length) return toast("Están todos los modelos");
  for (const m of faltan) await call("guardar_modelo", { modelo: m });
  toast(`Modelos restaurados: ${faltan.map((m) => m.nombre).join(", ")}`);
  renderDocumentos();
});

document.getElementById("view-documentos").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.modeloEditar) editarModelo(state.modelos.find((m) => m.id === Number(b.dataset.modeloEditar)));
  if (b.dataset.modeloDuplicar) {
    const m = state.modelos.find((x) => x.id === Number(b.dataset.modeloDuplicar));
    await call("guardar_modelo", { modelo: { nombre: `${m.nombre} (copia)`, tipo: m.tipo, contenido: m.contenido } });
    toast("Modelo duplicado");
    renderDocumentos();
  }
  if (b.dataset.modeloBorrar && confirm("¿Eliminar este modelo? Los documentos ya generados no se borran.")) {
    await call("eliminar_modelo", { id: Number(b.dataset.modeloBorrar) });
    renderDocumentos();
  }
  if (b.dataset.docAbrir) {
    const d = await call("get_documento", { id: Number(b.dataset.docAbrir) });
    abrirEditorDocumento({ titulo: d.titulo, html: d.contenido, faltan: [], docId: d.id, contratoId: d.contrato_id, modeloId: d.modelo_id });
  }
  if (b.dataset.docBorrar && confirm("¿Eliminar este documento generado?")) {
    await call("eliminar_documento", { id: Number(b.dataset.docBorrar) });
    renderDocumentos();
  }
});

/** Barra de formato + panel de datos, compartida por el editor de modelos y de documentos. */
function barraEditor(conVariables) {
  return `<div class="editor-barra">
    <button type="button" data-cmd="bold"><b>N</b></button><button type="button" data-cmd="italic"><i>C</i></button><button type="button" data-cmd="underline"><u>S</u></button>
    <button type="button" data-cmd="formatBlock" data-val="H1">Título</button><button type="button" data-cmd="formatBlock" data-val="P">Párrafo</button>
    <button type="button" data-cmd="justifyLeft">⟸ Izq.</button><button type="button" data-cmd="justifyCenter">≡ Centro</button><button type="button" data-cmd="justifyFull">☰ Justif.</button>
    <button type="button" data-cmd="undo">↶ Deshacer</button><button type="button" data-cmd="redo">↷ Rehacer</button>
    ${conVariables ? '<button type="button" id="btn-variables" style="margin-left:auto;background:var(--gold-light);border-color:var(--gold)">＋ Insertar dato</button>' : ""}
  </div>`;
}

function activarBarra(hojaId) {
  modalBody.querySelectorAll(".editor-barra [data-cmd]").forEach((b) =>
    b.addEventListener("mousedown", (e) => {
      e.preventDefault();
      $(hojaId).focus();
      document.execCommand(b.dataset.cmd, false, b.dataset.val || null);
    })
  );
}

function editarModelo(modelo) {
  const html = `
    <div class="form-grid" style="margin-bottom:12px">
      <div class="form-field"><label>Nombre del modelo</label><input type="text" id="mod-nombre" value="${esc(modelo?.nombre || "")}" placeholder="Ej: Contrato vivienda 36 meses" /></div>
      <div class="form-field"><label>Tipo</label><input type="text" id="mod-tipo" value="${esc(modelo?.tipo || "")}" placeholder="Vivienda, Comercial, Garantía, Acta…" /></div>
    </div>
    <p class="hint">Escribí o pegá el texto de tu modelo (podés copiarlo desde Word). Donde va un dato, poné el cursor y tocá <b>＋ Insertar dato</b>: queda un marcador como <code>{{inquilino.nombre}}</code> que se reemplaza solo al generar.</p>
    <div class="variables-panel hidden" id="variables-panel">${VARIABLES_MODELO.map(
      ([grupo, vars]) => `<div class="vgrupo"><b>${esc(grupo)}</b>${vars.map(([k, label]) => `<button type="button" class="chip" data-var="${k}" title="{{${k}}}">${esc(label)}</button>`).join("")}</div>`
    ).join("")}</div>
    ${barraEditor(true)}
    <div class="editor-hoja"><div class="hoja" id="mod-hoja" contenteditable="true">${modelo?.contenido || "<p>Escribí acá el texto del modelo…</p>"}</div></div>`;
  let rango = null;
  openModal({
    title: modelo ? `Editar modelo — ${modelo.nombre}` : "Nuevo modelo",
    size: "xl",
    html,
    saveLabel: "Guardar modelo",
    onMount: () => {
      activarBarra("mod-hoja");
      const hoja = $("mod-hoja");
      const guardarRango = () => {
        const sel = window.getSelection();
        if (sel.rangeCount && hoja.contains(sel.anchorNode)) rango = sel.getRangeAt(0).cloneRange();
      };
      hoja.addEventListener("keyup", guardarRango);
      hoja.addEventListener("mouseup", guardarRango);
      $("btn-variables").addEventListener("mousedown", (e) => {
        e.preventDefault();
        guardarRango();
        $("variables-panel").classList.toggle("hidden");
      });
      $("variables-panel").addEventListener("mousedown", (e) => {
        const chip = e.target.closest("[data-var]");
        if (!chip) return;
        e.preventDefault();
        hoja.focus();
        const sel = window.getSelection();
        if (rango) {
          sel.removeAllRanges();
          sel.addRange(rango);
        }
        document.execCommand("insertText", false, `{{${chip.dataset.var}}}`);
        guardarRango();
      });
    },
    onSave: async () => {
      const nombre = $("mod-nombre").value.trim();
      if (!nombre) throw new Error("Poné un nombre al modelo");
      await call("guardar_modelo", { modelo: { id: modelo?.id ?? null, nombre, tipo: $("mod-tipo").value.trim() || null, contenido: $("mod-hoja").innerHTML } });
      toast("Modelo guardado");
      renderDocumentos();
    },
  });
}

function datosParaDocumento(contratoId) {
  const c = byId(state.contratos, contratoId);
  return {
    contrato: c,
    propietario: byId(state.propietarios, c.propietario_id),
    inquilino: byId(state.inquilinos, c.inquilino_id),
    garantes: (c.garante_ids || []).map((id) => byId(state.garantes, id)).filter(Boolean),
    inmueble: byId(state.inmuebles, c.inmueble_id) || {},
    cfg: configCompleta(),
  };
}

function generarDocumento(contratoId, modelo) {
  const datos = datosParaDocumento(contratoId);
  const { html, faltan } = completarModelo(modelo.contenido, valoresContrato(datos));
  const c = datos.contrato;
  const titulo = `${modelo.nombre} — N° ${c.numero ?? c.id} — ${c.inquilino_nombre}`;
  abrirEditorDocumento({ titulo, html, faltan, contratoId, modeloId: modelo.id });
}

const NOMBRES_FALTAN = Object.fromEntries(VARIABLES_MODELO.flatMap(([g, vs]) => vs.map(([k, l]) => [k, `${g.split(" (")[0]}: ${l}`])));

function abrirEditorDocumento({ titulo, html, faltan, docId = null, contratoId, modeloId }) {
  let id = docId;
  const guardar = async () => {
    const contenido = $("doc-hoja").innerHTML;
    id = await call("guardar_documento", {
      documento: { id, contrato_id: contratoId ?? null, modelo_id: modeloId ?? null, titulo: $("doc-titulo").value.trim() || titulo, contenido, fecha: hoyIso(), usuario: usuarioNombre() },
    });
    return contenido;
  };
  const aviso = faltan.length
    ? `<div class="faltan-aviso">⚠ Faltan ${faltan.length} dato${faltan.length > 1 ? "s" : ""} (marcados en amarillo en el texto): ${faltan.map((f) => esc(NOMBRES_FALTAN[f] || f)).join(", ")}.
       Podés escribirlos acá mismo, o cargarlos en la ficha correspondiente y volver a generar.</div>`
    : "";
  openModal({
    title: "Documento generado",
    size: "xl",
    html: `<div class="form-field" style="margin-bottom:10px"><label>Nombre del documento</label><input type="text" id="doc-titulo" value="${esc(titulo)}" /></div>
      ${aviso}${barraEditor(false)}
      <div class="editor-hoja"><div class="hoja" id="doc-hoja" contenteditable="true">${html}</div></div>`,
    saveLabel: "Guardar",
    onMount: () => {
      activarBarra("doc-hoja");
      modalInfo.innerHTML = `<button type="button" class="btn-secondary btn-sm" id="doc-pdf">🖨 Imprimir / PDF</button> <button type="button" class="btn-secondary btn-sm" id="doc-word">📄 Abrir en Word</button>`;
      $("doc-pdf").addEventListener("click", async () => {
        const contenido = await guardar();
        openPrint(`<div class="doc-contrato">${contenido}</div>`, { titulo: $("doc-titulo").value });
      });
      $("doc-word").addEventListener("click", async () => {
        const contenido = await guardar();
        try {
          const ruta = await invoke("abrir_en_word", { nombre: $("doc-titulo").value, html: htmlParaWord($("doc-titulo").value, contenido) });
          toast(`Guardado en ${ruta}`);
        } catch (e) {
          toast(typeof e === "string" ? e : "No se pudo abrir en Word", true);
        }
      });
    },
    onSave: async () => {
      await guardar();
      toast("Documento guardado");
      if (document.querySelector("#view-documentos.active")) renderDocumentos();
    },
  });
}

// ---------- CONFIGURACIÓN ----------

let cfgTab = "inmobiliaria";
const cfgBorrador = {};

function abrirTabConfig(tab) {
  cfgTab = tab;
  renderConfig();
}

$("cfg-tabs").addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab]");
  if (!t) return;
  guardarBorradorConfig();
  cfgTab = t.dataset.tab;
  renderConfig();
});

function campoCfg(k, label, { type = "text", hint = "", full = false, placeholder = "" } = {}) {
  const v = cfgBorrador[k] ?? cfg(k);
  const ctrl = type === "textarea" ? `<textarea data-cfg="${k}" placeholder="${esc(placeholder)}">${esc(v)}</textarea>` : `<input type="${type}" data-cfg="${k}" value="${esc(v)}" placeholder="${esc(placeholder)}" />`;
  return `<div class="form-field ${full ? "full" : ""}"><label>${label}</label>${ctrl}${hint ? `<small class="field-hint">${hint}</small>` : ""}</div>`;
}

function guardarBorradorConfig() {
  document.querySelectorAll("#cfg-body [data-cfg]").forEach((el) => (cfgBorrador[el.dataset.cfg] = el.value));
}

const VARIABLES = {
  plantilla_recordatorio: ["nombre", "inmueble", "periodo", "vencimiento", "monto", "datos_pago", "inmobiliaria"],
  plantilla_deuda: ["nombre", "inmueble", "periodos", "monto", "inmobiliaria"],
  plantilla_aumento: ["nombre", "inmueble", "fecha", "indice", "porcentaje", "monto", "inmobiliaria"],
  plantilla_vencimiento: ["nombre", "inmueble", "fecha", "inmobiliaria"],
  plantilla_recibo: ["nombre", "monto", "periodo", "inmueble", "recibo", "inmobiliaria"],
  plantilla_liquidacion: ["nombre", "numero", "monto", "inmobiliaria"],
  plantilla_cumple: ["nombre", "inmobiliaria"],
  plantilla_servicio: ["nombre", "inmueble", "servicio", "periodos", "vencimiento", "monto", "inmobiliaria"],
  plantilla_portal: ["nombre", "link", "inmobiliaria"],
  plantilla_portal_propietario: ["nombre", "link", "inmobiliaria"],
  plantilla_honorarios: ["nombre", "recibo", "concepto", "monto", "inmobiliaria"],
  plantilla_honorarios_cuota: ["nombre", "cuota", "concepto", "vencimiento", "monto", "datos_pago", "inmobiliaria"],
};

async function renderConfig() {
  document.querySelectorAll("#cfg-tabs .tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === cfgTab));
  const body = $("cfg-body");
  $("cfg-guardar").classList.toggle("hidden", cfgTab === "ipc" || cfgTab === "respaldo");
  if (cfgTab === "respaldo") return renderRespaldo(body);
  if (cfgTab === "inmobiliaria") {
    const logo = cfgBorrador.recibo_logo ?? cfg("recibo_logo");
    body.innerHTML = `<div class="cfg-grid">
      <div class="panel"><h3>Datos de la inmobiliaria</h3><div class="form-grid">
        ${campoCfg("inmobiliaria_nombre", "Nombre", { full: true })}
        ${campoCfg("inmobiliaria_matricula", "Matrícula")}
        ${campoCfg("inmobiliaria_cuit", "CUIT")}
        <div class="form-field"><label>Números de servicios en el recibo</label><select data-cfg="recibo_servicios">
          <option value="1" ${(cfgBorrador.recibo_servicios ?? cfg("recibo_servicios")) !== "0" ? "selected" : ""}>Mostrar (luz, gas y agua)</option>
          <option value="0" ${(cfgBorrador.recibo_servicios ?? cfg("recibo_servicios")) === "0" ? "selected" : ""}>No mostrar</option></select>
          <small class="field-hint">Se toman de la ficha de cada inmueble.</small></div>
        ${campoCfg("honorarios_porcentaje", "Honorarios: porcentaje sugerido (%)", { type: "number", hint: "Sólo como ayuda para calcular: el importe siempre se puede escribir a mano." })}
        ${campoCfg("honorarios_numero_desde", "Numeración de recibos de honorarios desde", { type: "number", hint: "Opcional: para seguir la numeración que ya usabas." })}
        ${campoCfg("inmobiliaria_direccion", "Dirección")}
        ${campoCfg("inmobiliaria_localidad", "Localidad")}
        ${campoCfg("inmobiliaria_telefono", "Teléfono")}
        ${campoCfg("inmobiliaria_email", "Email")}
      </div></div>
      <div class="panel"><h3>Recibos</h3><div class="form-grid">
        ${campoCfg("recibo_numero_desde", "Seguir numeración desde el N°", { type: "number", hint: "Si venías usando otro sistema, poné el próximo número (ej. 1316). Si los recibos de la app ya pasaron ese número, se sigue el de la app." })}
        ${campoCfg("aumento_redondeo", "Redondear aumentos a múltiplos de $", { type: "number", hint: "1 = pesos exactos, 100 = redondea a cientos" })}
        ${campoCfg("recibo_leyenda", "Leyenda al pie del recibo (opcional)", { full: true, placeholder: "Ej: El pago fuera de término devenga intereses según contrato." })}
        ${campoCfg("contrato_jurisdiccion", "Jurisdicción para los contratos", { full: true, hint: "Se usa en {{inmobiliaria.jurisdiccion}} de los modelos" })}
        <div class="form-field full"><label>Logo del recibo</label>
          <div style="display:flex;gap:10px;align-items:center"><img class="logo-preview" id="cfg-logo-prev" src="${esc(logo || "logo-carranza.png")}" />
          <button type="button" class="btn-secondary btn-sm" id="cfg-logo-cambiar">Cambiar…</button>
          <button type="button" class="btn-link" id="cfg-logo-reset">Usar el de siempre</button>
          <input type="file" id="cfg-logo-file" accept="image/*" class="hidden" /></div></div>
        <div class="form-field full"><button type="button" class="btn-secondary btn-sm" id="cfg-recibo-prueba" style="align-self:flex-start">Ver recibo de ejemplo</button></div>
      </div></div></div>`;
    $("cfg-logo-cambiar").addEventListener("click", () => $("cfg-logo-file").click());
    $("cfg-logo-file").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      cfgBorrador.recibo_logo = await comprimirFoto(f, 600);
      $("cfg-logo-prev").src = cfgBorrador.recibo_logo;
    });
    $("cfg-logo-reset").addEventListener("click", () => {
      cfgBorrador.recibo_logo = "";
      $("cfg-logo-prev").src = "logo-carranza.png";
    });
    $("cfg-recibo-prueba").addEventListener("click", () => {
      guardarBorradorConfig();
      const conf = { ...configCompleta(), ...cfgBorrador };
      if (!conf.recibo_logo) conf.recibo_logo = "";
      const ejemplo = {
        numero_recibo: Number(conf.recibo_numero_desde) || 1315, fecha_pago: hoyIso(), periodo: hoyIso().slice(0, 7), monto_alquiler: 350000, monto_mora: 0, monto_multa: 0,
        conceptos: [], bonificacion: 0, recargo: 0, a_favor: 0, metodo_pago: "Efectivo", usuario: usuarioNombre(), dias_mora: 0,
        contratos: { numero: 184, fecha_inicio: "2026-07-01", fecha_fin: "2027-06-30", inquilinos: { nombre: "VILLALBA ENZO SANTIAGO MIGUEL", telefono: "" }, inmuebles: { codigo: 93, direccion: "DORREGO N°806", propietarios: { nombre: "MANUEL DEZZOTI" } } },
      };
      openPrint(htmlRecibo(ejemplo, conf), { titulo: "Recibo de ejemplo", apaisado: true });
    });
  } else if (cfgTab === "whatsapp") {
    const plantillas = [
      ["plantilla_recordatorio", "Recordatorio de pago (antes del vencimiento)"],
      ["plantilla_deuda", "Pago atrasado"],
      ["plantilla_aumento", "Aviso de aumento"],
      ["plantilla_vencimiento", "Fin de contrato"],
      ["plantilla_recibo", "Confirmación de pago (desde el recibo)"],
      ["plantilla_liquidacion", "Liquidación al propietario"],
      ["plantilla_cumple", "Cumpleaños"],
      ["plantilla_servicio", "Servicio impago (luz, gas, agua)"],
      ["plantilla_portal", "Link del Portal del inquilino"],
      ["plantilla_portal_propietario", "Link del Portal del propietario"],
      ["plantilla_honorarios", "Recibo de honorarios"],
      ["plantilla_honorarios_cuota", "Recordatorio de cuota de honorarios"],
    ];
    body.innerHTML = `<div class="cfg-grid">
      <div class="panel"><h3>Datos generales</h3><div class="form-grid">
        ${campoCfg("wa_inmobiliaria", "WhatsApp de la inmobiliaria", { hint: "Sale en recibos y documentos. Es el número vinculado en la app de WhatsApp de cada PC." })}
        <div class="form-field"><label>Abrir los chats en</label><select data-cfg="wa_modo">
          ${[["app", "App de WhatsApp de la PC (recomendado)"], ["web", "WhatsApp Web (navegador)"], ["wame", "Enlace wa.me (pregunta cada vez)"]].map(([v, l]) => `<option value="${v}" ${(cfgBorrador.wa_modo ?? cfg("wa_modo")) === v ? "selected" : ""}>${l}</option>`).join("")}
        </select></div>
        <div class="form-field"><label>PDF de recibos y liquidaciones</label><select data-cfg="wa_pdf_auto">
          ${[["enviar", "Adjuntarlo y enviarlo solo (recomendado)"], ["pegar", "Adjuntarlo y yo toco Enviar"], ["no", "Lo pego yo con Ctrl+V"]].map(([v, l]) => `<option value="${v}" ${(cfgBorrador.wa_pdf_auto ?? cfg("wa_pdf_auto")) === v ? "selected" : ""}>${l}</option>`).join("")}
        </select><small class="field-hint">Funciona con la app de WhatsApp de la PC. Mientras se adjunta, no uses el teclado.</small></div>
        ${campoCfg("wa_codigo_area", "Característica por defecto", { hint: "Para teléfonos cargados sin característica (ej. 3468)" })}
        ${campoCfg("aviso_dias_antes", "Recordar el pago con (días de anticipación)", { type: "number" })}
        ${campoCfg("wa_datos_pago", "Datos para transferir (van en {datos_pago})", { full: true, type: "textarea", placeholder: "Alias: CARRANZA.INMO · CBU 0000… · Titular: …" })}
        ${campoCfg("portal_url", "Dirección del Portal de inquilinos", { full: true, hint: "Los links personales se arman con esta dirección." })}
      </div>
      <div class="form-field full carpeta-pdfs"><label>Carpeta donde se guardan los PDF (en esta PC)</label>
        <div class="carpeta-fila"><code id="cfg-carpeta-pdfs">…</code><button type="button" class="btn-secondary btn-sm" id="cfg-carpeta-elegir">Elegir carpeta…</button><button type="button" class="btn-link" id="cfg-carpeta-defecto">Usar la de siempre</button></div>
        <small class="field-hint">Adentro se arman solas las carpetas Recibos, Liquidaciones, Constancias servicios y Actas, separadas por mes. Podés elegir una carpeta de Google Drive o OneDrive para tenerlos también en la otra PC.</small></div>
      <div class="wa-guia">
        <b>Vincular el WhatsApp de la inmobiliaria en esta PC (una vez por PC):</b>
        <ol>
          <li>Instalá <b>WhatsApp</b> desde la Microsoft Store (o desde whatsapp.com/download).</li>
          <li>Abrilo: muestra un código QR.</li>
          <li>En el celular de la inmobiliaria: WhatsApp (o WhatsApp Business) → <b>⋮ → Dispositivos vinculados → Vincular un dispositivo</b> y escaneá el código.</li>
          <li>Listo: los mensajes que mandes desde esta app salen desde el número de la inmobiliaria, y las respuestas de inquilinos y propietarios te llegan ahí y al celular. Se pueden vincular hasta 4 PCs.</li>
        </ol>
        <button type="button" class="btn-secondary btn-sm" id="cfg-wa-probar">Probar: abrir chat con el número de la inmobiliaria</button>
      </div></div>
      <div class="panel"><h3>Mensajes</h3><div class="form-grid">${plantillas
        .map(
          ([k, label]) => `<div class="form-field full plantilla"><label>${label}</label><textarea data-cfg="${k}">${esc(cfgBorrador[k] ?? cfg(k))}</textarea>
          <div class="chips">${VARIABLES[k].map((v) => `<button type="button" class="chip" data-insertar="${k}" data-var="${v}">{${v}}</button>`).join("")}</div></div>`
        )
        .join("")}</div></div></div>`;
    body.querySelectorAll("[data-insertar]").forEach((b) =>
      b.addEventListener("click", () => {
        const ta = body.querySelector(`textarea[data-cfg="${b.dataset.insertar}"]`);
        const pos = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, pos) + `{${b.dataset.var}}` + ta.value.slice(ta.selectionEnd ?? pos);
        ta.focus();
      })
    );
    $("cfg-wa-probar").addEventListener("click", async () => {
      guardarBorradorConfig();
      const tel = telefonoWhatsapp(cfgBorrador.wa_inmobiliaria ?? cfg("wa_inmobiliaria"), cfg("wa_codigo_area"));
      if (!tel) return toast("El número de la inmobiliaria no parece válido", true);
      const modo = cfgBorrador.wa_modo ?? cfg("wa_modo");
      const url = modo === "web" ? `https://web.whatsapp.com/send?phone=${tel}` : modo === "wame" ? `https://wa.me/${tel}` : `whatsapp://send?phone=${tel}`;
      await call("abrir_enlace", { url });
    });
  } else if (cfgTab === "ipc") {
    body.innerHTML = `<p class="hint">Cargando datos del INDEC…</p>`;
    let ipc;
    try {
      state.ipc = null;
      ipc = await cargarIpc();
    } catch {
      body.innerHTML = `<p class="hint">No se pudo cargar el IPC.</p>`;
      return;
    }
    const { mapa, ultimo } = ipc.serieCompleta;
    const ultApi = ipc.serie.length ? ipc.serie[ipc.serie.length - 1][0] : null;
    const filas = [];
    if (ultimo) {
      for (let i = 0; i < 14; i++) {
        const p = sumarMeses(ultimo, -i);
        const ant = mapa.get(sumarMeses(p, -1));
        const act = mapa.get(p);
        if (!act || !ant) continue;
        const manual = ipc.manual.find((m) => m.periodo === p && (!ultApi || p > ultApi));
        filas.push(`<tr><td>${periodoTitulo(p)}</td><td class="num">${numero((act / ant - 1) * 100, 1)}%</td><td>${manual ? '<span class="pill pill-gold">cargado a mano</span>' : '<span class="pill pill-ok">INDEC</span>'}</td>
          <td class="actions">${manual ? `<button class="btn-link peligro" data-del-ipc="${p}">Quitar</button>` : ""}</td></tr>`);
      }
    }
    body.innerHTML = `<div class="cfg-grid">
      <div class="panel"><h3>IPC mensual (nivel general nacional)</h3>
        <p class="hint">${ipc.error ? `<b style="color:var(--danger)">No se pudo conectar con datos.gob.ar:</b> ${esc(ipc.error)}` : `Fuente: INDEC vía datos.gob.ar. Último mes publicado ahí: <b>${ultApi ? periodoTitulo(ultApi) : "-"}</b>.`}</p>
        <div class="table-wrap"><table class="data-table compact"><thead><tr><th>Mes</th><th class="num">Variación</th><th>Origen</th><th></th></tr></thead><tbody>${filas.join("") || vacio(4, "Sin datos")}</tbody></table></div></div>
      <div class="panel"><h3>Cargar un mes a mano</h3>
        <p class="hint">El INDEC publica el IPC de cada mes a mitad del mes siguiente, y la API a veces tarda unos días más en actualizarse. Si ya salió el dato y acá no aparece, cargalo (lo ven todas las PCs). Cuando la API lo publique, se usa el oficial.</p>
        <div class="form-grid"><div class="form-field"><label>Mes</label><input type="month" id="ipc-periodo" value="${ultimo ? sumarMeses(ultimo, 1) : ""}" /></div>
        <div class="form-field"><label>Variación mensual (%)</label><input type="number" step="0.1" id="ipc-var" placeholder="Ej: 2,1" /></div></div>
        <button class="btn-primary" id="ipc-guardar" style="margin-top:12px">Guardar mes</button></div></div>`;
    $("ipc-guardar").addEventListener("click", async () => {
      const periodo = $("ipc-periodo").value;
      const variacion = Number(String($("ipc-var").value).replace(",", "."));
      if (!periodo || $("ipc-var").value === "") return toast("Completá mes y variación", true);
      await call("guardar_ipc_manual", { periodo, variacion });
      toast("Mes de IPC guardado");
      renderConfig();
    });
    body.querySelectorAll("[data-del-ipc]").forEach((b) =>
      b.addEventListener("click", async () => {
        await call("eliminar_ipc_manual", { periodo: b.dataset.delIpc });
        renderConfig();
      })
    );
  }
}

$("cfg-guardar").addEventListener("click", async () => {
  guardarBorradorConfig();
  if (!Object.keys(cfgBorrador).length) return toast("No hay cambios");
  await call("guardar_configuracion", { valores: cfgBorrador });
  Object.assign(state.config, cfgBorrador);
  for (const k of Object.keys(cfgBorrador)) delete cfgBorrador[k];
  toast("Configuración guardada");
  renderConfig();
});

// ---------- USUARIOS ----------

function renderUsuarios() {
  const tbody = $("tbl-usuarios");
  tbody.innerHTML = state.usuarios.length
    ? state.usuarios
        .map(
          (u) => `<tr><td>${esc(u.username)}</td><td>${esc(u.nombre_completo)}</td>
      <td><span class="pill ${u.activo ? "pill-ok" : "pill-gris"}">${u.activo ? "Activo" : "Deshabilitado"}</span></td>
      <td class="actions">${u.id === state.usuarioActual?.id ? '<span class="muted">vos</span>' : `<button class="btn-link peligro" data-del-usuario="${u.id}">Eliminar</button>`}</td></tr>`
        )
        .join("")
    : vacio(4, "No hay usuarios");
}

$("btn-nuevo-usuario").addEventListener("click", () =>
  openModal({
    title: "Nuevo usuario",
    fields: [
      { name: "nombre_completo", label: "Nombre completo", required: true, full: true, hint: "Aparece en los recibos (Usuario: …)" },
      { name: "username", label: "Usuario", required: true },
      { name: "password", label: "Contraseña (mínimo 4)", type: "password", required: true },
    ],
    onSave: async (values) => {
      await call("crear_usuario", { nuevo: values });
      toast("Usuario creado");
      await loadAll();
    },
  })
);

$("tbl-usuarios").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-del-usuario]");
  if (b && confirm("¿Eliminar este usuario?")) {
    await call("eliminar_usuario", { id: Number(b.dataset.delUsuario) });
    toast("Usuario eliminado");
    await loadAll();
  }
});

$("btn-logout").addEventListener("click", () => {
  state.usuarioActual = null;
  $("app").classList.add("hidden");
  mostrarLogin();
});

// ---------- conexión, login y actualización de la base ----------

const conexionScreen = $("conexion-screen");
const conexionError = $("conexion-error");

$("conexion-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  conexionError.textContent = "";
  const boton = $("conexion-submit");
  boton.disabled = true;
  boton.textContent = "Conectando...";
  try {
    await invoke("configurar_conexion", { url: $("conexion-url").value, anonKey: $("conexion-anon-key").value });
    conexionScreen.classList.add("hidden");
    await mostrarLogin();
  } catch (err) {
    conexionError.textContent = typeof err === "string" ? err : "No se pudo conectar";
  } finally {
    boton.disabled = false;
    boton.textContent = "Conectar";
  }
});

const loginScreen = $("login-screen");
const loginForm = $("login-form");
const loginError = $("login-error");

async function mostrarLogin(recordadas) {
  const seg = await invoke("estado_seguridad").catch(() => null);
  if (seg && !seg.acceso) {
    $("clave-screen").classList.remove("hidden");
    loginScreen.classList.add("hidden");
    mostrarLogin._recordadas = recordadas;
    return;
  }
  $("clave-screen").classList.add("hidden");
  loginError.textContent = "";
  loginForm.reset();
  const esPrimerUso = !(await call("hay_usuarios"));
  $("login-field-nombre").style.display = esPrimerUso ? "flex" : "none";
  $("login-nombre").required = esPrimerUso;
  $("login-subtitle").textContent = esPrimerUso ? "Todavía no hay usuarios — creá el primero para empezar" : "Ingresá tu usuario y contraseña";
  $("login-submit").textContent = esPrimerUso ? "Crear usuario y entrar" : "Ingresar";
  loginForm.dataset.modo = esPrimerUso ? "crear" : "login";
  if (recordadas) {
    $("login-username").value = recordadas.username;
    $("login-password").value = recordadas.password;
  }
  loginScreen.classList.remove("hidden");
}

async function verificarBase() {
  const ok = await invoke("base_actualizada").catch(() => false);
  if (ok) {
    $("migracion-screen").classList.add("hidden");
    return true;
  }
  try {
    const partes = await Promise.all(["migracion-0.3.0.sql", "migracion-0.4.0.sql", "migracion-0.5.0.sql", "migracion-0.8.0.sql", "migracion-0.9.0.sql", "migracion-0.19.0.sql"].map(async (f) => (await fetch(f)).text()));
    $("migracion-sql").value = partes.join("\n\n");
  } catch {
    $("migracion-sql").value = "No se pudo leer el archivo de migración.";
  }
  $("migracion-screen").classList.remove("hidden");
  return false;
}

$("migracion-copiar").addEventListener("click", async () => {
  const ta = $("migracion-sql");
  ta.select();
  try {
    await navigator.clipboard.writeText(ta.value);
  } catch {
    document.execCommand("copy");
  }
  toast("Código copiado. Pegalo en el SQL Editor de Supabase.");
});
$("migracion-reintentar").addEventListener("click", async () => {
  $("migracion-error").textContent = "";
  if (await verificarBase()) await entrarAlApp(state.usuarioActual);
  else $("migracion-error").textContent = "Todavía no se ven los cambios. Revisá que haya dicho \"Success\" y esperá unos segundos.";
});

async function entrarAlApp(usuario) {
  state.usuarioActual = usuario;
  $("user-name").textContent = usuario.nombre_completo;
  $("user-avatar").textContent = usuario.nombre_completo.trim().charAt(0).toUpperCase() || "?";
  loginScreen.classList.add("hidden");
  invoke("maximizar_ventana").catch(console.error);
  if (!(await verificarBase())) return;
  $("app").classList.remove("hidden");
  await loadAll();
  mostrarAlertaInicio();
  revisionAutomaticaServicios();
  respaldoAutomatico();
}

// ---------- Alerta al iniciar: qué vence o se actualiza el próximo mes ----------

function finDeMes(periodo) {
  const [y, m] = periodo.split("-").map(Number);
  return `${periodo}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
}

function mostrarAlertaInicio() {
  const hoy = hoyIso();
  const clave = `alerta-inicio-${hoy}`;
  try {
    if (localStorage.getItem(clave)) return;
  } catch {
    /* sin almacenamiento local: se muestra igual */
  }
  const mesSig = sumarMeses(hoy.slice(0, 7), 1);
  const hasta = finDeMes(mesSig);
  const activos = contratosActivos();
  const vencen = activos.filter((c) => c.fecha_fin <= hasta).sort((a, b) => a.fecha_fin.localeCompare(b.fecha_fin));
  const actualizan = activos
    .filter((c) => c.proxima_actualizacion && c.proxima_actualizacion <= hasta && c.proxima_actualizacion <= c.fecha_fin)
    .sort((a, b) => a.proxima_actualizacion.localeCompare(b.proxima_actualizacion));
  if (!vencen.length && !actualizan.length) return;
  const fila = (c, fecha, extra) => {
    const dd = diasEntre(hoy, fecha);
    const pill = dd < 0 ? "pill-danger" : dd <= 15 ? "pill-warning" : "pill-gris";
    return `<tr><td>${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}<span class="sub-line">${esc(c.inquilino_nombre)}</span></td>
      <td>${fmtDate(fecha)} <span class="pill ${pill}">${dd < 0 ? "atrasado " + -dd + " días" : diasTexto(dd)}</span></td><td>${extra}</td></tr>`;
  };
  const tabla = (titulo, filas, vacioTxt) => `<div class="form-section" style="margin:6px 0 8px">${titulo}</div>
    <div class="table-wrap" style="margin-bottom:14px"><table class="data-table compact"><tbody>${filas || vacio(3, vacioTxt)}</tbody></table></div>`;
  openModal({
    title: `Atención: ${periodoTitulo(hoy.slice(0, 7))} y ${periodoTitulo(mesSig)}`,
    size: "wide",
    saveLabel: "Ver aumentos",
    html: `<p class="hint">Contratos que vencen o se actualizan desde hoy hasta el ${fmtDate(hasta)} (incluye los atrasados).</p>
      ${tabla(`📄 Contratos que vencen (${vencen.length})`, vencen.map((c) => fila(c, c.fecha_fin, `Prop.: ${esc(c.propietario_nombre)}`)).join(""), "Ninguno")}
      ${tabla(`📈 Aumentos de alquiler (${actualizan.length})`, actualizan.map((c) => fila(c, c.proxima_actualizacion, `${esc(nombreIndice(c.tipo_actualizacion))} · hoy ${money(c.monto_vigente)}`)).join(""), "Ninguno")}
      <label class="login-recordar"><input type="checkbox" id="alerta-no-hoy" checked /> No volver a mostrar hoy en esta PC</label>`,
    onMount: () => {
      $("modal-cancel").textContent = "Cerrar";
      modalCleanup = () => {
        $("modal-cancel").textContent = "Cancelar";
        try {
          if ($("alerta-no-hoy")?.checked) localStorage.setItem(clave, "1");
        } catch {
          /* nada */
        }
      };
    },
    onSave: async () => {
      switchView(actualizan.length ? "aumentos" : "contratos");
    },
  });
}

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.textContent = "";
  const username = $("login-username").value;
  const password = $("login-password").value;
  try {
    let usuario;
    if (loginForm.dataset.modo === "crear") usuario = await invoke("crear_usuario", { nuevo: { username, password, nombre_completo: $("login-nombre").value } });
    else usuario = await invoke("iniciar_sesion", { username, password });
    try {
      if ($("login-recordar").checked) await invoke("guardar_credenciales", { username, password });
      else await invoke("borrar_credenciales");
    } catch (err) {
      console.error(err);
    }
    await entrarAlApp(usuario);
  } catch (err) {
    loginError.textContent = typeof err === "string" ? err : "No se pudo iniciar sesión";
  }
});

// Atajos: Esc cierra modales
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!printOverlay.classList.contains("hidden")) cerrarPrint();
  else if (!modalOverlay.classList.contains("hidden")) closeModal();
});

// ---------- trabajo sin conexión ----------
//
// El programa guarda una copia de los datos en la PC. Sin internet sigue
// funcionando con esa copia y anota los cambios; cuando vuelve internet los
// sube solo. Acá se muestra el estado arriba, en la barra de título.

const conexion = { ultimo: null, pendAntes: 0, sinAntes: false };

/** "15/11/2026 19:37" → "19:37" si es de hoy, si no "15/11 19:37". */
function horaCorta(txt) {
  if (!txt) return "";
  const [f, h = ""] = txt.split(" ");
  const hoy = hoyIso();
  return f === `${hoy.slice(8, 10)}/${hoy.slice(5, 7)}/${hoy.slice(0, 4)}` ? h : `${f.slice(0, 5)} ${h}`;
}

function pintarConexion(e) {
  const pill = $("conexion-pill");
  if (!pill || !e) return;
  pill.classList.remove("hidden", "cx-off", "cx-pend", "cx-ok", "cx-alerta");
  const n = e.pendientes || 0;
  const avisos = (e.avisos || []).length;
  if (e.sin_conexion) {
    pill.classList.add("cx-off");
    pill.textContent = n ? `● Sin conexión · ${n} cambio${n === 1 ? "" : "s"} sin subir` : "● Sin conexión · trabajando con la copia de esta PC";
  } else if (n) {
    pill.classList.add("cx-pend");
    pill.textContent = `⟳ Subiendo ${n} cambio${n === 1 ? "" : "s"}…`;
  } else if (avisos) {
    pill.classList.add("cx-alerta");
    pill.textContent = `⚠ Revisar sincronización (${avisos})`;
  } else {
    pill.classList.add("cx-ok");
    pill.textContent = e.ultima_sync ? `● Datos al día · ${horaCorta(e.ultima_sync)}` : "● En línea";
  }
}

async function revisarConexion() {
  let e;
  try {
    e = await invoke("estado_conexion");
  } catch {
    return;
  }
  if (!e) return;
  const antes = conexion.ultimo;
  conexion.ultimo = e;
  pintarConexion(e);
  if (antes) {
    if (!antes.sin_conexion && e.sin_conexion) toast("Se cortó internet: seguís trabajando con la copia de esta PC. Los cambios se suben solos cuando vuelva.");
    const subio = antes.pendientes > 0 && e.pendientes === 0 && !e.sin_conexion;
    if (subio) toast("Volvió internet: se subieron los cambios hechos sin conexión ✓");
    if (antes.sin_conexion && !e.sin_conexion && !antes.pendientes) toast("Volvió la conexión a internet ✓");
    // Recargar para ver los números/ids definitivos y lo hecho en la otra PC.
    if ((subio || (antes.sin_conexion && !e.sin_conexion)) && !$("app").classList.contains("hidden") && modalOverlay.classList.contains("hidden")) {
      loadAll().catch(() => {});
    }
    if ((e.avisos || []).length > (antes.avisos || []).length) mostrarConexion();
  }
}

function mostrarConexion() {
  const e = conexion.ultimo || {};
  const n = e.pendientes || 0;
  const lista = (e.detalle_pendientes || []).map((d) => `<li>${esc(d)}</li>`).join("");
  const avisos = (e.avisos || []).map((a) => `<li>${esc(a)}</li>`).join("");
  openModal({
    title: e.sin_conexion ? "Sin conexión a internet" : "Conexión y copia de datos",
    saveLabel: avisos ? "Entendido" : "Sincronizar ahora",
    html: `
      <p>${e.sin_conexion
        ? "No hay internet en este momento. <b>Podés seguir usando el programa normalmente</b>: se trabaja con la copia de los datos guardada en esta PC."
        : "Hay conexión. El programa guarda además una copia de todos los datos en esta PC, para poder seguir trabajando si se corta internet."}</p>
      <p class="hint">Última vez que se sincronizó: <b>${esc(e.ultima_sync || "nunca")}</b>${e.copia_local ? "" : " — todavía no hay copia en esta PC"}.</p>
      ${n ? `<h4>Cambios guardados en esta PC, sin subir todavía (${n})</h4><ul class="cx-lista">${lista}</ul><p class="hint">Se suben solos apenas vuelva internet.</p>` : `<p>✓ No hay cambios pendientes de subir.</p>`}
      ${avisos ? `<h4>Para revisar</h4><ul class="cx-lista cx-avisos">${avisos}</ul>` : ""}
      <p class="hint">Sin internet no se pueden consultar el dólar, el ICL/IPC, los servicios ni el portal de inquilinos, y la otra PC no ve tus cambios hasta que se suban.</p>`,
    onSave: async () => {
      if (avisos) {
        await invoke("limpiar_avisos_sincronizacion").catch(() => {});
        await revisarConexion();
        return true;
      }
      try {
        const r = await invoke("sincronizar_ahora");
        conexion.ultimo = r;
        pintarConexion(r);
        toast(r?.pendientes ? "Quedaron cambios sin subir; se reintenta solo." : "Datos sincronizados ✓");
        loadAll().catch(() => {});
      } catch (err) {
        toast(typeof err === "string" ? err : "No se pudo sincronizar", true);
        return false;
      }
    },
  });
}

$("conexion-pill")?.addEventListener("click", mostrarConexion);
setInterval(revisarConexion, 5000);

// ---------- arranque ----------

async function arrancar() {
  try {
    await invoke("revisar_actualizaciones");
  } catch (err) {
    console.error(err);
  }
  try {
    $("app-version").textContent = `v${await invoke("obtener_version")}`;
  } catch (err) {
    console.error(err);
  }
  let conectado;
  try {
    conectado = await invoke("hay_configuracion_conexion");
  } catch (err) {
    conexionError.textContent = typeof err === "string" ? err : "No se pudo conectar con la base guardada";
    conexionScreen.classList.remove("hidden");
    return;
  }
  if (conectado) {
    let recordadas = null;
    try {
      recordadas = await invoke("leer_credenciales_guardadas");
    } catch (err) {
      console.error(err);
    }
    await mostrarLogin(recordadas);
  } else {
    conexionScreen.classList.remove("hidden");
  }
}

$("clave-guardar").addEventListener("click", async () => {
  const b = $("clave-guardar");
  $("clave-error").textContent = "";
  b.disabled = true;
  try {
    await invoke("guardar_clave_oficina", { clave: $("clave-oficina").value });
    $("clave-oficina").value = "";
    await mostrarLogin(mostrarLogin._recordadas);
  } catch (e) {
    $("clave-error").textContent = String(e);
  } finally {
    b.disabled = false;
  }
});

arrancar().catch((e) => console.error(e));

// ---------- Carga inicial de contratos (archivo JSON preparado desde la carpeta) ----------

$("btn-carga-inicial").addEventListener("click", () => $("carga-inicial-file").click());
$("carga-inicial-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  let datos;
  try {
    datos = JSON.parse(await f.text());
    if (!Array.isArray(datos.contratos)) throw new Error("sin contratos");
  } catch {
    return toast("Ese archivo no es una carga inicial válida", true);
  }
  abrirCargaInicial(datos);
});

/** Monto vigente a octubre aplicando los aumentos del archivo con el redondeo elegido. */
function montoCarga(c, paso) {
  let m = Number(c.contrato.monto_inicial) || 0;
  const montos = [];
  for (const p of c.pasos || []) {
    m = paso > 1 ? Math.round((m * p.ratio) / paso) * paso : Math.round(m * p.ratio * 100) / 100;
    montos.push(m);
  }
  return { final: m, montos };
}

function abrirCargaInicial(datos) {
  const normDni = (v) => String(v || "").replace(/\D/g, "");
  const yaEsta = (c) => {
    const inq = state.inquilinos.find((p) => normDni(p.dni_cuit) && normDni(p.dni_cuit) === normDni(c.inquilino.dni_cuit));
    return inq && state.contratos.some((k) => k.inquilino_id === inq.id && k.fecha_inicio === c.contrato.fecha_inicio);
  };
  const pasoInicial = String(Number(cfg("aumento_redondeo")) || 1);
  const html = () => {
    const paso = Number($("ci-redondeo")?.value || pasoInicial);
    const filas = datos.contratos
      .map((c, i) => {
        const k = c.contrato;
        const { final, montos } = montoCarga(c, paso);
        const esta = yaEsta(c);
        const aum = (c.pasos || []).map((p, j) => `<div class="ci-paso">${fmtDate(p.fecha_vigencia)}: +${((p.ratio - 1) * 100).toFixed(2)}% → <b>${money(montos[j])}</b><br/><span class="muted">${esc(p.detalle)}</span></div>`).join("");
        const rev = (c.revisar || []).map((r) => `<span class="sub-line">⚠ ${esc(r)}</span>`).join("");
        return `<tr class="${esta ? "muted" : ""}">
          <td><input type="checkbox" class="ci-check" value="${i}" ${esta ? "" : "checked"} ${esta ? "disabled" : ""} /></td>
          <td><b>${esc(c.inquilino.nombre)}</b><span class="sub-line">Prop.: ${esc(c.propietario.nombre)}</span><span class="sub-line">Garantes: ${esc((c.garantes || []).map((g) => g.nombre).join(", ") || "—")}</span></td>
          <td>${esc(c.inmueble.direccion)}${c.inmueble.piso_depto ? " · " + esc(c.inmueble.piso_depto) : ""}<span class="sub-line">${esc(c.carpeta)}</span></td>
          <td>${fmtDate(k.fecha_inicio)} → ${fmtDate(k.fecha_fin)}<span class="sub-line">${esc(k.tipo_actualizacion === "porcentaje_fijo" ? "Sin actualización" : k.tipo_actualizacion + " c/" + k.frecuencia_actualizacion_meses + " meses")}</span></td>
          <td class="num">${money(k.monto_inicial)}</td>
          <td class="ci-aum">${aum || '<span class="muted">Sin aumentos hasta octubre</span>'}</td>
          <td class="num"><b>${money(final)}</b><span class="sub-line">${c.pagar_octubre && k.fecha_inicio <= "2026-10-01" ? "Octubre pagado" : "Sin octubre"}</span></td>
          <td>${esta ? '<span class="pill pill-gris">Ya está cargado</span>' : ""}${rev}</td></tr>`;
      })
      .join("");
    const nc = (datos.no_cargados || []).map((n) => `<li><b>${esc(n.carpeta)}</b>: ${esc(n.motivo)}</li>`).join("");
    return `<p class="hint">Revisá cada contrato antes de importar. Los montos de octubre salen de aplicar los aumentos del contrato (ICL del BCRA / IPC del INDEC) sobre el monto inicial.
        Octubre queda como <b>cobrado sin recibo</b> (no usa numeración ni aparece para liquidar). Lo que ya esté cargado no se duplica.</p>
      <div class="toolbar"><label>Redondear cada aumento a múltiplos de&nbsp;</label>
        <select id="ci-redondeo">${[["1", "pesos exactos"], ["100", "$100"], ["1000", "$1.000"], ["10000", "$10.000"]].map(([v, l]) => `<option value="${v}" ${String(paso) === v ? "selected" : ""}>${l}</option>`).join("")}</select>
        <span class="muted">Ej.: Mendoza Este 290 da ${money(389324.6)} exacto; en el balance de octubre figura $390.000.</span></div>
      <div class="table-wrap"><table class="data-table ci-tabla"><thead><tr><th></th><th>Inquilino</th><th>Inmueble</th><th>Plazo</th><th class="num">Monto contrato</th><th>Aumentos aplicados</th><th class="num">Alquiler octubre</th><th>Para revisar</th></tr></thead><tbody>${filas}</tbody></table></div>
      ${nc ? `<div class="form-section" style="margin-top:14px">No se cargan</div><ul class="hint">${nc}</ul>` : ""}`;
  };
  openModal({
    title: `Carga inicial — ${datos.contratos.length} contratos`,
    size: "xl",
    html: `<div id="ci-cuerpo">${html()}</div>`,
    saveLabel: "Importar seleccionados",
    onMount: () => {
      const cuerpo = $("ci-cuerpo");
      cuerpo.addEventListener("change", (e) => {
        if (e.target.id === "ci-redondeo") {
          const marcados = new Set([...cuerpo.querySelectorAll(".ci-check:checked")].map((x) => x.value));
          cuerpo.innerHTML = html();
          cuerpo.querySelectorAll(".ci-check").forEach((x) => (x.checked = !x.disabled && marcados.has(x.value)));
          $("ci-redondeo").value = e.target.value;
        }
      });
    },
    onSave: async () => {
      const incluir = [...document.querySelectorAll(".ci-check:checked")].map((x) => Number(x.value));
      if (!incluir.length) {
        toast("No hay contratos seleccionados", true);
        return false;
      }
      const redondeo = Number($("ci-redondeo").value) || 1;
      if (!confirm(`Se van a cargar ${incluir.length} contratos con sus propietarios, inquilinos, garantes, inmuebles, aumentos y octubre cobrado. ¿Seguir?`)) return false;
      modalSave.textContent = "Importando…";
      const r = await call("importar_carga_inicial", { datos, incluir, redondeo, usuario: usuarioNombre() });
      await loadAll();
      const errores = r.detalle.filter((d) => d.estado === "error");
      openModal({
        title: "Carga inicial terminada",
        sinGuardar: true,
        html: `<p><b>${r.contratos_cargados}</b> contratos cargados · ${r.contratos_que_ya_estaban} ya estaban · ${r.personas_nuevas} personas nuevas · ${r.inmuebles_nuevos} inmuebles nuevos · ${r.pagos_octubre} octubres registrados como cobrados.</p>
          ${errores.length ? `<p class="pill pill-danger">Con error: ${errores.length}</p><ul>${errores.map((e) => `<li>${esc(e.inquilino)}: ${esc(e.error)}</li>`).join("")}</ul>` : "<p>Sin errores.</p>"}`,
      });
      return false; // queda abierto el resumen
    },
  });
}

// ---------- BCRA desde la ventana de la app (respaldo) ----------

/** Misma consulta que hace la app por Rust (bcra.rs), pero con fetch de la ventana. */
async function consultarBcraWeb(cuit) {
  const base = "https://api.bcra.gob.ar/CentralDeDeudores/v1.0/Deudas";
  const pedir = async (url, obligatorio) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.status === 404) return null;
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.errorMessages?.[0] || `El BCRA respondió un error (${r.status})`);
      return j?.results ?? null;
    } catch (e) {
      if (obligatorio) throw e;
      return null;
    } finally {
      clearTimeout(t);
    }
  };
  const deudas = await pedir(`${base}/${cuit}`, true);
  const historicas = await pedir(`${base}/Historicas/${cuit}`, false);
  const cheques = await pedir(`${base}/ChequesRechazados/${cuit}`, false);
  const sit = (ents) => Math.max(0, ...(ents || []).map((e) => Number(e.situacion) || 0));
  const situacion = sit(deudas?.periodos?.[0]?.entidades);
  const peor_historica = Math.max(0, ...(historicas?.periodos || []).map((p) => sit(p.entidades)));
  const cantidad_cheques = (cheques?.causales || []).flatMap((c) => c.entidades || []).reduce((a, e) => a + (e.detalle?.length || 0), 0);
  return { cuit, situacion, peor_historica, cantidad_cheques, deudas, historicas, cheques };
}

// ---------- Carpeta de PDFs (configuración, por PC) ----------

async function pintarCarpetaPdfs() {
  const el = $("cfg-carpeta-pdfs");
  if (!el || el.dataset.pintado) return;
  el.dataset.pintado = "1";
  el.textContent = carpetaPdfs() || (await invoke("carpeta_pdfs_por_defecto").catch(() => "Documentos\\Carranza Inmobiliaria"));
}
new MutationObserver(pintarCarpetaPdfs).observe($("cfg-body"), { childList: true });
document.addEventListener("click", async (e) => {
  if (e.target.closest("#cfg-carpeta-elegir")) {
    const actual = carpetaPdfs() || (await invoke("carpeta_pdfs_por_defecto").catch(() => null));
    const elegida = await invoke("elegir_carpeta", { actual }).catch((err) => (toast(String(err), true), null));
    if (!elegida) return;
    try {
      localStorage.setItem("carpeta_pdfs", elegida);
    } catch {}
    $("cfg-carpeta-pdfs").textContent = elegida;
    toast("Carpeta de PDFs guardada para esta PC");
  }
  if (e.target.closest("#cfg-carpeta-defecto")) {
    try {
      localStorage.removeItem("carpeta_pdfs");
    } catch {}
    $("cfg-carpeta-pdfs").textContent = await invoke("carpeta_pdfs_por_defecto").catch(() => "Documentos\\Carranza Inmobiliaria");
    toast("Se usa la carpeta Documentos\\Carranza Inmobiliaria");
  }
});


// ---------- RESPALDO (Excel + PDF resumen + JSON, a la carpeta de la nube) ----------

const local = {
  get: (k, d = "") => {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

function datosResumenAlquileres() {
  const deudas = new Map((state.dashboard?.deudas || []).map((d) => [d.contrato_id, d]));
  const filas = contratosActivos()
    .sort((a, b) => (a.inmueble_codigo ?? 1e9) - (b.inmueble_codigo ?? 1e9))
    .map((c) => {
      const ult = pagosDe(c.id).sort((a, b) => b.periodo.localeCompare(a.periodo))[0];
      const d = deudas.get(c.id);
      return {
        cod: c.inmueble_codigo, inmueble: c.inmueble_direccion, inquilino: c.inquilino_nombre, telefono: c.inquilino_telefono,
        propietario: c.propietario_nombre, contrato: c.numero ?? c.id, inicio: c.fecha_inicio, fin: c.fecha_fin, monto: Number(c.monto_vigente || 0),
        ultimo: ult ? periodoTitulo(ult.periodo) : "", deuda: d ? Number(d.monto_adeudado || 0) : 0, periodosDeuda: d ? periodosTexto(d.periodos_impagos) : "",
      };
    });
  const totales = { contratos: filas.length, mensual: filas.reduce((a, f) => a + f.monto, 0), conDeuda: filas.filter((f) => f.deuda).length, deuda: filas.reduce((a, f) => a + f.deuda, 0) };
  const tabla = [
    ["Código", "Inmueble", "Inquilino", "Teléfono", "Propietario", "Contrato N°", "Inicio", "Fin", "Alquiler vigente", "Último período pagado", "Deuda vencida", "Períodos adeudados"],
    ...filas.map((f) => [f.cod ?? "", f.inmueble, f.inquilino, f.telefono || "", f.propietario, String(f.contrato), f.inicio, f.fin, f.monto, f.ultimo, f.deuda, f.periodosDeuda]),
  ];
  return { filas, totales, tabla };
}

async function hacerRespaldo({ silencioso = false } = {}) {
  const carpeta = local.get("carpeta_respaldo");
  if (!carpeta) {
    if (!silencioso) toast("Primero elegí la carpeta de tu nube en Configuración → Respaldo", true);
    return null;
  }
  if (!state.dashboard) await renderDashboard().catch(() => {});
  const { filas, totales, tabla } = datosResumenAlquileres();
  const html = await htmlAutocontenido(htmlResumenAlquileres({ filas, totales, fecha: fmtDate(hoyIso()) }, configCompleta()), true);
  const r = await invoke("hacer_respaldo", { carpeta, resumenHtml: html, resumenFilas: tabla, conFotos: local.get("respaldo_fotos", "1") === "1" });
  local.set("respaldo_ultimo", r.fecha);
  local.set("respaldo_ultimo_carpeta", r.carpeta);
  local.set("respaldo_ultimo_archivo", r.archivos[0] || "");
  if (!silencioso) toast("Respaldo guardado en tu nube");
  return r;
}

function textoUltimoRespaldo() {
  const u = local.get("respaldo_ultimo");
  return u ? `Último respaldo en esta PC: <b>${esc(u)}</b><br/>${local.get("respaldo_ultimo_archivo") ? botonesArchivo(local.get("respaldo_ultimo_archivo")) : ""}` : "Todavía no se hizo ningún respaldo desde esta PC.";
}

async function renderRespaldo(body) {
  const carpeta = local.get("carpeta_respaldo");
  const nubes = await invoke("carpetas_nube").catch(() => []);
  body.innerHTML = `<div class="cfg-grid"><div class="panel respaldo-panel"><h3>Respaldo de todos los datos</h3>
    <p class="hint">Guarda en la carpeta de tu nube (Google Drive, OneDrive o Dropbox instalado en la PC) una carpeta <b>Respaldos Gestión Inmobiliaria</b> con:
    un <b>Excel</b> con todos los datos (alquileres activos, propietarios, inquilinos, garantes, inmuebles, contratos, cobros, liquidaciones, aumentos, servicios…),
    un <b>PDF</b> con el resumen de los alquileres y su deuda, el archivo <b>datos-completos.json</b> para poder restaurar, y las <b>fotos</b> de los inmuebles. La nube lo sube sola.</p>
    <div class="form-field full"><label>Carpeta de la nube</label>
      <div class="carpeta-fila"><code id="resp-carpeta">${esc(carpeta || "Sin elegir")}</code><button type="button" class="btn-secondary btn-sm" id="resp-elegir">Elegir carpeta…</button></div>
      ${nubes.length ? `<div class="respaldo-nubes"><small class="field-hint">Encontré en esta PC:</small>${nubes.map((n) => `<button type="button" class="btn-secondary btn-sm" data-resp-nube="${esc(n.ruta)}">☁ ${esc(n.nombre)} <small>(${esc(n.ruta)})</small></button>`).join("")}</div>` : `<small class="field-hint">No encontré Google Drive, OneDrive ni Dropbox instalados. Si tu nube es Google Drive, instalá «Google Drive para computadoras» y elegí la carpeta «Mi unidad».</small>`}
    </div>
    <div class="form-field full respaldo-opciones"><label><input type="checkbox" id="resp-auto" ${local.get("respaldo_auto", "1") === "1" ? "checked" : ""}/> Hacer un respaldo automático por semana (al abrir el programa)</label>
      <label><input type="checkbox" id="resp-fotos" ${local.get("respaldo_fotos", "1") === "1" ? "checked" : ""}/> Incluir las fotos de los inmuebles (sólo copia las nuevas)</label></div>
    <button type="button" class="btn-primary" id="resp-ahora">Hacer respaldo ahora</button>
    <div class="respaldo-estado" id="resp-estado">${textoUltimoRespaldo()}</div>
  </div></div>`;
  const elegir = (ruta) => {
    local.set("carpeta_respaldo", ruta);
    $("resp-carpeta").textContent = ruta;
    toast("Carpeta de respaldo guardada para esta PC");
  };
  body.querySelectorAll("[data-resp-nube]").forEach((b) => b.addEventListener("click", () => elegir(b.dataset.respNube)));
  $("resp-elegir").addEventListener("click", async () => {
    const r = await invoke("elegir_carpeta", { actual: local.get("carpeta_respaldo") || null }).catch((e) => (toast(String(e), true), null));
    if (r) elegir(r);
  });
  $("resp-auto").addEventListener("change", (e) => local.set("respaldo_auto", e.target.checked ? "1" : "0"));
  $("resp-fotos").addEventListener("change", (e) => local.set("respaldo_fotos", e.target.checked ? "1" : "0"));
  $("resp-ahora").addEventListener("click", async () => {
    const b = $("resp-ahora");
    b.disabled = true;
    $("resp-estado").innerHTML = "Armando el respaldo… (puede tardar un minuto si hay muchas fotos)";
    try {
      const r = await hacerRespaldo();
      if (r)
        $("resp-estado").innerHTML = `✓ Respaldo guardado en <b>${esc(r.carpeta)}</b><br/>${r.tablas.map((t) => `${esc(t.tabla)}: ${t.filas}`).join(" · ")}${r.fotos_nuevas ? ` · ${r.fotos_nuevas} fotos nuevas` : ""}
          ${r.errores.length ? `<br/>⚠ ${r.errores.map(esc).join("<br/>⚠ ")}` : ""}<br/>${botonesArchivo(r.archivos[0])}`;
      else $("resp-estado").innerHTML = textoUltimoRespaldo();
    } catch (e) {
      $("resp-estado").innerHTML = `⚠ No se pudo hacer el respaldo: ${esc(String(e))}`;
    } finally {
      b.disabled = false;
    }
  });
}

/** Al abrir el programa: si pasó una semana desde el último respaldo, lo hace solo. */
function respaldoAutomatico() {
  if (local.get("respaldo_auto", "1") !== "1" || !local.get("carpeta_respaldo")) return;
  const u = local.get("respaldo_ultimo");
  const dias = u ? (Date.now() - new Date(u.replace(" ", "T")).getTime()) / 86400000 : 999;
  if (dias < 7) return;
  setTimeout(async () => {
    try {
      const r = await hacerRespaldo({ silencioso: true });
      if (r) toast("Se hizo el respaldo semanal en tu nube");
    } catch (e) {
      console.error("Respaldo automático:", e);
      toast("No se pudo hacer el respaldo semanal: revisá Configuración → Respaldo", true);
    }
  }, 20000);
}

// ---------- PORTAL DE INQUILINOS (lado oficina) ----------

const portal = { estado: null, accesos: [], accesosProp: [], pagos: [], reclamos: [], avisos: [], tab: "pagos" };
const ESTADOS_RECLAMO = [["nuevo", "Nuevo"], ["recibido", "Recibido"], ["en_arreglo", "En arreglo"], ["resuelto", "Resuelto"]];

/** Código secreto de 32 letras/números para el link de cada inquilino. */
function nuevoCodigoPortal() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => abc[x % abc.length]).join("");
}
const linkPortal = (token) => `${(cfg("portal_url") || "").replace(/\/?$/, "/")}#t=${token}`;
const linkPortalPropietario = (token) => `${(cfg("portal_url") || "").replace(/\/?$/, "/")}#p=${token}`;

/** "Octubre 2026, Noviembre 2026" → ["2026-10", "2026-11"] */
function periodosDesdeTexto(txt) {
  const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return String(txt || "")
    .toLowerCase()
    .split(",")
    .map((p) => {
      const m = p.trim().match(/^([a-záéíóú]+)\s+(\d{4})/);
      const i = m ? meses.indexOf(m[1]) : -1;
      return i >= 0 ? `${m[2]}-${String(i + 1).padStart(2, "0")}` : null;
    })
    .filter(Boolean);
}

async function cargarPortal() {
  portal.estado = await invoke("estado_seguridad").catch(() => null);
  if (!portal.estado?.seguridad_activa || !portal.estado?.portal_tablas) return;
  const [accesos, pagos, reclamos, avisos] = await Promise.all(["accesos", "pagos", "reclamos", "avisos"].map((q) => invoke("portal_listar", { que: q }).catch(() => [])));
  const accesosProp = portal.estado.portal_propietarios ? await invoke("portal_listar", { que: "accesos_prop" }).catch(() => []) : [];
  Object.assign(portal, { accesos, accesosProp, pagos, reclamos, avisos });
  badgePortal();
}
function badgePortal() {
  const n = portal.pagos.filter((p) => p.estado === "pendiente").length + portal.reclamos.filter((r) => r.estado === "nuevo").length;
  $("badge-portal").textContent = n;
  $("badge-portal").classList.toggle("hidden", !n);
}
$("portal-refrescar").addEventListener("click", async () => {
  await cargarPortal();
  renderPortal(false);
});

const inquilinoNombre = (id) => byId(state.inquilinos, id)?.nombre || "(inquilino)";
const propietarioNombre = (id) => byId(state.propietarios, id)?.nombre || "(propietario)";
const contratoTxt = (id) => {
  const c = byId(state.contratos, id);
  return c ? `${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}` : "";
};

async function renderPortal(recargar = true) {
  const body = $("portal-body");
  if (recargar) {
    body.innerHTML = '<p class="hint">Cargando…</p>';
    await cargarPortal();
  }
  const e = portal.estado || {};
  if (!e.seguridad_activa || !e.portal_tablas) return renderPortalActivar(body, e);
  const pendP = portal.pagos.filter((p) => p.estado === "pendiente").length;
  const nuevosR = portal.reclamos.filter((r) => r.estado === "nuevo").length;
  const tabs = [
    ["pagos", `Pagos informados${pendP ? ` (${pendP})` : ""}`],
    ["reclamos", `Reclamos${nuevosR ? ` (${nuevosR})` : ""}`],
    ["avisos", "Avisos"],
    ["links", "Links de inquilinos"],
    ["propietarios", "Portal de propietarios"],
  ];
  body.innerHTML = `<div class="tabs" id="portal-tabs">${tabs.map(([k, l]) => `<button class="tab ${portal.tab === k ? "active" : ""}" data-ptab="${k}">${l}</button>`).join("")}</div>
    <div id="portal-tab-body"></div>`;
  const tb = $("portal-tab-body");
  if (portal.tab === "pagos") tb.innerHTML = portalPagosHtml();
  if (portal.tab === "reclamos") tb.innerHTML = portalReclamosHtml();
  if (portal.tab === "avisos") tb.innerHTML = portalAvisosHtml();
  if (portal.tab === "links") tb.innerHTML = portalLinksHtml();
  if (portal.tab === "propietarios") tb.innerHTML = portalPropietariosHtml();
}

function portalPropietariosHtml() {
  if (!portal.estado?.portal_propietarios)
    return `<div class="panel portal-activar"><h3>Activar el Portal de propietarios (una sola vez)</h3>
      <p class="hint">Cada propietario entra con su link personal y ve sus propiedades, quién alquila, los cobros de cada mes, las liquidaciones (para descargar), los reclamos de los inquilinos con sus fotos y las fotos de la propiedad. Puede dejar un comentario en cada reclamo (por ejemplo «autorizo el arreglo») y vos lo ves acá en <b>Reclamos</b>. No ve el teléfono ni los datos personales del inquilino.</p>
      <ol class="portal-pasos"><li><b>Actualizar la base de datos</b>
        <p class="hint">Tocá <b>Copiar código</b>, entrá a <b>supabase.com</b> → tu proyecto → <b>SQL Editor</b> → <b>New query</b>, pegá con Ctrl+V y tocá <b>Run</b>. Tiene que decir <b>Success</b>. (Es el mismo código del portal, actualizado: se puede correr de nuevo sin problema.)</p>
        <button class="btn-secondary btn-sm" id="pp-copiar-sql">Copiar código</button> <button class="btn-primary btn-sm" id="pp-verificar">Ya lo corrí: verificar</button></li></ol></div>`;
  const conInmuebles = new Map();
  for (const i of state.inmuebles) if (i.propietario_id && !conInmuebles.has(i.propietario_id)) conInmuebles.set(i.propietario_id, []);
  for (const i of state.inmuebles) if (i.propietario_id) conInmuebles.get(i.propietario_id).push(i);
  const filas = [...conInmuebles.entries()]
    .map(([id, inms]) => [byId(state.propietarios, id), inms])
    .filter(([p]) => p)
    .sort((a, b) => String(a[0].nombre).localeCompare(String(b[0].nombre)))
    .map(([p, inms]) => {
      const acc = portal.accesosProp.find((a) => a.propietario_id === p.id && a.activo);
      const estado = acc
        ? `<span class="pill pill-ok">Con link</span><span class="sub-line">${acc.ultimo_acceso ? `Entró ${new Date(acc.ultimo_acceso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Todavía no entró"}</span>`
        : '<span class="pill pill-gris">Sin link</span>';
      return `<tr><td><b>${esc(p.nombre)}</b><span class="sub-line">${esc(p.telefono || "sin teléfono")}</span></td>
        <td>${inms.map((i) => `${codHtml(i.codigo)}${esc(i.direccion)}${i.piso_depto ? " " + esc(i.piso_depto) : ""}`).join("<br/>")}</td><td>${estado}</td>
        <td class="actions"><button class="btn-whatsapp btn-sm" data-lp-enviar="${p.id}">${ICONO_WA} ${acc ? "Reenviar link" : "Enviar link"}</button>
        ${acc ? `<button class="btn-link" data-lp-copiar="${p.id}">Copiar link</button><button class="btn-link peligro" data-lp-renovar="${p.id}" title="El link anterior deja de funcionar">Cambiar link</button>` : `<button class="btn-link" data-lp-copiar="${p.id}">Copiar link</button>`}</td></tr>`;
    });
  return `<p class="hint">Cada propietario entra con su <b>link personal</b> y ve: sus propiedades y quién las alquila, el alquiler actual y los próximos aumentos, qué meses ya se cobraron, sus liquidaciones (para descargar), los <b>reclamos y fotos</b> que mandan los inquilinos (puede dejar un comentario, que ves en <b>Reclamos</b>) y las fotos de la propiedad. No ve el teléfono ni los datos personales del inquilino. Para mandarles novedades usá <b>Avisos</b> → «Para: propietarios».</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Propietario</th><th>Inmuebles</th><th>Portal</th><th></th></tr></thead><tbody>${filas.join("") || vacio(4, "No hay propietarios con inmuebles")}</tbody></table></div>`;
}

function portalPagosHtml() {
  const filas = portal.pagos.map((p) => {
    const est = p.estado === "pendiente" ? '<span class="pill pill-warning">Pendiente</span>' : p.estado === "confirmado" ? '<span class="pill pill-ok">Confirmado</span>' : '<span class="pill pill-danger">Rechazado</span>';
    return `<tr><td>${fmtDate(String(p.creado).slice(0, 10))}<span class="sub-line">${esc(new Date(p.creado).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }))}</span></td>
      <td><b>${esc(inquilinoNombre(p.inquilino_id))}</b><span class="sub-line">${contratoTxt(p.contrato_id)}</span></td>
      <td>${esc(p.periodos || "")}<span class="sub-line">${esc(p.metodo || "")} · pagó ${fmtDate(p.fecha)}</span>${p.nota ? `<span class="sub-line">“${esc(p.nota)}”</span>` : ""}</td>
      <td class="num"><b>${money(p.monto)}</b></td>
      <td>${est}${p.respuesta ? `<span class="sub-line">${esc(p.respuesta)}</span>` : ""}</td>
      <td class="actions"><button class="btn-link" data-pp-ver="${p.id}">Comprobante</button>${p.estado === "pendiente" ? `<button class="btn-primary btn-sm" data-pp-cobrar="${p.id}">Registrar cobro</button><button class="btn-link peligro" data-pp-rechazar="${p.id}">Rechazar</button>` : ""}</td></tr>`;
  });
  return `<p class="hint">Cuando un inquilino informa un pago desde el portal aparece acá. Revisá el comprobante y tocá <b>Registrar cobro</b>: se abre el cobro con los meses y la fecha cargados, y al inquilino le aparece confirmado.</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Informado</th><th>Inquilino</th><th>Qué pagó</th><th class="num">Importe</th><th>Estado</th><th></th></tr></thead><tbody>${filas.join("") || vacio(6, "Todavía no hay pagos informados")}</tbody></table></div>`;
}

function portalReclamosHtml() {
  const filas = portal.reclamos.map(
    (r) => `<tr><td>${fmtDate(String(r.creado).slice(0, 10))}</td>
      <td><b>${esc(inquilinoNombre(r.inquilino_id))}</b><span class="sub-line">${contratoTxt(r.contrato_id)}</span></td>
      <td><b>${esc(r.titulo)}</b><span class="sub-line" style="white-space:normal">${esc(r.descripcion || "")}</span></td>
      <td><select data-rec-estado="${r.id}">${ESTADOS_RECLAMO.map(([v, l]) => `<option value="${v}" ${r.estado === v ? "selected" : ""}>${l}</option>`).join("")}</select></td>
      <td><input type="text" data-rec-resp="${r.id}" value="${esc(r.respuesta || "")}" placeholder="Respuesta que ven el inquilino y el propietario" style="min-width:220px" />${r.comentario_propietario ? `<span class="sub-line comentario-prop" style="white-space:normal">🏠 <b>Propietario:</b> ${esc(r.comentario_propietario)}${r.comentario_propietario_fecha ? ` <small>(${fmtDate(String(r.comentario_propietario_fecha).slice(0, 10))})</small>` : ""}</span>` : ""}</td>
      <td class="actions"><button class="btn-link" data-rec-foto="${r.id}">Foto</button><button class="btn-primary btn-sm" data-rec-guardar="${r.id}">Guardar</button></td></tr>`
  );
  return `<p class="hint">El estado y la respuesta que guardes los ve el inquilino en su portal (y el propietario, si tiene link). Lo que comenta el propietario aparece debajo de la respuesta con 🏠.</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha</th><th>Inquilino</th><th>Reclamo</th><th>Estado</th><th>Respuesta</th><th></th></tr></thead><tbody>${filas.join("") || vacio(6, "No hay reclamos")}</tbody></table></div>`;
}

function portalAvisosHtml() {
  const conLink = [...new Set(portal.accesos.filter((a) => a.activo).map((a) => a.inquilino_id))];
  const propsConLink = [...new Set(portal.accesosProp.filter((a) => a.activo).map((a) => a.propietario_id))];
  const paraTxt = (a) => (a.para === "propietarios" ? (a.propietario_id ? `🏠 ${esc(propietarioNombre(a.propietario_id))}` : "🏠 Todos los propietarios") : a.inquilino_id ? esc(inquilinoNombre(a.inquilino_id)) : "Todos los inquilinos");
  const filas = portal.avisos.map(
    (a) => `<tr><td>${fmtDate(String(a.creado).slice(0, 10))}</td><td><b>${esc(a.titulo)}</b><span class="sub-line" style="white-space:normal">${esc(a.texto || "")}</span></td>
      <td>${paraTxt(a)}</td><td>${a.activo ? '<span class="pill pill-ok">Visible</span>' : '<span class="pill pill-gris">Oculto</span>'}</td>
      <td class="actions"><button class="btn-link" data-aviso-toggle="${a.id}" data-activo="${a.activo ? 1 : 0}">${a.activo ? "Ocultar" : "Mostrar"}</button></td></tr>`
  );
  return `<div class="panel" style="padding:16px;margin-bottom:14px"><h3 style="margin-top:0">Nuevo aviso</h3>
      <div class="form-grid">
        <div class="form-field"><label>Título</label><input type="text" id="av-titulo" placeholder="Ej.: Corte de agua el martes" /></div>
        <div class="form-field"><label>Para</label><select id="av-para"><optgroup label="Inquilinos"><option value="">Todos los inquilinos</option>${conLink
          .map((id) => [id, inquilinoNombre(id)])
          .sort((a, b) => a[1].localeCompare(b[1]))
          .map(([id, n]) => `<option value="${id}">${esc(n)}</option>`)
          .join("")}</optgroup>${
          portal.estado?.portal_propietarios
            ? `<optgroup label="Propietarios"><option value="P">Todos los propietarios</option>${propsConLink
                .map((id) => [id, propietarioNombre(id)])
                .sort((a, b) => a[1].localeCompare(b[1]))
                .map(([id, n]) => `<option value="p:${id}">${esc(n)}</option>`)
                .join("")}</optgroup>`
            : ""
        }</select></div>
        <div class="form-field full"><label>Texto</label><textarea id="av-texto" placeholder="Aparece arriba de todo en el portal"></textarea></div>
      </div><button class="btn-primary" id="av-crear">Publicar aviso</button></div>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Fecha</th><th>Aviso</th><th>Para</th><th>Estado</th><th></th></tr></thead><tbody>${filas.join("") || vacio(5, "No hay avisos")}</tbody></table></div>`;
}

function portalLinksHtml() {
  const activos = contratosActivos();
  const porInq = new Map();
  for (const c of activos) if (!porInq.has(c.inquilino_id)) porInq.set(c.inquilino_id, c);
  const filas = [...porInq.values()]
    .sort((a, b) => String(a.inquilino_nombre).localeCompare(String(b.inquilino_nombre)))
    .map((c) => {
      const acc = portal.accesos.find((a) => a.inquilino_id === c.inquilino_id && a.activo);
      const estado = acc
        ? `<span class="pill pill-ok">Con link</span><span class="sub-line">${acc.ultimo_acceso ? `Entró ${new Date(acc.ultimo_acceso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "Todavía no entró"}</span>`
        : '<span class="pill pill-gris">Sin link</span>';
      return `<tr><td><b>${esc(c.inquilino_nombre)}</b><span class="sub-line">${esc(c.inquilino_telefono || "sin teléfono")}</span></td><td>${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}</td><td>${estado}</td>
        <td class="actions"><button class="btn-whatsapp btn-sm" data-pl-enviar="${c.inquilino_id}">${ICONO_WA} ${acc ? "Reenviar link" : "Enviar link"}</button>
        ${acc ? `<button class="btn-link" data-pl-copiar="${c.inquilino_id}">Copiar link</button><button class="btn-link peligro" data-pl-renovar="${c.inquilino_id}" title="El link anterior deja de funcionar">Cambiar link</button>` : ""}</td></tr>`;
    });
  return `<p class="hint">Cada inquilino entra con su <b>link personal</b>. Mandáselo por WhatsApp con <b>Enviar link</b>. Si alguien lo comparte o se va, tocá <b>Cambiar link</b>: el anterior deja de funcionar.</p>
    <div class="table-wrap"><table class="data-table"><thead><tr><th>Inquilino</th><th>Inmueble</th><th>Portal</th><th></th></tr></thead><tbody>${filas.join("") || vacio(4, "No hay contratos activos")}</tbody></table></div>`;
}

async function renderPortalActivar(body, e) {
  body.innerHTML = `<div class="panel portal-activar">
    <h3>Activar el Portal de inquilinos (una sola vez)</h3>
    <p class="hint">Al activarlo, la base de datos queda <b>protegida</b>: la clave pública que viene en el instalador ya no puede leer nada, y cada inquilino sólo ve lo suyo con su link personal.</p>
    <ol class="portal-pasos">
      <li class="${e.clave_oficina ? "hecho" : ""}"><b>Clave de la oficina en esta PC</b> ${e.clave_oficina ? "✓ cargada" : ""}
        ${e.clave_oficina ? "" : `<p class="hint">En <b>supabase.com</b> → tu proyecto → <b>Project Settings</b> → <b>API Keys</b> → pestaña <b>Legacy API keys</b> → <b>service_role</b> → <b>Reveal</b> → <b>Copy</b>. Pegala acá (queda sólo en esta PC, no la compartas):</p>
        <div class="carpeta-fila"><input type="password" id="pa-clave" placeholder="eyJ…" style="min-width:360px" /><button class="btn-primary btn-sm" id="pa-clave-guardar">Guardar clave</button></div>`}</li>
      <li class="${e.seguridad_activa ? "hecho" : ""}"><b>Activar en la base de datos</b> ${e.seguridad_activa ? "✓" : ""}
        <p class="hint">Tocá <b>Copiar código</b>, entrá a <b>supabase.com</b> → tu proyecto → <b>SQL Editor</b> → <b>New query</b>, pegá con Ctrl+V y tocá <b>Run</b>. Tiene que decir <b>Success</b>.</p>
        <button class="btn-secondary btn-sm" id="pa-copiar" ${e.clave_oficina ? "" : "disabled"}>Copiar código</button> <button class="btn-primary btn-sm" id="pa-verificar">Ya lo corrí: verificar</button></li>
      <li><b>En la otra PC</b>: al abrir el programa te va a pedir la misma clave de la oficina. Pegala una vez y listo.</li>
    </ol>
    ${e.clave_oficina ? "" : '<p class="hint"><b>Importante:</b> primero cargá la clave (paso 1). Si activás la base antes, el programa te la va a pedir para poder entrar.</p>'}
  </div>`;
  $("pa-clave-guardar")?.addEventListener("click", async () => {
    try {
      await invoke("guardar_clave_oficina", { clave: $("pa-clave").value });
      toast("Clave de la oficina guardada en esta PC");
      renderPortal();
    } catch (err) {
      toast(String(err), true);
    }
  });
  $("pa-copiar")?.addEventListener("click", async () => {
    const sql = await (await fetch("portal-activar.sql")).text();
    await copiarTexto(sql);
    toast("Código copiado: pegalo en el SQL Editor de Supabase y tocá Run");
  });
  $("pa-verificar")?.addEventListener("click", async () => {
    await renderPortal();
    if (portal.estado?.seguridad_activa && portal.estado?.portal_tablas) toast("¡Portal activado!");
    else toast("Todavía no se ve activado. Revisá que haya dicho Success y esperá unos segundos.", true);
  });
}

$("portal-body").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.ptab) {
    portal.tab = b.dataset.ptab;
    return renderPortal(false);
  }
  // --- pagos informados ---
  if (b.dataset.ppVer) {
    const img = await invoke("portal_imagen", { que: "pagos", id: Number(b.dataset.ppVer) }).catch(() => null);
    if (!img) return toast("Este pago no tiene comprobante adjunto");
    openPrint(`<div style="padding:10px;max-width:900px"><img src="${img}" style="max-width:100%;display:block"></div>`, { titulo: "Comprobante informado" });
  }
  if (b.dataset.ppCobrar) {
    const p = portal.pagos.find((x) => x.id === Number(b.dataset.ppCobrar));
    if (!p) return;
    const pers = periodosDesdeTexto(p.periodos);
    abrirCobro(p.contrato_id, pers.length ? pers : null, {
      fecha: p.fecha, metodo: p.metodo, notas: p.nota ? `Informado por el portal: ${p.nota}` : "",
      onRegistrado: async (pagoId) => {
        await invoke("portal_actualizar", { que: "pagos", id: p.id, cambios: { estado: "confirmado", pago_id: pagoId, respuesta: "Pago confirmado. ¡Gracias!", revisado: usuarioNombre() } });
        await cargarPortal();
        if ($("view-portal").classList.contains("active")) renderPortal(false);
      },
    });
  }
  if (b.dataset.ppRechazar) {
    const motivo = prompt("Motivo (lo ve el inquilino):", "No encontramos la transferencia. Por favor comunicate con nosotros.");
    if (motivo === null) return;
    await call("portal_actualizar", { que: "pagos", id: Number(b.dataset.ppRechazar), cambios: { estado: "rechazado", respuesta: motivo, revisado: usuarioNombre() } });
    await renderPortal();
  }
  // --- reclamos ---
  if (b.dataset.recFoto) {
    const img = await invoke("portal_imagen", { que: "reclamos", id: Number(b.dataset.recFoto) }).catch(() => null);
    if (!img) return toast("Este reclamo no tiene foto");
    openPrint(`<div style="padding:10px;max-width:900px"><img src="${img}" style="max-width:100%;display:block"></div>`, { titulo: "Foto del reclamo" });
  }
  if (b.dataset.recGuardar) {
    const id = Number(b.dataset.recGuardar);
    await call("portal_actualizar", {
      que: "reclamos", id,
      cambios: { estado: document.querySelector(`[data-rec-estado="${id}"]`).value, respuesta: document.querySelector(`[data-rec-resp="${id}"]`).value.trim() || null, actualizado: new Date().toISOString() },
    });
    toast("Reclamo actualizado: el inquilino ya lo ve");
    await renderPortal();
  }
  // --- avisos ---
  if (b.id === "av-crear") {
    const titulo = $("av-titulo").value.trim();
    if (!titulo) return toast("Escribí el título del aviso", true);
    const para = $("av-para").value;
    const aProp = para === "P" || para.startsWith("p:");
    await call("portal_crear_aviso", {
      titulo, texto: $("av-texto").value,
      inquilinoId: !aProp && para ? Number(para) : null,
      para: aProp ? "propietarios" : "inquilinos",
      propietarioId: para.startsWith("p:") ? Number(para.slice(2)) : null,
    });
    toast("Aviso publicado en el portal");
    await renderPortal();
  }
  if (b.dataset.avisoToggle) {
    await call("portal_actualizar", { que: "avisos", id: Number(b.dataset.avisoToggle), cambios: { activo: b.dataset.activo !== "1" } });
    await renderPortal();
  }
  // --- links de propietarios ---
  if (b.id === "pp-copiar-sql") {
    await copiarTexto(await (await fetch("portal-activar.sql")).text());
    return toast("Código copiado: pegalo en el SQL Editor de Supabase y tocá Run");
  }
  if (b.id === "pp-verificar") {
    await renderPortal();
    return portal.estado?.portal_propietarios ? toast("¡Portal de propietarios activado!") : toast("Todavía no se ve activado. Revisá que haya dicho Success y esperá unos segundos.", true);
  }
  const propId = Number(b.dataset.lpEnviar || b.dataset.lpCopiar || b.dataset.lpRenovar || 0);
  if (propId) {
    const renovar = !!b.dataset.lpRenovar;
    if (renovar && !confirm("¿Cambiar el link? El link anterior deja de funcionar y hay que mandarle el nuevo.")) return;
    const token = await call("portal_crear_acceso_propietario", { propietarioId: propId, token: nuevoCodigoPortal(), renovar });
    const link = linkPortalPropietario(token);
    const p = byId(state.propietarios, propId);
    if (b.dataset.lpCopiar) {
      await copiarTexto(link);
      toast("Link copiado");
    } else {
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(p?.nombre || ""), link };
      await enviarWhatsapp({ telefono: p?.telefono, nombre: p?.nombre, contrato_id: null, tipo: "mensaje", referencia: "portal_propietario", mensaje: completarPlantilla(cfg("plantilla_portal_propietario"), datos) });
    }
    await cargarPortal();
    return renderPortal(false);
  }
  // --- links ---
  const inqId = Number(b.dataset.plEnviar || b.dataset.plCopiar || b.dataset.plRenovar || 0);
  if (inqId) {
    const renovar = !!b.dataset.plRenovar;
    if (renovar && !confirm("¿Cambiar el link? El link anterior deja de funcionar y hay que mandarle el nuevo.")) return;
    const token = await call("portal_crear_acceso", { inquilinoId: inqId, token: nuevoCodigoPortal(), renovar });
    const link = linkPortal(token);
    if (b.dataset.plCopiar) {
      await copiarTexto(link);
      toast("Link copiado");
    } else {
      const c = contratosActivos().find((x) => x.inquilino_id === inqId);
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(c?.inquilino_nombre || inquilinoNombre(inqId)), link };
      await enviarWhatsapp({ telefono: c?.inquilino_telefono, nombre: c?.inquilino_nombre, contrato_id: c?.id ?? null, tipo: "mensaje", referencia: "portal", mensaje: completarPlantilla(cfg("plantilla_portal"), datos) });
    }
    await cargarPortal();
    renderPortal(false);
  }
});


// ---------- HONORARIOS ALQUILERES ----------
//
// Cada honorario es un «plan» (pago único o en cuotas, con vencimientos).
// Cada cobro de una cuota emite un recibo de honorarios con numeración
// propia. Las cuotas que vencen avisan (número en el menú + lista arriba).

let honorarios = [];
let honorariosPlanes = [];
const CONCEPTOS_HONORARIOS = [
  ["celebracion", "Honorarios por celebración de contrato de locación"],
  ["renovacion", "Honorarios por renovación de contrato de locación"],
  ["administracion", "Honorarios por administración"],
  ["otro", "Otro concepto"],
];
const QUIEN_TXT = { inquilino: "Inquilino", propietario: "Propietario", otro: "Otro" };

/** Meses de un contrato (01/07/2026 al 30/06/2028 = 24). */
function plazoMeses(c) {
  let n = mesesEntre(c.fecha_inicio.slice(0, 7), c.fecha_fin.slice(0, 7)) + 1;
  if (Number(c.fecha_fin.slice(8, 10)) <= Number(c.fecha_inicio.slice(8, 10))) n -= 1;
  return Math.max(1, n);
}
/** "2026-11-10" + n meses (mismo día, o el último del mes). */
function sumarMesesFecha(iso, n) {
  const per = sumarMeses(iso.slice(0, 7), n);
  return vencimientoDe(per, Number(iso.slice(8, 10)));
}
const redondear2 = (n) => Math.round(n * 100) / 100;

/** Cuotas pendientes de todos los planes, con su plan. */
function cuotasPendientes() {
  return honorariosPlanes
    .flatMap((p) => (p.cuotas || []).filter((c) => !c.recibo_id).map((c) => ({ plan: p, cuota: c })))
    .sort((a, b) => String(a.cuota.vence).localeCompare(String(b.cuota.vence)));
}

async function cargarHonorarios() {
  [honorarios, honorariosPlanes] = await Promise.all([call("get_honorarios").catch(() => []), invoke("get_honorarios_planes").catch(() => [])]);
  const hoy = hoyIso();
  const dias = Number(cfg("aviso_dias_antes") || 5);
  const n = cuotasPendientes().filter((x) => diasEntre(hoy, x.cuota.vence) <= dias).length;
  $("badge-honorarios").textContent = n;
  $("badge-honorarios").classList.toggle("hidden", !n);
}

async function renderHonorarios() {
  await cargarHonorarios();
  // --- cuotas a cobrar ---
  const hoy = hoyIso();
  const pend = cuotasPendientes();
  $("honorarios-cuotas").innerHTML = pend.length
    ? `<div class="panel" style="padding:14px 16px;margin-bottom:16px"><h3 style="margin:0 0 10px">Cuotas a cobrar</h3>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Vence</th><th>Quién paga</th><th>Concepto</th><th>Cuota</th><th class="num">Importe</th><th></th></tr></thead><tbody>${pend
        .map(({ plan: p, cuota: c }) => {
          const d = diasEntre(hoy, c.vence);
          const pill = d < 0 ? `<span class="pill pill-danger">vencida hace ${-d} días</span>` : d <= Number(cfg("aviso_dias_antes") || 5) ? `<span class="pill pill-warning">${diasTexto(d)}</span>` : "";
          const ctr = p.contrato_id ? byId(state.contratos, p.contrato_id) : null;
          const enviado = ultimoAviso(p.contrato_id ?? null, "honorarios", `cuota:${p.id}:${c.n}`);
          return `<tr><td>${fmtDate(c.vence)} ${pill}</td><td><b>${esc(p.pagador_nombre)}</b><span class="sub-line">${esc(QUIEN_TXT[p.pagador_tipo] || "")}${ctr ? ` · ${codHtml(ctr.inmueble_codigo)}${esc(ctr.inmueble_direccion)}` : ""}</span></td>
            <td>${esc(p.concepto)}</td><td>${c.n} de ${(p.cuotas || []).length}</td><td class="num"><b>${money(c.monto)}</b></td>
            <td class="actions">${enviado ? `<span class="aviso-enviado">✓ Avisado ${fmtDate(enviado.fecha)}</span>` : ""}<button class="btn-whatsapp btn-sm" data-hc-avisar="${p.id}:${c.n}">${ICONO_WA} Avisar</button><button class="btn-primary btn-sm" data-hc-cobrar="${p.id}:${c.n}">Cobrar</button><button class="btn-link peligro" data-hc-borrar="${p.id}">Eliminar</button></td></tr>`;
        })
        .join("")}</tbody></table></div></div>`
    : "";
  // --- recibos ---
  const sel = $("filtro-honorarios-mes");
  const meses = [...new Set(honorarios.map((h) => h.fecha.slice(0, 7)))].sort().reverse();
  const elegido = sel.value || "";
  sel.innerHTML = `<option value="">Todos los meses</option>` + meses.map((m) => `<option value="${m}" ${m === elegido ? "selected" : ""}>${periodoTitulo(m)}</option>`).join("");
  const lista = honorarios.filter((h) => !elegido || h.fecha.startsWith(elegido));
  $("honorarios-total").innerHTML = lista.length ? `Total cobrado: <b>${money(lista.reduce((a, h) => a + Number(h.monto || 0), 0))}</b>` : "";
  $("tbl-honorarios").innerHTML = lista.length
    ? lista
        .map((h) => {
          const c = h.contrato_id ? byId(state.contratos, h.contrato_id) : null;
          const plan = h.plan_id ? honorariosPlanes.find((p) => p.id === h.plan_id) : null;
          const nCuotas = plan ? (plan.cuotas || []).length : 0;
          return `<tr><td><b>${esc(h.numero)}</b></td><td>${fmtDate(h.fecha)}</td>
          <td><b>${esc(h.pagador_nombre)}</b><span class="sub-line">${esc(QUIEN_TXT[h.pagador_tipo] || "")}${c ? ` · ${codHtml(c.inmueble_codigo)}${esc(c.inmueble_direccion)}` : ""}</span></td>
          <td>${esc(h.concepto)}${nCuotas > 1 ? `<span class="sub-line">Cuota ${h.cuota} de ${nCuotas}</span>` : ""}</td>
          <td>${esc(h.metodo_pago || "-")}</td><td class="num"><b>${money(h.monto)}</b></td>
          <td class="actions"><button class="btn-link" data-hon-ver="${h.id}">Ver recibo</button><button class="btn-link peligro" data-hon-borrar="${h.id}">Anular</button></td></tr>`;
        })
        .join("")
    : vacio(7, "Todavía no hay recibos de honorarios");
  aplicarBusqueda("tbl-honorarios");
}
$("filtro-honorarios-mes").addEventListener("change", renderHonorarios);
$("btn-nuevo-honorario").addEventListener("click", () => abrirHonorario());
$("view-honorarios").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.honVer) verHonorario(honorarios.find((h) => h.id === Number(b.dataset.honVer)));
  if (b.dataset.honBorrar && confirm("¿Anular (eliminar) este recibo de honorarios? Si era una cuota, vuelve a quedar pendiente.")) {
    await call("eliminar_honorario", { id: Number(b.dataset.honBorrar) });
    toast("Recibo de honorarios anulado");
    renderHonorarios();
  }
  if (b.dataset.hcBorrar) {
    const plan = honorariosPlanes.find((p) => p.id === Number(b.dataset.hcBorrar));
    if (!plan) return;
    const total = (plan.cuotas || []).length;
    const cobradas = (plan.cuotas || []).filter((c) => c.recibo_id).length;
    const msg = `¿Eliminar el honorario "${plan.concepto}" de ${plan.pagador_nombre}?` +
      (total > 1 ? `\nSe borran las ${total - cobradas} cuota(s) pendientes de este plan.` : "") +
      (cobradas ? `\nLos ${cobradas} recibo(s) ya cobrados NO se borran (si hace falta, anulalos abajo).` : "");
    if (!confirm(msg)) return;
    await call("eliminar_honorario_plan", { id: plan.id });
    toast("Honorario eliminado");
    renderHonorarios();
    return;
  }
  const ref = b.dataset.hcCobrar || b.dataset.hcAvisar;
  if (ref) {
    const [pid, n] = ref.split(":").map(Number);
    const plan = honorariosPlanes.find((p) => p.id === pid);
    const cuota = plan?.cuotas.find((c) => c.n === n);
    if (!plan || !cuota) return;
    if (b.dataset.hcCobrar) cobrarCuotaHonorario(plan, cuota);
    else {
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(plan.pagador_nombre), cuota: `${cuota.n} de ${plan.cuotas.length}`, concepto: plan.concepto.toLowerCase(), vencimiento: fmtDate(cuota.vence), monto: money(cuota.monto) };
      if (await enviarWhatsapp({ telefono: plan.pagador_telefono, nombre: plan.pagador_nombre, contrato_id: plan.contrato_id ?? null, tipo: "honorarios", referencia: `cuota:${plan.id}:${cuota.n}`, mensaje: completarPlantilla(cfg("plantilla_honorarios_cuota"), datos) })) renderHonorarios();
    }
  }
});

/** Campos de forma de pago (reutiliza las opciones del cobro de alquileres). */
function formaPagoHtml(prefijo) {
  return `<div class="pago-opciones" id="${prefijo}-metodo-opc">
      <button type="button" class="pago-op activo" data-metodo="Efectivo">💵 Efectivo</button>
      <button type="button" class="pago-op" data-metodo="Transferencia">🏦 Transferencia</button>
      <button type="button" class="pago-op" data-metodo="Cheque">🧾 Cheque</button>
      <button type="button" class="pago-op" data-metodo="Otro">··· Otro</button>
    </div><div class="form-grid tres pago-detalle" id="${prefijo}-metodo-detalle"></div>`;
}
function activarFormaPago(prefijo) {
  const pintar = (m) => ($(`${prefijo}-metodo-detalle`).innerHTML = DETALLE_PAGO[m].map(([k, label, tipo, ph]) => `<div class="form-field"><label>${label}</label><input type="${tipo}" data-pago="${k}" placeholder="${esc(ph)}" /></div>`).join(""));
  $(`${prefijo}-metodo-opc`).addEventListener("click", (e) => {
    const b = e.target.closest("[data-metodo]");
    if (!b) return;
    document.querySelectorAll(`#${prefijo}-metodo-opc .pago-op`).forEach((x) => x.classList.toggle("activo", x === b));
    pintar(b.dataset.metodo);
  });
  pintar("Efectivo");
}
function leerFormaPagoDe(prefijo) {
  const m = document.querySelector(`#${prefijo}-metodo-opc .pago-op.activo`)?.dataset.metodo || "Efectivo";
  const d = {};
  document.querySelectorAll(`#${prefijo}-metodo-detalle [data-pago]`).forEach((i) => (d[i.dataset.pago] = i.value.trim()));
  return textoFormaPago(m, d);
}

/** Registra el cobro de una cuota y abre el recibo. */
async function registrarCobroCuota(plan, cuota, { fecha, monto, metodo, notas }) {
  const n = (plan.cuotas || []).length;
  const pagadoAntes = (plan.cuotas || []).filter((c) => c.recibo_id).reduce((a, c) => a + Number(c.monto || 0), 0);
  const saldo = redondear2(Number(plan.total) - pagadoAntes - monto);
  const h = await call("registrar_honorario", {
    honorario: {
      fecha, contrato_id: plan.contrato_id, pagador_tipo: plan.pagador_tipo, pagador_nombre: plan.pagador_nombre,
      pagador_dni: plan.pagador_dni, pagador_telefono: plan.pagador_telefono, concepto: plan.concepto,
      detalle: [plan.detalle, n > 1 ? `Cuota ${cuota.n} de ${n}` : ""].filter(Boolean).join(" — ") || null,
      monto, metodo_pago: metodo,
      notas: [notas, n > 1 ? (saldo > 0.009 ? `Saldo pendiente: ${money(saldo)}` : "Plan de honorarios cancelado.") : ""].filter(Boolean).join(" · ") || null,
      usuario: usuarioNombre(), plan_id: plan.id, cuota: cuota.n,
    },
  });
  toast(`Recibo de honorarios N° ${h.numero} guardado`);
  await renderHonorarios();
  setTimeout(() => verHonorario(h), 0);
}

function cobrarCuotaHonorario(plan, cuota) {
  openModal({
    title: `Cobrar cuota ${cuota.n} de ${plan.cuotas.length} — ${plan.pagador_nombre}`,
    size: "wide",
    saveLabel: "Registrar cobro y ver recibo",
    html: `<div class="form-grid">
      <div class="form-field full"><b>${esc(plan.concepto)}</b><span class="sub-line">Vence ${fmtDate(cuota.vence)}</span></div>
      <div class="form-field"><label>Fecha de pago</label><input type="date" id="hcc-fecha" value="${hoyIso()}" /></div>
      <div class="form-field"><label>Importe ($)</label><input type="number" step="any" id="hcc-monto" value="${esc(cuota.monto)}" /></div>
      <div class="form-field full"><label>Forma de pago</label>${formaPagoHtml("hcc")}</div>
      <div class="form-field full"><label>Observaciones</label><input type="text" id="hcc-notas" /></div></div>`,
    onMount: () => activarFormaPago("hcc"),
    onSave: async () => {
      const monto = Number($("hcc-monto").value || 0);
      if (!(monto > 0)) throw new Error("Escribí el importe");
      await registrarCobroCuota(plan, cuota, { fecha: $("hcc-fecha").value || hoyIso(), monto, metodo: leerFormaPagoDe("hcc"), notas: $("hcc-notas").value.trim() });
    },
  });
}

function abrirHonorario(contratoId = null) {
  const contratos = [...state.contratos].sort((a, b) => (a.estado === "activo" ? 0 : 1) - (b.estado === "activo" ? 0 : 1) || (b.numero || 0) - (a.numero || 0));
  const opcC = `<option value="">— Sin contrato —</option>` + contratos.map((c) => `<option value="${c.id}" ${c.id === contratoId ? "selected" : ""}>N° ${esc(c.numero ?? c.id)} · ${esc(etiquetaInmueble(c))} — ${esc(c.inquilino_nombre)}${c.estado !== "activo" ? ` (${esc(c.estado)})` : ""}</option>`).join("");
  let quien = "inquilino";
  let enCuotas = false;
  openModal({
    title: "Nuevo honorario",
    size: "xl",
    saveLabel: "Guardar",
    html: `<div class="form-grid" id="hon-form">
      <div class="form-field full"><label>Contrato</label><select id="hon-contrato">${opcC}</select></div>
      <div class="form-field full"><label>¿Quién paga?</label>
        <div class="pago-opciones" id="hon-quien" style="grid-template-columns:repeat(3,1fr)">
          <button type="button" class="pago-op activo" data-quien="inquilino">Inquilino</button>
          <button type="button" class="pago-op" data-quien="propietario">Propietario</button>
          <button type="button" class="pago-op" data-quien="otro">Otra persona</button>
        </div></div>
      <div class="form-field"><label>Nombre <span class="req">*</span></label><input type="text" id="hon-nombre" /></div>
      <div class="form-field"><label>DNI / CUIT</label><input type="text" id="hon-dni" /></div>
      <div class="form-field"><label>Teléfono (WhatsApp)</label><input type="text" id="hon-tel" /></div>
      <div class="form-field"><label>Concepto</label><select id="hon-concepto">${CONCEPTOS_HONORARIOS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("")}</select>
        <input type="text" id="hon-concepto-otro" class="hidden" placeholder="Escribí el concepto" style="margin-top:6px" /></div>
      <div class="form-field"><label>Importe total ($) <span class="req">*</span></label><input type="number" step="any" id="hon-total" placeholder="Escribí el importe" /></div>
      <div class="form-field"><label>Ayuda: calcular con %</label><div class="carpeta-fila"><input type="number" step="any" id="hon-pct" value="${esc(cfg("honorarios_porcentaje") || "5")}" style="width:80px" /><span>% del contrato</span><button type="button" class="btn-secondary btn-sm" id="hon-calcular">Calcular</button></div></div>
      <div class="form-field full"><label>Detalle (sale en el recibo)</label><input type="text" id="hon-detalle" placeholder="Opcional" /></div>
      <div class="form-section">¿Cómo lo paga?</div>
      <div class="form-field full"><div class="pago-opciones" id="hon-modo" style="grid-template-columns:repeat(2,1fr)">
        <button type="button" class="pago-op activo" data-modo="unico">Pago único</button>
        <button type="button" class="pago-op" data-modo="cuotas">En cuotas</button></div></div>
      <div class="form-field"><label id="hon-vence-lbl">Vence</label><input type="date" id="hon-vence" value="${hoyIso()}" /></div>
      <div class="form-field hidden" id="hon-n-wrap"><label>Cantidad de cuotas</label><input type="number" min="2" max="36" id="hon-n" value="3" /><small class="field-hint">Una por mes, desde la fecha de la primera</small></div>
      <div class="form-field full hidden" id="hon-cuotas-wrap"></div>
      <div class="form-section">Cobro</div>
      <div class="form-field full"><label class="login-recordar"><input type="checkbox" id="hon-cobrar" checked /> <span id="hon-cobrar-txt">Registrar el cobro ahora y emitir el recibo</span></label></div>
      <div class="form-field" id="hon-fpago-wrap"><label>Fecha de cobro</label><input type="date" id="hon-fecha" value="${hoyIso()}" /></div>
      <div class="form-field full" id="hon-metodo-wrap"><label>Forma de pago</label>${formaPagoHtml("hon")}</div>
      <div class="form-field full"><label>Observaciones</label><input type="text" id="hon-notas" /></div>
    </div>`,
    onMount: () => {
      const contrato = () => byId(state.contratos, Number($("hon-contrato").value));
      const completarPersona = () => {
        const c = contrato();
        if (!c || quien === "otro") return;
        const p = quien === "inquilino" ? byId(state.inquilinos, c.inquilino_id) : byId(state.propietarios, c.propietario_id);
        $("hon-nombre").value = p?.nombre || (quien === "inquilino" ? c.inquilino_nombre : c.propietario_nombre) || "";
        $("hon-dni").value = p?.cuit_cuil || p?.dni_cuit || "";
        $("hon-tel").value = p?.telefono || "";
      };
      const pintarCuotas = (desdeCero = true) => {
        $("hon-n-wrap").classList.toggle("hidden", !enCuotas);
        $("hon-cuotas-wrap").classList.toggle("hidden", !enCuotas);
        $("hon-vence-lbl").textContent = enCuotas ? "Vence la 1ª cuota" : "Vence";
        $("hon-cobrar-txt").textContent = enCuotas ? "Registrar ahora el cobro de la 1ª cuota y emitir el recibo" : "Registrar el cobro ahora y emitir el recibo";
        if (!enCuotas) return;
        const total = Number($("hon-total").value || 0);
        const n = Math.min(36, Math.max(2, Number($("hon-n").value || 2)));
        const base = Math.floor((total / n) * 100) / 100;
        const vence = $("hon-vence").value || hoyIso();
        const previos = desdeCero ? [] : [...document.querySelectorAll("#hon-cuotas-wrap tr[data-n]")].map((tr) => ({ vence: tr.querySelector("[data-c=vence]").value, monto: tr.querySelector("[data-c=monto]").value }));
        $("hon-cuotas-wrap").innerHTML = `<table class="cb-tabla"><thead><tr><th>Cuota</th><th>Vence</th><th>Importe ($)</th></tr></thead><tbody>${Array.from({ length: n }, (_, i) => {
          const m = i === n - 1 ? redondear2(total - base * (n - 1)) : base;
          const p = previos[i];
          return `<tr data-n="${i + 1}"><td><b>${i + 1}</b></td><td><input type="date" data-c="vence" value="${p?.vence || sumarMesesFecha(vence, i)}" /></td><td><input type="number" step="any" data-c="monto" value="${p?.monto || m}" /></td></tr>`;
        }).join("")}</tbody></table><small class="field-hint">Podés cambiar las fechas y los importes de cada cuota.</small>`;
      };
      $("hon-quien").addEventListener("click", (e) => {
        const b = e.target.closest("[data-quien]");
        if (!b) return;
        quien = b.dataset.quien;
        document.querySelectorAll("#hon-quien .pago-op").forEach((x) => x.classList.toggle("activo", x === b));
        if (quien === "otro") ["hon-nombre", "hon-dni", "hon-tel"].forEach((id) => ($(id).value = ""));
        completarPersona();
      });
      $("hon-modo").addEventListener("click", (e) => {
        const b = e.target.closest("[data-modo]");
        if (!b) return;
        enCuotas = b.dataset.modo === "cuotas";
        document.querySelectorAll("#hon-modo .pago-op").forEach((x) => x.classList.toggle("activo", x === b));
        pintarCuotas();
      });
      $("hon-calcular").addEventListener("click", () => {
        const c = contrato();
        if (!c) return toast("Elegí el contrato para calcular el porcentaje", true);
        const meses = plazoMeses(c);
        const total = Number(c.monto_inicial) * meses;
        const pct = Number($("hon-pct").value || 0);
        $("hon-total").value = redondear2((total * pct) / 100);
        $("hon-detalle").value = `${String(pct).replace(".", ",")}% del valor total del contrato (${money(c.monto_inicial)} × ${meses} meses = ${money(total)})`;
        pintarCuotas();
      });
      $("hon-total").addEventListener("input", () => pintarCuotas());
      $("hon-n").addEventListener("input", () => pintarCuotas());
      $("hon-vence").addEventListener("change", () => pintarCuotas());
      $("hon-concepto").addEventListener("change", () => $("hon-concepto-otro").classList.toggle("hidden", $("hon-concepto").value !== "otro"));
      $("hon-cobrar").addEventListener("change", (e) => {
        $("hon-fpago-wrap").classList.toggle("hidden", !e.target.checked);
        $("hon-metodo-wrap").classList.toggle("hidden", !e.target.checked);
      });
      $("hon-contrato").addEventListener("change", completarPersona);
      activarFormaPago("hon");
      completarPersona();
    },
    onSave: async () => {
      const tipo = $("hon-concepto").value;
      const concepto = tipo === "otro" ? $("hon-concepto-otro").value.trim() : CONCEPTOS_HONORARIOS.find(([k]) => k === tipo)[1];
      if (!concepto) throw new Error("Escribí el concepto");
      if (!$("hon-nombre").value.trim()) throw new Error("Falta el nombre de quien paga");
      const total = Number($("hon-total").value || 0);
      if (!(total > 0)) throw new Error("Escribí el importe total");
      const cuotas = enCuotas
        ? [...document.querySelectorAll("#hon-cuotas-wrap tr[data-n]")].map((tr) => ({ n: Number(tr.dataset.n), vence: tr.querySelector("[data-c=vence]").value, monto: Number(tr.querySelector("[data-c=monto]").value || 0) }))
        : [{ n: 1, vence: $("hon-vence").value || hoyIso(), monto: total }];
      const suma = redondear2(cuotas.reduce((a, c) => a + c.monto, 0));
      if (Math.abs(suma - total) > 0.01 && !confirm(`Las cuotas suman ${money(suma)} y el total es ${money(total)}. ¿Guardar igual?`)) return false;
      const plan = await call("crear_honorario_plan", {
        plan: {
          contrato_id: $("hon-contrato").value ? Number($("hon-contrato").value) : null, pagador_tipo: quien,
          pagador_nombre: $("hon-nombre").value.trim(), pagador_dni: $("hon-dni").value.trim() || null, pagador_telefono: $("hon-tel").value.trim() || null,
          concepto, detalle: $("hon-detalle").value.trim() || null, total, cuotas, notas: $("hon-notas").value.trim() || null, usuario: usuarioNombre(),
        },
      });
      if ($("hon-cobrar").checked) {
        await registrarCobroCuota(plan, cuotas[0], { fecha: $("hon-fecha").value || hoyIso(), monto: cuotas[0].monto, metodo: leerFormaPagoDe("hon"), notas: $("hon-notas").value.trim() });
      } else {
        toast(enCuotas ? `Plan de ${cuotas.length} cuotas guardado: te aviso cuando venza cada una` : "Honorario guardado: te aviso cuando venza");
        await renderHonorarios();
      }
    },
  });
}

function verHonorario(h) {
  if (!h) return;
  const c = h.contrato_id ? byId(state.contratos, h.contrato_id) : null;
  const ctx = c ? { ...c, inmueble_localidad: byId(state.inmuebles, c.inmueble_id)?.localidad } : null;
  const htmlDoc = htmlReciboHonorario(h, ctx, configCompleta());
  const nombre = `Honorarios_N${String(h.numero).padStart(6, "0")}_${(h.pagador_nombre || "").split(" ").slice(0, 2).join("_")}`;
  const sub = `Honorarios/${String(h.fecha).slice(0, 7)}`;
  openPrint(htmlDoc, {
    titulo: `Recibo de honorarios N° ${h.numero}`,
    apaisado: true,
    pdf: { nombre, subcarpeta: sub },
    whatsapp: async () => {
      const datos = { ...datosBaseMensaje(), nombre: primerNombre(h.pagador_nombre), recibo: h.numero, concepto: h.concepto.toLowerCase(), monto: money(h.monto) };
      await enviarWhatsappConPdf({
        htmlDoc, apaisado: true, nombrePdf: nombre, subcarpeta: sub,
        telefono: h.pagador_telefono, nombre: h.pagador_nombre, contrato_id: h.contrato_id,
        tipo: "honorarios", referencia: String(h.numero),
        mensaje: completarPlantilla(cfg("plantilla_honorarios"), datos),
      });
    },
  });
}
