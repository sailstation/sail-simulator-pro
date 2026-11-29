# ADR-0011: vento real — fonte, ingestão e API

Estado: proposto (decisão registrada por delegação na #8 em 28/11/2026; revisável por novo ADR)

Issue: #8 (atmosfera e dados meteorológicos; aceito com ajustes em 28/11/2026: ingestão própria de
GRIB, NOAA como base, Open-Meteo fora do caminho crítico)

## Contexto

A #8 aceita define que o vento das salas vem de ingestão própria de dados de modelo, com o servidor
como única fonte do campo (todos os jogadores da mesma raia veem o mesmo vento), sem serviço
comercial de terceiros em tempo de execução. Este ADR registra a primeira fatia, só de vento:
fonte, licença, ingestão, armazenamento, interpolação e API. Ondas, correntes e maré ficam para a
#6; o uso do vento na física e no HUD é do time de cliente e não muda aqui.

Restrições que moldaram a decisão:

- a VM de produção é **só IPv6** (docs/infra/servidor.md): a fonte precisa responder por AAAA;
- nada de Docker; PostgreSQL nativo; ingestão como unit systemd instalada pelo GitOps;
- testes rodam em sandbox sem rede: nenhum teste baixa nada;
- sem dependência nativa de npm; binários externos só do apt do Debian 13 e justificados.

## Alternativas

Fontes candidatas da #8, verificadas em 29/11/2026:

| Fonte | Licença | AAAA (IPv6) | Observação |
| --- | --- | --- | --- |
| NOAA GFS 0,25° via NOMADS (`nomads.ncep.noaa.gov`) | domínio público (dados do governo federal dos EUA) | **sim** (Akamai) | filtro oficial devolve só a região e as variáveis pedidas, em GRIB2 de packing simples |
| NOAA GFS via AWS Open Data (`noaa-gfs-bdp-pds.s3.amazonaws.com`) | domínio público | **não** | arquivo global inteiro (~350 MB por horário) e packing complexo com diferenciação espacial |
| ECMWF Open Data (`data.ecmwf.int`) | CC-BY 4.0, **a verificar** | **não** | exigiria NAT64/proxy |
| ERA5 / Copernicus Marine | **a verificar** | não verificado | histórico e correntes, fora desta fatia |

Decodificação:

1. **wgrib2/eccodes** (binários): wgrib2 não está no apt do Debian 13; eccodes está, mas traz uma
   cadeia C para decodificar 3 variáveis de um packing simples — desproporcional.
2. **Biblioteca npm**: as opções maduras têm dependência nativa (proibida).
3. **Decodificador próprio em JS puro** do único formato que a fonte escolhida devolve: grade
   regular lat/lon (modelo 3.0) com packing simples (modelo 5.0) e sem bitmap — confirmado nos
   subconjuntos reais do filtro do NOMADS.

## Decisão

**Fonte:** NOAA GFS 0,25° via filtro do NOMADS (`https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl`),
que atende por IPv6 e devolve GRIB2 só com a região e as variáveis pedidas. Domínio público; a
atribuição "NOAA/NCEP GFS" vai na resposta da API e em `/creditos.html`. A Open-Meteo sai do
caminho do servidor; o que o cliente faz hoje com ela é assunto do time de cliente.

**Decodificação:** JS puro (`server/grib2.mjs`), limitado ao que a fonte usa — edição 2, modelo de
grade 3.0, packing simples 5.0, sem bitmap — com erro explícito para qualquer outro formato.
Validação: codificador de teste (ida e volta) e fixture real versionado
(`server/fixtures/`, subconjunto de 29/11/2026 conferido na origem: coordenadas, variáveis,
níveis e horário batem com o pedido; valores plausíveis).

**Ingestão** (`server/weather-ingest.mjs`, unit `sail-weather@.timer` + `sail-weather@.service`,
usuário de sistema `sail-weather` sem privilégios e papel PostgreSQL próprio com acesso só às
tabelas de vento):

- a cada hora, procura o ciclo mais recente (00/06/12/18 UTC) com o horizonte completo publicado;
  ciclo já ingerido é pulado;
- baixa f000–f048 (horário) só da caixa que cobre as raias cadastradas (margem de 1°, alinhada à
  grade de 0,25°), variáveis UGRD/VGRD a 10 m e rajada (GUST) à superfície;
- grava por ponto de grade e tempo em `weather_points` (upsert por ciclo), registra origem, ciclo
  e resultado em `weather_cycles` e poda o que passou de 6 h de idade;
- falha de download ou de decodificação não apaga dados anteriores: a API segue servindo o último
  ciclo bom.

**Raias:** tabela `weather_venues` (migração `0007_vento_real.sql`) com as quatro raias do cliente
e a fonte de cada coordenada: canas e rio do próprio cliente (`dist/game.js`), central da baliza
BL 1 do canal de Santos (ANTAQ/DHN, a mesma âncora do cliente) e north de Ponta da Praia
(OpenStreetMap, ODbL). Interpolação bilinear no espaço e linear no tempo.

**API:** `POST /api/weather/get {venue, at?}` com sessão (mesma regra das salas), resposta com
vento (m/s e nós, direção meteorológica "de onde vem"), rajada, horário do ciclo e da validade,
tipo (`forecast` — previsão de modelo, não observação) e texto de atribuição. Sem dados: `200`
com `available:false` e motivo claro. Salas ganham a opção `settings.weatherSource`: ausente ou
`"manual"` (padrão — a sala fica byte a byte como antes) ou `"real"`, que preenche
`settings.weather` com o vento real na criação e na reconfiguração — sem dados reais, a criação
é recusada com mensagem clara em vez de inventar vento. Correntes, ondas e maré seguem como
estão (#6).

**Rede:** o backend do jogo nunca fala com a internet por causa do vento — lê só o PostgreSQL.
A única unit que acessa a fonte externa é a `sail-weather@` (as units `sail@` seguem com o perfil
atual porque o SMTP do login precisa de saída; restringir a saída delas fica para quando o SMTP
for revisto).

## Limites honestos

- Grade global de 0,25° (~28 km): **não capta** efeitos locais de raia (brisa, efeito de terra,
  canal). O refinamento local calibrado em anemômetros é da #8/#23, etapa futura.
- Rajada é a do modelo (diagnóstico de camada limite), não medição de anemômetro.
- Tudo é **previsão de modelo**, marcada como `forecast` na API — nunca apresentada como
  observação.
- Sem dados ingeridos (fonte fora, NAT64 pendente, primeiro deploy), a API responde
  `available:false` e as salas continuam no modo manual.

## Consequências

- Nenhum segredo, serviço pago ou dependência nova de npm; um decodificador pequeno para manter.
- O volume é pequeno: ~350 pontos × 49 horários por ciclo, 4 ciclos/dia (~70 mil linhas/dia,
  podadas em 6 h após a validade).
- ECMWF/ERA5/Copernicus e o modo histórico entram por ADR futuro quando licença e IPv6 estiverem
  resolvidos; se um dia nenhuma fonte tiver IPv6, a ativação depende de NAT64/proxy da
  cooperativa (decisão humana) e o sistema segue em modo "sem dados reais".

## Critérios de validação

- [x] Fonte com AAAA verificado por DNS; download do subconjunto testado da VM por IPv6.
- [x] Decodificador conferido contra fixture real (coordenadas, variáveis, níveis, horários e
  valores) e contra codificador de teste; sem dependência nativa.
- [x] Testes sem rede (fixtures versionados); `npm test` verde com cobertura ≥ 80%.
- [x] API com sessão; sala com `weatherSource` padrão byte a byte igual ao comportamento atual.
- [ ] Campo servido comparado com estação de superfície próxima (fica para a calibração da #23).
- [ ] Primeira ingestão real em produção observada no journald (`sail-weather@prod`).
