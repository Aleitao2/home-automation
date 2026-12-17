/*
 * quarto-rhythm-card — 24 h dial editor for the bulb's daily rhythm (ESPHome quarto-bulb-1).
 * Copy to /config/www/ and add /local/quarto-rhythm-card.js as a dashboard resource (JavaScript module).
 * The schedule lives in the bulb (text entities); this card only edits it and shows it.
 *
 *   type: custom:quarto-rhythm-card
 *   device: quarto_bulb_1          # optional, entity ids are derived from it (below are the defaults)
 *
 * Formats (same parser as the firmware, quarto_bulb_rhythm.h):
 *   curve   "HHMM,bri,cor;..."        windows "HHMM-HHMM,bri,cor;..."
 *   bri 1-100 %, cor 0-100 % (0 = 2700 K warm, 100 = 6500 K cold)
 */
const CARD_VERSION = "1.2.0";
const WARM_K = 2700;
const COLD_K = 6500;
const MAX_LEN = 255;

const pad = (n) => String(n).padStart(2, "0");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const norm = (m) => ((Math.round(m) % 1440) + 1440) % 1440;
const fmtMin = (m) => { m = norm(m); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
const enc = (m) => { m = norm(m); return `${pad(Math.floor(m / 60))}${pad(m % 60)}`; };
const fromTimeInput = (v) => { const [h, m] = (v || "").split(":").map(Number); return isNaN(h) || isNaN(m) ? null : h * 60 + m; };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const corToK = (c) => WARM_K + (clamp(c, 0, 100) / 100) * (COLD_K - WARM_K);

function parseHHMM(s) {
  if (!/^\d{4}$/.test(s)) return -1;
  const h = +s.slice(0, 2), m = +s.slice(2);
  return h > 23 || m > 59 ? -1 : h * 60 + m;
}
function parseCurve(t) {
  const pts = [];
  (t || "").split(";").forEach((it) => {
    it = it.replace(/\s/g, "");
    if (!it) return;
    const f = it.split(",");
    if (f.length !== 3) return;
    const m = parseHHMM(f[0]), b = parseFloat(f[1]), c = parseFloat(f[2]);
    if (m < 0 || isNaN(b) || isNaN(c)) return;
    pts.push({ m, bri: clamp(b, 1, 100), cor: clamp(c, 0, 100) });
  });
  return pts.sort((a, b) => a.m - b.m);
}
function parseWindows(t) {
  const ws = [];
  (t || "").split(";").forEach((it) => {
    it = it.replace(/\s/g, "");
    if (!it) return;
    const f = it.split(",");
    if (f.length !== 3) return;
    const se = f[0].split("-");
    if (se.length !== 2) return;
    const s = parseHHMM(se[0]), e = parseHHMM(se[1]), b = parseFloat(f[1]), c = parseFloat(f[2]);
    if (s < 0 || e < 0 || isNaN(b) || isNaN(c)) return;
    ws.push({ s, e, bri: clamp(b, 1, 100), cor: clamp(c, 0, 100) });
  });
  return ws;
}
const encCurve = (pts) => [...pts].sort((a, b) => a.m - b.m).map((p) => `${enc(p.m)},${Math.round(p.bri)},${Math.round(p.cor)}`).join(";");
const encWindows = (ws) => [...ws].sort((a, b) => a.s - b.s).map((w) => `${enc(w.s)}-${enc(w.e)},${Math.round(w.bri)},${Math.round(w.cor)}`).join(";");

// Same maths as rhythm::curve_at in the firmware.
function curveAt(pts, m) {
  if (!pts.length) return null;
  if (pts.length === 1) return { bri: pts[0].bri, cor: pts[0].cor };
  const s = [...pts].sort((a, b) => a.m - b.m);
  const n = s.length;
  let i = n - 1;
  for (let k = 0; k < n; k++) if (s[k].m <= m) i = k;
  const a = s[i], b = s[(i + 1) % n];
  let ta = a.m, tb = b.m, t = m;
  if (tb <= ta) tb += 1440;
  if (t < ta) t += 1440;
  const f = tb - ta > 0 ? clamp((t - ta) / (tb - ta), 0, 1) : 0;
  return { bri: a.bri + (b.bri - a.bri) * f, cor: a.cor + (b.cor - a.cor) * f };
}
function inWindow(w, m) {
  if (w.s === w.e) return true;
  return w.s < w.e ? m >= w.s && m < w.e : m >= w.s || m < w.e;
}
// First match wins, in the order the firmware stores them (sorted by start on save).
function windowAt(ws, m) {
  const s = [...ws].sort((a, b) => a.s - b.s);
  const w = s.find((x) => inWindow(x, Math.floor(m)));
  return w ? { bri: w.bri, cor: w.cor, w } : null;
}
// Approximate colour of a white temperature, for drawing only.
function kToRgb(k) {
  const t = k / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  return [r, g, b].map((v) => Math.round(clamp(v, 0, 255)));
}
const rgbCss = (k, a = 1) => { const [r, g, b] = kToRgb(k); return `rgba(${r},${g},${b},${a})`; };

// Dial geometry (viewBox -170..170)
const R_IN = 34;      // brightness 0 %
const R_OUT = 118;    // brightness 100 %
const R_RING = 132;   // colour ring / window handles
const R_LBL = 154;
const pol = (m, r) => { const a = (m / 1440) * 2 * Math.PI; return [r * Math.sin(a), -r * Math.cos(a)]; };
const briToR = (b) => R_IN + (clamp(b, 0, 100) / 100) * (R_OUT - R_IN);
const rToBri = (r) => clamp(Math.round(((r - R_IN) / (R_OUT - R_IN)) * 100), 1, 100);
const f1 = (v) => v.toFixed(1);
function wedge(m0, m1, r0, r1) {
  const [x0, y0] = pol(m0, r1), [x1, y1] = pol(m1, r1), [x2, y2] = pol(m1, r0), [x3, y3] = pol(m0, r0);
  let span = m1 - m0; if (span <= 0) span += 1440;
  const large = span > 720 ? 1 : 0;
  return `M${f1(x0)},${f1(y0)} A${r1},${r1} 0 ${large} 1 ${f1(x1)},${f1(y1)} L${f1(x2)},${f1(y2)} A${r0},${r0} 0 ${large} 0 ${f1(x3)},${f1(y3)} Z`;
}

class QuartoRhythmCard extends HTMLElement {
  setConfig(config) {
    const d = config.device || "quarto_bulb_1";
    this._cfg = {
      light: config.light || `light.${d}`,
      sw: config.switch || `switch.${d}_rhythm`,
      mode: config.mode || `select.${d}_rhythm_mode`,
      curve: config.curve || `text.${d}_rhythm_curve`,
      windows: config.windows || `text.${d}_rhythm_windows`,
      fade: config.fade || `number.${d}_rhythm_fade`,
      status: config.status || `sensor.${d}_rhythm_status`,
      title: config.title || "Ritmo diário",
    };
    this._view = null;      // "Curve" | "Windows" (what the editor shows)
    this._pts = null;       // draft curve points
    this._ws = null;        // draft windows
    this._srcCurve = null;  // entity text the draft came from
    this._srcWin = null;
    this._dirty = { Curve: false, Windows: false };
    this._sel = -1;
    this._drag = null;
  }
  getCardSize() { return 12; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this._build();
    const st = (id) => hass.states[id];
    const modeState = st(this._cfg.mode)?.state || "Curve";
    if (!this._view) this._view = modeState === "Windows" ? "Windows" : "Curve";
    const curveTxt = st(this._cfg.curve)?.state ?? "";
    const winTxt = st(this._cfg.windows)?.state ?? "";
    let redraw = false;
    if (curveTxt !== this._srcCurve && !this._dirty.Curve) { this._pts = parseCurve(curveTxt); this._srcCurve = curveTxt; redraw = true; if (this._view === "Curve") this._sel = -1; }
    if (winTxt !== this._srcWin && !this._dirty.Windows) { this._ws = parseWindows(winTxt); this._srcWin = winTxt; redraw = true; if (this._view === "Windows") this._sel = -1; }
    this._updateHeader(hass, modeState);
    const minute = this._nowMin();
    if (redraw || minute !== this._lastMinute) { this._lastMinute = minute; this._render(); if (redraw) this._buildEditor(); }
  }

  _nowMin() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    const warm = rgbCss(WARM_K), mid = rgbCss(4500), cold = rgbCss(COLD_K);
    root.innerHTML = `
<style>
  ha-card { padding: 12px 14px 14px; }
  .hdr { display:flex; align-items:center; gap:10px; }
  .hdr .t { font-size: 1.15em; font-weight: 500; flex: 1; }
  .avail { font-size: .75em; padding: 2px 8px; border-radius: 10px; display:inline-flex; align-items:center; gap:4px; white-space: nowrap; }
  .avail.ok { color: var(--success-color, #43a047); background: rgba(67,160,71,.12); }
  .avail.off { color: #fff; background: var(--error-color, #db4437); font-weight: 500; }
  .offline { opacity: .45; pointer-events: none; }
  .status { color: var(--secondary-text-color); font-size: .9em; margin: 2px 0 8px; min-height: 1.2em; }
  .status.paused { color: var(--warning-color, #ff9800); }
  .tabs { display:flex; gap:6px; margin-bottom: 6px; flex-wrap: wrap; align-items:center; }
  .tab { border:1px solid var(--divider-color); background: none; color: var(--primary-text-color); border-radius: 16px; padding: 5px 12px; cursor:pointer; font: inherit; font-size:.9em; }
  .tab.on { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
  .tab .run { font-size: .75em; opacity: .85; margin-left: 4px; }
  .hint { color: var(--secondary-text-color); font-size: .8em; }
  svg.dial { width: 100%; max-width: 380px; display:block; margin: 0 auto; touch-action: none; user-select: none; -webkit-user-select:none; }
  svg.strip { width: 100%; height: 40px; display:block; margin-top: 6px; border-radius: 4px; }
  .axis { display:flex; justify-content: space-between; font-size: .72em; color: var(--secondary-text-color); margin: 1px 0 4px; }
  .ed { border-top: 1px solid var(--divider-color); margin-top: 8px; padding-top: 8px; }
  .row { display:flex; align-items:center; gap: 8px; margin: 6px 0; }
  .row label { width: 62px; color: var(--secondary-text-color); font-size: .9em; }
  .row input[type=range] { flex:1; accent-color: var(--primary-color); }
  .row .v { width: 74px; text-align: right; font-variant-numeric: tabular-nums; font-size: .9em; }
  input[type=time], input[type=number] { font: inherit; padding: 3px 6px; border-radius: 6px; border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); }
  input.cor { -webkit-appearance:none; appearance:none; height: 10px; border-radius: 5px; background: linear-gradient(90deg, ${warm}, ${mid}, ${cold}); }
  input.cor::-webkit-slider-thumb { -webkit-appearance:none; width:18px; height:18px; border-radius:50%; background:#fff; border:2px solid #555; }
  input.cor::-moz-range-thumb { width:16px; height:16px; border-radius:50%; background:#fff; border:2px solid #555; }
  .btns { display:flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
  button.b { font: inherit; font-size: .9em; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--divider-color); background: none; color: var(--primary-text-color); cursor: pointer; }
  button.b.pri { background: var(--primary-color); color: var(--text-primary-color, #fff); border-color: var(--primary-color); }
  button.b.warn { color: var(--error-color, #db4437); }
  button.b:disabled { opacity: .4; cursor: default; }
  .chips { display:flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .chip { border-radius: 14px; padding: 3px 10px; font-size: .82em; cursor: pointer; border: 1px solid var(--divider-color); display:flex; align-items:center; gap:6px; }
  .chip.sel { border-color: var(--primary-color); box-shadow: 0 0 0 1px var(--primary-color) inset; }
  .dot { width: 10px; height: 10px; border-radius: 50%; display:inline-block; }
  .msg { font-size: .82em; color: var(--secondary-text-color); margin-top: 6px; }
  .msg.err { color: var(--error-color, #db4437); }
</style>
<ha-card>
  <div class="hdr"><div class="t"></div><span class="avail"></span><ha-switch class="sw"></ha-switch></div>
  <div class="status"></div>
  <div class="tabs">
    <button class="tab" data-v="Curve">Curva<span class="run"></span></button>
    <button class="tab" data-v="Windows">Janelas<span class="run"></span></button>
    <span class="fadebox hint"> Fade <input class="fade" type="number" min="0" max="60" step="1" style="width:52px"> min</span>
  </div>
  <svg class="dial" viewBox="-170 -170 340 340"><g class="g"></g></svg>
  <svg class="strip" viewBox="0 0 1440 40" preserveAspectRatio="none"><g class="sg"></g></svg>
  <div class="axis"><span>0h</span><span>3h</span><span>6h</span><span>9h</span><span>12h</span><span>15h</span><span>18h</span><span>21h</span><span>24h</span></div>
  <div class="hint help"></div>
  <div class="chips"></div>
  <div class="ed"></div>
  <div class="btns">
    <button class="b pri save">Salvar</button>
    <button class="b undo">Desfazer</button>
    <button class="b use">Usar este modo</button>
  </div>
  <div class="msg"></div>
</ha-card>`;
    const $ = (s) => root.querySelector(s);
    this._el = {
      title: $(".t"), avail: $(".avail"), sw: $(".sw"), status: $(".status"), tabs: root.querySelectorAll(".tab"),
      fadebox: $(".fadebox"), fade: $(".fade"), svg: $("svg.dial"), g: $(".g"), sg: $(".sg"),
      help: $(".help"), chips: $(".chips"), ed: $(".ed"), save: $(".save"), undo: $(".undo"), use: $(".use"), msg: $(".msg"),
    };
    this._el.title.textContent = this._cfg.title;
    this._el.sw.addEventListener("change", () => {
      this._hass.callService("switch", this._el.sw.checked ? "turn_on" : "turn_off", { entity_id: this._cfg.sw });
    });
    this._el.tabs.forEach((b) => b.addEventListener("click", () => { this._view = b.dataset.v; this._sel = -1; this._render(); this._buildEditor(); this._updateHeader(this._hass); }));
    this._el.fade.addEventListener("change", () => {
      const v = clamp(parseInt(this._el.fade.value || "0", 10), 0, 60);
      this._hass.callService("number", "set_value", { entity_id: this._cfg.fade, value: v });
    });
    this._el.save.addEventListener("click", () => this._save());
    this._el.undo.addEventListener("click", () => {
      if (this._view === "Curve") { this._pts = parseCurve(this._srcCurve); this._dirty.Curve = false; }
      else { this._ws = parseWindows(this._srcWin); this._dirty.Windows = false; }
      this._sel = -1; this._render(); this._buildEditor(); this._updateHeader(this._hass);
    });
    this._el.use.addEventListener("click", () => {
      this._hass.callService("select", "select_option", { entity_id: this._cfg.mode, option: this._view });
    });
    const svg = this._el.svg;
    svg.addEventListener("pointerdown", (e) => this._down(e));
    svg.addEventListener("pointermove", (e) => this._move(e));
    svg.addEventListener("pointerup", (e) => this._up(e));
    svg.addEventListener("pointercancel", (e) => this._up(e));
  }

  _updateHeader(hass, modeState) {
    if (!hass || !this._el) return;
    const st = (id) => hass.states[id];
    modeState = modeState || st(this._cfg.mode)?.state || "Curve";
    const ls = st(this._cfg.light)?.state;
    const offline = !ls || ls === "unavailable";
    this._el.avail.className = `avail ${offline ? "off" : "ok"}`;
    this._el.avail.textContent = offline ? "⏻ Sem energia" : "● Online";
    this._el.avail.title = offline ? "A lâmpada não responde: interruptor desligado ou sem Wi-Fi" : "Lâmpada conectada";
    this._el.sw.disabled = offline;
    const on = st(this._cfg.sw)?.state === "on";
    this._el.sw.checked = on;
    const status = st(this._cfg.status)?.state || "";
    this._el.status.textContent = offline ? "Lâmpada desligada no interruptor (ou sem Wi-Fi)"
      : status && status !== "unknown" && status !== "unavailable" ? status : (on ? "Ativo" : "Desligado");
    this._el.status.classList.toggle("paused", offline || status.startsWith("Pausado"));
    this._el.use.classList.toggle("offline", offline);
    this._el.tabs.forEach((b) => {
      b.classList.toggle("on", b.dataset.v === this._view);
      b.querySelector(".run").textContent = b.dataset.v === modeState ? " ●" : "";
      b.title = b.dataset.v === modeState ? "Modo usado pelo bulbo" : "";
    });
    const fade = st(this._cfg.fade)?.state;
    this._el.fadebox.style.display = this._view === "Windows" ? "" : "none";
    if (fade != null && this.shadowRoot.activeElement !== this._el.fade) this._el.fade.value = Math.round(parseFloat(fade));
    this._el.use.style.display = this._view === modeState ? "none" : "";
    const dirty = this._dirty[this._view];
    this._el.save.disabled = !dirty;
    this._el.undo.disabled = !dirty;
    const txt = this._view === "Curve" ? encCurve(this._pts || []) : encWindows(this._ws || []);
    const over = txt.length > MAX_LEN;
    if (over || offline) this._el.save.disabled = true;
    let msg = dirty ? "Alterações não salvas." : "";
    if (offline) msg = "Sem energia: o ritmo e o padrão estão guardados na lâmpada e voltam quando ela ligar." + (dirty ? " Salve depois que ela voltar." : "");
    if (over) msg = `Muitos itens: ${txt.length}/${MAX_LEN} caracteres. Remova alguns.`;
    else if (this._view === "Windows" && this._overlaps()) msg += (msg ? " " : "") + "Janelas sobrepostas: vale a que começa primeiro.";
    this._el.msg.textContent = msg;
    this._el.msg.classList.toggle("err", over);
    this._el.help.textContent = this._view === "Curve"
      ? "Toque no anel para adicionar um ponto. Arraste: em volta = horário, para fora = mais brilho. A luz desliza entre os pontos."
      : "Toque no anel para criar uma janela de 1 h. Arraste as bolinhas da borda para mudar início/fim. Fora das janelas o ritmo não mexe na luz.";
  }

  _overlaps() {
    const ws = this._ws || [];
    for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) {
      for (let m = 0; m < 1440; m += 5) if (inWindow(ws[i], m) && inWindow(ws[j], m)) return true;
    }
    return false;
  }

  _valueAt(m) {
    if (this._view === "Curve") { const v = curveAt(this._pts || [], m); return v; }
    const v = windowAt(this._ws || [], m);
    return v ? { bri: v.bri, cor: v.cor } : null;
  }

  _render() {
    if (!this._el || !this._pts || !this._ws) return;
    const out = [];
    const now = this._nowMin();
    // base disc + hour grid
    out.push(`<circle r="${R_OUT}" fill="var(--secondary-background-color, rgba(127,127,127,.08))"/>`);
    [25, 50, 75].forEach((b) => out.push(`<circle r="${f1(briToR(b))}" fill="none" stroke="var(--divider-color)" stroke-width=".6" stroke-dasharray="2 3"/>`));
    for (let h = 0; h < 24; h++) {
      const [x0, y0] = pol(h * 60, R_IN), [x1, y1] = pol(h * 60, R_OUT);
      out.push(`<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="var(--divider-color)" stroke-width="${h % 6 ? .4 : .9}"/>`);
      if (h % 3 === 0) { const [lx, ly] = pol(h * 60, R_LBL); out.push(`<text x="${f1(lx)}" y="${f1(ly)}" font-size="13" text-anchor="middle" dominant-baseline="central" fill="var(--secondary-text-color)">${h}h</text>`); }
    }
    // program: wedges every 10 min (radius = brightness, colour = temperature), colour ring outside
    // Opaque slices inside one translucent group: no seams where neighbours overlap.
    const STEP = 10, area = [], ring = [];
    for (let m = 0; m < 1440; m += STEP) {
      const v = this._valueAt(m + STEP / 2);
      if (!v) continue;
      const k = corToK(v.cor);
      area.push(`<path d="${wedge(m, m + STEP + 1, R_IN, Math.max(briToR(v.bri), R_IN + 6))}" fill="${rgbCss(k)}"/>`);
      ring.push(`<path d="${wedge(m, m + STEP + 1, R_RING - 5, R_RING + 5)}" fill="${rgbCss(k)}"/>`);
    }
    out.push(`<circle r="${R_RING}" fill="none" stroke="var(--divider-color)" stroke-width="10"/>`);
    out.push(`<g opacity=".72" shape-rendering="crispEdges">${area.join("")}</g>`, `<g shape-rendering="crispEdges">${ring.join("")}</g>`);
    if (this._view === "Curve" && this._pts.length) {
      let outline = "";
      for (let m = 0; m <= 1440; m += 5) { const v = curveAt(this._pts, m % 1440); const [x, y] = pol(m, briToR(v.bri)); outline += `${m ? "L" : "M"}${f1(x)},${f1(y)} `; }
      out.push(`<path d="${outline}" fill="none" stroke="var(--primary-text-color)" stroke-opacity=".55" stroke-width="1.2"/>`);
    }
    // now needle
    const [nx, ny] = pol(now, R_RING + 10);
    out.push(`<line x1="0" y1="0" x2="${f1(nx)}" y2="${f1(ny)}" stroke="var(--primary-color)" stroke-width="2" stroke-linecap="round"/>`);
    // items
    if (this._view === "Curve") {
      this._pts.forEach((p, i) => {
        const [x, y] = pol(p.m, briToR(p.bri)), sel = i === this._sel;
        out.push(`<circle data-k="pt" data-i="${i}" cx="${f1(x)}" cy="${f1(y)}" r="${sel ? 11 : 8.5}" fill="${rgbCss(corToK(p.cor))}" stroke="${sel ? "var(--primary-color)" : "#fff"}" stroke-width="${sel ? 3.5 : 2}" style="cursor:grab"/>`);
        out.push(`<circle data-k="pt" data-i="${i}" cx="${f1(x)}" cy="${f1(y)}" r="18" fill="transparent"/>`);
      });
    } else {
      this._ws.forEach((w, i) => {
        const sel = i === this._sel;
        out.push(`<path data-k="wb" data-i="${i}" d="${wedge(w.s, w.e === w.s ? w.s + 1439 : w.e, R_IN, briToR(w.bri))}" fill="transparent" stroke="${sel ? "var(--primary-color)" : "var(--primary-text-color)"}" stroke-opacity="${sel ? 1 : .35}" stroke-width="${sel ? 2.5 : 1}"/>`);
        [["ws", w.s], ["we", w.e]].forEach(([k, m]) => {
          const [x, y] = pol(m, R_RING);
          out.push(`<circle data-k="${k}" data-i="${i}" cx="${f1(x)}" cy="${f1(y)}" r="${sel ? 9 : 7}" fill="${k === "ws" ? "var(--primary-color)" : "var(--card-background-color, #fff)"}" stroke="var(--primary-color)" stroke-width="2.5" style="cursor:grab"/>`);
          out.push(`<circle data-k="${k}" data-i="${i}" cx="${f1(x)}" cy="${f1(y)}" r="17" fill="transparent"/>`);
        });
      });
    }
    // centre readout (draft value now)
    const v = this._valueAt(now + 0.5);
    out.push(`<circle r="${R_IN - 3}" fill="var(--card-background-color, #fff)" stroke="var(--divider-color)"/>`);
    out.push(`<text y="-7" font-size="12" text-anchor="middle" fill="var(--primary-text-color)" font-weight="600">${fmtMin(now)}</text>`);
    out.push(`<text y="9" font-size="10" text-anchor="middle" fill="var(--secondary-text-color)">${v ? `${Math.round(v.bri)}% · ${Math.round(corToK(v.cor) / 10) * 10}K` : "—"}</text>`);
    this._el.g.innerHTML = out.join("");
    this._renderStrip(now);
    this._renderChips();
  }

  _renderStrip(now) {
    const o = [];
    const H = 40;
    o.push(`<rect x="0" y="0" width="1440" height="${H}" fill="var(--secondary-background-color, rgba(127,127,127,.08))"/>`);
    for (let m = 0; m < 1440; m += 10) {
      const v = this._valueAt(m + 5);
      if (!v) continue;
      const h = Math.max(1, (v.bri / 100) * H);
      o.push(`<rect x="${m}" y="${f1(H - h)}" width="10.5" height="${f1(h)}" fill="${rgbCss(corToK(v.cor), 0.95)}"/>`);
    }
    for (let h = 0; h <= 24; h += 3) {
      o.push(`<line x1="${h * 60}" y1="0" x2="${h * 60}" y2="${H}" stroke="var(--divider-color)" stroke-width="2"/>`);
    }
    o.push(`<rect x="${now - 2}" y="0" width="4" height="${H}" fill="var(--primary-color)"/>`);
    this._el.sg.innerHTML = o.join("");
  }

  _renderChips() {
    const items = this._view === "Curve"
      ? this._pts.map((p, i) => ({ i, t: fmtMin(p.m), b: p.bri, c: p.cor, key: p.m }))
      : this._ws.map((w, i) => ({ i, t: `${fmtMin(w.s)}–${fmtMin(w.e)}`, b: w.bri, c: w.cor, key: w.s }));
    items.sort((a, b) => a.key - b.key);
    this._el.chips.innerHTML = items.map((it) =>
      `<span class="chip ${it.i === this._sel ? "sel" : ""}" data-i="${it.i}"><span class="dot" style="background:${rgbCss(corToK(it.c))}"></span>${esc(it.t)} · ${Math.round(it.b)}%</span>`).join("")
      + `<span class="chip add" data-i="add">+ ${this._view === "Curve" ? "ponto" : "janela"}</span>`;
    this._el.chips.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
      if (c.dataset.i === "add") { this._add(this._view === "Curve" ? this._suggestPointTime() : this._nowMin(), null); return; }
      this._sel = +c.dataset.i; this._render(); this._buildEditor();
    }));
  }

  _suggestPointTime() {
    // middle of the biggest gap between points
    const p = [...this._pts].sort((a, b) => a.m - b.m);
    if (!p.length) return this._nowMin();
    let best = 0, at = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i].m, b = i + 1 < p.length ? p[i + 1].m : p[0].m + 1440;
      if (b - a > best) { best = b - a; at = a + (b - a) / 2; }
    }
    return Math.round(norm(at) / 5) * 5 % 1440;
  }

  _add(m, bri) {
    m = Math.round(m / 5) * 5 % 1440;
    if (this._view === "Curve") {
      const v = curveAt(this._pts, m) || { bri: 50, cor: 20 };
      this._pts.push({ m, bri: bri ?? Math.round(v.bri), cor: Math.round(v.cor) });
      this._sel = this._pts.length - 1;
    } else {
      this._ws.push({ s: m, e: (m + 60) % 1440, bri: 30, cor: 10 });
      this._sel = this._ws.length - 1;
    }
    this._changed(true);
  }

  _changed(rebuildEditor) {
    this._dirty[this._view] = true;
    this._render();
    if (rebuildEditor) this._buildEditor(); else this._syncEditor();
    this._updateHeader(this._hass);
  }

  // --- pointer handling on the dial ---
  _pt(e) {
    const r = this._el.svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 340 - 170, y = ((e.clientY - r.top) / r.height) * 340 - 170;
    let a = Math.atan2(x, -y); if (a < 0) a += 2 * Math.PI;
    return { m: (a / (2 * Math.PI)) * 1440, r: Math.hypot(x, y) };
  }
  _down(e) {
    const t = e.target.closest ? e.target.closest("[data-k]") : null;
    const p = this._pt(e);
    if (t) {
      const i = +t.dataset.i;
      this._sel = i;
      this._drag = { k: t.dataset.k, i, moved: false };
      this._el.svg.setPointerCapture(e.pointerId);
      this._render(); this._buildEditor();
      e.preventDefault();
      return;
    }
    if (p.r < R_IN - 3 || p.r > R_RING + 14) return;
    if (this._sel >= 0) { this._sel = -1; this._render(); this._buildEditor(); return; }
    this._add(p.m, this._view === "Curve" ? rToBri(p.r) : null);
  }
  _move(e) {
    if (!this._drag) return;
    const p = this._pt(e), m = Math.round(p.m / 5) * 5 % 1440, d = this._drag;
    if (d.k === "pt") { const it = this._pts[d.i]; it.m = m; it.bri = rToBri(p.r); }
    else if (d.k === "ws") this._ws[d.i].s = m;
    else if (d.k === "we") this._ws[d.i].e = m;
    else return;  // window body: select only
    d.moved = true;
    this._changed(false);
  }
  _up(e) {
    if (this._drag) { try { this._el.svg.releasePointerCapture(e.pointerId); } catch (_) {} }
    this._drag = null;
  }

  // --- editor for the selected point / window ---
  _buildEditor() {
    const ed = this._el.ed;
    const it = this._view === "Curve" ? this._pts?.[this._sel] : this._ws?.[this._sel];
    if (!it) { ed.innerHTML = `<div class="hint">Selecione um ${this._view === "Curve" ? "ponto" : "horário"} no anel ou na lista para editar.</div>`; return; }
    const timeRows = this._view === "Curve"
      ? `<div class="row"><label>Horário</label><input type="time" step="300" data-f="m"></div>`
      : `<div class="row"><label>Início</label><input type="time" step="300" data-f="s"><label style="width:auto">Fim</label><input type="time" step="300" data-f="e"></div>`;
    ed.innerHTML = `${timeRows}
      <div class="row"><label>Brilho</label><input type="range" min="1" max="100" step="1" data-f="bri"><span class="v" data-v="bri"></span></div>
      <div class="row"><label>Cor</label><input class="cor" type="range" min="0" max="100" step="1" data-f="cor"><span class="v" data-v="cor"></span></div>
      <div class="btns"><button class="b test">Testar na luz</button><button class="b warn del">Remover</button></div>
      <div class="hint">Testar acende a luz com esses valores agora (isso pausa o ritmo; religue depois).</div>`;
    ed.querySelectorAll("[data-f]").forEach((inp) => {
      const f = inp.dataset.f;
      const apply = () => {
        const cur = this._view === "Curve" ? this._pts[this._sel] : this._ws[this._sel];
        if (!cur) return;
        if (inp.type === "time") { const m = fromTimeInput(inp.value); if (m == null) return; cur[f] = m; }
        else cur[f] = +inp.value;
        this._changed(false);
      };
      inp.addEventListener(inp.type === "time" ? "change" : "input", apply);
    });
    ed.querySelector(".del").addEventListener("click", () => {
      if (this._view === "Curve") this._pts.splice(this._sel, 1); else this._ws.splice(this._sel, 1);
      this._sel = -1; this._changed(true);
    });
    ed.querySelector(".test").addEventListener("click", () => {
      const cur = this._view === "Curve" ? this._pts[this._sel] : this._ws[this._sel];
      if (!cur) return;
      this._hass.callService("light", "turn_on", { entity_id: this._cfg.light, brightness_pct: Math.round(cur.bri), color_temp_kelvin: Math.round(corToK(cur.cor)) });
    });
    this._syncEditor();
  }
  _syncEditor() {
    const it = this._view === "Curve" ? this._pts?.[this._sel] : this._ws?.[this._sel];
    if (!it) return;
    const ed = this._el.ed;
    const set = (f, v) => { const el = ed.querySelector(`[data-f="${f}"]`); if (el && this.shadowRoot.activeElement !== el) el.value = v; };
    if (this._view === "Curve") set("m", fmtMin(it.m)); else { set("s", fmtMin(it.s)); set("e", fmtMin(it.e)); }
    set("bri", Math.round(it.bri)); set("cor", Math.round(it.cor));
    const bv = ed.querySelector('[data-v="bri"]'), cv = ed.querySelector('[data-v="cor"]');
    if (bv) bv.textContent = `${Math.round(it.bri)} %`;
    if (cv) cv.textContent = `${Math.round(corToK(it.cor) / 10) * 10} K`;
  }

  async _save() {
    const isCurve = this._view === "Curve";
    const txt = isCurve ? encCurve(this._pts) : encWindows(this._ws);
    if (txt.length > MAX_LEN) return;
    try {
      await this._hass.callService("text", "set_value", { entity_id: isCurve ? this._cfg.curve : this._cfg.windows, value: txt });
      if (isCurve) { this._srcCurve = txt; this._pts = parseCurve(txt); } else { this._srcWin = txt; this._ws = parseWindows(txt); }
      this._dirty[this._view] = false;
      this._sel = -1;
      this._render(); this._buildEditor(); this._updateHeader(this._hass);
      this._el.msg.textContent = "Salvo.";
    } catch (err) {
      this._el.msg.textContent = `Erro ao salvar: ${err?.message || err}`;
      this._el.msg.classList.add("err");
    }
  }
}

customElements.define("quarto-rhythm-card", QuartoRhythmCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: "quarto-rhythm-card", name: "Quarto rhythm card", description: "24 h dial editor for the bulb's daily rhythm" });
console.info(`%c quarto-rhythm-card ${CARD_VERSION} `, "background:#ffb74d;color:#000");

/*
 * quarto-color-wheel-card — full colour wheel for an RGB light (same resource file).
 *   type: custom:quarto-color-wheel-card
 *   entity: light.quarto_bulb_1        # default
 * Tap or drag on the wheel: around = colour (hue), towards the edge = more saturated.
 * Brightness is not changed. Buttons below use the bulb's real white LEDs.
 */
function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)].map((x) => Math.round(x * 255));
}
class QuartoColorWheelCard extends HTMLElement {
  setConfig(config) {
    this._entity = config.entity || "light.quarto_bulb_1";
    this._sel = null;      // [hue 0-360, sat 0-1] picked locally
    this._last = 0;
    this._pending = null;
  }
  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }

  set hass(hass) {
    this._hass = hass;
    if (!this.shadowRoot) this._build();
    const st = hass.states[this._entity];
    const off = !st || st.state === "unavailable";
    this._el.wrap.classList.toggle("offline", off);
    if (!this._drag) {
      const a = st?.attributes || {};
      if (st?.state === "on" && ["rgb", "hs", "xy"].includes(a.color_mode) && a.hs_color) this._sel = [a.hs_color[0], a.hs_color[1] / 100];
      else this._sel = null;
      this._drawMarker();
    }
    const a = st?.attributes || {};
    const white = st?.state === "on" && a.color_mode === "color_temp" ? a.color_temp_kelvin : null;
    this._el.warm.classList.toggle("on", white != null && Math.abs(white - 2700) < 150);
    this._el.cold.classList.toggle("on", white != null && Math.abs(white - 6500) < 150);
  }

  _build() {
    const root = this.attachShadow({ mode: "open" });
    root.innerHTML = `
<style>
  ha-card { padding: 12px; }
  .wrap { position: relative; width: 100%; max-width: 300px; margin: 0 auto; aspect-ratio: 1; touch-action: none; }
  canvas { width: 100%; height: 100%; display: block; border-radius: 50%; cursor: crosshair; }
  .mk { position: absolute; width: 26px; height: 26px; margin: -15px 0 0 -15px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.5), 0 2px 6px rgba(0,0,0,.4); pointer-events: none; display: none; }
  .offline { opacity: .35; pointer-events: none; }
  .wb { display: flex; gap: 8px; justify-content: center; margin-top: 10px; }
  .wb button { font: inherit; font-size: .85em; border-radius: 16px; padding: 6px 12px; cursor: pointer; border: 2px solid transparent; color: #000; }
  .wb button.on { border-color: var(--primary-color); }
  .warm { background: #ffb46b; } .cold { background: #eef3ff; }
</style>
<ha-card>
  <div class="wrap"><canvas></canvas><div class="mk"></div></div>
  <div class="wb"><button class="warm">Branco quente</button><button class="cold">Branco frio</button></div>
</ha-card>`;
    const $ = (s) => root.querySelector(s);
    this._el = { wrap: $(".wrap"), cv: $("canvas"), mk: $(".mk"), warm: $(".warm"), cold: $(".cold") };
    this._el.warm.addEventListener("click", () => this._hass.callService("light", "turn_on", { entity_id: this._entity, color_temp_kelvin: 2700 }));
    this._el.cold.addEventListener("click", () => this._hass.callService("light", "turn_on", { entity_id: this._entity, color_temp_kelvin: 6500 }));
    const cv = this._el.cv;
    cv.addEventListener("pointerdown", (e) => { if (this._pick(e, true)) { this._drag = true; cv.setPointerCapture(e.pointerId); } });
    cv.addEventListener("pointermove", (e) => { if (this._drag) this._pick(e, false); });
    const end = (e) => { if (!this._drag) return; this._drag = false; try { cv.releasePointerCapture(e.pointerId); } catch (_) {} this._send(true); };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    new ResizeObserver(() => this._draw()).observe(this._el.wrap);
    requestAnimationFrame(() => this._draw());
  }

  _draw() {
    const cv = this._el.cv, w = this._el.wrap.clientWidth;
    if (!w) return;
    const px = Math.round(w * (window.devicePixelRatio || 1));
    if (this._drawnPx === px) { this._drawMarker(); return; }
    this._drawnPx = px;
    cv.width = cv.height = px;
    const ctx = cv.getContext("2d"), img = ctx.createImageData(px, px), R = px / 2;
    for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
      const dx = x - R + 0.5, dy = y - R + 0.5, d = Math.hypot(dx, dy) / R;
      const i = (y * px + x) * 4;
      if (d > 1) { img.data[i + 3] = 0; continue; }
      let h = (Math.atan2(-dy, dx) * 180) / Math.PI; if (h < 0) h += 360;
      const [r, g, b] = hsvToRgb(h, d, 1);
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b;
      img.data[i + 3] = d > 0.985 ? Math.round(255 * (1 - d) / 0.015) : 255;  // soft edge
    }
    ctx.putImageData(img, 0, 0);
    this._drawMarker();
  }

  _drawMarker() {
    if (!this._el) return;
    const mk = this._el.mk;
    if (!this._sel) { mk.style.display = "none"; return; }
    const [h, s] = this._sel, rad = (h * Math.PI) / 180;
    mk.style.left = `${50 + 50 * s * Math.cos(rad)}%`;
    mk.style.top = `${50 - 50 * s * Math.sin(rad)}%`;
    const [r, g, b] = hsvToRgb(h, s, 1);
    mk.style.background = `rgb(${r},${g},${b})`;
    mk.style.display = "block";
  }

  _pick(e, first) {
    const rc = this._el.cv.getBoundingClientRect();
    const dx = e.clientX - rc.left - rc.width / 2, dy = e.clientY - rc.top - rc.height / 2;
    const d = Math.hypot(dx, dy) / (rc.width / 2);
    if (first && d > 1.02) return false;
    let h = (Math.atan2(-dy, dx) * 180) / Math.PI; if (h < 0) h += 360;
    this._sel = [h, Math.min(1, d)];
    this._drawMarker();
    this._send(false);
    return true;
  }

  // While dragging, send at most every 200 ms; always send the final position.
  _send(final) {
    if (!this._sel) return;
    const now = Date.now();
    clearTimeout(this._pending);
    const go = () => {
      this._last = Date.now();
      this._hass.callService("light", "turn_on", { entity_id: this._entity, hs_color: [Math.round(this._sel[0]), Math.round(this._sel[1] * 100)] });
    };
    if (final || now - this._last > 200) go();
    else this._pending = setTimeout(go, 200 - (now - this._last));
  }
}
customElements.define("quarto-color-wheel-card", QuartoColorWheelCard);
window.customCards.push({ type: "quarto-color-wheel-card", name: "Quarto colour wheel", description: "Colour wheel for an RGB light" });
