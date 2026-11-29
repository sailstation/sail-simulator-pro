// Teste ponta a ponta: login (cadastro + confirmação pela rota de teste + entrada), perfil
// obrigatório (ADR-0006: nome, país e clube; a foto é opcional e o avatar sem foto é um emoji
// da lista curada) e API de salas.
// O servidor precisa estar com SAIL_ENV=test (ambiente de teste), que habilita /api/auth/test-confirm.
// Uso: node deploy/e2e.mjs https://sail-test.sailstation.com
import { createHash } from "node:crypto";

const base = process.argv[2];
if (!base) { console.error("uso: node deploy/e2e.mjs <endereço>"); process.exit(1); }

let cookie = "";
const call = async (scope, action, body, jar) => {
  const r = await fetch(`${base}/api/${scope}/${action}`, {
    method: "POST", headers: { "content-type": "application/json", cookie: jar ? jar.cookie : cookie }, body: JSON.stringify(body)
  });
  const set = r.headers.get("set-cookie");
  if (set) { if (jar) jar.cookie = set.split(";")[0]; else cookie = set.split(";")[0]; }
  return [r.status, await r.json().catch(() => ({}))];
};
const ok = (c, m) => { if (!c) { console.log("FALHOU:", m); process.exitCode = 1; } else console.log("ok:", m); };

// Prova de trabalho, como o navegador faz na tela de entrada.
const solve = ({ challenge, signature }) => {
  const bits = Number(challenge.split(".")[2]);
  for (let nonce = 0; ; nonce++) {
    const digest = createHash("sha256").update(`${challenge}.${nonce}`).digest();
    let zeros = 0;
    for (const byte of digest) { if (byte === 0) { zeros += 8; continue; } zeros += Math.clz32(byte) - 24; break; }
    if (zeros >= bits) return { challenge, signature, nonce };
  }
};

// Sem sessão, nada abre.
ok((await fetch(`${base}/`, { redirect: "manual" })).status === 302, "site sem sessão redireciona para a entrada");
ok((await call("rooms", "create", { name: "x", settings: {} }))[0] === 401, "API de salas exige sessão");
ok((await call("weather", "get", { venue: "central" }))[0] === 401, "API de vento exige sessão");
ok((await fetch(`${base}/login.html`)).status === 200, "tela de entrada abre sem sessão");
ok((await fetch(`${base}/creditos.html`)).status === 200, "créditos e fontes de dados abrem sem sessão");

// Cadastro, confirmação (rota de teste) e login.
const email = `e2e-${Date.now()}@teste.invalid`;
const password = `e2e-${crypto.randomUUID()}`;
const [, challenge] = await call("auth", "challenge", {});
ok((await call("auth", "signup", { email, password, pow: solve(challenge) }))[0] === 200, "cadastro com prova de trabalho");
ok((await call("auth", "test-confirm", { email }))[0] === 200, "confirmação de e-mail (rota de teste)");
ok((await call("auth", "login", { email, password }))[0] === 200 && cookie, "login devolve cookie de sessão");

// Perfil obrigatório (ADR-0006): incompleto bloqueia o jogo até nome, país e clube estarem
// preenchidos. A foto é opcional: sem ela o avatar é o emoji escolhido (padrão ⛵).
const settings0 = { venue: "central", boatClass: "star", sky: "mixed", weather: { wind: 11, gust: 14, dir: 145, wave: .48, waveDir: 155, period: 7, tide: .15, tideRate: .11, current: .2, currentDir: 65 } };
ok((await call("rooms", "create", { name: "x", settings: settings0 }))[0] === 403, "salas bloqueadas com perfil incompleto");
ok((await fetch(`${base}/`, { redirect: "manual", headers: { cookie } })).status === 302, "site redireciona para a tela de perfil");
ok((await fetch(`${base}/perfil.html`, { headers: { cookie } })).status === 200, "tela de perfil abre com a sessão");
const [, perfil] = await call("profile", "get", {}); ok(perfil.complete === false, "perfil nasce incompleto");
const [, paises] = await call("profile", "countries", {}); ok(paises.countries.includes("BR"), "lista de países com BR");
const [, avatares] = await call("profile", "avatars", {}); ok(avatares.emojis.includes("⛵") && avatares.emojis.includes("🐬"), "lista curada de emojis de avatar");
const [, busca] = await call("profile", "clubs/search", { query: "veleiros" });
ok(busca.clubs.some(c => c.id === "seed-veleiros-do-sul"), "busca encontra clube da semente");
const [sSug, sug] = await call("profile", "clubs/suggest", { name: `Clube E2E ${Date.now()}`, country: "BR", city: "Santos" });
ok(sSug === 200 && sug.club.status === "pending", "sugestão de clube fica pendente");
ok((await call("profile", "save", { name: "Piloto E2E", country: "BR", clubId: sug.club.id }))[0] === 200, "perfil salvo");
const [, semFoto] = await call("profile", "get", {});
ok(semFoto.complete === true && semFoto.avatar.type === "emoji" && semFoto.avatar.emoji === "⛵",
  "sem foto o perfil fica completo com o avatar padrão ⛵");
ok((await call("profile", "save", { name: "Piloto E2E", country: "BR", clubId: sug.club.id, emoji: "🐬" }))[0] === 200, "escolha do emoji de avatar");
ok((await call("profile", "save", { name: "Piloto E2E", country: "BR", clubId: sug.club.id, emoji: "😀" }))[0] === 400, "emoji fora da lista é recusado");
const [, comEmoji] = await call("profile", "get", {});
ok(comEmoji.avatar.type === "emoji" && comEmoji.avatar.emoji === "🐬", "perfil sem foto com o emoji escolhido");
ok((await fetch(`${base}/`, { redirect: "manual", headers: { cookie } })).status === 200, "site abre sem foto, com o emoji");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const envio = await fetch(`${base}/api/profile/photo`, { method: "POST", headers: { "content-type": "image/png", cookie }, body: png });
ok(envio.status === 200, "upload da foto");
const foto = await fetch(`${base}/api/profile/photo`, { headers: { cookie } });
ok(foto.status === 200 && foto.headers.get("content-type") === "image/png", "foto servida com o tipo certo");
const [, comFoto] = await call("profile", "get", {});
ok(comFoto.avatar.type === "photo", "com foto enviada, o avatar é a foto");
const [sRem, removida] = await call("profile", "remove-photo", {});
ok(sRem === 200 && removida.complete === true && removida.avatar.emoji === "🐬",
  "remover a foto volta ao emoji e o perfil segue completo");
ok((await fetch(`${base}/api/profile/photo`, { headers: { cookie } })).status === 404, "foto removida não é mais servida");
ok((await fetch(`${base}/`, { redirect: "manual", headers: { cookie } })).status === 200, "site abre com o perfil completo");

// Equipes (ADR-0007): dois usuários — o da sessão principal e um segundo, criado aqui com
// perfil completo — criam equipe, convidam por e-mail, aceitam, trocam mensagem e saem.
const tripulante = { cookie: "" };
// Nome único por rodada: o banco do ambiente de teste é persistente e o convite por nome
// exige um nome de exibição sem ambiguidade.
const nomeTripulante = `Tripulante E2E ${Date.now()}`;
{
  const email2 = `e2e-trip-${Date.now()}@teste.invalid`;
  const senha2 = `e2e-${crypto.randomUUID()}`;
  const [, desafio] = await call("auth", "challenge", {});
  ok((await call("auth", "signup", { email: email2, password: senha2, pow: solve(desafio) }, tripulante))[0] === 200, "cadastro do segundo usuário");
  ok((await call("auth", "test-confirm", { email: email2 }, tripulante))[0] === 200, "confirmação do segundo usuário");
  ok((await call("auth", "login", { email: email2, password: senha2 }, tripulante))[0] === 200, "login do segundo usuário");
  ok((await call("profile", "save", { name: nomeTripulante, country: "BR", clubId: "seed-icrj" }, tripulante))[0] === 200, "perfil do segundo usuário");
}
ok((await call("teams", "get", {}, tripulante))[0] === 200, "API de equipes abre com sessão e perfil");
const [sEq, eq] = await call("teams", "create", { name: `Equipe E2E ${Date.now()}`, tag: ("E" + Date.now().toString(36)).slice(-5).toUpperCase(), country: "BR" });
ok(sEq === 200 && eq.team.role === "captain", "criar equipe, quem cria vira capitã");
ok((await call("teams", "invite", { teamId: eq.team.id, email: "ninguem-existe@teste.invalid" }))[0] === 200, "convite por e-mail sem conta: resposta uniforme");
ok((await call("teams", "invite", { teamId: eq.team.id, name: nomeTripulante }))[0] === 200, "convite por nome de exibição");
const [, caixa] = await call("teams", "get", {}, tripulante);
const convite = caixa.invites.find(c => c.team.id === eq.team.id);
ok(Boolean(convite), "convite aparece para a convidada");
ok((await call("teams", "accept", { inviteId: convite.id }, tripulante))[0] === 200, "aceitar o convite");
const [, comMembros] = await call("teams", "get", {});
ok(comMembros.teams[0].members.length === 2, "equipe com dois membros");
const [sMsg, msg] = await call("teams", "send", { teamId: eq.team.id, body: "Boa tarde, tripulação!" });
ok(sMsg === 200 && msg.message.body === "Boa tarde, tripulação!", "enviar mensagem no chat");
const [, chatTrip] = await call("teams", "chat", { teamId: eq.team.id }, tripulante);
ok(chatTrip.messages.some(m => m.body === "Boa tarde, tripulação!" && m.user.name === "Piloto E2E"), "chat entrega a mensagem com o nome da autora");
ok((await call("teams", "chat", { teamId: eq.team.id, after: chatTrip.messages[chatTrip.messages.length - 1].id }, tripulante))[1].messages.length === 0, "polling sem novidades");
ok((await call("teams", "report", { teamId: eq.team.id, messageId: msg.message.id, reason: "teste do e2e" }, tripulante))[0] === 200, "denunciar mensagem");
const [, antesDoApagar] = await call("teams", "chat", { teamId: eq.team.id }, tripulante);
ok((await call("teams", "delete-message", { teamId: eq.team.id, messageId: msg.message.id }))[0] === 200, "capitã apaga a própria mensagem");
const [, depoisDoApagar] = await call("teams", "chat",
  { teamId: eq.team.id, after: chatTrip.messages[chatTrip.messages.length - 1].id, since: antesDoApagar.now }, tripulante);
ok(depoisDoApagar.messages.some(m => m.id === msg.message.id && m.deleted && m.body === ""), "tombstone chega no polling de quem já tinha a mensagem");
ok((await call("teams", "leave", { teamId: eq.team.id }, tripulante))[0] === 200, "membro sai da equipe");
ok((await call("teams", "chat", { teamId: eq.team.id }, tripulante))[0] === 404, "quem saiu não lê mais o chat");
ok((await call("teams", "delete", { teamId: eq.team.id }))[0] === 200, "capitã apaga a equipe");

// Salas, como antes.
const settings = { venue: "central", boatClass: "star", sky: "mixed", weather: { wind: 11, gust: 14, dir: 145, wave: .48, waveDir: 155, period: 7, tide: .15, tideRate: .11, current: .2, currentDir: 65 } };
const [s1, h] = await call("rooms", "create", { name: "Teste E2E", settings }); ok(s1 === 200, "criar sala " + h.code);
const guests = []; for (let i = 1; i <= 5; i++) { const [s, g] = await call("rooms", "join", { code: h.code, name: "Conv " + i }); ok(s === 200, "entrar " + i); guests.push(g); }
ok((await call("rooms", "join", { code: h.code, name: "Extra" }))[0] === 409, "sala cheia recusa 7º");
ok((await call("rooms", "start", { code: h.code, token: guests[0].token }))[0] === 403, "convidado não larga");
const [s2, room] = await call("rooms", "start", { code: h.code, token: h.token }); ok(s2 === 200 && room.starts - room.now === 480000 && typeof room.starts === "number", "anfitrião larga, relógio 8 min, número");
const boat = Object.fromEntries("x y h vx vy speed waterSpeed heel pitch heave rudderAngle downSide stage main jib mainAngle jibAngle crewPose extraHike".split(" ").map(k => [k, 0])); boat.x = 7; boat.y = -19;
ok((await call("rooms", "sync", { code: h.code, token: guests[0].token, boat }))[0] === 200, "sync posição");
ok((await call("rooms", "sync", { code: h.code, token: guests[0].token, boat: { ...boat, x: 999999 } }))[0] === 400, "posição inválida recusada");
const [, view] = await call("rooms", "sync", { code: h.code, token: h.token }); const rec = view.players.find(p => p.id === guests[0].id);
ok(rec.boat.x === 7 && rec.boat.y === -19 && rec.token === undefined, "posição preservada e token oculto");
for (const g of guests) await call("rooms", "leave", { code: h.code, token: g.token }); await call("rooms", "leave", { code: h.code, token: h.token });

// Vento real (ADR-0011): a API responde com o contrato completo quando há ciclo ingerido e
// com motivo claro quando não há; a sala padrão (sem weatherSource) fica manual e intacta.
const [sVento, vento] = await call("weather", "get", { venue: "central" });
ok(sVento === 200 && typeof vento.available === "boolean", "API de vento responde com sessão");
if (vento.available) {
  ok(vento.wind.speedKn >= 0 && vento.wind.dirFromDeg >= 0 && vento.wind.dirFromDeg < 360 && vento.gust.speedKn >= vento.wind.speedKn,
    "vento real com velocidade, direção e rajada coerentes");
  ok(vento.model.kind === "forecast" && /NOAA/.test(vento.attribution), "previsão de modelo com atribuição");
} else {
  ok(/[Ss]em dados reais/.test(vento.reason), "sem dados reais: motivo claro na resposta");
}
ok((await call("weather", "get", { venue: "lua" }))[0] === 400, "raia desconhecida recusada no vento");
const [sManual, salaManual] = await call("rooms", "create", { name: "Teste E2E", settings });
ok(sManual === 200 && !("weatherSource" in salaManual.settings) && salaManual.settings.weather.wind === settings.weather.wind,
  "sala sem weatherSource segue byte a byte como antes");
await call("rooms", "leave", { code: salaManual.code, token: salaManual.token });
const [sReal, salaReal] = await call("rooms", "create", { name: "Teste E2E", settings: { ...settings, weatherSource: "real" } });
if (vento.available) {
  ok(sReal === 200 && salaReal.settings.weatherSource === "real" && salaReal.settings.weather.gust >= salaReal.settings.weather.wind,
    "sala com vento real criada com rajada cobrindo o vento");
  if (sReal === 200) await call("rooms", "leave", { code: salaReal.code, token: salaReal.token });
} else {
  ok(sReal === 409 && /Sem dados reais/.test(salaReal.error), "sala com vento real sem dados: recusa clara");
}
ok((await call("rooms", "create", { name: "Teste E2E", settings: { ...settings, weatherSource: "chute" } }))[0] === 400,
  "weatherSource inválido recusado");

// Carreira (ADR-0008): consulta, prova reportada pelo cliente, sala ranqueada de classe
// avançada recusada para iniciante, sala aberta aceita e pontos por regata avançada encerrada.
const [, carreira0] = await call("career", "get", {});
ok(carreira0.license.id === "iniciante" && carreira0.points === 0, "carreira nasce com a licença Iniciante e zero pontos");
ok(carreira0.classes.filter(c => ["420", "lightning", "star"].includes(c.id)).every(c => c.tiers.join() === "inicial,avancada"),
  "420, Lightning e Star aparecem nos dois níveis");
ok((await fetch(`${base}/carreira.html`, { headers: { cookie } })).status === 200, "tela Minha carreira abre");
ok((await call("career", "achievement", { achievement: "tutorial:optimist" }))[0] === 200, "prova de tutorial reportada pelo cliente");
ok((await call("career", "achievement", { achievement: "regatas:3" }))[0] === 400, "marco de regatas não é reportável pelo cliente");
const [, elegibilidade] = await call("career", "eligible", { boatClass: "star", mode: "avancado" });
ok(elegibilidade.allowed === false && elegibilidade.requires === "clube", "sala ranqueada de Star exige a licença Clube");
ok((await call("rooms", "create", { name: "Ranqueada", settings: { ...settings, mode: "avancado" } }))[0] === 403,
  "iniciante não cria sala ranqueada de classe avançada");
const [sAberta, salaAberta] = await call("rooms", "create", { name: "Aberta", settings });
ok(sAberta === 200 && salaAberta.settings.mode === "iniciante", "sala aberta da mesma classe segue aceita");
await call("rooms", "leave", { code: salaAberta.code, token: salaAberta.token });
// Regata avançada de classe inicial (Optimist) entre os dois velejadores: pontua de verdade.
const [sAv, salaAv] = await call("rooms", "create", { name: "Piloto E2E", settings: { ...settings, boatClass: "optimist", mode: "avancado" } });
ok(sAv === 200, "iniciante cria sala avançada de classe inicial");
const [sJoinAv, guestAv] = await call("rooms", "join", { code: salaAv.code, name: "Trip E2E" }, tripulante);
ok(sJoinAv === 200, "segundo velejador entra na sala avançada");
await call("rooms", "start", { code: salaAv.code, token: salaAv.token });
ok((await call("rooms", "sync", { code: salaAv.code, token: salaAv.token, boat: { ...boat, finish: 300 } }))[0] === 200, "chegada do anfitrião");
ok((await call("rooms", "sync", { code: salaAv.code, token: guestAv.token, boat: { ...boat, finish: 330 } }))[0] === 200, "chegada do convidado");
ok((await call("rooms", "finish", { code: salaAv.code, token: guestAv.token }, tripulante))[0] === 403, "convidado não encerra a regata");
const [sFim, fim] = await call("rooms", "finish", { code: salaAv.code, token: salaAv.token });
ok(sFim === 200 && fim.ranked === true, "anfitrião encerra a regata");
ok(fim.results[0].position === 1 && fim.results[0].points === 2 && fim.results[1].points === 1, "pontos por posição e tamanho da flotilha");
ok((await call("rooms", "finish", { code: salaAv.code, token: salaAv.token }))[0] === 409, "encerramento é único");
const [, carreira1] = await call("career", "get", {});
ok(carreira1.points === 2 && carreira1.history[0].source === "room" && carreira1.history[0].verification === "client",
  "pontos no extrato, marcados como verificação do cliente");
ok(carreira1.achievements.some(a => a.id === "regatas:1"), "marco de primeira regata registrado");

// Sair encerra o acesso.
ok((await call("auth", "logout", {}))[0] === 200, "sair");
ok((await call("rooms", "create", { name: "x", settings }))[0] === 401, "sem sessão depois de sair");
