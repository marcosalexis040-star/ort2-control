// ORT2 Control - app del terapeuta: ortesis en 3D, rutinas propuestas por IA, paro, Tobi y resumen de sesion.
// Seguridad: los limites se aplican aqui (y en el servidor) sin importar lo que proponga la IA.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { crearPierna } from "./pierna.js?v=1795919188";

const $ = (id) => document.getElementById(id);
const LIM = { flex: [-45, 20], inv: [-15, 20], vel: [0.5, 5], reps: [1, 20] };
const VEL_MANUAL = 2;
const acotar = (x, [a, b]) => Math.min(b, Math.max(a, x));
const grados = (x) => `${x > 0.5 ? "+" : ""}${Math.round(x)}°`;

// ------------------------------------------------------------------ estado
const S = { flex: 0, inv: 0, modo: "listo", plan: null, seg: 0, espera: 0, rep: 0, repsTotal: 0, paso: -1,
            rutina: null, mult: 4, man: { flex: 0, inv: 0 }, t: 0, enRutinaAlParo: false };
const sesion = { muestras: [], eventos: [], dolor: [], animo: [], avisos: [], rutina: null, repsHechas: 0, repsPlaneadas: 0 };
const evento = (tipo, detalle = "") => sesion.eventos.push({ t: +S.t.toFixed(1), tipo, detalle });

// ------------------------------------------------------------------ 3D
const caja3d = $("lienzo3d");
const ren = new THREE.WebGLRenderer({ antialias: true, alpha: true });   // fondo transparente: se ve el negatoscopio
ren.setPixelRatio(Math.min(devicePixelRatio, 2));
ren.setClearColor(0x000000, 0);
caja3d.appendChild(ren.domElement);
const escena = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(32, 1, 1, 6000);
const ctl = new OrbitControls(cam, ren.domElement);
ctl.enableDamping = true;
// pantallas tactiles: un dedo desplaza la pagina (no gira el modelo); dos dedos giran y acercan
if (matchMedia("(pointer: coarse)").matches) {
  ctl.touches = { ONE: -1, TWO: THREE.TOUCH.DOLLY_ROTATE };
  ren.domElement.style.touchAction = "pan-y";
}
escena.add(new THREE.HemisphereLight(0xe8f7fa, 0x24424a, 1.9));
const sol = new THREE.DirectionalLight(0xffffff, 1.6);
sol.position.set(250, 500, 350);
escena.add(sol);
const contra = new THREE.DirectionalLight(0x7fe3ec, 0.9);   // luz de contorno turquesa
contra.position.set(-300, 120, -400);
escena.add(contra);
const nodo = {};
let cin = null, centro = new THREE.Vector3(), radio = 250, pierna = null;

function tamano() {
  const w = caja3d.clientWidth, h = caja3d.clientHeight;
  ren.setSize(w, h);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
new ResizeObserver(tamano).observe(caja3d);

const giro = (eje, deg) => {
  const p = new THREE.Vector3(...eje.punto), d = new THREE.Vector3(...eje.dir).normalize();
  return new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)
    .multiply(new THREE.Matrix4().makeRotationAxis(d, THREE.MathUtils.degToRad(deg)))
    .multiply(new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
};
function localInv(inv, g) {   // interpola la tabla de 1 grado del mecanismo de inversion
  const [a0, a1] = cin.limites.inv;
  const x = acotar(inv, [a0, a1]), a = Math.min(Math.floor(x), a1 - 1), t = x - a;
  const A = cin.local_por_inv[a][g], B = cin.local_por_inv[a + 1][g];
  return new THREE.Matrix4().fromArray(A.map((v, i) => v + (B[i] - v) * t));
}
function posar(flex, inv) {
  if (!cin || !nodo.yugo) return;   // el modelo aun se esta cargando
  const rf = giro(cin.eje_flex, flex);
  nodo.yugo.matrix.copy(rf);
  nodo.pinon.matrix.copy(giro(cin.eje_pinon, flex * cin.eje_pinon.relacion));
  for (const g of ["pie", "palanca", "biela"]) nodo[g].matrix.copy(rf.clone().multiply(localInv(inv, g)));
  if (pierna?.grupo.visible) pierna.actualizar(nodo.pie.matrix);
}
function vista(nombre) {
  const dirs = { libre: [0.62, 0.42, 0.66], lado: [0, 0.08, 1], frente: [-1, 0.12, 0.02] };
  const d = new THREE.Vector3(...dirs[nombre]).normalize();
  const foco = centro.clone().add(new THREE.Vector3(0, -radio * 0.18, 0));   // deja aire abajo para los controles
  cam.position.copy(foco).addScaledVector(d, radio * (nombre === "libre" ? 3.6 : 4.1));
  ctl.target.copy(foco);
  ctl.update();
  document.querySelectorAll("#segVista button").forEach((b) => b.classList.toggle("activo", b.dataset.vista === nombre));
}
document.querySelectorAll("#segVista button").forEach((b) => (b.onclick = () => vista(b.dataset.vista)));

// ------------------------------------------------------------------ goniometros (la firma visual: como mide el terapeuta)
// Arco de 200 grados; zona permitida en gris, rango de la rutina en naranja y aguja con el angulo real.
function goniometro(el, { nombre, lo, hi, lim, sentidos }) {
  const W = 160, cx = 80, cy = 90, R = 54, A0 = 200, ang = (v) => (-A0 / 2 + ((v - lo) / (hi - lo)) * A0 - 90) * Math.PI / 180;
  const p = (v, r = R) => [cx + r * Math.cos(ang(v)), cy + r * Math.sin(ang(v))];
  const arco = (a, b, r = R) => { const [x1, y1] = p(a, r), [x2, y2] = p(b, r); return `M${x1} ${y1} A${r} ${r} 0 ${((b - a) / (hi - lo)) * A0 > 180 ? 1 : 0} 1 ${x2} ${y2}`; };
  const tics = [lim[0], 0, lim[1]].map((v) => { const [x, y] = p(v, R + 13); return `<text class="g-tic" x="${x}" y="${y + 3}" text-anchor="middle">${v > 0 ? "+" : ""}${v}</text>`; }).join("");
  el.innerHTML = `<svg viewBox="0 0 ${W} 138" role="img">
    <text class="g-nombre" x="${cx}" y="10" text-anchor="middle">${nombre}</text>
    <path class="g-limite" d="${arco(lim[0], lim[1])}" fill="none" stroke-width="10" stroke-linecap="round"/>
    <path class="g-banda" d="" fill="none" stroke-width="10" stroke-linecap="round" opacity="0"/>
    ${tics}
    <line class="g-aguja" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - R}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="5" fill="#fff"/>
    <text class="g-valor" x="${cx}" y="${cy + 30}" text-anchor="middle">0°</text>
    <text class="g-sentido" x="${cx}" y="${cy + 45}" text-anchor="middle">neutro</text></svg>`;
  const [banda, aguja, valor, sentido] = ["g-banda", "g-aguja", "g-valor", "g-sentido"].map((c) => el.querySelector("." + c));
  let antes = null;
  return (v, rango) => {
    const clave = `${Math.round(v * 2)}|${rango}`;
    if (clave === antes) return;
    antes = clave;
    const [x, y] = p(v, R - 4);
    aguja.setAttribute("x2", x); aguja.setAttribute("y2", y);
    valor.textContent = `${v > 0.5 ? "+" : ""}${Math.round(v)}°`;
    sentido.textContent = v > 0.5 ? sentidos[1] : v < -0.5 ? sentidos[0] : "neutro";
    if (rango) { banda.setAttribute("d", arco(rango[0], rango[1], R)); banda.setAttribute("opacity", "1"); }
    else banda.setAttribute("opacity", "0");
  };
}
const gonioFlex = goniometro($("gonioFlex"), { nombre: "Flexión", lo: -50, hi: 25, lim: LIM.flex, sentidos: ["plantar", "dorsiflexión"] });
const gonioInv = goniometro($("gonioInv"), { nombre: "Inversión", lo: -20, hi: 25, lim: LIM.inv, sentidos: ["eversión", "inversión"] });

async function cargar3d() {
  cin = await (await fetch("assets/cinematica.json")).json();
  const gltf = await new GLTFLoader().loadAsync("assets/ortesis.glb");
  escena.add(gltf.scene);
  gltf.scene.traverse((o) => { if (cin.composicion[o.name]) { nodo[o.name] = o; o.matrixAutoUpdate = false; } });
  const caja = new THREE.Box3().setFromObject(gltf.scene);
  caja.getCenter(centro);
  radio = caja.getSize(new THREE.Vector3()).length() / 2;
  tamano();
  vista("libre");
  try { pierna = await crearPierna(escena); } catch (e) { console.warn("Sin modelo de pierna:", e.message); }
  window.ORT2.pierna = pierna;
}

// ------------------------------------------------------------------ motor de rutinas (simulado)
function revisar(r) {   // segunda capa de seguridad (la primera esta en el servidor)
  return { ...r, pasos: r.pasos.map((p) => ({
    eje: p.eje === "inv" ? "inv" : "flex",
    min: acotar(Math.min(p.min, p.max), LIM[p.eje === "inv" ? "inv" : "flex"]),
    max: acotar(Math.max(p.min, p.max), LIM[p.eje === "inv" ? "inv" : "flex"]),
    vel: acotar(p.vel, LIM.vel), reps: Math.round(acotar(p.reps, LIM.reps)), pausa_s: acotar(p.pausa_s || 0, [0, 120]),
  })) };
}
function duracion(r) {
  return r.pasos.reduce((s, p) => s + (p.reps * 2 * (p.max - p.min)) / p.vel + p.pausa_s, 0);
}
function construirPlan(r) {
  const segs = [];
  r.pasos.forEach((p, i) => {
    segs.push({ tipo: "mover", eje: p.eje === "flex" ? "inv" : "flex", a: 0, vel: p.vel, paso: i });
    for (let k = 1; k <= p.reps; k++) {
      segs.push({ tipo: "mover", eje: p.eje, a: p.max, vel: p.vel, paso: i });
      segs.push({ tipo: "mover", eje: p.eje, a: p.min, vel: p.vel, paso: i, finRep: k });
    }
    if (p.pausa_s > 0) segs.push({ tipo: "esperar", s: p.pausa_s, paso: i });
  });
  segs.push({ tipo: "mover", eje: "flex", a: 0, vel: 2, paso: r.pasos.length - 1 });
  segs.push({ tipo: "mover", eje: "inv", a: 0, vel: 2, paso: r.pasos.length - 1 });
  return segs;
}
function mover(eje, a, delta) {
  a = acotar(a, LIM[eje]);
  const dif = a - S[eje];
  if (Math.abs(dif) <= delta) { S[eje] = a; return true; }
  S[eje] = acotar(S[eje] + Math.sign(dif) * delta, LIM[eje]);
  return false;
}
function cambiarModo(m) {
  S.modo = m;
  $("escenario").dataset.modo = m;
  const bp = $("btnPausa");
  bp.disabled = !(m === "rutina" || m === "pausa");
  bp.textContent = m === "pausa" ? (S.pausaPorDolor ? "Revisada, reanudar" : "Reanudar") : "Pausar";
  bp.classList.toggle("oculto", m === "paro");
  $("btnParo").classList.toggle("presionado", m === "paro");
  $("paroFlotante").classList.toggle("presionado", m === "paro");
  $("btnLiberar").classList.toggle("oculto", m !== "paro");
  const libre = m === "listo" || m === "manual" || m === "fin";
  $("manFlex").disabled = $("manInv").disabled = !libre;
  document.querySelectorAll(".btnIniciar").forEach((b) => (b.disabled = !libre));
}
function aviso(texto, tipo = "") {
  const a = $("aviso");
  a.className = "aviso" + (tipo ? " aviso-" + tipo : "");
  a.textContent = texto;
  a.classList.toggle("oculto", !texto);
}
function iniciarRutina(r) {
  S.rutina = r; S.plan = construirPlan(r); S.seg = 0; S.espera = 0; S.rep = 0; S.paso = 0;
  S.repsTotal = r.pasos.reduce((s, p) => s + p.reps, 0);
  sesion.rutina = r; sesion.repsPlaneadas += S.repsTotal;
  evento("inicio", r.nombre);
  aviso("");
  cambiarModo("rutina");
  tobiAuto(`empieza la rutina "${r.nombre}" de ${S.repsTotal} repeticiones`);
}
function alTerminarRep() {
  S.rep += 1; sesion.repsHechas += 1;
  if (S.rep < S.repsTotal && S.rep % 3 === 0) tobiAuto(`la paciente ya lleva ${S.rep} de ${S.repsTotal} repeticiones`);
}
async function terminar() {
  evento("fin", `${S.rep}/${S.repsTotal} repeticiones`);
  cambiarModo("fin");
  aviso("Rutina terminada. El resumen está en la pestaña Sesión.", "ok");
  tobiAuto("terminó la rutina completa, felicítala");
  sesion.dolorFinal = await chequeoDolor("despues");
  guardarEnHistorial();
}
function pausar(motivo) {
  if (S.modo !== "rutina") return;
  S.pausaPorDolor = /dolor|parar/i.test(motivo);
  evento("pausa", motivo); cambiarModo("pausa");
  aviso("En pausa: " + motivo + (S.pausaPorDolor ? ". Revisa a la paciente; al reanudar confirmas que un adulto la revisó." : ""));
}
function reanudar() {
  if (S.modo !== "pausa") return;
  evento("reanuda", S.pausaPorDolor ? "el terapeuta confirmó que revisó a la paciente" : "");
  S.pausaPorDolor = false;
  cambiarModo("rutina"); aviso("");
}

// ------------------------------------------------------------------ chequeo de dolor antes y despues (escala de caritas)
function chequeoDolor(momento) {
  const caja = $("chequeo");
  $("chequeoTitulo").textContent = momento === "antes" ? "Antes de empezar" : "¡Terminó la rutina!";
  $("chequeoTexto").textContent = momento === "antes" ? "Pregúntale a Sofi cuánto le duele el tobillo ahora." : "¿Y ahora, cuánto le duele?";
  caja.classList.remove("oculto");
  caja.querySelector("button").focus();
  return new Promise((ok) => {
    const cerrar = (v) => { caja.classList.add("oculto"); if (v != null) sesion.dolor.push({ t: +S.t.toFixed(1), valor: v, momento }); ok(v); };
    caja.querySelectorAll("[data-dolor]").forEach((b) => (b.onclick = () => cerrar(+b.dataset.dolor)));
    $("chequeoOmitir").onclick = () => cerrar(null);
  });
}

// ------------------------------------------------------------------ historial por paciente (en este navegador)
const CLAVE_HIST = "ort2_historial_sofi";
const EJEMPLO = [   // sesiones anteriores de ejemplo, para que se vea la tendencia en la demo
  { fecha: "nov 03", flex: [-12, 2], ejemplo: true }, { fecha: "nov 07", flex: [-14, 3], ejemplo: true },
  { fecha: "nov 11", flex: [-15, 5], ejemplo: true }, { fecha: "nov 17", flex: [-17, 6], ejemplo: true },
  { fecha: "nov 21", flex: [-18, 8], ejemplo: true },
];
function leerHistorial() {
  try { return JSON.parse(localStorage.getItem(CLAVE_HIST)) || EJEMPLO; } catch { return EJEMPLO; }
}
function guardarEnHistorial() {
  if (!sesion.repsHechas || sesion.guardada) return;
  const r = rangos();
  const h = leerHistorial();
  h.push({ fecha: new Date().toLocaleDateString("es-MX", { month: "short", day: "2-digit" }), flex: r.flex.map(Math.round),
           dolorInicio: sesion.dolorInicio, dolorFinal: sesion.dolorFinal, reps: sesion.repsHechas });
  sesion.guardada = true;
  try { localStorage.setItem(CLAVE_HIST, JSON.stringify(h.slice(-12))); } catch { /* sin almacenamiento: solo se ve en esta sesion */ }
  dibujarProgreso(h.slice(-12));
}
function dibujarProgreso(h = leerHistorial().slice(-12)) {
  const [a, b] = LIM.flex, pct = (v) => ((b - v) / (b - a)) * 100;
  $("barras").innerHTML = h.map((s, i) => `<div class="col${i === h.length - 1 && !s.ejemplo ? " hoy" : ""}" title="${s.fecha}: ${grados(s.flex[0])} a ${grados(s.flex[1])}">
      <span>${grados(s.flex[1])}</span><div class="riel"><i style="top:${pct(s.flex[1])}%;bottom:${100 - pct(s.flex[0])}%"></i><b style="top:${pct(0)}%"></b></div>
      <span>${grados(s.flex[0])}</span><span>${s.fecha}</span></div>`).join("");
  $("notaEjemplo").textContent = h.some((s) => s.ejemplo) ? "Las sesiones anteriores son datos de ejemplo para la demostración." : "";
}

// ------------------------------------------------------------------ tema (modo nocturno) y pierna
const raiz = document.documentElement;
const oscuroSistema = () => matchMedia("(prefers-color-scheme: dark)").matches;
function aplicarTema(t) {
  if (t) raiz.dataset.tema = t; else delete raiz.dataset.tema;
  const oscuro = t ? t === "oscuro" : oscuroSistema();
  $("btnTema").textContent = oscuro ? "☀️ Modo claro" : "🌙 Modo nocturno";
  $("btnTema").setAttribute("aria-label", oscuro ? "Cambiar a modo claro" : "Cambiar a modo nocturno");
}
try { aplicarTema(localStorage.getItem("ort2_tema")); } catch { aplicarTema(null); }
$("btnTema").onclick = () => {
  const oscuro = raiz.dataset.tema ? raiz.dataset.tema === "oscuro" : oscuroSistema();
  const nuevo = oscuro ? "claro" : "oscuro";
  aplicarTema(nuevo);
  try { localStorage.setItem("ort2_tema", nuevo); } catch { /* sin almacenamiento */ }
  dibujarSesion();
};
$("btnPierna").onclick = () => {
  if (!pierna) return;
  pierna.grupo.visible = !pierna.grupo.visible;
  $("btnPierna").classList.toggle("activo", pierna.grupo.visible);
  $("btnPierna").setAttribute("aria-pressed", String(pierna.grupo.visible));
};
$("btnImprimir").onclick = () => print();
function paro() {   // el paro solo detiene; liberarlo es una accion aparte y deliberada
  if (S.modo === "paro") return;
  S.enRutinaAlParo = S.modo === "rutina" || S.modo === "pausa";
  S.man = { flex: S.flex, inv: S.inv };
  evento("paro", "paro de emergencia");
  cambiarModo("paro");
  aviso("Paro de emergencia: la ortesis está detenida. Revisa a la paciente antes de liberar el paro.", "paro");
}
function liberar() {   // queda en pausa si habia rutina: no se mueve hasta que el terapeuta reanude
  if (S.modo !== "paro") return;
  evento("rearme");
  cambiarModo(S.enRutinaAlParo ? "pausa" : "listo");
  aviso(S.enRutinaAlParo ? "Paro liberado. Pulsa Reanudar para seguir con la rutina." : "");
}
$("btnParo").onclick = paro;
// en celular: paro flotante siempre a la mano cuando el escenario no se ve; si ya hay paro, lleva al escenario para liberarlo
$("paroFlotante").onclick = () => {
  if (S.modo === "paro") $("escenario").scrollIntoView({ behavior: "smooth", block: "start" });
  else paro();
};
new IntersectionObserver(([e]) => $("paroFlotante").classList.toggle("oculto", e.isIntersecting), { threshold: 0.25 })
  .observe($("escenario"));
$("btnLiberar").onclick = liberar;
$("btnPausa").onclick = () => (S.modo === "pausa" ? reanudar() : pausar("pausa del terapeuta"));
addEventListener("keydown", (e) => {
  if (e.code === "Space" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) { e.preventDefault(); paro(); }
});
document.querySelectorAll("#segVel button").forEach((b) => (b.onclick = () => {
  S.mult = +b.dataset.vel;
  document.querySelectorAll("#segVel button").forEach((x) => x.classList.toggle("activo", x === b));
}));

for (const eje of ["Flex", "Inv"]) {
  $("man" + eje).oninput = (e) => {
    S.man[eje.toLowerCase()] = +e.target.value;
    $("vMan" + eje).textContent = grados(+e.target.value);
    if (["listo", "manual", "fin"].includes(S.modo)) cambiarModo("manual");
  };
}

function tick(dt) {
  const d = Math.min(dt, 0.1) * S.mult;
  if (S.modo === "rutina") {
    const sg = S.plan[S.seg];
    if (!sg) terminar();
    else {
      S.paso = sg.paso;
      if (sg.tipo === "esperar") { S.espera += d; if (S.espera >= sg.s) { S.espera = 0; S.seg++; } }
      else if (mover(sg.eje, sg.a, sg.vel * d)) { if (sg.finRep) alTerminarRep(); S.seg++; }
    }
  } else if (S.modo === "manual") {
    const a = mover("flex", S.man.flex, VEL_MANUAL * d), b = mover("inv", S.man.inv, VEL_MANUAL * d);
    if (a && b) cambiarModo("listo");
  }
  S.t += d;
  // muestras en tiempo simulado (cada 0.25 s), para que la grafica sea la misma a x1 o x10
  if (S.t - ultMuestraT >= 0.25) {
    ultMuestraT = S.t;
    sesion.muestras.push({ t: +S.t.toFixed(2), flex: +S.flex.toFixed(2), inv: +S.inv.toFixed(2), modo: S.modo });
    if (sesion.muestras.length > 20000) sesion.muestras.splice(0, 5000);
  }
}
let ultMuestraT = -1;

// ------------------------------------------------------------------ lecturas en pantalla
const TXT_MODO = { listo: "Lista para empezar", manual: "Moviendo a mano", rutina: "En rutina", pausa: "En pausa", paro: "Paro de emergencia", fin: "Rutina terminada" };
let pipsHechos = -1, pipsTotal = -1, textoAntes = "";
function lecturas() {
  const p = S.rutina && ["rutina", "pausa", "paro"].includes(S.modo) ? S.rutina.pasos[S.paso] : null;
  gonioFlex(S.flex, p && p.eje === "flex" ? [p.min, p.max] : null);
  gonioInv(S.inv, p && p.eje === "inv" ? [p.min, p.max] : null);
  const txt = TXT_MODO[S.modo] + (S.rutina && S.modo !== "fin" && S.modo !== "listo" && S.modo !== "manual" ? ` · paso ${S.paso + 1} de ${S.rutina.pasos.length}` : "");
  if (txt !== textoAntes) { $("estadoTxt").textContent = textoAntes = txt; }
  if (!S.rutina) return;
  if (S.rep !== pipsHechos || S.repsTotal !== pipsTotal) {
    pipsHechos = S.rep; pipsTotal = S.repsTotal;
    $("repTxt").textContent = `${S.rep} de ${S.repsTotal} repeticiones`;
    $("pasoTxt").textContent = S.rutina.nombre;
    $("pips").innerHTML = S.repsTotal <= 40
      ? Array.from({ length: S.repsTotal }, (_, i) => `<i class="${i < S.rep ? "hecho" : i === S.rep && S.modo !== "fin" ? "actual" : ""}"></i>`).join("")
      : `<i class="hecho" style="flex:${S.rep}"></i><i style="flex:${S.repsTotal - S.rep}"></i>`;
  }
}

// ------------------------------------------------------------------ IA: rutina en palabras
// En tu laptop la API es el mismo servidor; publicada (GitHub Pages) apunta al Worker de <meta name="ort2-api">.
const API = document.querySelector('meta[name="ort2-api"]')?.content || "";
async function api(ruta, cuerpo) {
  const r = await fetch(API + ruta, { method: cuerpo ? "POST" : "GET", headers: { "Content-Type": "application/json" },
                                body: cuerpo ? JSON.stringify(cuerpo) : undefined });
  const j = await r.json().catch(() => ({ error: "Respuesta inválida del servidor" }));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const nombreEje = { flex: "Flexión", inv: "Inversión" };

document.querySelectorAll(".ejemplos button").forEach((b) => (b.onclick = () => { $("txtRutina").value = b.textContent; $("txtRutina").focus(); }));
$("btnProponer").onclick = async () => {
  const texto = $("txtRutina").value.trim();
  if (!texto) return $("txtRutina").focus();
  const caja = $("propuesta");
  $("btnProponer").disabled = true;
  caja.innerHTML = `<p class="cargando">Claude está armando la rutina…</p>`;
  try {
    mostrarPropuesta(revisar(await api("/api/rutina", { texto })));
  } catch (e) {
    caja.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  } finally {
    $("btnProponer").disabled = false;
  }
};
function mostrarPropuesta(r) {
  const min = duracion(r) / 60;
  // cada paso se dibuja sobre el rango permitido del eje: se ve de un vistazo cuanto del rango usa
  const pasos = r.pasos.map((p) => {
    const [a, b] = LIM[p.eje], pct = (v) => ((v - a) / (b - a)) * 100;
    return `<div class="paso"><span class="paso-eje">${nombreEje[p.eje]} ${grados(p.min)} a ${grados(p.max)}</span>
      <span class="paso-dato">${p.reps} rep · ${p.vel} °/s${p.pausa_s ? ` · ${p.pausa_s} s pausa` : ""}</span>
      <div class="paso-rango" title="Rango permitido ${a}° a +${b}°"><i style="left:${pct(p.min)}%;width:${pct(p.max) - pct(p.min)}%"></i><b style="left:${pct(0)}%"></b></div></div>`;
  }).join("");
  $("propuesta").innerHTML = `<div class="prop">
      <div class="prop-cab"><h3>${esc(r.nombre)}</h3><span class="prop-dur">≈ ${min < 1 ? Math.round(min * 60) + " s" : min.toFixed(1) + " min"}</span></div>
      <div class="pasos">${pasos}</div>
      <p>${esc(r.explicacion)}</p>
      ${r.ajustes?.length ? `<div class="ajustes-seg"><b>Ajustado por seguridad</b>${r.ajustes.map(esc).join("<br>")}</div>` : ""}
      ${r.dudas?.length ? `<ul class="dudas">${r.dudas.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}
      <div class="fila"><button class="boton primario btnIniciar">Aprobar e iniciar</button><button class="boton claro btnDescartar">Descartar</button></div>
    </div>`;
  const bi = $("propuesta").querySelector(".btnIniciar");
  bi.disabled = !["listo", "manual", "fin"].includes(S.modo);
  bi.onclick = async () => {
    bi.disabled = true;
    sesion.dolorInicio = await chequeoDolor("antes");
    if (sesion.dolorInicio != null && sesion.dolorInicio >= 6) {
      aviso(`Sofi reporta dolor ${sesion.dolorInicio}/10 antes de empezar. Valora si conviene hacer la sesión hoy.`);
      bi.disabled = false;
      return;
    }
    iniciarRutina(r);
  };
  $("propuesta").querySelector(".btnDescartar").onclick = () => ($("propuesta").innerHTML = "");
}

// ------------------------------------------------------------------ IA: Tobi, el companero del nino
const historial = [];
let tobiOcupado = false, colaAuto = null;
function burbuja(de, texto) {
  const b = document.createElement("div");
  b.className = "burbuja " + de;
  b.textContent = texto;
  $("chat").appendChild(b);
  $("chat").scrollTop = $("chat").scrollHeight;
  if (de === "tobi" && !$("pes-tobi").offsetParent) $("puntoTobi").classList.remove("oculto");
}
function estadoTexto(extra) {
  const r = S.rutina ? `rutina "${S.rutina.nombre}", repetición ${Math.min(S.rep + 1, S.repsTotal)} de ${S.repsTotal}` : "sin rutina";
  return `Sistema: paciente Sofi (niña de 9 años); ${r}; modo ${S.modo}; flexión ${Math.round(S.flex)}°, inversión ${Math.round(S.inv)}°` + (extra ? `; evento: ${extra}` : "");
}
async function hablarConTobi(extra) {
  if (tobiOcupado) { colaAuto = extra ?? colaAuto; return; }
  tobiOcupado = true;
  const pensando = document.createElement("div");
  pensando.className = "burbuja sistema";
  pensando.textContent = "Tobi está pensando…";
  $("chat").appendChild(pensando);
  try {
    const r = await api("/api/tobi", { historial, estado: estadoTexto(extra) });
    pensando.remove();
    historial.push({ de: "tobi", texto: r.mensaje });
    burbuja("tobi", r.mensaje);
    decir(r.mensaje);
    if (r.dolor != null) sesion.dolor.push({ t: +S.t.toFixed(1), valor: r.dolor });
    if (r.animo) sesion.animo.push({ t: +S.t.toFixed(1), animo: r.animo });
    if (r.pausar) pausar(r.dolor != null ? `la paciente reportó dolor ${r.dolor}/10 a Tobi` : "la paciente pidió parar (Tobi)");
    if (r.avisar_adulto) {
      const m = r.motivo_aviso || "Tobi sugiere que un adulto hable con el niño.";
      sesion.avisos.push({ t: +S.t.toFixed(1), motivo: m });
      evento("aviso_tobi", m);
      $("alertaTobi").textContent = "⚠ Aviso para un adulto: " + m;
      $("alertaTobi").classList.remove("oculto");
    }
  } catch (e) {
    pensando.textContent = "Tobi no pudo responder: " + e.message;
  } finally {
    tobiOcupado = false;
    if (colaAuto !== null) { const c = colaAuto; colaAuto = null; hablarConTobi(c); }
  }
}
let iaActiva = false;
function tobiAuto(extra) { if (iaActiva) hablarConTobi(extra); }
function mensajeNino(texto) {
  if (!texto) return;
  historial.push({ de: "nino", texto });
  burbuja("nino", texto);
  hablarConTobi(null);
}
$("formTobi").onsubmit = (e) => { e.preventDefault(); const t = $("txtTobi").value.trim(); $("txtTobi").value = ""; mensajeNino(t); };
document.querySelectorAll(".rapidas button").forEach((b) => (b.onclick = () => {
  if (b.textContent === "Quiero parar") pausar("la paciente pidió parar");   // regla dura, sin esperar a la IA
  mensajeNino(b.textContent);
}));
document.querySelectorAll(".caritas button").forEach((b) => (b.onclick = () => {
  const n = +b.dataset.dolor;
  if (n >= 6) pausar(`la paciente marcó dolor ${n}/10`);   // regla dura: no espera a la IA
  mensajeNino(`Me duele ${n} de 10`);
}));

let voces = [];
const cargarVoces = () => (voces = speechSynthesis.getVoices());
if ("speechSynthesis" in window) { cargarVoces(); speechSynthesis.onvoiceschanged = cargarVoces; }
function decirNavegador(texto) {   // respaldo: voz del sistema
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(texto.replace(/\p{Extended_Pictographic}/gu, ""));
  // preferencia: voces naturales de Edge (Dalia), luego las de Google, luego cualquiera en espanol
  const es = voces.filter((v) => v.lang.startsWith("es"));
  const natural = (v) => /natural|online/i.test(v.name);
  u.voice = es.find((v) => v.lang === "es-MX" && natural(v)) || es.find(natural) || es.find((v) => /google/i.test(v.name) && v.lang === "es-US")
    || es.find((v) => v.lang === "es-MX") || es[0] || null;
  u.lang = u.voice?.lang || "es-MX";
  u.rate = 1.02; u.pitch = natural(u.voice || { name: "" }) ? 1.05 : 1.15;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
let audioTobi = null, turnoVoz = 0;
async function decir(texto) {   // voz neuronal (Dalia, es-MX) desde el servidor; si no hay, la del navegador
  if (!$("chkVoz").checked) return;
  const turno = ++turnoVoz;
  try {
    const r = await fetch(API + "/api/voz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ texto }) });
    if (!r.ok) throw new Error("sin voz");
    const url = URL.createObjectURL(await r.blob());
    if (turno !== turnoVoz) return URL.revokeObjectURL(url);   // ya llego otro mensaje
    audioTobi?.pause();
    audioTobi = new Audio(url);
    const ultima = [...document.querySelectorAll(".burbuja.tobi")].at(-1);
    ultima?.classList.add("hablando");
    audioTobi.onended = audioTobi.onpause = () => { URL.revokeObjectURL(url); ultima?.classList.remove("hablando"); };
    await audioTobi.play();
  } catch {
    if (turno === turnoVoz) decirNavegador(texto);
  }
}
const Reconocer = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!Reconocer) $("btnMic").classList.add("oculto");
$("btnMic").onclick = () => {
  const rec = new Reconocer();
  rec.lang = "es-MX";
  rec.onstart = () => $("btnMic").classList.add("escuchando");
  rec.onend = () => $("btnMic").classList.remove("escuchando");
  rec.onresult = (e) => mensajeNino(e.results[0][0].transcript);
  rec.start();
};

// ------------------------------------------------------------------ pestanas
document.querySelectorAll(".pestanas button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll(".pestanas button").forEach((x) => x.classList.toggle("activa", x === b));
  document.querySelectorAll(".pes").forEach((p) => p.classList.toggle("oculto", p.id !== "pes-" + b.dataset.pes));
  if (b.dataset.pes === "tobi") {
    $("puntoTobi").classList.add("oculto");
    if (!historial.length && !tobiOcupado) tobiAuto("la paciente acaba de abrir el chat, salúdala y preséntate");
  }
  if (b.dataset.pes === "sesion") { dibujarSesion(); dibujarProgreso(); }
}));

// ------------------------------------------------------------------ sesion: grafica, cifras, resumen, CSV
function rangos() {
  const r = { flex: [0, 0], inv: [0, 0] };
  for (const m of sesion.muestras) for (const e of ["flex", "inv"]) { r[e][0] = Math.min(r[e][0], m[e]); r[e][1] = Math.max(r[e][1], m[e]); }
  return r;
}
function dibujarSesion() {
  const cv = $("grafica");
  if (!cv.offsetParent) return;
  const dpr = devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext("2d");
  g.scale(dpr, dpr);
  const css = getComputedStyle(document.documentElement);
  const col = (v) => css.getPropertyValue(v).trim();
  const pad = { l: 34, r: 8, t: 8, b: 20 };
  const tMax = Math.max(60, S.t), yMin = -45, yMax = 20;
  const X = (t) => pad.l + (t / tMax) * (W - pad.l - pad.r);
  const Y = (v) => pad.t + ((yMax - v) / (yMax - yMin)) * (H - pad.t - pad.b);
  g.font = "11px " + col("--f-dato"); g.fillStyle = col("--gris"); g.strokeStyle = col("--linea"); g.lineWidth = 1;
  for (const v of [20, 0, -20, -45]) {
    g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(W - pad.r, Y(v)); g.stroke();
    g.fillText(`${v}°`, 4, Y(v) + 4);
  }
  g.fillText(`${Math.round(tMax)} s`, W - pad.r - 34, H - 5);
  g.fillText("0 s", pad.l, H - 5);
  g.strokeStyle = col("--alto"); g.globalAlpha = 0.5;
  for (const e of sesion.eventos) if (e.tipo === "paro" || e.tipo === "pausa") { g.beginPath(); g.moveTo(X(e.t), pad.t); g.lineTo(X(e.t), H - pad.b); g.stroke(); }
  g.globalAlpha = 1; g.lineWidth = 2;
  for (const [eje, c] of [["inv", "--engrane"], ["flex", "--petg"]]) {
    g.strokeStyle = col(c); g.beginPath();
    sesion.muestras.forEach((m, i) => (i ? g.lineTo(X(m.t), Y(m[eje])) : g.moveTo(X(m.t), Y(m[eje]))));
    g.stroke();
  }
  const r = rangos();
  const dolorMax = sesion.dolor.length ? Math.max(...sesion.dolor.map((d) => d.valor)) : null;
  const cuenta = (t) => sesion.eventos.filter((e) => e.tipo === t).length;
  $("cifras").innerHTML = [
    ["Repeticiones", `${sesion.repsHechas}/${sesion.repsPlaneadas || "–"}`],
    ["Rango flexión", `${grados(r.flex[0])} a ${grados(r.flex[1])}`],
    ["Rango inversión", `${grados(r.inv[0])} a ${grados(r.inv[1])}`],
    ["Pausas", cuenta("pausa")], ["Paros", cuenta("paro")], ["Dolor máx.", dolorMax == null ? "–" : `${dolorMax}/10`],
  ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
}
$("btnResumen").onclick = async () => {
  const caja = $("resumen");
  $("btnResumen").disabled = true;
  caja.innerHTML = `<p class="cargando">Claude está redactando el resumen…</p>`;
  const r = rangos();
  const datos = {
    paciente: "Sofi, 9 años, distrofia muscular de Duchenne (paciente ficticio de demostración)",
    duracion_s: Math.round(S.t), rutina: sesion.rutina, repeticiones_hechas: sesion.repsHechas,
    repeticiones_planeadas: sesion.repsPlaneadas, rango_flexion_logrado: r.flex, rango_inversion_logrado: r.inv,
    eventos: sesion.eventos, dolor_reportado: sesion.dolor, animo_reportado: sesion.animo, avisos_de_tobi: sesion.avisos,
    dolor_antes: sesion.dolorInicio ?? null, dolor_despues: sesion.dolorFinal ?? null,
    sesiones_anteriores_flexion: leerHistorial().slice(-6).map((s) => ({ fecha: s.fecha, rango: s.flex, ejemplo: Boolean(s.ejemplo) })),
  };
  try {
    const s = await api("/api/resumen", datos);
    caja.innerHTML = `
      ${s.alertas?.length ? `<div class="res alertas"><h4>Alertas</h4><p>${s.alertas.map(esc).join("\n")}</p></div>` : ""}
      <div class="res"><h4>Para el expediente</h4><p>${esc(s.expediente)}</p></div>
      <div class="res"><h4>Para la familia</h4><p>${esc(s.para_papas)}</p></div>
      <div class="res"><h4>Siguiente sesión (requiere aprobación)</h4><p>${esc(s.siguiente_sesion)}</p></div>`;
  } catch (e) {
    caja.innerHTML = `<p class="error">${esc(e.message)}</p>`;
  } finally {
    $("btnResumen").disabled = false;
  }
};
$("btnCSV").onclick = () => {
  const filas = ["t_s,flexion_deg,inversion_deg,modo", ...sesion.muestras.map((m) => `${m.t},${m.flex},${m.inv},${m.modo}`)];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([filas.join("\n")], { type: "text/csv" }));
  a.download = `ort2_sesion_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
};

// ------------------------------------------------------------------ arranque y ciclo
// solo se avisa cuando la IA NO esta disponible; si funciona, no hace falta decirlo
const sinIA = (t) => { $("sinIA").textContent = t; $("sinIA").classList.remove("oculto"); };
api("/api/estado").then((e) => {
  iaActiva = e.ia;
  if (!e.ia) sinIA("La IA no está disponible: falta la llave en el servidor. La ortesis y el paro funcionan igual.");
}).catch(() => sinIA("Sin conexión con el servidor de IA. La ortesis y el paro funcionan igual."));

cargar3d().then(() => $("cargando3d").remove())
  .catch((e) => { $("cargando3d").remove(); aviso("No se pudo cargar el modelo 3D: " + e.message, "paro"); });
// no perder la sesion por cerrar la pestana a media rutina
addEventListener("beforeunload", (e) => { if (["rutina", "pausa", "paro"].includes(S.modo)) { e.preventDefault(); e.returnValue = ""; } });
let antes = performance.now(), ultGrafica = 0;
ren.setAnimationLoop((ahora) => {
  const dt = (ahora - antes) / 1000;
  antes = ahora;
  tick(dt);
  if (ahora - ultGrafica > 500) { ultGrafica = ahora; dibujarSesion(); }
  posar(S.flex, S.inv);
  lecturas();
  ctl.update();
  ren.render(escena, cam);
});
cambiarModo("listo");
window.ORT2 = { S, sesion, iniciarRutina, paro, tick, pausar, nodo, escena, THREE };   // para pruebas desde la consola
