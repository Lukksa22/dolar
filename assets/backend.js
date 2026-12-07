// === Config ===
const DEFAULTS = {
  volumen: 500000,
  oficial: 1455, // se puede sobrescribir por remoto o localStorage
};

// === Helpers DOM ===
const $ = (s) => document.querySelector(s);
const elVolumen = $("#volumen");
const elOficial = $("#oficial");
const elPrex = $("#prexVenta");
const elVolumenUsd = $("#volumenUsd");
const elStartArs = $("#startArs");
const elStartUsd = $("#startUsd");
const elGuardar = $("#guardarOficial");
const elStatus = $("#status");
const elPrints = $("#prints");
const elRefresh = $("#refresh");

const idMap = {
  "belo_usdc_ars": ["belo","USDC","ARS","totalBid"],
  "belo_usdt_ars": ["belo","USDT","ARS","totalBid"],
  "belo_usdt_usd": ["belo","USDT","USD","totalAsk"],
  "buenbit_usdc_ars": ["buenbit","USDC","ARS","totalBid"],
  "buenbit_usdt_ars": ["buenbit","USDT","ARS","totalBid"],
  "buenbit_usdt_usd": ["buenbit","USDT","USD","totalAsk"],
  "cocos_usdc_ars": ["cocoscrypto","USDC","ARS","totalBid"],
  "cocos_usdt_ars": ["cocoscrypto","USDT","ARS","totalBid"],
  "tiendacrypto_usdc_ars": ["tiendacrypto","USDC","ARS","totalBid"],
  "tiendacrypto_usdt_ars": ["tiendacrypto","USDT","ARS","totalBid"],
  "tiendacrypto_usdt_usd": ["tiendacrypto","USDT","USD","totalAsk"],
  "tiendacrypto_usdc_usd": ["tiendacrypto","USDC","USD","totalAsk"],
  "fiwind_usdc_ars": ["fiwind","USDC","ARS","totalBid"],
  "fiwind_usdt_ars": ["fiwind","USDT","ARS","totalBid"],
  "fiwind_usdt_usd": ["fiwind","USDT","USD","totalAsk"],
  "fiwind_usdc_usd": ["fiwind","USDC","USD","totalAsk"],
};

// 
// === Estado ===
const coins = ["USDT","USDC"];
const exchanges = ["belo","cocoscrypto","buenbit","fiwind","tiendacrypto"];
const btcVenues = exchanges.concat(["lemoncash"]);
const actions = ["totalAsk","totalBid"];
const fiats = ["USD","ARS"];
let prices = initPrices();

// Libro fijo: mismo tamaño en todos los exchanges. 0.01 BTC es el default de CriptoYa.
const BTC_BOOK = 0.01;
// Las cotizaciones públicas de Prex no traen "vender 1 USD = 1670 ARS".
// Ese tipo se carga a mano y se guarda como el oficial.
const PREX_DEFAULT = 1670;
let prexVenta = PREX_DEFAULT;
let btcStart = "ARS";
let btcPrices = initBtcPrices();
let lemonQuote = { usdtArsAsk: null, usdtArsBid: null, usdtUsdAsk: null };
let bankFx = { brubank: null };

const venueName = {
  belo: "Belo",
  buenbit: "Buenbit",
  fiwind: "Fiwind",
  cocoscrypto: "Cocos",
  tiendacrypto: "TiendaCrypto",
  lemoncash: "Lemon",
};

function initBtcPrices() {
  const p = {};
  for (const ex of btcVenues) {
    p[ex] = {
      ARS: { totalAsk: null, totalBid: null },
      USD: { totalAsk: null, totalBid: null },
    };
  }
  return p;
}

// not used exchange in formulas
const exceptionsExchanges = ["fiwind"];

function initPrices() {
  const p = {};
  for (const ex of exchanges) {
    p[ex] = {};
    for (const coin of coins) {
      p[ex][coin] = { USD: { totalAsk: null, totalBid: null }, ARS: { totalAsk: null, totalBid: null } };
    }
  }
  return p;
}

// === Utils ===
const roundTo = (x, d) => {
  const k = 10 ** d;
  return Math.round((x + Number.EPSILON) * k) / k;
};
const nowHHMMSS = () => new Date().toLocaleTimeString([], { hour12:false });

const setStatus = (t) => elStatus.textContent = t;

async function fetchJSON(url, { timeoutMs = 8000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function fetchJSONSoft(url) {
  try {
    return await fetchJSON(url);
  } catch (e) {
    console.error(e);
    return null;
  }
}

// === Persistencia de 'oficial' ===
function loadOficialLocal() {
  const raw = localStorage.getItem("oficial");
  return raw ? Number(raw) : null;
}
function saveOficialLocal(v) {
  localStorage.setItem("oficial", String(v));
}
function loadPrexLocal() {
  const raw = localStorage.getItem("prexVenta");
  return raw ? Number(raw) : null;
}
function savePrexLocal(v) {
  localStorage.setItem("prexVenta", String(v));
}

function positiveNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// === Carga inicial de inputs ===
async function initInputs() {
  const oficial = loadOficialLocal();
  const savedPrex = loadPrexLocal();

  elVolumen.value = DEFAULTS.volumen;
  elOficial.value = oficial != null ? oficial : DEFAULTS.oficial;
  prexVenta = savedPrex != null && savedPrex > 0 ? savedPrex : PREX_DEFAULT;
  if (elPrex) elPrex.value = prexVenta;
}

elGuardar.addEventListener("click", async () => {
  const v = Number(elOficial.value);
  const prex = Number(elPrex.value);
  if (!isFinite(v) || v <= 0) { alert("Valor inválido para 'oficial'."); return; }
  if (!isFinite(prex) || prex <= 0) { alert("Valor inválido para Prex."); return; }
  saveOficialLocal(v);
  prexVenta = prex;
  savePrexLocal(prex);
  renderBtc();
  setStatus("💾 Guardado local en este navegador");
});

// === Lectura de precios ===
async function readAll() {
  const urls = [];
  for (const coin of coins) for (const fiat of fiats) urls.push({ coin, fiat, url: `https://criptoya.com/api/${coin}/${fiat}/0.1` });
  const out = initPrices();
  const [chunks, btcArs, btcUsd, dolarList] = await Promise.all([
    Promise.all(urls.map(({url}) => fetchJSON(url))),
    fetchJSONSoft(`https://criptoya.com/api/BTC/ARS/${BTC_BOOK}`),
    fetchJSONSoft(`https://criptoya.com/api/BTC/USD/${BTC_BOOK}`),
    fetchJSONSoft("https://api.comparadolar.ar/usd"),
  ]);
  let idx = 0;
  lemonQuote = { usdtArsAsk: null, usdtArsBid: null, usdtUsdAsk: null };
  for (const { coin, fiat } of urls) {
    const d = chunks[idx++];
    for (const ex of exchanges) {
      if (d[ex]) {
        out[ex][coin][fiat].totalAsk = d[ex].totalAsk ?? out[ex][coin][fiat].totalAsk;
        out[ex][coin][fiat].totalBid = d[ex].totalBid ?? out[ex][coin][fiat].totalBid;
      }
    }
    if (coin === "USDT" && d.lemoncash) {
      if (fiat === "ARS") {
        lemonQuote.usdtArsAsk = positiveNum(d.lemoncash.totalAsk);
        lemonQuote.usdtArsBid = positiveNum(d.lemoncash.totalBid);
      }
      if (fiat === "USD") lemonQuote.usdtUsdAsk = positiveNum(d.lemoncash.totalAsk);
    }
  }
  prices = out;
  applyBtcBook(btcArs, "ARS");
  applyBtcBook(btcUsd, "USD");
  applyBanks(dolarList);
  return out;
}

function applyBtcBook(book, fiat) {
  if (!book || typeof book !== "object") return;
  for (const ex of btcVenues) {
    const q = book[ex];
    btcPrices[ex][fiat] = {
      totalAsk: positiveNum(q && q.totalAsk),
      totalBid: positiveNum(q && q.totalBid),
    };
  }
}

function applyBanks(lista) {
  bankFx = { brubank: null };
  if (!Array.isArray(lista)) return;
  const row = lista.find((x) => x && x.slug === "brubank-ultra" && x.stale === false);
  const ask = positiveNum(row && row.ask);
  const bid = positiveNum(row && row.bid);
  if (ask && bid) {
    bankFx.brubank = {
      ask,
      bid,
      note: (row.conditions && String(row.conditions)) || "Solo clientes Ultra",
    };
  }
}

// === Lógicas auxiliares como en Python ===
function best_ER_in_exchange(prices, exchange, coinsList, fiat, actionRequested) {
  let best = null;
  let best_coin = coinsList[0];
  for (const coin of coinsList) {
    const v = prices[exchange][coin][fiat][actionRequested];
    if (v == null) continue;
    if (best == null) {
      best = v; best_coin = coin;
    } else {
      if (actionRequested === "totalAsk") {
        if (v < best) { best = v; best_coin = coin; }
      } else {
        if (v > best) { best = v; best_coin = coin; }
      }
    }
  }
  return { best_value: best, best_coin };
}

function comision(exchange_in, exchange_out) {
  const comision_rates = {
    "belo": 1,
    "buenbit": 1,
    "cocoscrypto": 0,
    "fiwind": 0.5,
    "tiendacrypto": 0,
  };
  if (exchange_in === exchange_out) {
    return 0;
  } else {
    // fallback seguro: si no existe la exchange, devuelve 0
    return comision_rates.hasOwnProperty(exchange_in) ? comision_rates[exchange_in] : 0;
  }
}


function best_ratio(prices, oficial, volumen, exceptionsExchanges = []) {
  const top = [];

  for (const coin of coins) {
    for (const ex_in of exchanges) {
      if (exceptionsExchanges.includes(ex_in)) continue;
      for (const ex_out of exchanges) {
        if (exceptionsExchanges.includes(ex_out)) continue;

        const inKey  = typeof exchangeCheck === "function" ? exchangeCheck(ex_in)  : ex_in;
        const outKey = typeof exchangeCheck === "function" ? exchangeCheck(ex_out) : ex_out;

        const ask = prices?.[inKey]?.[coin]?.USD?.totalAsk ?? null;
        const bid = prices?.[outKey]?.[coin]?.ARS?.totalBid ?? null;
        if (ask == null || bid == null || ask <= 0 || volumen <= 0 || oficial <= 0) continue;

        const USDtoCoin = roundTo(1 / ask, 4);
        const ratio = ((volumen / oficial - comision(ex_in, ex_out)) * USDtoCoin * bid / volumen);
        const pct = Number(((ratio - 1) * 100).toFixed(3));
        if (!Number.isFinite(pct)) continue;

        const desc = `oficial -> ${ex_in}${coin} -> ${ex_out}ARS`;
        top.push([pct, desc]); // acumulamos TODO candidato
      }
    }
  }

  // Ordenamos numéricamente de mayor a menor y nos quedamos con 5
  top.sort((a, b) => b[0] - a[0]);
  return top.slice(0, 5);
}

// helper to avoid reference error in case exchange name was accidentally mistyped
function exchangeCheck(name){
  return exchanges.includes(name) ? name : exchanges[0];
}

// === Render ===
function renderWidgets(prices) {
  for (const id in idMap) {
    const [ex, coin, fiat, action] = idMap[id];
    const v = prices?.[ex]?.[coin]?.[fiat]?.[action];
    const el = document.getElementById(id);
    if (el) el.textContent = v != null ? (fiat === "USD" ? Number(v).toFixed(4) : Number(v).toFixed(2)) : "—";
  }
}

/* ===========================
   renderPrints actualizado:
   escribe cada línea en su span correspondiente
   y colorea según signo del primer número encontrado
   =========================== */

// extrae el primer número (puede tener signo y decimales) en un string
function extractFirstNumber(text) {
  if (!text) return null;
  const m = text.match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function extractFirstFourCharacters(str) {
  const slicedStr = str.slice(0, 4);
  if (/^-/.test(slicedStr)) {
    // The first character is a '-'
    return -1;
  } else if (/^\d+\.\d+$/.test(slicedStr)) {
    // The first four characters are numbers with a '.' separator
    return parseFloat(slicedStr);
  } else {
    // Invalid input
    return null;
  }
}

// aplica color directo al span según signo del número extraído
function applyColorToSpan(span, text, i) {
  // resetear estilo
  span.style.color = "";
  const num = extractFirstFourCharacters(text);
  if (num == null || Number.isNaN(num)) return;
  if (i === 0) return;

  if (num < 0) {
    span.style.color = "red";
  } else if (num < 0.2) {    
    span.style.color = "orange";
  } else if (num < 0.6) {
    span.style.color = "seagreen";
  } else if (num < 1) {
    span.style.color = "GreenYellow";
  } else {
    span.style.color = "Lime"; 
  }
}

const LIST_ROWS = 10;

function fitList(container) {
  if (!container || container.dataset.sized === "user") return;
  const lines = [...container.querySelectorAll(":scope > .line")].filter((line) => (line.textContent || "").length > 0);
  const shown = lines.slice(0, LIST_ROWS);
  if (!shown.length) {
    container.style.height = "";
    return;
  }
  const cs = getComputedStyle(container);
  const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const border = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  const h = shown.reduce((sum, line) => sum + line.offsetHeight, 0) + pad + border;
  container.style.height = `${Math.ceil(h)}px`;
}

function bindListResize(container) {
  if (!container) return;
  const handle = container.parentElement && container.parentElement.querySelector(".console-resize");
  if (!handle || handle.dataset.bound) return;
  handle.dataset.bound = "1";
  const apply = (height) => {
    container.style.height = `${Math.max(36, Math.round(height))}px`;
    container.dataset.sized = "user";
  };
  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startH = container.getBoundingClientRect().height;
    const move = (ev) => apply(startH + ev.clientY - startY);
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  });
  handle.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" ? 28 : -28;
    apply(container.getBoundingClientRect().height + delta);
  });
}

bindListResize(elPrints);
bindListResize(document.getElementById("btcPrints"));
window.addEventListener("resize", () => {
  fitList(elPrints);
  fitList(document.getElementById("btcPrints"));
});

function renderPrints(prices) {
  const volumen = Number(elVolumen.value);
  const oficial = Number(elOficial.value);

  const line1 = `${nowHHMMSS()} dolar oficial: ${oficial}`;
  const line2 = " ";

  const ask_belo_usdt = prices.belo.USDT.USD.totalAsk;
  const bid_belo_usdt_ars = prices.belo.USDT.ARS.totalBid;
  const bid_cocos_usdt_ars = prices.cocoscrypto.USDT.ARS.totalBid;

  const usdt_per_usd_belo = roundTo(1/Number(ask_belo_usdt), 4);
  const pct_a = ((volumen / oficial * usdt_per_usd_belo * bid_belo_usdt_ars / volumen - 1) * 100).toFixed(3);
  const pct_b = ((((volumen / oficial * usdt_per_usd_belo) - 1) * bid_cocos_usdt_ars / volumen - 1) * 100).toFixed(3);

  const { best_value: best_buenbit_ask, best_coin: best_buenbit_coin } = best_ER_in_exchange(prices, "buenbit", ["USDC","USDT"], "USD", "totalAsk");
  const pct_c = ((((volumen / oficial * roundTo(1/Number(best_buenbit_ask),4)) - 0.01) * bid_cocos_usdt_ars / volumen - 1) * 100).toFixed(3);
  
  const top5_ratios = best_ratio(prices, oficial, volumen, exceptionsExchanges)

  let lines_ratios = [[pct_a, `oficial -> beloUSDT -> beloARS`],
                      [pct_b, `oficial -> beloUSDT -> cocoscryptoARS`],
                      [pct_c, `oficial -> buenbit${best_buenbit_coin} -> cocoscryptoARS`]
                      ];
  for (let i = 0; i < top5_ratios.length && i < 5; i++) {
    lines_ratios.push([top5_ratios[i][0], top5_ratios[i][1]]);
  }
  lines_ratios = lines_ratios.filter((row) => Number.isFinite(Number(row[0])));
                        
  lines_ratios = lines_ratios.sort((a, b) => Number(a[0]) - Number(b[0]));
  const distinctList = lines_ratios.filter((item, index, arr) =>
    index === 0 || item[1].trim() !== arr[index - 1][1].trim());

  const lines = [line1, line2, ...distinctList.map(line => `${line[0]}%: ${line[1]}`)];
  
  // Actualiza cada línea en su span correspondiente; si falta la línea la crea.
  for (let i = 0; i < lines.length; i++) {
    const lineId = `prints_line${i+1}`;
    let el = document.getElementById(lineId);
    if (!el) {
      // crear línea si no existe
      el = document.createElement('div');
      el.className = 'line';
      el.id = lineId;
      const span = document.createElement('span');
      span.className = 'line-text';
      el.appendChild(span);
      elPrints.appendChild(el);
    }
    const span = el.querySelector('.line-text') || el;
    const text = lines[i] || '';
    span.textContent = text;

    // Aplicar color según el primer número del texto (si corresponde)
    applyColorToSpan(span, text, i);
  }
  fitList(elPrints);
}

function fmtNum(n, digits) {
  return Number(n).toLocaleString("es-AR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function renderBtcWidgets() {
  for (const ex of exchanges) {
    const prefix = ex === "cocoscrypto" ? "cocos" : ex;
    const askArs = btcPrices[ex].ARS.totalAsk;
    const askUsd = btcPrices[ex].USD.totalAsk;
    setText(`${prefix}_btc_ars`, askArs != null ? fmtNum(askArs, 0) : "—");
    setText(`${prefix}_btc_usd`, askUsd != null ? fmtNum(askUsd, 2) : "—");
  }
  setText("prex_bid", fmtNum(prexVenta, 2));

  const lemonBtc = btcPrices.lemoncash.ARS;
  setText("lemon_usdt_ask", lemonQuote.usdtArsAsk != null ? fmtNum(lemonQuote.usdtArsAsk, 2) : "—");
  setText("lemon_usdt_bid", lemonQuote.usdtArsBid != null ? fmtNum(lemonQuote.usdtArsBid, 2) : "—");
  setText("lemon_btc_ask", lemonBtc.totalAsk != null ? fmtNum(lemonBtc.totalAsk, 0) : "—");
  setText("lemon_btc_bid", lemonBtc.totalBid != null ? fmtNum(lemonBtc.totalBid, 0) : "—");
  setText("lemon_usd_usdt", lemonQuote.usdtUsdAsk != null ? fmtNum(lemonQuote.usdtUsdAsk, 4) : "—");

  if (bankFx.brubank) {
    setText("brubank_ask", fmtNum(bankFx.brubank.ask, 2));
    setText("brubank_bid", fmtNum(bankFx.brubank.bid, 2));
    setText("brubank_note", "plan pago, fuera del ranking");
  } else {
    setText("brubank_ask", "—");
    setText("brubank_bid", "—");
    setText("brubank_note", "sin cotización vigente");
  }
}

function fmtBtc(btc) {
  return `${Number(btc).toFixed(8)} BTC`;
}

function pushBtcRow(rows, btc, base, desc) {
  if (!(btc > 0) || !(base > 0)) return;
  const pct = Number(((btc / base - 1) * 100).toFixed(3));
  if (!Number.isFinite(pct)) return;
  rows.push([pct, desc, btc]);
}

function bookNum(ex, coin, fiat, side) {
  if (ex === "lemoncash") {
    if (coin === "USDT" && fiat === "USD" && side === "totalAsk") return lemonQuote.usdtUsdAsk;
    if (coin === "USDT" && fiat === "ARS" && side === "totalBid") return lemonQuote.usdtArsBid;
    return null;
  }
  const q = prices[ex] && prices[ex][coin] && prices[ex][coin][fiat];
  return positiveNum(q && q[side]);
}

function pairHop(ex, base, quote) {
  return `${venueName[ex] || ex} ${base}/${quote}`;
}

function btcFromUsd(exUsdt, exBtc, usdVol) {
  const usdPerUsdt = bookNum(exUsdt, "USDT", "USD", "totalAsk");
  const usdtArsBid = bookNum(exBtc, "USDT", "ARS", "totalBid");
  const btcBook = btcPrices[exBtc] && btcPrices[exBtc].ARS;
  const btcArsAsk = btcBook && btcBook.totalAsk;
  if (!(usdPerUsdt > 0) || !(usdtArsBid > 0) || !(btcArsAsk > 0)) return null;
  return (usdVol / usdPerUsdt) * usdtArsBid / btcArsAsk;
}

function btcRows() {
  const rows = [];
  if (btcStart === "ARS") {
    const lemonAsk = btcPrices.lemoncash.ARS.totalAsk;
    const volumen = Number(elVolumen.value);
    if (!(lemonAsk > 0)) return { error: "Sin compra BTC/ARS en Lemon" };
    if (!(volumen > 0)) return { error: "Volumen ARS inválido" };
    const base = volumen / lemonAsk;
    for (const ex of btcVenues) {
      const ask = btcPrices[ex].ARS.totalAsk;
      if (!(ask > 0)) continue;
      pushBtcRow(rows, volumen / ask, base, `ARS -> ${pairHop(ex, "BTC", "ARS")}`);
    }
    return { rows, header: `${nowHHMMSS()} arranco con ARS ${fmtNum(volumen, 0)} · 0% = ARS -> Lemon BTC/ARS` };
  }

  const usdVol = Number(elVolumenUsd.value);
  if (!(usdVol > 0)) return { error: "Monto USD inválido" };
  const base = btcFromUsd("lemoncash", "lemoncash", usdVol);
  if (!(base > 0)) return { error: "Lemon no completa USD -> USDT -> BTC" };
  for (const exUsdt of btcVenues) {
    for (const exBtc of btcVenues) {
      const btc = btcFromUsd(exUsdt, exBtc, usdVol);
      if (!(btc > 0)) continue;
      const desc = `USD -> ${pairHop(exUsdt, "USDT", "USD")} -> ${pairHop(exBtc, "USDT", "ARS")} -> ${pairHop(exBtc, "BTC", "ARS")}`;
      pushBtcRow(rows, btc, base, desc);
    }
  }
  return {
    rows,
    header: `${nowHHMMSS()} arranco con USD ${fmtNum(usdVol, 2)} · 0% = USD -> Lemon USDT/USD -> Lemon USDT/ARS -> Lemon BTC/ARS`,
  };
}

function renderBtcConsole(lines) {
  const container = document.getElementById("btcPrints");
  if (!container) return;
  for (let i = 0; i < lines.length; i++) {
    const lineId = `btc_line${i + 1}`;
    let el = document.getElementById(lineId);
    if (!el) {
      el = document.createElement("div");
      el.className = "line";
      el.id = lineId;
      const span = document.createElement("span");
      span.className = "line-text";
      el.appendChild(span);
      container.appendChild(el);
    }
    const span = el.querySelector(".line-text") || el;
    span.textContent = lines[i] || "";
    applyColorToSpan(span, lines[i], i);
  }
  const nodes = container.querySelectorAll(":scope > .line");
  for (let i = lines.length; i < nodes.length; i++) nodes[i].remove();
  fitList(container);
}

function pinBest(lines) {
  const pin = document.getElementById("btcBest");
  const text = document.getElementById("btcBestText");
  if (!pin || !text) return;
  const data = lines.slice(1).filter((line) => line.trim());
  if (data.length <= LIST_ROWS) {
    pin.hidden = true;
    text.textContent = "";
    return;
  }
  const best = data[data.length - 1];
  pin.hidden = false;
  text.textContent = best;
  applyColorToSpan(text, best, 1);
}

function renderBtc() {
  const venta = Number(elPrex && elPrex.value);
  if (Number.isFinite(venta) && venta > 0) prexVenta = venta;
  renderBtcWidgets();

  const result = btcRows();
  if (result.error) {
    pinBest([]);
    renderBtcConsole([`${nowHHMMSS()} ${result.error}`]);
    return;
  }
  const ranked = result.rows.slice().sort((a, b) => a[0] - b[0]);
  const lines = [result.header];
  for (const row of ranked) {
    lines.push(`${row[0].toFixed(3)}%: ${row[1]} = ${fmtBtc(row[2])}`);
  }
  pinBest(lines);
  renderBtcConsole(lines);
}

function setBtcStart(mode) {
  btcStart = mode;
  document.body.dataset.btc = mode;
  elStartArs.classList.toggle("btn-secondary", mode !== "ARS");
  elStartUsd.classList.toggle("btn-secondary", mode !== "USD");
  renderBtc();
}

/* =========================== */


 // === Ciclo ===
async function tick() {
  try {
    setStatus("🔄 Actualizando…");
    const data = await readAll();
    renderWidgets(data);
    renderPrints(data);
    renderBtc();
    setStatus(`✅ Última actualización: ${new Date().toLocaleString()}`);
  } catch (e) {
    console.error(e);
    setStatus(`❌ Error: ${String(e)}`);
  }
}

[elVolumen, elOficial].forEach((el) => el.addEventListener("input", () => {
  renderPrints(prices);
  renderBtc();
}));
elVolumenUsd.addEventListener("input", () => renderBtc());
elPrex.addEventListener("input", () => renderBtc());
elStartArs.addEventListener("click", () => setBtcStart("ARS"));
elStartUsd.addEventListener("click", () => setBtcStart("USD"));
elRefresh.addEventListener("click", () => tick());

window.addEventListener("load", async () => {
  await initInputs();
  await tick();
  setInterval(tick, 25000);
});
