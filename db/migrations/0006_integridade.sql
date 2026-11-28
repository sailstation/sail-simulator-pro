-- Integridade competitiva mínima nas salas ranqueadas (ADR-0009, issue #18 — primeiro passo).
-- A vaga ganha uma trilha de plausibilidade durante a regata (amostras e violações, JSONB);
-- a linha de resultado ganha as marcas do porquê foi descartada ou ficou sem pontos; e a
-- verificação passa a admitir 'server-plausible' — resultado que passou nas checagens de
-- plausibilidade do servidor, sem ainda ser simulação autoritativa ('server', #10).
ALTER TABLE sailors ADD COLUMN track JSONB;
ALTER TABLE room_result_entries ADD COLUMN flags TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE room_results DROP CONSTRAINT room_results_verification_check;
ALTER TABLE room_results ADD CONSTRAINT room_results_verification_check
  CHECK (verification IN ('client', 'server-plausible', 'server'));
ALTER TABLE point_entries DROP CONSTRAINT point_entries_verification_check;
ALTER TABLE point_entries ADD CONSTRAINT point_entries_verification_check
  CHECK (verification IN ('client', 'server-plausible', 'server'));
ALTER TABLE achievements DROP CONSTRAINT achievements_verification_check;
ALTER TABLE achievements ADD CONSTRAINT achievements_verification_check
  CHECK (verification IN ('client', 'server-plausible', 'server'));
