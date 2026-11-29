// Ingestão do vento real (ADR-0011, issue #8): baixa do filtro do NOMADS (NOAA GFS 0,25°)
// somente a caixa que cobre as raias cadastradas, decodifica o GRIB2 (server/grib2.mjs) e grava
// por ponto de grade/tempo no PostgreSQL, registrando ciclo e origem. Roda como oneshot da unit
// sail-weather@.service (timer horário): procura o ciclo mais recente completo, pula o que já
// foi ingerido e poda o que passou da retenção. Falha não apaga o ciclo bom anterior.
// Uso: DATABASE_URL=... node server/weather-ingest.mjs
import https from "node:https";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createPool } from "./db.mjs";
import { decodeGrib2 } from "./grib2.mjs";
import { WEATHER_SOURCE } from "./weather.mjs";

const NOMADS = "https://nomads.ncep.noaa.gov";
const MARGIN_DEG = 1.0;          // margem ao redor das raias, alinhada à grade
const FORECAST_HOURS = 48;       // horizonte ingerido (f000..f048, de hora em hora)
const KEEP_PAST_MS = 6 * 3600_000;   // retenção para trás da validade
const KEEP_CYCLES_MS = 14 * 24 * 3600_000; // histórico de ciclos no registro
const CYCLE_HOURS = [18, 12, 6, 0];  // ciclos do GFS, do mais novo para o mais velho
const MAX_DOWNLOAD = 8 * 1024 * 1024;
const POLITENESS_MS = 150;       // respiro entre requisições ao NOMADS

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// HTTPS/1.1 simples com limite de tamanho e redirecionamento — o filtro do NOMADS responde 200
// direto, mas a listagem de diretórios já respondeu 302 em alguns caminhos.
export function fetchBuffer(url, { redirects = 3, timeoutMs = 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "user-agent": "sail-simulator-pro/1.0 (ingestão de vento; sailstation)" } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(fetchBuffer(new URL(res.headers.location, url).href, { redirects: redirects - 1, timeoutMs }));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} em ${url}`));
      }
      const chunks = [];
      let size = 0;
      res.on("data", chunk => {
        size += chunk.length;
        if (size > MAX_DOWNLOAD) { req.destroy(new Error(`Resposta grande demais em ${url}`)); return; }
        chunks.push(chunk);
      });
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`Tempo esgotado em ${url}`)));
    req.on("error", reject);
  });
}

const filterUrl = ({ cycleDate, cycleHour, forecastHour, region }) => {
  const pad = n => String(n).padStart(2, "0");
  const params = new URLSearchParams({
    dir: `/gfs.${cycleDate}/${pad(cycleHour)}/atmos`,
    file: `gfs.t${pad(cycleHour)}z.pgrb2.0p25.f${String(forecastHour).padStart(3, "0")}`,
    var_UGRD: "on", var_VGRD: "on", var_GUST: "on",
    lev_10_m_above_ground: "on", lev_surface: "on",
    subregion: "on", toplat: region.north, leftlon: region.west, rightlon: region.east, bottomlat: region.south
  });
  return `${NOMADS}/cgi-bin/filter_gfs_0p25.pl?${params}`;
};

// Caixa de ingestão: envolvente das raias + margem, alinhada para fora na grade de 0,25°.
export function regionFor(venues) {
  if (!venues.length) throw new Error("Nenhuma raia cadastrada em weather_venues.");
  const step = WEATHER_SOURCE.resolutionDeg;
  const snap = (value, dir) => (dir < 0 ? Math.floor(value / step) : Math.ceil(value / step)) * step;
  return {
    south: snap(Math.min(...venues.map(v => v.lat)) - MARGIN_DEG, -1),
    north: snap(Math.max(...venues.map(v => v.lat)) + MARGIN_DEG, 1),
    west: snap(Math.min(...venues.map(v => v.lon)) - MARGIN_DEG, -1),
    east: snap(Math.max(...venues.map(v => v.lon)) + MARGIN_DEG, 1)
  };
}

// Ciclo mais recente com o horizonte completo publicado (f048 presente na listagem do NOMADS).
async function newestCompleteCycle(fetch, now) {
  const listing = (await fetch(`${NOMADS}/pub/data/nccf/com/gfs/prod/`)).toString("latin1");
  const dates = [...listing.matchAll(/gfs\.(\d{8})/g)].map(m => m[1]).sort().reverse().slice(0, 2);
  for (const date of dates) {
    for (const hour of CYCLE_HOURS) {
      const cycle = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)), hour);
      if (cycle > now) continue;
      const dir = (await fetch(`${NOMADS}/pub/data/nccf/com/gfs/prod/gfs.${date}/${String(hour).padStart(2, "0")}/atmos/`)).toString("latin1");
      if (dir.includes(`pgrb2.0p25.f${String(FORECAST_HOURS).padStart(3, "0")}`)) return { cycle, date, hour };
    }
  }
  return null;
}

// Extrai u/v (10 m) e rajada (superfície) das mensagens de um subconjunto de um horário.
export function extractWind(messages, expectedValid) {
  const pick = (num, levelType) => messages.find(m => m.category === 2 && m.number === num && m.levelType === levelType);
  const u = pick(2, 103), v = pick(3, 103), gust = pick(22, 1);
  if (!u || !v) throw new Error("Subconjunto sem UGRD/VGRD a 10 m.");
  for (const m of [u, v, gust].filter(Boolean)) {
    if (m.validTime !== expectedValid) throw new Error(`Validade inesperada no GRIB (${new Date(m.validTime).toISOString()}).`);
    if (m.grid !== u.grid && JSON.stringify(m.grid) !== JSON.stringify(u.grid)) throw new Error("Grades divergentes no subconjunto.");
  }
  return { grid: u.grid, u: u.values, v: v.values, gust: gust ? gust.values : null };
}

export async function ingest(pool, { fetch = fetchBuffer, now = Date.now(), log = console.log, hours = null } = {}) {
  const { rows: venues } = await pool.query("SELECT lat,lon FROM weather_venues");
  const region = regionFor(venues);
  const candidate = await newestCompleteCycle(fetch, now);
  if (!candidate) { log("vento: nenhum ciclo completo publicado ainda"); return { status: "sem-ciclo" }; }
  const { cycle, date, hour } = candidate;
  const done = await pool.query("SELECT 1 FROM weather_cycles WHERE source=$1 AND cycle=$2 AND status='ok'", [WEATHER_SOURCE.id, cycle]);
  if (done.rowCount) { log(`vento: ciclo ${new Date(cycle).toISOString()} já ingerido`); return { status: "ja-ingerido", cycle }; }

  const forecastHours = hours ?? Array.from({ length: FORECAST_HOURS + 1 }, (_, i) => i);
  const cycleIso = new Date(cycle).toISOString();
  try {
    const points = { valid: [], lat: [], lon: [], u: [], v: [], gust: [] };
    for (const forecastHour of forecastHours) {
      const url = filterUrl({ cycleDate: date, cycleHour: hour, forecastHour, region });
      const messages = decodeGrib2(await fetch(url));
      const expectedValid = cycle + forecastHour * 3600_000;
      const { grid, u, v, gust } = extractWind(messages, expectedValid);
      const dj = (grid.latLast - grid.latFirst) / (grid.nj - 1), di = (grid.lonLast - grid.lonFirst) / (grid.ni - 1);
      for (let j = 0; j < grid.nj; j++) {
        for (let i = 0; i < grid.ni; i++) {
          const k = j * grid.ni + i;
          points.valid.push(expectedValid);
          points.lat.push(grid.latFirst + j * dj);
          points.lon.push(((grid.lonFirst + i * di + 180) % 360 + 360) % 360 - 180);
          points.u.push(u[k]); points.v.push(v[k]); points.gust.push(gust ? gust[k] : null);
        }
      }
      if (forecastHour < forecastHours[forecastHours.length - 1]) await sleep(POLITENESS_MS);
    }
    const fetched = Date.now();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`INSERT INTO weather_points(source,valid,lat,lon,u,v,gust,cycle,fetched)
        SELECT $1, r.valid, r.lat, r.lon, r.u, r.v, r.gust, $2, $3
        FROM unnest($4::float8[], $5::float8[], $6::float8[], $7::float8[], $8::float8[], $9::float8[])
          AS r(valid,lat,lon,u,v,gust)
        ON CONFLICT (source,valid,lat,lon) DO UPDATE
          SET u=EXCLUDED.u, v=EXCLUDED.v, gust=EXCLUDED.gust, cycle=EXCLUDED.cycle, fetched=EXCLUDED.fetched`,
        [WEATHER_SOURCE.id, cycle, fetched, points.valid, points.lat, points.lon, points.u, points.v, points.gust]);
      await client.query(`INSERT INTO weather_cycles(source,cycle,fetched,status,detail,points) VALUES ($1,$2,$3,'ok','',$4)
        ON CONFLICT (source,cycle) DO UPDATE SET fetched=EXCLUDED.fetched, status='ok', detail='', points=EXCLUDED.points`,
        [WEATHER_SOURCE.id, cycle, fetched, points.valid.length]);
      // Retenção: validade velha sai; registro de ciclos fica duas semanas.
      await client.query("DELETE FROM weather_points WHERE source=$1 AND valid < $2", [WEATHER_SOURCE.id, now - KEEP_PAST_MS]);
      await client.query("DELETE FROM weather_cycles WHERE source=$1 AND cycle < $2", [WEATHER_SOURCE.id, now - KEEP_CYCLES_MS]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    log(`vento: ciclo ${cycleIso} ingerido (${points.valid.length} pontos, f${forecastHours[0]}–f${forecastHours[forecastHours.length - 1]})`);
    return { status: "ingerido", cycle, points: points.valid.length };
  } catch (error) {
    // Falha não apaga o ciclo bom anterior; fica registrada para investigação.
    await pool.query(`INSERT INTO weather_cycles(source,cycle,fetched,status,detail) VALUES ($1,$2,$3,'falhou',$4)
      ON CONFLICT (source,cycle) DO UPDATE SET fetched=EXCLUDED.fetched, status='falhou', detail=EXCLUDED.detail`,
      [WEATHER_SOURCE.id, cycle, Date.now(), String(error.message ?? error).slice(0, 500)]).catch(() => {});
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const pool = createPool();
  try {
    await ingest(pool);
  } catch (error) {
    console.error("vento: ingestão falhou:", error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
