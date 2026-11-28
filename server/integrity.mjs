// Plausibilidade mínima das posições nas salas (ADR-0009, issue #18 — primeiro passo).
// O servidor ainda não simula a regata (#10), mas deixa de aceitar o que é fisicamente
// impossível: a cada sync de uma sala largada a vaga acumula uma trilha (no máximo uma
// amostra por segundo); deslocamento incompatível com a velocidade máxima da classe conta
// violação; chegada rápida demais é impossível por definição. No encerramento (career.mjs),
// quem violou é descartado do resultado ranqueado e os pontos de quem passou por todas as
// checagens saem como verification='server-plausible' — nos demais casos seguem 'client'.

const env = process.env;
const defaults = Object.freeze({
  minSamples: Number(env.SAIL_INTEGRITY_MIN_SAMPLES || 8),       // amostras para validar a trilha
  minSampleMs: Number(env.SAIL_INTEGRITY_MIN_SAMPLE_MS || 1000), // 1 amostra por segundo, no máximo
  margin: Number(env.SAIL_INTEGRITY_MARGIN || 1.6),              // folga sobre a velocidade da polar
  slackM: Number(env.SAIL_INTEGRITY_SLACK_M || 30),              // folga fixa para jitter de posição
  minRaceS: Number(env.SAIL_INTEGRITY_MIN_RACE_S || 120),        // nenhuma regata dura menos (estimativa conservadora)
  pairLimit: Number(env.SAIL_INTEGRITY_PAIR_LIMIT || 5),         // regatas ranqueadas por par de contas...
  pairWindowMs: Number(env.SAIL_INTEGRITY_PAIR_WINDOW_MS || 24 * 60 * 60_000) // ...nesta janela
});
export const INTEGRITY = defaults;

// Velocidade máxima por classe em nós, base da checagem. Fonte: tabela de classes do próprio
// cliente (dist/game.js e dist/classics.js — planeKn onde existe; hullKn com folga de
// planeio/surfe nos demais). São estimativas internas, NÃO dados oficiais de classe: ficam
// "a verificar" contra as polares de referência da #23 antes de qualquer aperto dos valores.
const CLASS_MAX_KN = Object.freeze({
  optimist: 7.5,   // planeKn (dist/game.js)
  ilca: 16.3,      // planeKn (dist/game.js)
  snipe: 11,       // planeKn (dist/game.js)
  star: 9,         // hullKn 5,27 + folga de planeio (estimativa)
  soto40: 14,      // hullKn 8,4 + folga de surfe (estimativa)
  clubswan36: 13,  // hullKn 7,9 + folga de surfe (estimativa)
  tp52: 17,        // hullKn 9,6 + folga de surfe (estimativa)
  brasil40: 12,    // hullKn 7,05 + folga (estimativa)
  columbia50: 13,  // hullKn 7,73 (dist/classics.js) + folga (estimativa)
  cal40: 12,       // hullKn 7,38 (dist/classics.js) + folga (estimativa)
  arpege30: 11     // hullKn 6,29 (dist/classics.js) + folga (estimativa)
});
const DEFAULT_MAX_KN = 20; // classe fora da tabela: teto genérico de quilhante rápido
const KN_MS = 0.514444;

export const maxSpeedMs = (boatClass, cfg = defaults) =>
  (CLASS_MAX_KN[boatClass] ?? DEFAULT_MAX_KN) * cfg.margin * KN_MS;

// Amostra a posição de uma vaga na trilha da regata e devolve a trilha nova (nunca muta a
// recebida). Sync mais rápido que minSampleMs não vira amostra nem violação — a checagem de
// velocidade é sempre entre amostras aceitas. Violação: deslocamento maior que
// velocidade máxima × intervalo + folga (pega teleporte e velocidade impossível).
export function sampleTrack(track, boat, now, boatClass, cfg = defaults) {
  const { x, y } = boat;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return track ?? null;
  if (!track) {
    return { samples: 1, firstAt: now, lastAt: now, lastX: x, lastY: y, violations: 0 };
  }
  const dt = now - track.lastAt;
  if (dt < cfg.minSampleMs) return track;
  const dist = Math.hypot(x - track.lastX, y - track.lastY);
  const limit = maxSpeedMs(boatClass, cfg) * (dt / 1000) + cfg.slackM;
  return {
    ...track,
    samples: track.samples + 1,
    lastAt: now,
    lastX: x,
    lastY: y,
    violations: track.violations + (dist > limit ? 1 : 0)
  };
}

// Chegada declarada possível: nenhuma regata do catálogo dura menos que minRaceS.
export const raceTimePlausible = (finishS, cfg = defaults) => finishS >= cfg.minRaceS;

// Trilha suficiente e limpa: requisito para o resultado sair como 'server-plausible'.
export const trackValidated = (track, cfg = defaults) =>
  Boolean(track) && track.samples >= cfg.minSamples && track.violations === 0;
