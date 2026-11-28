# ADR-0010: banco de testes de fidelidade física (headless)

Estado: proposto (decisão registrada por delegação na #23 em 28/11/2026; revisável por novo ADR)

Issue: #23 (princípios de fidelidade física; tolerância de 2% aceita em 28/11/2026)

## Contexto

A #23 aceita define que todo comportamento do barco sai das forças físicas e que a física deve ficar
dentro de **2% da polar de referência** em cenários fixos, com testes de fidelidade. A física e a
jogabilidade do cliente são do time do Guilherme; a equipe de servidor/testes precisa **medir** a física
atual sem alterá-la, comparar com polares citáveis e registrar onde está longe da realidade.

A física do cliente web vive em `dist/game.js` (e módulos de classe), acoplada ao DOM do navegador.

## Alternativas

1. **Refatorar o cliente** para extrair um módulo de física importável — invasivo, mexe no escopo do
   time do Guilherme e no `dist/` congelado como referência (#3).
2. **Reimplementar a física** no banco — cria uma segunda verdade; mediria uma cópia, não o jogo.
3. **Carregar os scripts do cliente como estão** em um contexto Node (`vm`) com um DOM mínimo de teste
   (canvas sem WebGL, fetch sem rede, elementos de formulário simulados), e dirigir o jogo pelas mesmas
   alças que a interface usa (escotas, leme, teclas).

## Decisão

Alternativa 3. O banco (`scripts/fidelidade/`) carrega os `<script>` do `dist/index.html` na mesma
ordem do navegador, sem alterar nenhum arquivo do cliente, e mede:

- grade: vento real de 6, 8, 10, 12, 16 e 20 nós × ângulo de vento real de 40° a 180° (passo 10°);
- por célula: vento constante (rajada = vento), sem ondulação e sem corrente; barco ancorado na origem
  do campo (a variação espacial de vento do jogo não entra na célula; a dinâmica do barco — chop de
  vento, escora, apêndices — fica intacta); escora máxima (Espaço); busca da escota que maximiza a
  velocidade; estabilização por janelas de 30 s; medida na média dos últimos 60 s; passo fixo de
  1/40 s (o mesmo do laço do jogo);
- classes medidas: as piloto da #23 presentes no jogo (ILCA 7, Optimist). J/70 entra quando a classe
  existir no jogo (issue própria).

Polares de referência ficam em `data/polares/<classe>.json` com metadados obrigatórios (fonte, titular,
licença, data, estado). Estados: `oficial` (só com fonte do titular — classe/estaleiro, #17),
`a verificar` (fonte pública citável, nunca apresentada como oficial) e `pendente: convite à classe`
(tabela vazia, com registro de quem procurar). Números de terceiros sem fonte citável não entram.

Saídas: `docs/fidelidade/resultados.json` e `docs/fidelidade/relatorio.md`, gerados por
`npm run fidelidade`. Os testes rápidos do harness (`scripts/fidelidade.test.mjs`) entram no
`npm test`; a medição completa não (é lenta e não é portão de CI neste primeiro passo).

## Consequências

- A física pode ser medida em CI local sem navegador, sem Docker e sem terceiros em tempo de execução.
- O `dist/` permanece intocado; se o cliente mudar a ordem dos scripts, o banco acompanha o
  `index.html` automaticamente.
- Enquanto as classes não fornecem polares oficiais, os relatórios registram o comportamento atual
  (linha de base) com a coluna de referência vazia; o J/70 já tem tabela "a verificar" (certificado
  ORC público 2022).
- Quando o núcleo C# (#4) existir, este banco vira a referência de comparação do porte.

## Critérios de validação

- [x] Física do cliente roda em Node sem navegador e sem alteração do `dist/` (teste de fumaça no CI).
- [x] Medição determinística: mesma célula, mesmo número (relógio do oceano zerado por corrida).
- [x] Relatório gerado com a grade completa das classes piloto presentes no jogo.
- [x] Polares com metadados e estados; nenhum dado sem fonte.
- [ ] Polar oficial (ou "a verificar" aceita pela classe) para ILCA 7 e J/70 — depende das classes (#17).
