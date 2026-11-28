// ADR-0010 (#23): funções puras do banco de fidelidade — interpolação da polar
// de referência, desvio percentual e detecção de estabilização. Sem efeitos
// colaterais, para testes determinísticos.

// polar: { ventoKn: [...], angulos: [...], velocidades: [[kn por vento] por ângulo] }
// Retorna { kn, extrapolado } ou null quando a tabela está vazia (pendente).
export function interpolarPolar(polar, twsKn, twaGraus) {
  const { ventoKn, angulos, velocidades } = polar ?? {};
  if (!ventoKn?.length || !angulos?.length || !velocidades?.length) return null;
  const extrapolado = twsKn < ventoKn[0] || twsKn > ventoKn[ventoKn.length - 1] ||
    twaGraus < angulos[0] || twaGraus > angulos[angulos.length - 1];
  const i = indiceInferior(ventoKn, twsKn);
  const j = indiceInferior(angulos, twaGraus);
  const fv = fracao(ventoKn[i], ventoKn[i + 1], twsKn);
  const fa = fracao(angulos[j], angulos[j + 1], twaGraus);
  const v00 = velocidades[j][i], v01 = velocidades[j][i + 1];
  const v10 = velocidades[j + 1][i], v11 = velocidades[j + 1][i + 1];
  const baixo = v00 + (v01 - v00) * fv;
  const alto = v10 + (v11 - v10) * fv;
  return { kn: baixo + (alto - baixo) * fa, extrapolado };
}

function indiceInferior(eixo, valor) {
  if (valor <= eixo[0]) return 0;
  for (let i = 1; i < eixo.length; i++) if (valor < eixo[i]) return i - 1;
  return eixo.length - 2;
}

function fracao(a, b, valor) {
  if (b === a) return 0;
  return Math.min(1, Math.max(0, (valor - a) / (b - a)));
}

// Desvio percentual do simulado em relação à referência: positivo = simulador
// mais rápido que a polar.
export function desvioPercent(simuladoKn, referenciaKn) {
  if (!Number.isFinite(simuladoKn) || !Number.isFinite(referenciaKn) || referenciaKn === 0) return null;
  return (simuladoKn - referenciaKn) / referenciaKn * 100;
}

export function mediaDaJanela(amostras, deSeg, ateSeg) {
  const dentro = amostras.filter(a => a.t >= deSeg && a.t < ateSeg);
  if (!dentro.length) return null;
  return dentro.reduce((soma, a) => soma + a.kn, 0) / dentro.length;
}

// Estável quando a média da última janela difere da anterior por menos que a
// tolerância (relativa à velocidade, com piso absoluto para vento fraco).
export function estaEstavel(amostras, { janelaSeg = 30, toleranciaRel = 0.01, pisoKn = 0.03 } = {}) {
  if (!amostras.length) return false;
  const fim = amostras[amostras.length - 1].t;
  if (fim < janelaSeg * 2) return false;
  const anterior = mediaDaJanela(amostras, fim - 2 * janelaSeg, fim - janelaSeg);
  const atual = mediaDaJanela(amostras, fim - janelaSeg, fim);
  if (anterior === null || atual === null) return false;
  return Math.abs(atual - anterior) <= Math.max(pisoKn, toleranciaRel * Math.abs(atual));
}
