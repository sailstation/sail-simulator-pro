# Polares de referência (fidelidade física, #23)

Uma tabela por classe, em `<classe>.json`. O banco de fidelidade (`npm run fidelidade`,
[ADR-0010](../../docs/adr/0010-banco-fidelidade.md)) compara a velocidade estável medida na física do
jogo com a polar daqui, com tolerância de 2%.

## Estados

| Estado | Significado |
| --- | --- |
| `oficial` | Fornecida pelo titular (classe, associação ou estaleiro), com licença registrada. Só o titular pode dar este estado — é a contrapartida natural do selo de barco oficial (#17). |
| `a verificar` | Fonte pública citável (ex.: certificado ORC público), com URL e data. Nunca apresentada como oficial. |
| `pendente: convite à classe` | Nenhuma fonte utilizável localizada. Tabela vazia de propósito; o campo `quemProcurar` registra a quem convidar. |

Regras:

- Nenhum número sem fonte citável (URL ou documento, titular e data). Estimativas não entram aqui.
- Quem não quiser participar, não entra: a tabela fica pendente e a classe segue jogável com o nome
  genérico, sem polar de referência (#17: opt-in, reversível).
- Formato: `ventoKn` (colunas), `angulos` (linhas, TWA em graus), `velocidades` (nós, linha por ângulo),
  opcionalmente `vmg` e `barco` com as dimensões da fonte.

## Situação atual

| Classe | Arquivo | Estado | Fonte |
| --- | --- | --- | --- |
| ILCA 7 | [ilca7.json](ilca7.json) | pendente: convite à classe | — |
| J/70 | [j70.json](j70.json) | a verificar | [Certificado ORC One Design 2022](https://data.orc.org/public/od/2022/j70.od.html) (público; não oficial) |
| Optimist | [optimist.json](optimist.json) | pendente: convite à classe | — |
