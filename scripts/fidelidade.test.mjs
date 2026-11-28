import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { interpolarPolar, desvioPercent, mediaDaJanela, estaEstavel } from "./fidelidade/polar.mjs";
import { carregarJogo } from "./fidelidade/headless.mjs";
import { PASSO_S } from "./fidelidade/medir.mjs";

const polarExemplo = {
  ventoKn: [6, 10],
  angulos: [90, 180],
  velocidades: [
    [4, 6],   // 90°
    [3, 5],   // 180°
  ],
};

test("interpolarPolar devolve o valor exato nos nós da tabela", () => {
  assert.deepEqual(interpolarPolar(polarExemplo, 6, 90), { kn: 4, extrapolado: false });
  assert.deepEqual(interpolarPolar(polarExemplo, 10, 180), { kn: 5, extrapolado: false });
});

test("interpolarPolar interpola bilinearmente no meio da tabela", () => {
  // Meio em vento (8 kn) e no meio do ângulo (135°): média dos quatro cantos.
  assert.deepEqual(interpolarPolar(polarExemplo, 8, 135), { kn: 4.5, extrapolado: false });
});

test("interpolarPolar marca extrapolação fora da tabela e gruda na borda", () => {
  const fora = interpolarPolar(polarExemplo, 20, 90);
  assert.equal(fora.extrapolado, true);
  assert.equal(fora.kn, 6); // borda de 10 kn
});

test("interpolarPolar devolve null com tabela vazia (pendente)", () => {
  assert.equal(interpolarPolar({ ventoKn: [], angulos: [], velocidades: [] }, 10, 90), null);
  assert.equal(interpolarPolar(null, 10, 90), null);
});

test("desvioPercent calcula o desvio e protege divisão por zero", () => {
  assert.ok(Math.abs(desvioPercent(10.2, 10) - 2) < 1e-9);
  assert.equal(desvioPercent(9, 10), -10);
  assert.equal(desvioPercent(5, 0), null);
  assert.equal(desvioPercent(null, 10), null);
});

test("mediaDaJanela faz a média só da janela pedida", () => {
  const amostras = [{ t: 1, kn: 2 }, { t: 2, kn: 4 }, { t: 3, kn: 100 }];
  assert.equal(mediaDaJanela(amostras, 0, 2.5), 3);
  assert.equal(mediaDaJanela(amostras, 10, 20), null);
});

test("estaEstavel aceita série convergida e recusa série acelerando", () => {
  const estavel = [];
  for (let t = 0; t <= 90; t++) estavel.push({ t, kn: 5 + 0.001 * Math.sin(t) });
  assert.equal(estaEstavel(estavel), true);
  const acelerando = [];
  for (let t = 0; t <= 90; t++) acelerando.push({ t, kn: t * 0.1 });
  assert.equal(estaEstavel(acelerando), false);
  assert.equal(estaEstavel(estavel.slice(0, 30)), false); // janela curta demais
});

test("polares de referência têm metadados obrigatórios e estado válido", () => {
  for (const arquivo of ["ilca7.json", "j70.json", "optimist.json"]) {
    const polar = JSON.parse(readFileSync(new URL(`../data/polares/${arquivo}`, import.meta.url), "utf8"));
    assert.ok(polar.classe, `${arquivo} sem classe`);
    assert.ok(polar.fonte?.titular, `${arquivo} sem titular`);
    assert.ok(polar.fonte?.data, `${arquivo} sem data`);
    assert.match(polar.estado, /^(oficial|a verificar|pendente)/, `${arquivo} com estado inválido`);
    if (polar.estado === "oficial") assert.ok(polar.fonte.url, `${arquivo}: oficial exige fonte do titular`);
    const celulas = polar.velocidades.length;
    if (celulas) {
      assert.equal(polar.velocidades.length, polar.angulos.length, `${arquivo}: linhas ≠ ângulos`);
      for (const linha of polar.velocidades) {
        assert.equal(linha.length, polar.ventoKn.length, `${arquivo}: colunas ≠ ventos`);
      }
    }
  }
});

// Fumaça do banco headless: a física do cliente roda em Node, com vento exato
// e resultado determinístico, sem alterar nenhum arquivo do cliente.
test("banco headless roda a física do cliente e é determinístico", async () => {
  const banco = await carregarJogo();
  assert.ok(banco.classes.ilca, "classe ilca ausente");
  const correr = () => {
    banco.prepararAmbiente({ wind: 10, gust: 10, dir: 0, wave: 0, waveDir: 0, period: 7, tide: 0, tideRate: 0, current: 0, currentDir: 0 });
    const barco = banco.novoBarco();
    banco.zerarRelogioDoOceano();
    banco.definirRumo(90 * Math.PI / 180);
    banco.definirEscotas(50, 50);
    banco.segurar("Space");
    for (let i = 0; i < Math.round(30 / PASSO_S); i++) {
      banco.passo(PASSO_S);
      banco.avancarOceano(PASSO_S);
      banco.ancorarNaOrigem();
    }
    banco.soltar("Space");
    return barco;
  };
  const a = correr();
  const vento = banco.vento().real;
  assert.ok(Math.abs(vento.speed / 0.514444 - 10) < 1e-9, "vento real não ficou exatamente em 10 kn");
  const knA = a.waterSpeed / 0.514444;
  assert.ok(knA > 2 && knA < 8, `velocidade fora de faixa plausível: ${knA}`);
  assert.equal(a.downSide, undefined, "capotou no través com 10 kn");
  const b = correr();
  assert.equal(b.waterSpeed, a.waterSpeed, "duas corridas iguais deram resultados diferentes");
  assert.equal(b.h, a.h, "rumo mudou sem comando de leme");
});
