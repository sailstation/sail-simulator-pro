// Testes do vento real (ADR-0011): interpolação da API, regra de acesso, integração com as
// salas (weatherSource) — contra PostgreSQL real. Requer DATABASE_URL (use scripts/pg-test.sh).
// Sem rede: os dados vêm de INSERTs sintéticos com campo analítico conhecido.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { migrate } from "./db.mjs";
import { createApp } from "./main.mjs";
import { createAuthApi } from "./auth.mjs";
import { createPow } from "./pow.mjs";
import { createWeatherApi, WEATHER_SOURCE } from "./weather.mjs";
import { createTestSchema } from "../scripts/testdb.mjs";

const STEP = WEATHER_SOURCE.resolutionDeg;
// Janela dinâmica ancorada na hora corrente: a API recusa previsão vencida, então os testes
// semeiam sempre uma janela que cobre "agora".
const T0 = Math.floor(Date.now() / 3600_000) * 3600_000 - 3600_000;
const T1 = T0 + 3600_000;

// Campo analítico linear no espaço e no tempo: a interpolação bilinear + linear é exata nele.
const field = (lat, lon, t) => {
  const h = (t - T0) / 3600_000;
  return { u: 2 + 0.5 * (lat + 24) + 0.25 * (lon + 45) + 0.5 * h, v: -1 + 0.25 * (lat + 24) - 0.5 * h,
    gust: 9 + 0.5 * (lat + 24) + 0.5 * h };
};

async function seedGrid(pool, { from = T0, to = T1, gustNullAt = null } = {}) {
  const rows = { valid: [], lat: [], lon: [], u: [], v: [], gust: [] };
  for (let t = from; t <= to; t += 3600_000) {
    for (let lat = -25; lat <= -22; lat += STEP) {
      for (let lon = -47; lon <= -43; lon += STEP) {
        const f = field(lat, lon, t);
        rows.valid.push(t); rows.lat.push(lat); rows.lon.push(lon); rows.u.push(f.u); rows.v.push(f.v);
        rows.gust.push(gustNullAt && lat === gustNullAt[0] && lon === gustNullAt[1] && t === gustNullAt[2] ? null : f.gust);
      }
    }
  }
  await pool.query(`INSERT INTO weather_points(source,valid,lat,lon,u,v,gust,cycle,fetched)
    SELECT $1, r.valid, r.lat, r.lon, r.u, r.v, r.gust, $2, $3
    FROM unnest($4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::float8[], $9::float8[])
      AS r(valid,lat,lon,u,v,gust)`,
    [WEATHER_SOURCE.id, T0, Date.now(), rows.valid, rows.lat, rows.lon, rows.u, rows.v, rows.gust]);
}

const clearGrid = pool => pool.query("DELETE FROM weather_points WHERE source=$1", [WEATHER_SOURCE.id]);

let testdb, pool, server, base, cookie;

before(async () => {
  testdb = await createTestSchema();
  pool = testdb.pool;
  await migrate(pool);
  const auth = createAuthApi(pool, {
    mail: { send: async () => {} }, pow: createPow({ secret: "segredo-vento", bits: 2 }),
    testMode: true, scryptParams: { N: 1024, r: 8, p: 1 }
  });
  server = createApp({ pool, auth });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await testdb.drop();
});

const post = async (path, body, headers = {}) => {
  const r = await fetch(`${base}${path}`, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body)
  });
  return [r.status, await r.json().catch(() => null), r];
};

const solvePow = ({ challenge, signature }) => {
  const bits = Number(challenge.split(".")[2]);
  for (let nonce = 0; ; nonce++) {
    const digest = createHash("sha256").update(`${challenge}.${nonce}`).digest();
    let zeros = 0;
    for (const byte of digest) { if (byte === 0) { zeros += 8; continue; } zeros += Math.clz32(byte) - 24; break; }
    if (zeros >= bits) return { challenge, signature, nonce };
  }
};

async function login() {
  const email = `vento-${Date.now()}@teste.invalid`;
  const [, challenge] = await post("/api/auth/challenge", {});
  assert.equal((await post("/api/auth/signup", { email, password: "senha-do-vento", pow: solvePow(challenge) }))[0], 200);
  assert.equal((await post("/api/auth/test-confirm", { email }))[0], 200);
  const [, , r] = await post("/api/auth/login", { email, password: "senha-do-vento" });
  const session = r.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("/api/profile/save", { name: "Velejadora", country: "BR", clubId: "seed-icrj" }, { cookie: session }))[0], 200);
  return session;
}

const settings = { venue: "rio", boatClass: "star", sky: "mixed",
  weather: { wind: 11, gust: 14, dir: 145, wave: .48, waveDir: 155, period: 7, tide: .15, tideRate: .11, current: .2, currentDir: 65 } };

test("raias migradas com coordenadas dentro da caixa de ingestão e fonte citada", async () => {
  const { rows } = await pool.query("SELECT code,lat,lon,coord_source FROM weather_venues ORDER BY code");
  assert.deepEqual(rows.map(r => r.code), ["canas", "central", "north", "rio"]);
  for (const row of rows) {
    assert.ok(row.lat > -25 && row.lat < -22 && row.lon > -47 && row.lon < -43, `${row.code} dentro da caixa`);
    assert.ok(row.coord_source.length > 5, `${row.code} com fonte da coordenada`);
  }
});

test("sem dados ingeridos a API responde available:false com motivo claro e atribuição", async () => {
  const weather = createWeatherApi(pool);
  const { status, body } = await weather.get({ venue: "central" });
  assert.equal(status, 200);
  assert.equal(body.available, false);
  assert.match(body.reason, /[Ss]em dados reais/);
  assert.match(body.attribution, /NOAA GFS/);
  assert.equal((await weather.get({ venue: "lua" })).status, 400);
});

test("previsão vencida (fonte caída) responde available:false em vez de vento velho", async () => {
  await seedGrid(pool, { from: T0 - 12 * 3600_000, to: T0 - 11 * 3600_000 });
  const { body } = await createWeatherApi(pool).get({ venue: "central" });
  assert.equal(body.available, false);
  assert.match(body.reason, /vencida/);
  await clearGrid(pool);
});

test("interpolação bilinear no espaço e linear no tempo é exata num campo linear", async () => {
  await seedGrid(pool);
  const at = T0 + 1800_000; // meio da janela, longe dos limites
  const { status, body } = await createWeatherApi(pool).get({ venue: "rio", at });
  assert.equal(status, 200);
  assert.equal(body.available, true);
  const expected = field(-22.917, -43.1582, at);
  assert.ok(Math.abs(body.wind.uMs - expected.u) < 0.01, `u ${body.wind.uMs} ≈ ${expected.u}`);
  assert.ok(Math.abs(body.wind.vMs - expected.v) < 0.01, `v ${body.wind.vMs} ≈ ${expected.v}`);
  const speed = Math.hypot(expected.u, expected.v);
  assert.ok(Math.abs(body.wind.speedMs - speed) < 0.01);
  assert.ok(Math.abs(body.wind.speedKn - speed * 1.9438444924406048) < 0.06);
  const dir = (Math.atan2(-expected.u, -expected.v) * 180 / Math.PI + 360) % 360;
  assert.ok(Math.abs(body.wind.dirFromDeg - dir) < 0.2);
  assert.ok(Math.abs(body.gust.speedMs - expected.gust) < 0.01);
  assert.equal(body.model.source, WEATHER_SOURCE.id);
  assert.equal(body.model.kind, "forecast");
  assert.ok(body.model.validFrom <= at && at <= body.model.validTo);
  assert.match(body.attribution, /domínio público/);
});

test("instante fora da janela é limitado aos horários disponíveis", async () => {
  const weather = createWeatherApi(pool);
  const antes = (await weather.get({ venue: "central", at: T0 - 86_400_000 })).body;
  assert.equal(antes.available, true);
  assert.equal(antes.at, T0);
  assert.equal(antes.model.validFrom, T0);
  assert.equal(antes.model.validTo, T0);
  const depois = (await weather.get({ venue: "central", at: T1 + 600_000 })).body;
  assert.equal(depois.available, true);
  assert.equal(depois.at, T1);
});

test("rajada ausente na grade cai para a velocidade do vento", async () => {
  await clearGrid(pool);
  // nó SW da célula de Canas (-23.75, -45.25) sem rajada em T1
  await seedGrid(pool, { gustNullAt: [-23.75, -45.25, T1] });
  const { body } = await createWeatherApi(pool).get({ venue: "canas", at: T1 });
  assert.equal(body.available, true);
  assert.equal(body.gust.speedMs, body.wind.speedMs);
});

test("API HTTP: sem sessão 401; com sessão e perfil responde; /creditos.html pública", async () => {
  assert.equal((await post("/api/weather/get", { venue: "central" }))[0], 401);
  cookie = await login();
  const [status, body] = await post("/api/weather/get", { venue: "central" }, { cookie });
  assert.equal(status, 200);
  assert.equal(body.available, true);
  assert.equal((await post("/api/weather/get", { venue: "lua" }, { cookie }))[0], 400);
  const creditos = await fetch(`${base}/creditos.html`);
  assert.equal(creditos.status, 200);
  assert.match(await creditos.text(), /NOAA/);
});

test("sala com weatherSource real usa o vento do modelo e preserva onda e maré do anfitrião", async () => {
  const [status, room] = await post("/api/rooms/create",
    { name: "Velejadora", settings: { ...settings, weatherSource: "real" } }, { cookie });
  assert.equal(status, 200);
  assert.equal(room.settings.weatherSource, "real");
  // a API limita o instante à janela ingerida ([T0, T1]); o campo esperado usa o mesmo clamp
  const esperado = field(-22.917, -43.1582, Math.min(room.now, T1));
  const kn = Math.hypot(esperado.u, esperado.v) * 1.9438444924406048;
  assert.ok(Math.abs(room.settings.weather.wind - kn) < 0.2, `vento ${room.settings.weather.wind} ≈ ${kn} kn`);
  assert.ok(room.settings.weather.gust >= room.settings.weather.wind);
  assert.equal(room.settings.weather.wave, settings.weather.wave);
  assert.equal(room.settings.weather.tide, settings.weather.tide);
  assert.equal(room.settings.weather.current, settings.weather.current);
  await post("/api/rooms/leave", { code: room.code, token: room.token }, { cookie });
});

test("sala padrão (sem weatherSource) fica byte a byte como antes", async () => {
  const [status, room] = await post("/api/rooms/create", { name: "Velejadora", settings }, { cookie });
  assert.equal(status, 200);
  assert.ok(!("weatherSource" in room.settings), "sala padrão não ganha chave nova");
  assert.deepEqual(room.settings.weather, settings.weather);
  await post("/api/rooms/leave", { code: room.code, token: room.token }, { cookie });
});

test("weatherSource inválido é recusado; sem dados, sala real é recusada com mensagem clara", async () => {
  assert.equal((await post("/api/rooms/create",
    { name: "Velejadora", settings: { ...settings, weatherSource: "chute" } }, { cookie }))[0], 400);
  await clearGrid(pool);
  const [status, body] = await post("/api/rooms/create",
    { name: "Velejadora", settings: { ...settings, weatherSource: "real" } }, { cookie });
  assert.equal(status, 409);
  assert.match(body.error, /Sem dados reais de vento/);
});

test("reconfigurar com vento real atualiza; largar sem novas condições não trava sem dados", async () => {
  await seedGrid(pool);
  const [, room] = await post("/api/rooms/create", { name: "Velejadora", settings }, { cookie });
  const [sConf, conf] = await post("/api/rooms/configure",
    { code: room.code, token: room.token, settings: { ...settings, weatherSource: "real" } }, { cookie });
  assert.equal(sConf, 200);
  assert.equal(conf.settings.weatherSource, "real");
  await clearGrid(pool);
  const [sStart] = await post("/api/rooms/start", { code: room.code, token: room.token }, { cookie });
  assert.equal(sStart, 200, "largada usa o vento gravado mesmo se a fonte cair");
  await post("/api/rooms/leave", { code: room.code, token: room.token }, { cookie });
});
