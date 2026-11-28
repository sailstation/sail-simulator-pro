// ADR-0010 (#23): roda o banco de fidelidade completo (npm run fidelidade).
// Mede as classes piloto presentes no jogo, compara com as polares de
// referência (data/polares/) e grava docs/fidelidade/resultados.json e
// docs/fidelidade/relatorio.md.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { carregarJogo } from "./headless.mjs";
import { medirClasse } from "./medir.mjs";
import { comparar, gerarRelatorio } from "./relatorio.mjs";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lerPolar = nome => JSON.parse(readFileSync(join(raiz, "data", "polares", nome), "utf8"));

// Classe no jogo × polar de referência. J/70 não está no jogo: só a polar fica
// registrada até a classe entrar (issue própria, ver #23).
const PILOTOS = [
  { nome: "ILCA 7", classeNoJogo: "ilca", polar: "ilca7.json" },
  { nome: "Optimist", classeNoJogo: "optimist", polar: "optimist.json" },
];

const banco = await carregarJogo();
const classes = [];
for (const piloto of PILOTOS) {
  const polar = lerPolar(piloto.polar);
  console.log(`Medindo ${piloto.nome} (${piloto.classeNoJogo})…`);
  const inicio = Date.now();
  const medidas = medirClasse(banco, piloto.classeNoJogo, {
    aoPasso: c => process.stdout.write(
      `  ${c.twsKn} kn ${c.twaGraus}°: ${c.capotou ? "capotou" : c.kn.toFixed(2) + " kn"}${c.estavel || c.capotou ? "" : " (sem estabilizar)"}\n`),
  });
  console.log(`  ${medidas.length} células em ${((Date.now() - inicio) / 1000).toFixed(0)} s`);
  classes.push({ nome: piloto.nome, polar, celulas: comparar(medidas, polar) });
}

const saida = join(raiz, "docs", "fidelidade");
mkdirSync(saida, { recursive: true });
const data = new Date().toISOString().slice(0, 10);
writeFileSync(join(saida, "resultados.json"), JSON.stringify({ data, classes: classes.map(({ nome, polar, celulas }) => ({
  nome, polarEstado: polar.estado, celulas,
})) }, null, 2) + "\n");
writeFileSync(join(saida, "relatorio.md"), gerarRelatorio({ data, classes }));
console.log("Gravado docs/fidelidade/resultados.json e docs/fidelidade/relatorio.md");
