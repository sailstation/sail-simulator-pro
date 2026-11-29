// Testes da ingestão de vento (ADR-0011) contra PostgreSQL real, sem rede: o "NOMADS" é um
// fetch falso que serve listagens HTML mínimas e o fixture GRIB2 real versionado.
// Requer DATABASE_URL (use scripts/pg-test.sh).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { migrate } from "./db.mjs";
import { ingest, regionFor, extractWind, fetchBuffer } from "./weather-ingest.mjs";
import { decodeGrib2 } from "./grib2.mjs";
import { WEATHER_SOURCE } from "./weather.mjs";
import { createTestSchema } from "../scripts/testdb.mjs";

const fixture = readFileSync(new URL("./fixtures/gfs-0p25-20261129t12z-f003-santos.grb2", import.meta.url));
const CYCLE = Date.UTC(2026, 10, 29, 12);
const NOW = Date.UTC(2026, 10, 29, 16);

let testdb, pool;

before(async () => {
  testdb = await createTestSchema();
  pool = testdb.pool;
  await migrate(pool);
});

after(async () => {
  await testdb.drop();
});

// NOMADS de mentira: listagem de ciclos, listagem do ciclo 12Z completo e o filtro devolvendo
// o fixture (qualquer horário pedido — os testes ingerem só f003, que é o horário do fixture).
function fakeNomads({ failFilter = false, calls = [] } = {}) {
  return async url => {
    calls.push(url);
    if (url.endsWith("/gfs/prod/")) return Buffer.from('<a href="gfs.20261128/">gfs.20261128</a> <a href="gfs.20261129/">gfs.20261129</a>');
    if (url.includes("/gfs.20261129/12/atmos/")) return Buffer.from('<a href="gfs.t12z.pgrb2.0p25.f048">f048</a>');
    if (url.includes("filter_gfs_0p25.pl")) {
      if (failFilter) throw new Error("HTTP 503 em " + url);
      return fixture;
    }
    throw new Error("URL inesperada no teste: " + url);
  };
}

test("caixa de ingestão cobre as raias com margem alinhada à grade", async () => {
  const { rows } = await pool.query("SELECT lat,lon FROM weather_venues");
  const region = regionFor(rows);
  assert.deepEqual(region, { south: -25.25, north: -21.75, west: -47.5, east: -42 });
  assert.throws(() => regionFor([]), /Nenhuma raia/);
});

test("ingestão grava a grade por ponto/tempo, registra o ciclo e poda a retenção", async () => {
  // linha velha (fora da retenção de 6 h) que a poda deve remover
  await pool.query(`INSERT INTO weather_points(source,valid,lat,lon,u,v,gust,cycle,fetched)
    VALUES ($1,$2,-25,-47,1,1,2,$2,$2)`, [WEATHER_SOURCE.id, NOW - 7 * 3600_000]);
  const calls = [];
  const result = await ingest(pool, { fetch: fakeNomads({ calls }), now: NOW, log: () => {}, hours: [3] });
  assert.equal(result.status, "ingerido");
  assert.equal(result.cycle, CYCLE);
  assert.equal(result.points, 273);

  const { rows: [count] } = await pool.query("SELECT count(*)::int AS n, min(valid) AS minv, max(valid) AS maxv FROM weather_points WHERE source=$1", [WEATHER_SOURCE.id]);
  assert.equal(count.n, 273);
  assert.equal(Number(count.minv), CYCLE + 3 * 3600_000);
  assert.equal(Number(count.maxv), CYCLE + 3 * 3600_000);

  // nó sudoeste do fixture (lat -25, lon -47): valores conferidos no teste do decodificador
  const { rows: [sw] } = await pool.query("SELECT u,v,gust,cycle FROM weather_points WHERE source=$1 AND valid=$2 AND lat=-25 AND lon=-47",
    [WEATHER_SOURCE.id, CYCLE + 3 * 3600_000]);
  assert.ok(Math.abs(sw.u - -8.89) < 0.06 && Math.abs(sw.v - 0.13) < 0.06 && Math.abs(sw.gust - 9.21) < 0.06);
  assert.equal(Number(sw.cycle), CYCLE);

  const { rows: [cycleRow] } = await pool.query("SELECT status,points FROM weather_cycles WHERE source=$1 AND cycle=$2", [WEATHER_SOURCE.id, CYCLE]);
  assert.equal(cycleRow.status, "ok");
  assert.equal(cycleRow.points, 273);

  // poda: a linha de 7 h atrás saiu
  const { rows: [old] } = await pool.query("SELECT count(*)::int AS n FROM weather_points WHERE valid < $1", [NOW - 6 * 3600_000]);
  assert.equal(old.n, 0);

  // segunda execução: ciclo já ingerido, nenhuma nova requisição ao "NOMADS"
  const again = await ingest(pool, { fetch: fakeNomads({ calls }), now: NOW, log: () => {}, hours: [3] });
  assert.equal(again.status, "ja-ingerido");
});

test("falha de download registra o ciclo como falhou e não apaga dados bons", async () => {
  const before = await pool.query("SELECT count(*)::int AS n FROM weather_points WHERE source=$1", [WEATHER_SOURCE.id]);
  // ciclo novo (18Z do mesmo dia) com filtro falhando
  const nomads = fakeNomads({ failFilter: true });
  const fetch = async url => {
    if (url.endsWith("/gfs/prod/")) return Buffer.from('<a href="gfs.20261129/">gfs.20261129</a>');
    if (url.includes("/gfs.20261129/18/atmos/")) return Buffer.from('<a href="gfs.t18z.pgrb2.0p25.f048">f048</a>');
    return nomads(url);
  };
  await assert.rejects(() => ingest(pool, { fetch, now: Date.UTC(2026, 10, 29, 20), log: () => {}, hours: [3] }), /503/);
  const { rows: [failed] } = await pool.query("SELECT status,detail FROM weather_cycles WHERE source=$1 AND cycle=$2",
    [WEATHER_SOURCE.id, Date.UTC(2026, 10, 29, 18)]);
  assert.equal(failed.status, "falhou");
  assert.match(failed.detail, /503/);
  const after = await pool.query("SELECT count(*)::int AS n FROM weather_points WHERE source=$1", [WEATHER_SOURCE.id]);
  assert.equal(after.rows[0].n, before.rows[0].n, "dados do ciclo bom intactos");
});

test("sem ciclo completo publicado, a ingestão não faz nada", async () => {
  const fetch = async url => url.endsWith("/gfs/prod/")
    ? Buffer.from('<a href="gfs.20261130/">gfs.20261130</a>')
    : Buffer.from("sem f048 ainda");
  const result = await ingest(pool, { fetch, now: NOW, log: () => {}, hours: [3] });
  assert.equal(result.status, "sem-ciclo");
});

test("extractWind valida variáveis, validade e grades", async () => {
  const messages = decodeGrib2(fixture);
  const valid = CYCLE + 3 * 3600_000;
  const wind = extractWind(messages, valid);
  assert.equal(wind.grid.ni, 21);
  assert.equal(wind.u.length, 273);
  assert.ok(wind.gust);
  assert.throws(() => extractWind(messages, valid + 3600_000), /[Vv]alidade/);
  assert.throws(() => extractWind(messages.filter(m => m.number !== 2), valid), /UGRD/);
});

test("fetchBuffer existe e é função (a rede real fica fora dos testes)", () => {
  assert.equal(typeof fetchBuffer, "function");
});
