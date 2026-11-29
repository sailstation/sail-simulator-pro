-- Vento real (ADR-0011, issue #8): raias georreferenciadas, pontos de grade do modelo e
-- registro de ciclos de ingestão. Timestamps em milissegundos (Date.now()) exigem BIGINT.
CREATE TABLE weather_venues (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  coord_source TEXT NOT NULL
);
-- Raias do cliente (dist/game.js). Fontes das coordenadas:
--   central: baliza BL 1 do canal de Santos (ANTAQ/SPA Tomo III, fonte DHN; âncora UTM 23S
--            364374.92 E, 7344921.61 N usada pelo próprio cliente), convertida para WGS84;
--   north:   Ponta da Praia, Santos — OpenStreetMap (ODbL), relação 4282887;
--   canas:   location do cliente (dist/game.js, venues.canas);
--   rio:     location do cliente (dist/game.js, venues.rio).
INSERT INTO weather_venues(code,name,lat,lon,coord_source) VALUES
  ('central','Baía central (Santos)',-24.001895,-46.333373,'baliza BL 1 do canal de Santos, ANTAQ/DHN (âncora do cliente)'),
  ('north','Ponta da Praia (Santos)',-23.9862005,-46.3017868,'OpenStreetMap ODbL, relação 4282887'),
  ('canas','Ponta das Canas (Ilhabela)',-23.742,-45.370,'cliente (dist/game.js)'),
  ('rio','Santos Dumont (Rio de Janeiro)',-22.917,-43.1582,'cliente (dist/game.js)');

-- Campo de vento por ponto de grade e tempo de validade. u/v em m/s (convenção do modelo:
-- u positivo para leste, v positivo para norte); gust é a rajada à superfície (pode faltar
-- em algum horário; a API usa max(vento, rajada)). Um ciclo novo sobrescreve o anterior
-- (upsert), então cada (source, valid, lat, lon) tem sempre a previsão mais recente.
CREATE TABLE weather_points (
  source TEXT NOT NULL,
  valid BIGINT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  u REAL NOT NULL,
  v REAL NOT NULL,
  gust REAL,
  cycle BIGINT NOT NULL,
  fetched BIGINT NOT NULL,
  PRIMARY KEY (source, valid, lat, lon)
);
-- Poda por idade da validade (a retenção apaga valid < agora - 6 h).
CREATE INDEX weather_points_valid ON weather_points(valid);

-- Registro de origem: um ciclo de modelo por linha, com o resultado da ingestão.
CREATE TABLE weather_cycles (
  source TEXT NOT NULL,
  cycle BIGINT NOT NULL,
  fetched BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok','falhou')),
  detail TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source, cycle)
);

-- Papel da ingestão (criado pelo deploy/install.sh): acesso só às tabelas de vento.
-- Em bancos sem o papel (desenvolvimento, sail_ci local), o bloco é pulado.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sail-weather') THEN
    EXECUTE 'GRANT SELECT ON weather_venues TO "sail-weather"';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON weather_points TO "sail-weather"';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON weather_cycles TO "sail-weather"';
  END IF;
END $$;
