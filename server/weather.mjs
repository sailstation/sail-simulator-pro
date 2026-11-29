// API de vento real (ADR-0011, issue #8): interpola o campo ingerido do modelo
// (bilinear no espaço, linear no tempo) para a raia pedida. O servidor é a única fonte do
// campo — o backend nunca fala com a internet por causa do vento; lê só o PostgreSQL.
// Tudo aqui é previsão de modelo (kind "forecast"), nunca observação, e a atribuição da
// fonte vai em toda resposta.
export const WEATHER_SOURCE = {
  id: "noaa-gfs-0p25",
  name: "NOAA GFS 0,25°",
  resolutionDeg: 0.25,
  attribution: "Previsão do modelo NOAA GFS 0,25° (NOMADS/NCEP), domínio público. " +
    "Modelo global: não capta efeitos locais da raia; rajada é a do modelo, não medição."
};

const MS_TO_KN = 1.9438444924406048;
const round = (value, places) => Number(value.toFixed(places));

const ok = body => ({ status: 200, body });
const failure = (error, status) => ({ status, body: { error } });

const unavailable = (reason, venue) => ok({
  available: false,
  reason,
  venue: venue ?? null,
  model: { source: WEATHER_SOURCE.id, name: WEATHER_SOURCE.name, kind: "forecast" },
  attribution: WEATHER_SOURCE.attribution
});

export function createWeatherApi(pool) {
  const one = async (text, params) => (await pool.query(text, params)).rows[0] ?? null;

  async function get(data) {
    const code = typeof data?.venue === "string" ? data.venue : "";
    const venue = await one("SELECT code,name,lat,lon FROM weather_venues WHERE code=$1", [code]);
    if (!venue) return failure("Raia desconhecida.", 400);
    const now = Date.now();
    const requested = Number.isFinite(data.at) ? data.at : now;

    const cover = await one(`SELECT min(valid) AS minv, max(valid) AS maxv,
        min(lat) AS lat0, max(lat) AS lat1, min(lon) AS lon0, max(lon) AS lon1
      FROM weather_points WHERE source=$1`, [WEATHER_SOURCE.id]);
    if (!cover || cover.minv === null) return unavailable("Sem dados reais de vento agora: nenhum ciclo do modelo foi ingerido ainda.", venue);
    if (cover.maxv < now - 3600_000) {
      return unavailable("Sem dados reais de vento agora: a previsão disponível está vencida.", venue);
    }

    // Instante consultado, limitado à janela da previsão ingerida.
    const at = Math.min(Math.max(requested, cover.minv), cover.maxv);
    const t0 = (await one("SELECT max(valid) AS t FROM weather_points WHERE source=$1 AND valid<=$2", [WEATHER_SOURCE.id, at])).t;
    const t1 = (await one("SELECT min(valid) AS t FROM weather_points WHERE source=$1 AND valid>=$2", [WEATHER_SOURCE.id, at])).t;

    // Célula da grade ao redor da raia (a grade é regular, passo da fonte; múltiplos de 0,25
    // são exatos em binário, então a aritmética abaixo não acumula erro).
    const step = WEATHER_SOURCE.resolutionDeg;
    const clampCell = (value, lo, hi) => {
      const k = Math.floor((value - lo) / step + 1e-9);
      return lo + Math.max(0, Math.min(k, Math.round((hi - lo) / step) - 1)) * step;
    };
    const la0 = clampCell(venue.lat, cover.lat0, cover.lat1), la1 = la0 + step;
    const lo0 = clampCell(venue.lon, cover.lon0, cover.lon1), lo1 = lo0 + step;

    const { rows } = await pool.query(`SELECT valid,lat,lon,u,v,gust,cycle FROM weather_points
      WHERE source=$1 AND valid = ANY($2) AND lat = ANY($3) AND lon = ANY($4)`,
      [WEATHER_SOURCE.id, [t0, t1], [la0, la1], [lo0, lo1]]);
    const node = (valid, lat, lon) => rows.find(r => r.valid === valid && r.lat === lat && r.lon === lon);
    const sample = (valid) => {
      const corners = [node(valid, la0, lo0), node(valid, la0, lo1), node(valid, la1, lo0), node(valid, la1, lo1)];
      if (corners.some(c => !c)) return null;
      const fy = la1 === la0 ? 0 : (venue.lat - la0) / step;
      const fx = lo1 === lo0 ? 0 : (venue.lon - lo0) / step;
      // raia fora da grade ingerida: sem extrapolação rotulada como modelo
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
      const blend = key => {
        if (corners.some(c => c[key] === null)) return null;
        const [sw, se, nw, ne] = corners.map(c => c[key]);
        return (sw * (1 - fx) + se * fx) * (1 - fy) + (nw * (1 - fx) + ne * fx) * fy;
      };
      return { u: blend("u"), v: blend("v"), gust: blend("gust"), cycle: Math.max(...corners.map(c => Number(c.cycle))) };
    };
    const s0 = sample(t0), s1 = t1 === t0 ? s0 : sample(t1);
    if (!s0 || !s1) return unavailable("Sem dados reais de vento para esta raia agora: a grade ingerida não cobre o ponto.", venue);

    const alpha = t1 === t0 ? 0 : (at - t0) / (t1 - t0);
    const mix = (a, b) => (a === null || b === null) ? null : a + (b - a) * alpha;
    const u = mix(s0.u, s1.u), v = mix(s0.v, s1.v), gustMs = mix(s0.gust, s1.gust);
    const speed = Math.hypot(u, v);
    const dirFromDeg = round((Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360, 1) % 360;
    const gust = Math.max(speed, gustMs ?? speed);
    return ok({
      available: true,
      venue,
      at,
      wind: { uMs: round(u, 2), vMs: round(v, 2), speedMs: round(speed, 2), speedKn: round(speed * MS_TO_KN, 1), dirFromDeg },
      gust: { speedMs: round(gust, 2), speedKn: round(gust * MS_TO_KN, 1) },
      model: { source: WEATHER_SOURCE.id, name: WEATHER_SOURCE.name, kind: "forecast",
        cycle: Math.max(s0.cycle, s1.cycle), validFrom: t0, validTo: t1, resolutionDeg: WEATHER_SOURCE.resolutionDeg },
      attribution: WEATHER_SOURCE.attribution
    });
  }

  return { get };
}
