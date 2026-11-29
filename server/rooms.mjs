// API de salas de regata sobre PostgreSQL nativo (ADR-0004).
// Lógica portada de worker/index.js com parâmetros $n; o contrato HTTP não muda.
// Progressão (ADR-0008): a sala ganha `mode` nas configurações (padrão 'iniciante' — aberta,
// como sempre foi), a vaga fica ligada à conta da sessão e o anfitrião encerra a regata
// ('finish'), momento em que o resultado é gravado e os pontos ranqueados são lançados.
// Criar e entrar em sala ranqueada (modo Avançado de classe com categoria avançada) passa
// pela elegibilidade da carreira; salas abertas não exigem nada.
// Integridade (ADR-0009): desde a largada, cada sync com posição alimenta a trilha de
// plausibilidade da vaga (integrity.mjs); o encerramento usa a trilha para descartar
// resultados impossíveis e marcar os pontos verificados pelo servidor.
import { createCareerApi } from "./career.mjs";
import { INTEGRITY, sampleTrack } from "./integrity.mjs";
import { createWeatherApi } from "./weather.mjs";

const roomLife = 3 * 60 * 60_000;
const racePreparation = 8 * 60_000;
const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(7)), n => alphabet[n & 31]).join("");
const textName = value => typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : "";
const limits = {
  wind: [0,60], gust: [0,90], dir: [0,360], wave: [0,12], waveDir: [0,360], period: [1,30],
  tide: [-5,5], tideRate: [-3,3], current: [0,4], currentDir: [0,360]
};
const boatLimits = {
  x: [-100000,100000], y: [-100000,100000], h: [-100000,100000], vx: [-25,25], vy: [-25,25],
  speed: [0,25], waterSpeed: [0,25], heel: [-4,4], pitch: [-2,2], heave: [-15,15],
  rudderAngle: [-2,2], downSide: [-1,1], stage: [0,40], main: [0,100], jib: [0,100],
  mainAngle: [-3.2,3.2], jibAngle: [-3.2,3.2], crewPose: [-3,3], extraHike: [0,1]
};

const ok = body => ({ status: 200, body });
const failure = (error, status) => ({ status, body: { error } });

function checkedNumbers(input, ranges) {
  if (!input || typeof input !== "object") return null;
  const numbers = {};
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const value = input[key];
    if (!Number.isFinite(value) || value < min || value > max) return null;
    numbers[key] = value;
  }
  return numbers;
}

function checkedSettings(input) {
  if (!input || !["central","north","canas","rio"].includes(input.venue) ||
      !["ilca","snipe","optimist","star","soto40","clubswan36","tp52","brasil40","columbia50","arpege30","cal40"].includes(input.boatClass) ||
      !["mixed","clear","cloudy","rain"].includes(input.sky)) return null;
  // O modo é da sala, não do jogador (#21); ausente, a sala é aberta (iniciante), como sempre.
  if (input.mode !== undefined && !["iniciante","avancado"].includes(input.mode)) return null;
  // Fonte do vento (ADR-0011): "manual" (o anfitrião define, como sempre) ou "real" (o
  // servidor preenche com a previsão ingerida do modelo — ver applyRealWeather). A chave só
  // entra nas configurações quando o cliente a envia: a sala padrão fica byte a byte como antes.
  if (input.weatherSource !== undefined && !["manual","real"].includes(input.weatherSource)) return null;
  const weather = checkedNumbers(input.weather, limits);
  if (!weather) return null;
  if (input.venue === "canas") weather.dir = 90;
  weather.gust = Math.max(weather.wind, weather.gust);
  const settings = { venue: input.venue, boatClass: input.boatClass, sky: input.sky === "rain" ? "cloudy" : input.sky,
    mode: input.mode === "avancado" ? "avancado" : "iniciante", windShift: input.windShift === true, weather };
  if (input.weatherSource !== undefined) settings.weatherSource = input.weatherSource;
  return settings;
}

export function createRoomsApi(pool, { career = createCareerApi(pool), integrity = INTEGRITY, weather = createWeatherApi(pool) } = {}) {
  const one = async (text, params) => (await pool.query(text, params)).rows[0] ?? null;

  // Vento real (ADR-0011): com weatherSource "real", a previsão ingerida substitui vento,
  // rajada e direção; ondas, maré e corrente seguem as do anfitrião (#6). Sem dados, a sala
  // não é criada com vento inventado — o anfitrião escolhe o modo manual. Em Canas a direção
  // fixa de leste (cenário) é mantida; só intensidade e rajada vêm do modelo.
  async function applyRealWeather(settings) {
    if (settings.weatherSource !== "real") return null;
    const result = await weather.get({ venue: settings.venue });
    if (result.status !== 200 || !result.body.available) {
      return failure("Sem dados reais de vento para esta raia agora. Crie a sala com vento manual.", 409);
    }
    const { wind, gust } = result.body;
    settings.weather.wind = Math.min(limits.wind[1], wind.speedKn);
    settings.weather.gust = Math.min(limits.gust[1], Math.max(settings.weather.wind, gust.speedKn));
    if (settings.venue !== "canas") settings.weather.dir = wind.dirFromDeg;
    return null;
  }

  async function view(room, now) {
    const { rows } = await pool.query("SELECT seat,id,name,seen,boat FROM sailors WHERE room=$1 ORDER BY seat", [room.code]);
    return {
      code: room.code, settings: JSON.parse(room.settings), starts: room.starts, finished: room.finished ?? null, now,
      players: rows.map(({seat,id,name,seen,boat}) => ({seat,id,name,online:now-seen<9000,boat:boat?JSON.parse(boat):null}))
    };
  }

  // Gate de elegibilidade (ADR-0008): null deixa passar; sala aberta nunca exige nada.
  async function gate(user, settings) {
    const verdict = await career.checkEligible(user, settings.boatClass, settings.mode);
    if (verdict.allowed) return null;
    if (verdict.reason === "session") return failure("Entre para disputar salas ranqueadas.", 403);
    return failure(`Esta sala é ranqueada e exige a licença ${verdict.requiresName}.`, 403);
  }

  async function create(data, name, user, now) {
    const settings = checkedSettings(data.settings);
    if (!settings) return failure("Confira as condições da raia.", 400);
    const blocked = await gate(user, settings);
    if (blocked) return blocked;
    const noWind = await applyRealWeather(settings);
    if (noWind) return noWind;
    const room = { code: roomCode(), settings: JSON.stringify(settings), starts: null };
    const id = crypto.randomUUID(), token = crypto.randomUUID();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM rooms WHERE expires < $1", [now]);
      await client.query("INSERT INTO rooms(code,settings,created,expires) VALUES ($1,$2,$3,$4)", [room.code, room.settings, now, now + roomLife]);
      await client.query("INSERT INTO sailors(room,seat,id,token,name,seen,user_id) VALUES ($1,0,$2,$3,$4,$5,$6)",
        [room.code, id, token, name, now, user ? user.id : null]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return ok({ ...(await view(room, now)), id, token });
  }

  async function join(data, name, code, user, now) {
    if (!/^[A-Z2-9]{7}$/.test(code)) return failure("Digite os 7 caracteres do código.", 400);
    const room = await one("SELECT * FROM rooms WHERE code=$1 AND expires>$2", [code, now]);
    if (!room) return failure("Sala não encontrada ou expirada.", 404);
    if (room.starts) return failure("A regata desta sala já começou.", 409);
    const blocked = await gate(user, JSON.parse(room.settings));
    if (blocked) return blocked;
    await pool.query(`DELETE FROM sailors WHERE room=$1 AND seat>0 AND seen<$2 AND
      EXISTS(SELECT 1 FROM rooms WHERE code=$3 AND starts IS NULL)`, [code, now - 90000, code]);
    const id = crypto.randomUUID(), token = crypto.randomUUID();
    const result = await pool.query(`INSERT INTO sailors(room,seat,id,token,name,seen,user_id)
      SELECT $1, free.seat, $2, $3, $4, $5, $9 FROM (SELECT 1 AS seat UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5) free
      WHERE EXISTS (SELECT 1 FROM rooms WHERE code=$6 AND starts IS NULL AND expires>$7)
        AND NOT EXISTS (SELECT 1 FROM sailors WHERE room=$8 AND seat=free.seat) ORDER BY free.seat LIMIT 1`,
      [code, id, token, name, now, code, now, code, user ? user.id : null]);
    if (!result.rowCount) return failure("A sala está cheia ou a regata já começou.", 409);
    return ok({ ...(await view(room, now)), id, token });
  }

  async function handle(action, data, user = null) {
    const now = Date.now();
    const name = textName(data.name);
    const code = typeof data.code === "string" ? data.code.toUpperCase() : "";
    if (action === "create" || action === "join") {
      if (name.length < 1 || name.length > 24 || /[\p{Cc}\p{Cf}]/u.test(name)) return failure("Digite um nome de até 24 caracteres.", 400);
      if (action === "create") return create(data, name, user, now);
      return join(data, name, code, user, now);
    }

    if (!/^[A-Z2-9]{7}$/.test(code) || typeof data.token !== "string" || data.token.length !== 36) return failure("Sala indisponível.", 404);
    const member = await one(`SELECT rooms.*, sailors.seat, sailors.track FROM rooms
      JOIN sailors ON sailors.room=rooms.code WHERE rooms.code=$1 AND sailors.token=$2 AND rooms.expires>$3`, [code, data.token, now]);
    if (!member) return failure("A sala foi encerrada ou expirou.", 404);
    if (action === "leave") {
      if (member.seat === 0 && !member.starts) await pool.query("DELETE FROM rooms WHERE code=$1 AND starts IS NULL", [code]);
      else await pool.query("DELETE FROM sailors WHERE room=$1 AND token=$2", [code, data.token]);
      return ok({ ok: true });
    }
    // Encerramento pelo anfitrião (ADR-0008): grava quem chegou em que posição e lança os
    // pontos ranqueados. A trava contra encerramento duplo é o UPDATE de rooms.finished,
    // dentro da transação de recordRoomResult.
    if (action === "finish") {
      if (member.seat !== 0) return failure("Somente o anfitrião pode encerrar a regata.", 403);
      if (!member.starts) return failure("A regata ainda não largou.", 409);
      if (member.finished) return failure("A regata desta sala já foi encerrada.", 409);
      const { rows: sailors } = await pool.query("SELECT seat,id,name,user_id,boat,track FROM sailors WHERE room=$1 ORDER BY seat", [code]);
      const entries = sailors.map(sailor => {
        const boat = sailor.boat ? JSON.parse(sailor.boat) : null;
        return { seat: sailor.seat, userId: sailor.user_id, name: sailor.name,
          finish: boat && Number.isFinite(boat.finish) ? boat.finish : null,
          track: sailor.track ?? null };
      });
      const result = await career.recordRoomResult({
        roomCode: code, settings: JSON.parse(member.settings), entries, at: now });
      if (result.status !== 200) return result;
      const current = await one("SELECT * FROM rooms WHERE code=$1", [code]);
      return ok({ ...(await view(current, now)), ranked: result.body.ranked,
        verification: result.body.verification, results: result.body.results });
    }
    if (action === "start" || action === "configure") {
      if (member.seat !== 0) return failure("Somente o anfitrião pode ajustar ou iniciar a regata.", 403);
      if (member.starts) return failure("A regata desta sala já começou.", 409);
      const settings = data.settings == null ? JSON.parse(member.settings) : checkedSettings(data.settings);
      if (!settings) return failure("Confira as condições da raia.", 400);
      // Reconfiguração com vento real busca a previsão mais recente; a largada sem novas
      // condições usa o vento já gravado na sala (não trava a largada se a fonte cair).
      if (data.settings != null) {
        const noWind = await applyRealWeather(settings);
        if (noWind) return noWind;
      }
      const starts = action === "start" ? now + racePreparation : null;
      await pool.query("UPDATE rooms SET starts=$1,settings=$2 WHERE code=$3 AND starts IS NULL", [starts, JSON.stringify(settings), code]);
      // A trilha de plausibilidade (ADR-0009) zera no comando de largada: posições de antes
      // da regata ser armada não entram na checagem; a manobra de preparação, que é física,
      // conta normalmente.
      if (action === "start") await pool.query("UPDATE sailors SET track=NULL WHERE room=$1", [code]);
    } else if (action !== "sync") return failure("Ação indisponível.", 404);

    let boat = null;
    let track = null;
    if (member.starts && data.boat != null) {
      boat = checkedNumbers(data.boat, boatLimits);
      if (!boat) return failure("Posição inválida.", 400);
      if (data.boat.soto) {
        boat.soto = checkedNumbers(data.boat.soto, { jib: [1,3], spi: [0,1] });
        if (boat.soto && Number.isFinite(data.boat.soto.sheet)) boat.soto.sheet = Math.max(0, Math.min(100, data.boat.soto.sheet));
        if (boat.soto && data.boat.soto.ease === 1) boat.soto.ease = 1;
        if (!boat.soto || !Number.isInteger(boat.soto.jib) || !Number.isInteger(boat.soto.spi)) return failure("Inventário inválido.", 400);
      }
      if (data.boat.starRig) {
        boat.starRig = checkedNumbers(data.boat.starRig, { outhaul: [0,1], cunningham: [0,1], runner: [0,1] });
        if (!boat.starRig) return failure("Ajuste do aparelho inválido.", 400);
      }
      if (data.boat.starMotion) {
        boat.starMotion = checkedNumbers(data.boat.starMotion, { stand: [0,1], fore: [-1,1], side: [-1,1] });
        if (!boat.starMotion) return failure("Movimento do proeiro inválido.", 400);
      }
      boat.stage = Math.trunc(boat.stage);
      boat.downSide = Math.sign(boat.downSide);
      boat.finish = Number.isFinite(data.boat.finish) && data.boat.finish >= 0 ? Math.min(10800, data.boat.finish) : null;
      // Trilha de plausibilidade (ADR-0009): uma amostra por sync, no máximo uma por segundo.
      track = sampleTrack(member.track ?? null, boat, now,
        JSON.parse(member.settings).boatClass, integrity);
    }
    await pool.query("UPDATE sailors SET seen=$1,boat=COALESCE($2,boat),track=COALESCE($3,track) WHERE room=$4 AND token=$5",
      [now, boat ? JSON.stringify(boat) : null, track ? JSON.stringify(track) : null, code, data.token]);
    const current = await one("SELECT * FROM rooms WHERE code=$1", [code]);
    if (!current) return failure("A sala foi encerrada.", 404);
    return ok(await view(current, now));
  }

  return { handle };
}
