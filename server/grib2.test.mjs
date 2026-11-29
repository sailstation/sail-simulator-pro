// Testes do decodificador GRIB2 (ADR-0011). Sem rede: usam um codificador mínimo escrito aqui
// (ida e volta, seguindo a especificação WMO FM-92) e um subconjunto real do NOMADS versionado
// em server/fixtures/ — baixado em 29/11/2026 do ciclo GFS 0,25° 2026-11-29 12Z, f003, região
// de Santos/Ilhabela (var UGRD/VGRD 10 m e GUST superfície), com os valores conferidos na fonte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeGrib2 } from "./grib2.mjs";

// ---- codificador de teste (só ida e volta; nunca usado em produção) ----

function ibmFreeIeee(value) {
  const buf = Buffer.alloc(4);
  buf.writeFloatBE(value, 0);
  return buf;
}

function sm16(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16BE((value < 0 ? 0x8000 : 0) | Math.abs(value), 0);
  return buf;
}

function sm32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(((value < 0 ? 0x80000000 : 0) + Math.abs(value)) >>> 0, 0);
  return buf;
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value, 0);
  return buf;
}

function section(number, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 5), Buffer.from([number]), body]);
}

// Mensagem GRIB2 mínima: grade lat/lon regular, packing simples, sem bitmap.
export function encodeMessage({ ref = Date.UTC(2026, 0, 15, 6), lat1, lon1, lat2, lon2, ni, nj,
  category = 2, number = 2, levelType = 103, levelValue = 10, forecastHours = 3,
  R, E, D, bits, values }) {
  const sec0 = Buffer.concat([Buffer.from("GRIB\0\0\0\x02"), Buffer.alloc(8)]);
  const d = new Date(ref);
  const sec1 = section(1, Buffer.from([0, 7, 0, 0, 2, 1, 1]),
    (() => { const b = Buffer.alloc(2); b.writeUInt16BE(d.getUTCFullYear(), 0); return b; })(),
    Buffer.from([d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), 0, 1]));
  const sec3 = section(3, Buffer.from([0]), u32(ni * nj), Buffer.from([0, 0, 0, 0]),
    Buffer.from([6, 0]), u32(0), Buffer.from([0]), u32(0), Buffer.from([0]), u32(0),
    u32(ni), u32(nj), u32(0), Buffer.from([0xff, 0xff, 0xff, 0xff]),
    sm32(Math.round(lat1 * 1e6)), sm32(Math.round(lon1 * 1e6)), Buffer.from([0x30]),
    sm32(Math.round(lat2 * 1e6)), sm32(Math.round(lon2 * 1e6)),
    u32(ni > 1 ? Math.round(Math.abs(lon2 - lon1) / (ni - 1) * 1e6) : 0),
    u32(nj > 1 ? Math.round(Math.abs(lat2 - lat1) / (nj - 1) * 1e6) : 0),
    Buffer.from([lat2 >= lat1 ? 0x40 : 0x00]));
  const sec4 = section(4, Buffer.from([0, 0, 0, 0]), Buffer.from([category, number, 2, 0, 96]),
    Buffer.from([0, 0, 0]), Buffer.from([1]), u32(forecastHours),
    Buffer.from([levelType, 0]), u32(levelValue), Buffer.from([255, 255]), u32(0));
  // dados empacotados MSB primeiro
  const packed = Buffer.alloc(Math.ceil(bits * values.length / 8));
  let bitpos = 0;
  for (const value of values) {
    const encoded = Math.round((value * 10 ** D - R) / 2 ** E);
    for (let t = bits - 1; t >= 0; t--) {
      if ((encoded >> t) & 1) packed[bitpos >> 3] |= 0x80 >> (bitpos & 7);
      bitpos++;
    }
  }
  const sec5 = section(5, u32(values.length), Buffer.from([0, 0]), ibmFreeIeee(R), sm16(E), sm16(D),
    Buffer.from([bits, 0]));
  const sec6 = section(6, Buffer.from([255]));
  const sec7 = section(7, packed);
  const end = Buffer.from("7777");
  const total = 16 + sec1.length + sec3.length + sec4.length + sec5.length + sec6.length + sec7.length + 4;
  sec0.writeBigUInt64BE(BigInt(total), 8);
  return Buffer.concat([sec0, sec1, sec3, sec4, sec5, sec6, sec7, end]);
}

// ---- ida e volta ----

test("ida e volta: valores, grade, tempo e parâmetros sobrevivem ao empacotamento", () => {
  const values = [];
  for (let k = 0; k < 12; k++) values.push(-3.75 + k * 0.5); // atravessa zero, passo exato
  // fórmula GRIB: valor = (R + X'·2^E)/10^D, com X' inteiro sem sinal — R é o mínimo já escalado
  const message = encodeMessage({ lat1: -24, lon1: 313.5, lat2: -23, lon2: 314, ni: 3, nj: 4,
    R: -37.5, E: 0, D: 1, bits: 6, values });
  const [msg] = decodeGrib2(message);
  assert.equal(msg.discipline, 0);
  assert.equal(msg.category, 2);
  assert.equal(msg.number, 2);
  assert.equal(msg.levelType, 103);
  assert.equal(msg.levelValue, 10);
  assert.equal(msg.refTime, Date.UTC(2026, 0, 15, 6));
  assert.equal(msg.forecastHours, 3);
  assert.equal(msg.validTime, Date.UTC(2026, 0, 15, 9));
  assert.deepEqual(msg.grid, { ni: 3, nj: 4, latFirst: -24, latLast: -23, lonFirst: 313.5, lonLast: 314 });
  assert.equal(msg.values.length, 12);
  values.forEach((value, k) => assert.ok(Math.abs(msg.values[k] - value) < 1e-9, `valor ${k}`));
});

test("ida e volta: escalas binária e decimal negativas (sign-magnitude) e grade descendente", () => {
  const values = [0.5, 1.5, 2.0, 4.0]; // na grade de 2^-1 a partir de R
  const message = encodeMessage({ lat1: -22, lon1: 313, lat2: -25, lon2: 313.75, ni: 4, nj: 1,
    R: 0.5, E: -1, D: 0, bits: 3, values, levelValue: 305419896 });
  const [msg] = decodeGrib2(message);
  assert.equal(msg.grid.latFirst, -22);
  assert.equal(msg.grid.latLast, -25);
  // nível com byte mais significativo ≠ 0: o fator de escala é 1 octeto e não pode engoli-lo
  assert.equal(msg.levelValue, 305419896);
  values.forEach((value, k) => assert.ok(Math.abs(msg.values[k] - value) < 1e-9, `valor ${k}`));
});

// ---- fixture real do NOMADS ----

const fixture = readFileSync(new URL("./fixtures/gfs-0p25-20261129t12z-f003-santos.grb2", import.meta.url));

test("fixture real: três mensagens (rajada, UGRD, VGRD) com grade e tempos exatos", () => {
  const msgs = decodeGrib2(fixture);
  assert.equal(msgs.length, 3);
  const [gust, u, v] = msgs;
  assert.deepEqual([gust.category, gust.number, gust.levelType, gust.levelValue], [2, 22, 1, 0]);
  assert.deepEqual([u.category, u.number, u.levelType, u.levelValue], [2, 2, 103, 10]);
  assert.deepEqual([v.category, v.number, v.levelType, v.levelValue], [2, 3, 103, 10]);
  for (const msg of msgs) {
    assert.equal(msg.refTime, Date.UTC(2026, 10, 29, 12));
    assert.equal(msg.forecastHours, 3);
    assert.equal(msg.validTime, Date.UTC(2026, 10, 29, 15));
    assert.deepEqual(msg.grid, { ni: 21, nj: 13, latFirst: -25, latLast: -22, lonFirst: 313, lonLast: 318 });
    assert.equal(msg.values.length, 273);
    assert.ok([...msg.values].every(Number.isFinite));
  }
});

test("fixture real: valores conferidos na origem (NOMADS, 29/11/2026)", () => {
  const [gust, u, v] = decodeGrib2(fixture);
  // canto sul-oeste (lat -25, lon -47), nó de Ponta das Canas (lat -23.75, lon -45.25) e canto
  // nordeste (lat -22, lon -42); tolerância da quantização do packing (D=1 ou D=2).
  // Conferência independente: a rajada decodificada no nó de Canas (5,21 m/s) bate com a do
  // Open-Meteo para o mesmo nó/modelo/ciclo (5,2 m/s), e o vento de leste (~87°) é o padrão
  // da raia, que o cliente já usa como treino (venues.canas.training, dir 90).
  const close = (actual, expected, tol = 0.06) => assert.ok(Math.abs(actual - expected) < tol, `${actual} ≈ ${expected}`);
  close(gust.values[0], 9.21); close(gust.values[112], 5.21); close(gust.values[272], 1.91);
  close(u.values[0], -8.89); close(u.values[112], -4.05); close(u.values[272], -0.85);
  close(v.values[0], 0.13); close(v.values[112], -0.24); close(v.values[272], 1.13);
  assert.ok(Math.min(...gust.values) >= 0, "rajada nunca negativa");
  // faixas fisicamente plausíveis para vento a 10 m
  for (const m of [u, v]) assert.ok(Math.max(...m.values.map(Math.abs)) < 60);
});

// ---- recusas explícitas ----

test("recusa formatos fora do que a fonte usa, com erro claro", () => {
  assert.throws(() => decodeGrib2(Buffer.from("nem grib é")), /GRIB/);
  const ok = encodeMessage({ lat1: 0, lon1: 0, lat2: 1, lon2: 1, ni: 2, nj: 2, R: 0, E: 0, D: 0, bits: 2, values: [0, 1, 2, 3] });
  assert.throws(() => decodeGrib2(ok.subarray(0, ok.length - 10)), /truncad|curto|incomplet/i);
  const edition1 = Buffer.from(ok); edition1[7] = 1;
  assert.throws(() => decodeGrib2(edition1), /edição/);
  // bitmap presente (modelo 6.0): troca o octeto do modelo da seção 6
  const bitmap = Buffer.from(ok);
  const s6 = ok.indexOf(Buffer.from([0, 0, 0, 6, 6]));
  bitmap[s6 + 5] = 0;
  assert.throws(() => decodeGrib2(bitmap), /bitmap/i);
});
