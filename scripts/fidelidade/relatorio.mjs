// ADR-0010 (#23): gera docs/fidelidade/relatorio.md a partir das medições do
// banco e das polares de referência (data/polares/*.json). Funções puras de
// formatação — a medição acontece em medir.mjs.
import { interpolarPolar, desvioPercent } from "./polar.mjs";

export const TOLERANCIA_PERCENT = 2;

const fmt = (n, d = 2) => (n === null || n === undefined ? "—" : n.toFixed(d));
const sinal = n => (n > 0 ? "+" : "") + n.toFixed(1);

// Enriquece cada célula medida com referência e desvio.
export function comparar(celulas, polar) {
  return celulas.map(c => {
    const ref = c.capotou || c.kn === null ? null : interpolarPolar(polar, c.twsKn, c.twaGraus);
    const desvio = ref ? desvioPercent(c.kn, ref.kn) : null;
    return { ...c, referenciaKn: ref ? ref.kn : null, extrapolado: ref?.extrapolado ?? false, desvio };
  });
}

function tabelaDaClasse(celulas, polar) {
  const ventos = [...new Set(celulas.map(c => c.twsKn))];
  const angulos = [...new Set(celulas.map(c => c.twaGraus))];
  const por = (w, a) => celulas.find(c => c.twsKn === w && c.twaGraus === a);
  const temReferencia = Boolean(polar?.ventoKn?.length);
  const linhas = [];
  for (const vento of ventos) {
    linhas.push(`### Vento real de ${vento} nós`, "");
    linhas.push("| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |");
    linhas.push("| --- | --- | --- | --- | --- | --- |");
    for (const angulo of angulos) {
      const c = por(vento, angulo);
      if (!c) continue;
      const fora = c.desvio !== null && Math.abs(c.desvio) > TOLERANCIA_PERCENT;
      const obs = c.capotou ? "capotou" : !c.estavel ? "não estabilizou" : c.extrapolado ? "fora da tabela" : "";
      linhas.push(`| ${angulo}° | ${fmt(c.kn)} | ${fmt(c.referenciaKn)} | ${
        c.desvio === null ? "—" : (fora ? "**" : "") + sinal(c.desvio) + "%" + (fora ? "**" : "")
      } | ${c.escotaMain}% | ${obs} |`);
    }
    linhas.push("");
  }
  if (!temReferencia) {
    linhas.splice(0, 0,
      `Polar de referência: **${polar?.estado ?? "pendente"}** — sem tabela; coluna "polar" vazia de propósito.`, "");
  }
  return linhas.join("\n");
}

function resumoDaClasse(nome, celulas, polar) {
  const linhas = [`### ${nome}`, ""];
  const validas = celulas.filter(c => c.desvio !== null);
  const capotou = celulas.filter(c => c.capotou);
  const instaveis = celulas.filter(c => !c.capotou && !c.estavel);
  if (validas.length) {
    const pior = validas.reduce((a, b) => (Math.abs(b.desvio) > Math.abs(a.desvio) ? b : a));
    const fora = validas.filter(c => Math.abs(c.desvio) > TOLERANCIA_PERCENT);
    const media = validas.reduce((s, c) => s + Math.abs(c.desvio), 0) / validas.length;
    linhas.push(
      `- Células com referência: ${validas.length}; fora da tolerância de ${TOLERANCIA_PERCENT}%: **${fora.length}** (${(fora.length / validas.length * 100).toFixed(0)}%).`,
      `- Desvio médio absoluto: ${media.toFixed(1)}%. Pior célula: ${pior.twsKn} kn / ${pior.twaGraus}° com ${sinal(pior.desvio)}% (${fmt(pior.kn)} kn simulado × ${fmt(pior.referenciaKn)} kn polar).`
    );
  } else {
    linhas.push(
      `- Sem polar de referência utilizável (${polar?.estado ?? "pendente"}): **não é possível quantificar o distanciamento da realidade** até a classe responder ao convite. A tabela acima é a linha de base do comportamento atual.`
    );
  }
  // Consistência interna: o quanto a física entrega das próprias metas do
  // jogo (polarKnots, estimativas no código). Não é referência externa.
  const internas = celulas.filter(c => !c.capotou && c.kn !== null && c.alvoInternoKn > 0.2);
  if (internas.length) {
    const desvios = internas.map(c => ({ c, d: desvioPercent(c.kn, c.alvoInternoKn) }));
    const media = desvios.reduce((s, x) => s + Math.abs(x.d), 0) / desvios.length;
    const pior = desvios.reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a));
    linhas.push(
      `- Consistência interna (medido × meta embutida no jogo, que é estimativa — não referência externa): desvio médio absoluto ${media.toFixed(1)}%; pior célula ${pior.c.twsKn} kn / ${pior.c.twaGraus}° com ${sinal(pior.d)}%.`
    );
  }
  // Maior salto de velocidade entre ventos consecutivos, por ângulo: onde o
  // modelo concentra a transição para o planeio.
  const ventos = [...new Set(celulas.map(c => c.twsKn))].sort((a, b) => a - b);
  const angulos = [...new Set(celulas.map(c => c.twaGraus))];
  let salto = null;
  for (const angulo of angulos) {
    for (let i = 1; i < ventos.length; i++) {
      const de = celulas.find(c => c.twsKn === ventos[i - 1] && c.twaGraus === angulo);
      const para = celulas.find(c => c.twsKn === ventos[i] && c.twaGraus === angulo);
      if (de?.kn == null || para?.kn == null) continue;
      const d = para.kn - de.kn;
      if (!salto || d > salto.d) salto = { d, de: de.twsKn, para: para.twsKn, angulo, knDe: de.kn, knPara: para.kn };
    }
  }
  if (salto) {
    linhas.push(
      `- Maior salto entre ventos consecutivos: +${salto.d.toFixed(1)} kn de ${salto.de}→${salto.para} kn a ${salto.angulo}° (${fmt(salto.knDe)}→${fmt(salto.knPara)} kn) — região da transição de planeio no modelo.`
    );
  }
  if (capotou.length) {
    linhas.push(`- Capotou em ${capotou.length} célula(s): ${capotou.map(c => `${c.twsKn} kn/${c.twaGraus}°`).join(", ")}.`);
  } else {
    linhas.push("- Nenhum capotamento em nenhuma célula, nem a 20 nós com escora máxima.");
  }
  if (instaveis.length) {
    linhas.push(`- Não estabilizou em ${instaveis.length} célula(s): ${instaveis.map(c => `${c.twsKn} kn/${c.twaGraus}°`).join(", ")}.`);
  }
  linhas.push("");
  return linhas.join("\n");
}

// Análise datada desta rodada de medição; revisar a cada mudança da física.
const HIPOTESES = `## Hipóteses de causa (análise de 2026-11-28, sem alterar a física)

Onde a física está potencialmente mais longe da realidade, na leitura desta linha de base:

1. **As metas internas são estimativas, não dados.** O próprio código marca a polar embutida
   ("Estimated flat-water targets, not an official VPP", \`dist/game.js\`). A boa consistência interna
   mostra que o modelo entrega o que foi programado; o risco de fidelidade está nas metas, que só a
   comparação com polares oficiais das classes resolve.
2. **Nenhum capotamento, nem a 20 nós.** Com escora máxima, o alvo de adernamento dos dinghies fica
   limitado a ~40° (\`rollTarget\`, clamp de ±0,70 rad) e o limiar de capotamento é 54° — na prática,
   ILCA e Optimist não capotam na grade medida. Na vida real, 16–20 nós é condição de capotamento
   frequente para as duas classes. Princípio 6 da #23 (consequências reais) fica sem exercício.
3. **Transição de planeio concentrada entre 16 e 20 nós.** No ILCA, a popa/través fica em platô de
   ~6 kn a 16 nós e salta para ~10 kn a 20 nós (o \`planeWind\` interno do ILCA é [14, 27] nós). O
   planeio real do ILCA 7 começa mais cedo no través largo; sem polar oficial não dá para quantificar.
4. **Chop de vento sem ondulação.** O jogo deriva ondas da intensidade do vento (\`makeWater\`), então
   mesmo "sem mar" há chop a 16–20 nós, que pesa na orça. Polares de referência são de água plana —
   alinhar essa premissa na calibração com as classes.
5. **Popa pura (180°) perde para 140°–150°** em todos os ventos — coerente com a física (vela
   panada, sem balão), mas o ângulo ótimo de popa da #23 (145°–165° no ILCA) deve ser conferido na
   calibração.

Para transformar estas hipóteses em números: polares oficiais (ou medições de referência) das
classes ILCA e Optimist, e a entrada do J/70 no jogo (a tabela ORC "a verificar" já está pronta).
`;

export function gerarRelatorio({ data, classes }) {
  const partes = [
    "# Relatório de fidelidade física (banco de testes)",
    "",
    `Gerado por \`npm run fidelidade\` em ${data}. Não editar à mão: o relatório é regerado a cada medição.`,
    "",
    "Banco: física do cliente web (`dist/`) rodando sem tela em Node (ADR-0010), passo fixo de 1/40 s",
    "(o mesmo do laço do jogo), vento real constante (rajada = vento), mar sem ondulação, sem corrente,",
    "barco ancorado na origem do campo (a dinâmica do barco não é alterada; a âncora só isola a célula de",
    "medida da variação espacial de vento do jogo). Escora máxima ativa (Espaço), busca da escota que",
    "maximiza a velocidade, estabilização detectada por janelas de 30 s e medida na média dos últimos 60 s.",
    "",
    `Tolerância da equipe (#23): **${TOLERANCIA_PERCENT}%** em relação à polar de referência.`,
    "",
    "O chop de vento que o próprio jogo deriva da intensidade do vento (`makeWater`) permanece ativo —",
    "faz parte da física medida. Polares de referência são de água plana; essa diferença entra nas hipóteses.",
    "",
  ];
  for (const { nome, polar, celulas } of classes) {
    partes.push(`## ${nome}`, "", tabelaDaClasse(celulas, polar), "");
  }
  partes.push("## Resumo", "");
  for (const { nome, polar, celulas } of classes) partes.push(resumoDaClasse(nome, celulas, polar));
  partes.push(HIPOTESES);
  return partes.join("\n");
}
