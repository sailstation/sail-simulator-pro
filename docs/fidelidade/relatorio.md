# Relatório de fidelidade física (banco de testes)

Gerado por `npm run fidelidade` em 2026-11-28. Não editar à mão: o relatório é regerado a cada medição.

Banco: física do cliente web (`dist/`) rodando sem tela em Node (ADR-0010), passo fixo de 1/40 s
(o mesmo do laço do jogo), vento real constante (rajada = vento), mar sem ondulação, sem corrente,
barco ancorado na origem do campo (a dinâmica do barco não é alterada; a âncora só isola a célula de
medida da variação espacial de vento do jogo). Escora máxima ativa (Espaço), busca da escota que
maximiza a velocidade, estabilização detectada por janelas de 30 s e medida na média dos últimos 60 s.

Tolerância da equipe (#23): **2%** em relação à polar de referência.

O chop de vento que o próprio jogo deriva da intensidade do vento (`makeWater`) permanece ativo —
faz parte da física medida. Polares de referência são de água plana; essa diferença entra nas hipóteses.

## ILCA 7

Polar de referência: **pendente: convite à classe** — sem tabela; coluna "polar" vazia de propósito.

### Vento real de 6 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 3.17 | — | — | 2% |  |
| 50° | 3.25 | — | — | 8% |  |
| 60° | 3.30 | — | — | 18% |  |
| 70° | 3.34 | — | — | 28% |  |
| 80° | 3.38 | — | — | 38% |  |
| 90° | 3.43 | — | — | 48% |  |
| 100° | 3.37 | — | — | 60% |  |
| 110° | 3.27 | — | — | 74% |  |
| 120° | 3.32 | — | — | 84% |  |
| 130° | 3.42 | — | — | 92% |  |
| 140° | 3.48 | — | — | 100% |  |
| 150° | 3.46 | — | — | 100% |  |
| 160° | 3.37 | — | — | 100% |  |
| 170° | 3.15 | — | — | 100% |  |
| 180° | 2.93 | — | — | 100% |  |

### Vento real de 8 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 3.90 | — | — | 2% |  |
| 50° | 4.02 | — | — | 8% |  |
| 60° | 4.11 | — | — | 18% |  |
| 70° | 4.19 | — | — | 28% |  |
| 80° | 4.26 | — | — | 38% |  |
| 90° | 4.27 | — | — | 50% |  |
| 100° | 4.18 | — | — | 62% |  |
| 110° | 4.14 | — | — | 74% |  |
| 120° | 4.19 | — | — | 84% |  |
| 130° | 4.25 | — | — | 94% |  |
| 140° | 4.27 | — | — | 100% |  |
| 150° | 4.25 | — | — | 100% |  |
| 160° | 4.13 | — | — | 100% |  |
| 170° | 3.87 | — | — | 100% |  |
| 180° | 3.60 | — | — | 100% |  |

### Vento real de 10 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 4.57 | — | — | 2% |  |
| 50° | 4.73 | — | — | 8% |  |
| 60° | 4.84 | — | — | 18% |  |
| 70° | 4.95 | — | — | 28% |  |
| 80° | 5.00 | — | — | 40% |  |
| 90° | 5.11 | — | — | 50% |  |
| 100° | 5.02 | — | — | 62% |  |
| 110° | 4.95 | — | — | 74% |  |
| 120° | 4.94 | — | — | 86% |  |
| 130° | 5.00 | — | — | 96% |  |
| 140° | 5.01 | — | — | 100% |  |
| 150° | 4.99 | — | — | 100% |  |
| 160° | 4.85 | — | — | 100% |  |
| 170° | 4.53 | — | — | 100% |  |
| 180° | 4.22 | — | — | 100% |  |

### Vento real de 12 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 4.83 | — | — | 2% |  |
| 50° | 5.00 | — | — | 10% |  |
| 60° | 5.12 | — | — | 20% |  |
| 70° | 5.25 | — | — | 30% |  |
| 80° | 5.33 | — | — | 42% |  |
| 90° | 5.46 | — | — | 52% |  |
| 100° | 5.40 | — | — | 64% |  |
| 110° | 5.26 | — | — | 78% |  |
| 120° | 5.30 | — | — | 88% |  |
| 130° | 5.31 | — | — | 100% |  |
| 140° | 5.29 | — | — | 100% |  |
| 150° | 5.26 | — | — | 100% |  |
| 160° | 5.12 | — | — | 100% |  |
| 170° | 4.79 | — | — | 100% |  |
| 180° | 4.46 | — | — | 100% |  |

### Vento real de 16 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 4.90 | — | — | 2% |  |
| 50° | 5.08 | — | — | 12% |  |
| 60° | 5.31 | — | — | 24% |  |
| 70° | 5.56 | — | — | 34% |  |
| 80° | 5.82 | — | — | 44% |  |
| 90° | 6.04 | — | — | 56% |  |
| 100° | 6.04 | — | — | 68% |  |
| 110° | 6.03 | — | — | 80% |  |
| 120° | 5.98 | — | — | 92% |  |
| 130° | 5.99 | — | — | 100% |  |
| 140° | 5.99 | — | — | 100% |  |
| 150° | 6.00 | — | — | 100% |  |
| 160° | 5.81 | — | — | 100% |  |
| 170° | 5.41 | — | — | 100% |  |
| 180° | 5.02 | — | — | 100% |  |

### Vento real de 20 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 4.96 | — | — | 4% |  |
| 50° | 5.02 | — | — | 20% |  |
| 60° | 5.68 | — | — | 34% |  |
| 70° | 6.34 | — | — | 46% |  |
| 80° | 7.10 | — | — | 56% |  |
| 90° | 8.19 | — | — | 62% |  |
| 100° | 9.03 | — | — | 64% |  |
| 110° | 9.31 | — | — | 74% |  |
| 120° | 9.58 | — | — | 84% |  |
| 130° | 9.67 | — | — | 96% |  |
| 140° | 9.89 | — | — | 100% |  |
| 150° | 10.11 | — | — | 100% |  |
| 160° | 9.32 | — | — | 100% |  |
| 170° | 8.50 | — | — | 100% |  |
| 180° | 7.69 | — | — | 100% |  |


## Optimist

Polar de referência: **pendente: convite à classe** — sem tabela; coluna "polar" vazia de propósito.

### Vento real de 6 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 1.85 | — | — | 2% |  |
| 50° | 2.25 | — | — | 12% |  |
| 60° | 2.30 | — | — | 22% |  |
| 70° | 2.35 | — | — | 32% |  |
| 80° | 2.39 | — | — | 44% |  |
| 90° | 2.45 | — | — | 54% |  |
| 100° | 2.41 | — | — | 68% |  |
| 110° | 2.41 | — | — | 80% |  |
| 120° | 2.42 | — | — | 92% |  |
| 130° | 2.43 | — | — | 100% |  |
| 140° | 2.42 | — | — | 100% |  |
| 150° | 2.41 | — | — | 100% |  |
| 160° | 2.34 | — | — | 100% |  |
| 170° | 2.19 | — | — | 100% |  |
| 180° | 2.04 | — | — | 100% |  |

### Vento real de 8 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 2.31 | — | — | 2% |  |
| 50° | 2.81 | — | — | 12% |  |
| 60° | 2.88 | — | — | 22% |  |
| 70° | 2.94 | — | — | 32% |  |
| 80° | 2.99 | — | — | 44% |  |
| 90° | 3.03 | — | — | 56% |  |
| 100° | 3.01 | — | — | 68% |  |
| 110° | 2.97 | — | — | 82% |  |
| 120° | 3.00 | — | — | 92% |  |
| 130° | 2.99 | — | — | 100% |  |
| 140° | 2.98 | — | — | 100% |  |
| 150° | 2.96 | — | — | 100% |  |
| 160° | 2.88 | — | — | 100% |  |
| 170° | 2.69 | — | — | 100% |  |
| 180° | 2.51 | — | — | 100% |  |

### Vento real de 10 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 2.71 | — | — | 4% |  |
| 50° | 3.30 | — | — | 12% |  |
| 60° | 3.39 | — | — | 22% |  |
| 70° | 3.47 | — | — | 34% |  |
| 80° | 3.55 | — | — | 44% |  |
| 90° | 3.60 | — | — | 56% |  |
| 100° | 3.56 | — | — | 68% |  |
| 110° | 3.52 | — | — | 82% |  |
| 120° | 3.52 | — | — | 94% |  |
| 130° | 3.51 | — | — | 100% |  |
| 140° | 3.49 | — | — | 100% |  |
| 150° | 3.47 | — | — | 100% |  |
| 160° | 3.37 | — | — | 100% |  |
| 170° | 3.16 | — | — | 100% |  |
| 180° | 2.94 | — | — | 100% |  |

### Vento real de 12 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 2.97 | — | — | 4% |  |
| 50° | 3.61 | — | — | 14% |  |
| 60° | 3.71 | — | — | 24% |  |
| 70° | 3.81 | — | — | 34% |  |
| 80° | 3.90 | — | — | 46% |  |
| 90° | 3.97 | — | — | 58% |  |
| 100° | 3.92 | — | — | 70% |  |
| 110° | 3.86 | — | — | 84% |  |
| 120° | 3.85 | — | — | 96% |  |
| 130° | 3.84 | — | — | 100% |  |
| 140° | 3.82 | — | — | 100% |  |
| 150° | 3.80 | — | — | 100% |  |
| 160° | 3.69 | — | — | 100% |  |
| 170° | 3.45 | — | — | 100% |  |
| 180° | 3.22 | — | — | 100% |  |

### Vento real de 16 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 3.05 | — | — | 6% |  |
| 50° | 3.72 | — | — | 16% |  |
| 60° | 3.82 | — | — | 26% |  |
| 70° | 3.92 | — | — | 38% |  |
| 80° | 4.02 | — | — | 50% |  |
| 90° | 4.12 | — | — | 62% |  |
| 100° | 4.09 | — | — | 74% |  |
| 110° | 4.00 | — | — | 88% |  |
| 120° | 3.97 | — | — | 100% |  |
| 130° | 3.95 | — | — | 100% |  |
| 140° | 3.92 | — | — | 100% |  |
| 150° | 3.90 | — | — | 100% |  |
| 160° | 3.79 | — | — | 100% |  |
| 170° | 3.55 | — | — | 100% |  |
| 180° | 3.30 | — | — | 100% |  |

### Vento real de 20 nós

| TWA | simulado (kn) | polar (kn) | desvio | escota | obs |
| --- | --- | --- | --- | --- | --- |
| 40° | 3.14 | — | — | 8% |  |
| 50° | 3.63 | — | — | 26% |  |
| 60° | 3.68 | — | — | 40% |  |
| 70° | 3.82 | — | — | 52% |  |
| 80° | 4.06 | — | — | 62% |  |
| 90° | 4.38 | — | — | 70% |  |
| 100° | 4.54 | — | — | 76% |  |
| 110° | 4.53 | — | — | 88% |  |
| 120° | 4.48 | — | — | 100% |  |
| 130° | 4.49 | — | — | 100% |  |
| 140° | 4.50 | — | — | 100% |  |
| 150° | 4.52 | — | — | 100% |  |
| 160° | 4.34 | — | — | 100% |  |
| 170° | 4.02 | — | — | 100% |  |
| 180° | 3.70 | — | — | 100% |  |


## Resumo

### ILCA 7

- Sem polar de referência utilizável (pendente: convite à classe): **não é possível quantificar o distanciamento da realidade** até a classe responder ao convite. A tabela acima é a linha de base do comportamento atual.
- Consistência interna (medido × meta embutida no jogo, que é estimativa — não referência externa): desvio médio absoluto 1.7%; pior célula 20 kn / 80° com -10.0%.
- Maior salto entre ventos consecutivos: +4.1 kn de 16→20 kn a 150° (6.00→10.11 kn) — região da transição de planeio no modelo.
- Nenhum capotamento em nenhuma célula, nem a 20 nós com escora máxima.

### Optimist

- Sem polar de referência utilizável (pendente: convite à classe): **não é possível quantificar o distanciamento da realidade** até a classe responder ao convite. A tabela acima é a linha de base do comportamento atual.
- Consistência interna (medido × meta embutida no jogo, que é estimativa — não referência externa): desvio médio absoluto 1.3%; pior célula 20 kn / 70° com -7.1%.
- Maior salto entre ventos consecutivos: +0.6 kn de 16→20 kn a 150° (3.90→4.52 kn) — região da transição de planeio no modelo.
- Nenhum capotamento em nenhuma célula, nem a 20 nós com escora máxima.

## Hipóteses de causa (análise de 2026-11-28, sem alterar a física)

Onde a física está potencialmente mais longe da realidade, na leitura desta linha de base:

1. **As metas internas são estimativas, não dados.** O próprio código marca a polar embutida
   ("Estimated flat-water targets, not an official VPP", `dist/game.js`). A boa consistência interna
   mostra que o modelo entrega o que foi programado; o risco de fidelidade está nas metas, que só a
   comparação com polares oficiais das classes resolve.
2. **Nenhum capotamento, nem a 20 nós.** Com escora máxima, o alvo de adernamento dos dinghies fica
   limitado a ~40° (`rollTarget`, clamp de ±0,70 rad) e o limiar de capotamento é 54° — na prática,
   ILCA e Optimist não capotam na grade medida. Na vida real, 16–20 nós é condição de capotamento
   frequente para as duas classes. Princípio 6 da #23 (consequências reais) fica sem exercício.
3. **Transição de planeio concentrada entre 16 e 20 nós.** No ILCA, a popa/través fica em platô de
   ~6 kn a 16 nós e salta para ~10 kn a 20 nós (o `planeWind` interno do ILCA é [14, 27] nós). O
   planeio real do ILCA 7 começa mais cedo no través largo; sem polar oficial não dá para quantificar.
4. **Chop de vento sem ondulação.** O jogo deriva ondas da intensidade do vento (`makeWater`), então
   mesmo "sem mar" há chop a 16–20 nós, que pesa na orça. Polares de referência são de água plana —
   alinhar essa premissa na calibração com as classes.
5. **Popa pura (180°) perde para 140°–150°** em todos os ventos — coerente com a física (vela
   panada, sem balão), mas o ângulo ótimo de popa da #23 (145°–165° no ILCA) deve ser conferido na
   calibração.

Para transformar estas hipóteses em números: polares oficiais (ou medições de referência) das
classes ILCA e Optimist, e a entrada do J/70 no jogo (a tabela ORC "a verificar" já está pronta).
