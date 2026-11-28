// ADR-0010 (#23): medição de velocidade estável da física do cliente web,
// sem tela. Para cada (classe, vento real, ângulo de vento real) o banco:
//   1. fixa vento constante (rajada = vento), mar sem ondulação e sem corrente;
//   2. mantém o barco ancorado na origem do campo (bancada: o vento local do
//      jogo varia com a posição; ancorar isola a célula de medida — a dinâmica
//      do barco, incl. chop de vento e escora, não é alterada);
//   3. busca a regulagem de escota que maximiza a velocidade (grosseira + fina);
//   4. deixa o barco estabilizar e mede a média de waterSpeed na janela final.
// O passo é o mesmo do laço do jogo: tick(1/40).
import { estaEstavel, mediaDaJanela } from "./polar.mjs";

export const PASSO_S = 1 / 40;
export const VENTOS_KN = [6, 8, 10, 12, 16, 20];
export const ANGULOS_GRAUS = Array.from({ length: 15 }, (_, i) => 40 + i * 10);

const KN = 0.514444;
const JANELA_MEDIDA_S = 60;
const TETO_BUSCA_S = 45;
const TETO_ESTABILIZA_S = 420;

function ambiente(twsKn) {
  return {
    wind: twsKn, gust: twsKn, dir: 0,
    wave: 0, waveDir: 0, period: 7,
    tide: 0, tideRate: 0, current: 0, currentDir: 0,
  };
}

function correr(banco, { twsKn, twaGraus, escota, duracaoSeg, ateEstabilizar = false }) {
  banco.prepararAmbiente(ambiente(twsKn));
  const barco = banco.novoBarco();
  banco.zerarRelogioDoOceano(); // fases do chop iguais em toda corrida (determinismo)
  banco.definirRumo(twaGraus * Math.PI / 180);
  banco.definirEscotas(escota.main, escota.jib);
  banco.segurar("Space"); // escora máxima, como uma tripulação real
  const amostras = [];
  let t = 0, capotou = false;
  const passosPorTrecho = Math.round(1 / PASSO_S); // 1 s simulado por chamada
  const trechos = Math.ceil(duracaoSeg);
  for (let trecho = 0; trecho < trechos; trecho++) {
    for (const [ms, heel, caiu] of banco.correrTrecho(passosPorTrecho, PASSO_S)) {
      t += PASSO_S;
      amostras.push({ t, kn: ms / KN, heel });
      if (caiu) { capotou = true; break; }
    }
    if (capotou) break;
    if (ateEstabilizar && t >= JANELA_MEDIDA_S * 2 && estaEstavel(amostras, { janelaSeg: 30 })) break;
  }
  banco.soltar("Space");
  const fim = amostras.length ? amostras[amostras.length - 1].t : 0;
  const kn = mediaDaJanela(amostras, Math.max(0, fim - JANELA_MEDIDA_S), fim);
  const heelMedio = amostras.length
    ? amostras.reduce((s, a) => s + a.heel, 0) / amostras.length : 0;
  return { kn, capotou, duracao: fim, amostras, barco, heelMedio };
}

// Busca da regulagem: varredura grosseira da escota principal (passo 10) e
// refinamento (passo 2) em torno do melhor ponto. Classes piloto (ILCA,
// Optimist) não têm genoa; para classes com jibShare a busca fica só na main
// e a genoa fica na régua manual do jogo (documentado no relatório).
export function buscarRegulagem(banco, { twsKn, twaGraus }) {
  const avaliar = main => correr(banco, {
    twsKn, twaGraus, escota: { main, jib: main }, duracaoSeg: TETO_BUSCA_S,
  });
  let melhor = { main: 0, kn: -Infinity, capotou: false };
  for (let main = 0; main <= 100; main += 10) {
    const r = avaliar(main);
    const kn = r.capotou ? -1 : (r.kn ?? 0);
    if (kn > melhor.kn) melhor = { main, kn, capotou: r.capotou };
  }
  for (let main = Math.max(0, melhor.main - 10) + 2; main < Math.min(100, melhor.main + 10); main += 2) {
    const r = avaliar(main);
    const kn = r.capotou ? -1 : (r.kn ?? 0);
    if (kn > melhor.kn) melhor = { main, kn, capotou: r.capotou };
  }
  return melhor;
}

// Mede uma célula da grade: busca a regulagem e roda até estabilizar.
export function medirCelula(banco, { classe, twsKn, twaGraus }) {
  banco.selecionarClasse(classe);
  const regulagem = buscarRegulagem(banco, { twsKn, twaGraus });
  const final = correr(banco, {
    twsKn, twaGraus, escota: { main: regulagem.main, jib: regulagem.main },
    duracaoSeg: TETO_ESTABILIZA_S, ateEstabilizar: true,
  });
  const estavel = !final.capotou && estaEstavel(final.amostras, { janelaSeg: 30 });
  return {
    classe, twsKn, twaGraus,
    escotaMain: regulagem.main,
    kn: final.capotou ? null : final.kn,
    capotou: final.capotou,
    estavel,
    alvoInternoKn: banco.polarInterna(twsKn, twaGraus),
    duracaoSimuladaSeg: Math.round(final.duracao),
  };
}

export function medirClasse(banco, classe, { ventos = VENTOS_KN, angulos = ANGULOS_GRAUS, aoPasso } = {}) {
  const celulas = [];
  for (const twsKn of ventos) {
    for (const twaGraus of angulos) {
      const celula = medirCelula(banco, { classe, twsKn, twaGraus });
      celulas.push(celula);
      aoPasso?.(celula);
    }
  }
  return celulas;
}
