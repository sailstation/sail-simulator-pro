// Testes unitários da plausibilidade mínima (ADR-0009, issue #18): trilha de amostras,
// velocidade máxima por classe com margem, tempo mínimo de prova e validação da trilha.
// Funções puras — sem banco (a integração com salas e pontos está em career.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { INTEGRITY, maxSpeedMs, sampleTrack, raceTimePlausible, trackValidated } from "./integrity.mjs";

const CFG = { ...INTEGRITY, minSampleMs: 1000, minSamples: 3, margin: 1.6, slackM: 30, minRaceS: 120 };

test("a primeira posição cria a trilha com uma amostra e nenhuma violação", () => {
  const track = sampleTrack(null, { x: 10, y: -20 }, 1000, "ilca", CFG);
  assert.deepEqual(track, { samples: 1, firstAt: 1000, lastAt: 1000, lastX: 10, lastY: -20, violations: 0 });
});

test("sync mais rápido que o intervalo mínimo não vira amostra nem violação", () => {
  const first = sampleTrack(null, { x: 0, y: 0 }, 1000, "ilca", CFG);
  // Salto absurdo 200 ms depois: ignorado (não é amostra), a trilha não muda.
  const same = sampleTrack(first, { x: 9000, y: 9000 }, 1200, "ilca", CFG);
  assert.equal(same, first);
});

test("deslocamento dentro da velocidade da classe não viola; não muta a trilha anterior", () => {
  const first = sampleTrack(null, { x: 0, y: 0 }, 1000, "ilca", CFG);
  // ILCA: 16,3 kn × 1,6 ≈ 13,4 m/s; em 10 s o limite é ~164 m. 100 m passa.
  const next = sampleTrack(first, { x: 100, y: 0 }, 11_000, "ilca", CFG);
  assert.equal(next.samples, 2);
  assert.equal(next.violations, 0);
  assert.equal(first.samples, 1, "trilha original intacta (imutável)");
});

test("teleporte e velocidade impossível contam violação", () => {
  const first = sampleTrack(null, { x: 0, y: 0 }, 1000, "optimist", CFG);
  // Optimist: 7,5 kn × 1,6 ≈ 6,2 m/s; em 5 s o limite é ~61 m. 500 m é impossível.
  const jumped = sampleTrack(first, { x: 500, y: 0 }, 6000, "optimist", CFG);
  assert.equal(jumped.violations, 1);
  assert.equal(jumped.samples, 2, "a amostra conta mesmo violando");
  // Violações acumulam.
  const again = sampleTrack(jumped, { x: 5000, y: 0 }, 11_000, "optimist", CFG);
  assert.equal(again.violations, 2);
});

test("a folga fixa absorve jitter de posição em syncs espaçados", () => {
  const first = sampleTrack(null, { x: 0, y: 0 }, 1000, "optimist", CFG);
  // 40 m em 1 s: acima da velocidade (6,2 m/s) mas dentro da folga de 30 m + 6,2 m? não: 36,2 < 40 → violação.
  assert.equal(sampleTrack(first, { x: 40, y: 0 }, 2000, "optimist", CFG).violations, 1);
  // 30 m em 1 s: dentro da folga, sem violação (GPS/rede tremem; teleporte não).
  assert.equal(sampleTrack(first, { x: 30, y: 0 }, 2000, "optimist", CFG).violations, 0);
});

test("velocidade máxima: tabela por classe com margem e teto genérico fora dela", () => {
  assert.ok(Math.abs(maxSpeedMs("ilca", CFG) - 16.3 * 1.6 * 0.514444) < 1e-9);
  assert.ok(maxSpeedMs("ilca", CFG) > maxSpeedMs("optimist", CFG), "ILCA é mais rápido que Optimist");
  assert.ok(Math.abs(maxSpeedMs("classe-futura", CFG) - 20 * 1.6 * 0.514444) < 1e-9, "fallback genérico");
});

test("tempo mínimo de prova: chegada mais rápida que o piso é impossível", () => {
  assert.equal(raceTimePlausible(119.9, CFG), false);
  assert.equal(raceTimePlausible(120, CFG), true);
  assert.equal(raceTimePlausible(1800, CFG), true);
});

test("trilha validada exige amostras suficientes e nenhuma violação", () => {
  assert.equal(trackValidated(null, CFG), false);
  assert.equal(trackValidated({ samples: 2, violations: 0 }, CFG), false, "poucas amostras");
  assert.equal(trackValidated({ samples: 3, violations: 1 }, CFG), false, "com violação");
  assert.equal(trackValidated({ samples: 3, violations: 0 }, CFG), true);
});
