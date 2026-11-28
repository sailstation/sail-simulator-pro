// ADR-0010 (#23): carrega os scripts do cliente web (dist/) como estão, em um
// contexto vm do Node com um DOM mínimo de teste, para rodar a física sem
// navegador e sem tela. Nenhum arquivo do cliente é alterado: o adaptador só
// fornece os globais que o navegador forneceria (document, canvas sem WebGL,
// fetch sem rede) e anexa um epílogo que expõe as alças internas do jogo.
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = join(raiz, "dist");

// Mesma ordem dos <script> do dist/index.html.
export function ordemDosScripts() {
  const html = readFileSync(join(dist, "index.html"), "utf8");
  return [...html.matchAll(/<script src="([^"?]+\.js)(?:\?[^"]*)?"/g)].map(m => m[1]);
}

function contexto2d() {
  // Contexto 2D sem desenho: qualquer método vira no-op; gradientes devolvem
  // um alvo com addColorStop. Propriedades atribuídas (fillStyle etc.) ficam.
  return new Proxy({}, {
    get(alvo, chave) {
      if (!(chave in alvo)) {
        alvo[chave] = () => (String(chave).startsWith("create") ? { addColorStop() {} } : undefined);
      }
      return alvo[chave];
    },
    set(alvo, chave, valor) { alvo[chave] = valor; return true; }
  });
}

function criarElemento(id) {
  const el = {
    id,
    value: "", textContent: "", innerHTML: "", title: "",
    hidden: false, disabled: false, open: false,
    dataset: {}, options: [], children: [],
    style: { setProperty() {}, removeProperty() {} },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute: () => null, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    append() {}, appendChild() {}, replaceChildren() {}, remove() {},
    focus() {}, blur() {}, showModal() {}, close() {},
    setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false,
    querySelectorAll: () => [], querySelector: () => null, matches: () => false,
    // Sem WebGL de propósito: em "sea3d" o jogo cai na carta tática 2D (scene=null).
    getContext: tipo => (tipo === "2d" && id !== "sea3d" ? contexto2d() : null),
    firstElementChild: { offsetWidth: 40 },
    clientWidth: 800, clientHeight: 600, offsetWidth: 800, offsetHeight: 600,
  };
  el.parentElement = { clientWidth: 800, clientHeight: 600 };
  return el;
}

function criarSandbox() {
  const elementos = new Map();
  const porId = id => {
    if (!elementos.has(id)) elementos.set(id, criarElemento(id));
    return elementos.get(id);
  };
  const document = {
    getElementById: porId,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: tag => criarElemento("novo:" + tag),
    createTreeWalker: () => ({ nextNode: () => null, currentNode: null }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    body: { className: "", dataset: {}, style: { setProperty() {}, removeProperty() {} },
      classList: { add() {}, remove() {}, toggle() {} } },
    documentElement: { lang: "pt-BR", dataset: {} },
    hidden: false,
  };
  const sandbox = {
    console,
    document,
    navigator: { language: "pt-BR" },
    location: { search: "", href: "https://banco.local/", assign() {}, replace() {} },
    performance: { now: () => Date.now() },
    devicePixelRatio: 1,
    NodeFilter: { SHOW_TEXT: 4 },
    Event: class Event { constructor(type) { this.type = type; } },
    ResizeObserver: class ResizeObserver { observe() {} unobserve() {} disconnect() {} },
    AbortSignal: { timeout: () => ({}) },
    URLSearchParams,
    // Sem rede em tempo de execução: as chamadas (previsão, conta) falham na hora
    // e o jogo cai nas condições de treino, como no navegador sem internet.
    fetch: () => Promise.reject(new Error("rede desativada no banco de fidelidade")),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame() {},
    setInterval: () => 0,
    clearInterval() {},
    setTimeout: (fn, ms, ...args) => { const t = setTimeout(fn, ms, ...args); t.unref?.(); return t; },
    clearTimeout,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  sandbox.removeEventListener = () => {};
  sandbox.dispatchEvent = () => true;
  return sandbox;
}

// Epílogo: roda no mesmo escopo léxico dos scripts do jogo e expõe as alças
// do banco. É a única parte que não vem do dist/ — não muda comportamento,
// apenas lê e dirige o estado que a interface dirigiria.
const EPILOGO = `
;globalThis.__banco = {
  classes,
  barco: () => boats[0],
  classeAtual: () => boatClass,
  selecionarClasse(nome) {
    if (!classes[nome]) throw new Error("classe desconhecida: " + nome);
    boatClass = nome;
  },
  prepararAmbiente(env) {
    manualWind = null;
    windShift = null;
    conditions = { ...conditions, ...env };
    course.water = makeWater(conditions);
  },
  novoBarco() {
    setup([{ name: "Banco", seat: 0 }]);
    return boats[0];
  },
  definirRumo(rumo) {
    const b = boats[0];
    b.h = rumo; b.vx = 0; b.vy = 0; b.speed = 0; b.waterSpeed = 0;
  },
  definirEscotas(main, jib) {
    document.getElementById("mainTrim").value = String(main);
    document.getElementById("jibTrim").value = String(jib);
  },
  segurar(codigo) { keys.add(codigo); },
  soltar(codigo) { keys.delete(codigo); },
  passo(dt) { simulate(boats[0], dt); },
  ancorarNaOrigem() { boats[0].x = 0; boats[0].y = 0; },
  // Roda um trecho inteiro dentro do contexto (rápido: um cruzamento de
  // fronteira por chamada). Devolve [waterSpeed m/s, |heel| rad, capotou] por passo.
  correrTrecho(passos, dt) {
    const b = boats[0];
    const saida = [];
    for (let i = 0; i < passos; i++) {
      simulate(b, dt);
      oceanTime += dt;
      b.x = 0; b.y = 0;
      saida.push([b.waterSpeed, Math.abs(b.heel), b.downSide ? 1 : 0]);
      if (b.downSide) break;
    }
    return saida;
  },
  avancarOceano(dt) { oceanTime += dt; },
  relogioDoOceano: () => oceanTime,
  zerarRelogioDoOceano() { oceanTime = 0; },
  tempoDeCorrida: () => time,
  vento: () => windReadings(boats[0], time),
  trimIdeal: () => idealSheet(wrap(windReadings(boats[0], time).apparent.from - boats[0].h), rigs.main),
  // Meta interna do próprio jogo (polarKnots): estimativa embutida no código,
  // "not an official VPP" — usada só para consistência interna, nunca como
  // referência externa de fidelidade.
  polarInterna: (twsKn, twaGraus) => polarKnots(classes[boatClass], twsKn, twaGraus),
};
`;

export async function carregarJogo() {
  const sandbox = criarSandbox();
  const ctx = vm.createContext(sandbox, { name: "banco-fidelidade" });
  const fonte = ordemDosScripts()
    .map(nome => readFileSync(join(dist, nome), "utf8"))
    .join("\n;\n");
  vm.runInContext(fonte + "\n" + EPILOGO, ctx, { filename: "banco-headless.js" });
  // Deixa a carga inicial assíncrona assentar (updateWeather sem rede cai nas
  // condições de treino e roda setup() de novo) antes de configurar o banco.
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  return sandbox.__banco;
}
