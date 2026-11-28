# ADR-0009 — Integridade competitiva mínima nas salas ranqueadas

Estado: aceito (28/11/2026, por delegação do Marcos e do Guilherme; decisão registrada na issue #18, revisável por novo ADR).

Issue: sailstation/sail-simulator-pro#18 (primeiro passo; depende da #32 e da #36; prepara a #10).

Contexto: as salas recebem as posições dos próprios clientes e o ADR-0008 passou a conceder pontos de Campanha a partir delas, marcados `verification='client'` — qualquer cliente adulterado pode forjar chegadas. O servidor autoritativo (#10) é a solução definitiva, mas é uma entrega grande; enquanto ele não existe, o ranking precisa de uma defesa mínima que não dependa de confiar no cliente. A #18 define a arquitetura-alvo (cliente envia comandos, nunca posição; pacotes assinados; detecção de anomalias) e este ADR registra o primeiro passo, implementável sobre as salas atuais.

Alternativas:
- **Esperar o servidor autoritativo (#10)** — adia qualquer defesa por meses, com pontos ranqueados já em circulação.
- **Anti-cheat de cliente comercial** — quebra Linux e mobile, adiciona terceiro ao caminho crítico e contraria a infraestrutura própria; descartado na #18.
- **Validação de plausibilidade no servidor atual** — o servidor não simula a regata, mas sabe o que é fisicamente impossível: velocidade acima da polar da classe com margem, saltos de posição, chegadas rápidas demais. Barato, incremental e não muda o protocolo.

Decisão:
- **Trilha de plausibilidade por vaga** (`server/integrity.mjs`, coluna `sailors.track` na migração `0006_integridade.sql`): a trilha zera no comando de largada (posições de antes de a regata ser armada não entram; a manobra de preparação, que é física, conta) e cada sync com posição vira uma amostra — no máximo uma por segundo (`SAIL_INTEGRITY_MIN_SAMPLE_MS`, padrão 1000; sync mais rápido não é amostra nem violação). Entre amostras aceitas, deslocamento maior que `velocidade máxima da classe × margem × intervalo + folga` conta violação (teleporte ou velocidade impossível).
- **Velocidades máximas por classe** (tabela em `integrity.mjs`): base na tabela de classes do próprio cliente (`dist/game.js`/`dist/classics.js` — `planeKn` onde existe, `hullKn` com folga de planeio/surfe nos demais), margem 1,6 (`SAIL_INTEGRITY_MARGIN`) e folga fixa de 30 m (`SAIL_INTEGRITY_SLACK_M`) para jitter. **São estimativas internas, não dados oficiais: ficam "a verificar"** contra as polares de referência da #23 antes de qualquer aperto. Classe fora da tabela usa teto genérico de 20 nós.
- **Tempo mínimo de prova**: chegada declarada abaixo de 120 s (`SAIL_INTEGRITY_MIN_RACE_S`) é impossível para qualquer raia do catálogo (piso conservador, estimativa) e descarta a vaga.
- **Descarte**: em sala com pontos em jogo, vaga com violação de velocidade (marca `velocidade`) ou tempo impossível (marca `tempo`) sai da classificação — sem posição e sem pontos; as marcas ficam em `room_result_entries.flags`. Em sala aberta nada é descartado: o resultado é só registro esportivo.
- **Marca `server-plausible`**: quando todos os pontuadores têm trilha validada (≥ `SAIL_INTEGRITY_MIN_SAMPLES` amostras, padrão 8, e zero violações), o resultado e os lançamentos de pontos saem com `verification='server-plausible'`; nos demais casos seguem `'client'`. `'server'` fica reservado para a simulação autoritativa (#10). A restrição de CHECK das tabelas foi ampliada na migração.
- **Mitigação de multi-conta**: pontos ranqueados só para contas confirmadas, e a sala só ranqueia com pelo menos 2 contas confirmadas **distintas** entre os participantes (duas vagas da mesma conta viram treino, não ranqueada).
- **Limite por par de jogadores** (anti-farming): quem já somou 5 regatas ranqueadas (`SAIL_INTEGRITY_PAIR_LIMIT`) com outro participante nas últimas 24 h (`SAIL_INTEGRITY_PAIR_WINDOW_MS`) fica sem pontos nessa regata (marca `par`) — as posições continuam contando.
- **Configuração injetável**: os parâmetros são constantes com variável de ambiente, injetáveis por `createApp({ integrity })` — os testes rodam com amostras sem espera e limites baixos, sem sleep e sem flakiness.

Consequências:
- Um cliente adulterado ainda consegue forjar uma regata **plausível** (posições verossímeis, tempos coerentes) — a trilha limita o estrago a resultados dentro da física da classe, não elimina a fraude. É o preço assumido até a #10, agora com trilha de auditoria (`flags`, `track`) para moderação.
- Jogadores legítimos em conexão ruim podem ter amostras insuficientes e ficar com pontos `client` — nunca são descartados por isso; descarte exige violação ativa ou impossibilidade.
- O limite por par pode zerar pontos de um par legítimo que corre muito junto (5+ regatas em 24 h); a posição e os marcos de regatas continuam contando, e o valor é ajustável por ambiente.
- `deploy/e2e.mjs` e os testes de carreira passaram a usar tempos de chegada plausíveis (≥ 120 s).
- Moderação: inspeção de resultados descartados por SQL (`room_result_entries.flags`), documentada em `docs/infra/servidor.md`; interface fica para a issue de moderação (#19).

Critérios de validação: teleporte e velocidade impossível descartam a vaga em teste automatizado; chegada abaixo do piso é descartada; trilha validada marca pontos como `server-plausible`; duas vagas da mesma conta não ranqueiam; o limite por par zera pontos na regata excedente; sala aberta não descarta ninguém; cobertura ≥ 80% em `server/`; `node --test` com PostgreSQL real verde, localmente e no CI; `deploy/e2e.mjs` verde no ambiente de teste; aceite do responsável na issue #18 (registrado em 28/11/2026, por delegação).
