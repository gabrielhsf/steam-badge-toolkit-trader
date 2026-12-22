# Steam Badge Toolkit Trader: próximo nível, trocas e compra de cartas

Data: 22/12/2026. Situação: desenho aprovado na conversa.

## Objetivo
Mostrar quanto falta para o nível desejado e o jeito mais barato de chegar lá, identificando cartas faltantes e preços. O motivo (subir de nível gastando o mínimo) é leitura nossa, não contestada.

## Decidido pelo usuário
- A compra é finalizada na página da Steam, nunca pelo script.
- Há duas formas de comprar: pelo menor preço atual ou com uma ordem mais atrativa que as existentes.
- Mesmo havendo sets completos, o usuário escolhe entre usar os que já existem ou completar novos para fechar o nível.
- O painel substitui, com lógica própria, o "Your next level" da SIH.

## Comportamento
- Campo de nível desejado, com XP e sets necessários (100 XP por set).
- Opção "Usar sets prontos": ligada, desconta os sets prontos; desligada, todos os sets necessários vêm de novos sets a completar. As cartas reservadas aos sets prontos não são contadas nos novos.
- Sugere os sets mais baratos de completar, com a possibilidade de marcar e desmarcar jogos.
- Comprar agora: menor venda. Criar ordem: maior ordem + R$ 0,01, editável, sem passar da menor venda.
- Mostra total e saldo. Preços só são consultados a pedido, devagar e com cache.

## Correções no script atual
- Falha de consulta não conta como set; aparece como erro.
- Lê todas as páginas de insígnias.
- A rolagem não refaz a coleta.
- Respeita o nível máximo (5 na comum, 1 na brilhante; insígnias de evento são tratadas à parte).
- Inclui insígnias incompletas; não depende do idioma; versão única.

## Abordagens
1. Página da Steam finaliza (escolhida): menor risco e confirmação pela própria Steam.
2. Compra direta no script: menos cliques, mais risco para a conta e mais frágil.

## Limites
- O contrato da Steam proíbe scripts e automação; o risco é reduzido, não eliminado.
- Preços vêm dos dados da página do anúncio, no formato do Mercado refeito em 23/11/2026.
- A verificar: se a compra múltipla aceita preços já preenchidos. Se não, o usuário digita o valor sugerido.

## Apresentação (pedido posterior)
- Funciona sozinho, sem depender de outras extensões ou scripts.
- O painel fica logo abaixo da barra de XP e reúne o botão de sets completos.
- Cada insígnia da lista mostra os sets prontos ou o que falta e, após o cálculo, quanto custa fechar.

## Verificado
- A compra múltipla aceita o preço já preenchido, e o total acompanha.

## Trocas com bots (pedido posterior)
- Trocar repetidas pelo que falta antes de comprar: 1 por 1, mesmo jogo, nunca com cartas dos sets prontos.
- Se o bot não aceita qualquer carta, só é proposto o que não piora o set dele.
- O usuário envia a proposta na página da Steam; o script nunca envia.
- Do `steam_trade_sender.py` vieram a leitura em partes com espera crescente, a retomada, o cache por bot e a lista de bots do usuário.
- Medição de 22/12/2026, 38 bots e 3 jogos: a consulta por jogo leva cerca de 0,5 s em qualquer tamanho de bot, e os maiores têm mais cartas do set. Por isso os pequenos ficam por último.
- Verificado em 22/12/2026 na conta do usuário, pelo Tampermonkey: cálculo, busca de trocas e proposta montada com as cartas certas dos dois lados (inventário do bot lido em 7 partes, cerca de 9 s). A proposta não foi enviada no teste.
- O painel mostra o valor dos dois lados e avisa quando o usuário daria mais do que recebe.

## Consulta de preços (pedido posterior)
- Uma consulta por jogo (`/market/actions`, `Search`) traz a estimativa de todas as cartas; só o que entra no plano é confirmado no livro de ofertas.
- O total e a compra usam sempre preço confirmado. Na lista de insígnias, o que é só estimativa aparece como "cerca de".
- A estimativa pode estar centavos atrasada, então um jogo quase empatado pode ficar de fora. Na opção "Criar ordem", são confirmados sets a mais para reduzir isso.
- Se a busca por jogo falhar, volta a consulta carta por carta.
- Medição de 22/12/2026 na conta do usuário: 25 jogos em 5,3 s, contra 261 consultas em cerca de 1 minuto.

## Nome (pedido posterior)
- Steam Badge Set Counter virou Steam Badge Toolkit Trader na 5.0.0, ao reunir três frentes: a contagem de sets original, as trocas da steam-trade e a ideia do ASF STM.
- A troca montada pelo script com um bot real foi enviada pelo usuário e aceita em 22/12/2026.

## Jogos de fora da lista (pedido posterior)
- **Por quê:** o SIH sugere insígnias baratas de jogos que a pessoa não tem. No código da extensão, a lista vem pronta de um serviço próprio dela (`/cards/calculate`).
- **Fonte:** `steamcardexchange.net/api/request.php?GetBadgePrices_Guest`, com o preço do set de cerca de 14 mil jogos em dólar. É só referência: serve para ordenar e descartar. O plano usa preços lidos na Steam.
- **Conversão:** a moeda da conta é estimada pelos jogos já consultados, usando um valor baixo entre eles, com folga de 20% (set inteiro) ou 40% (parte das cartas), para não descartar um jogo barato por engano.
- Sem a lista, o cálculo segue como antes. A opção fica na engrenagem, ligada por padrão.
- **SteamDB descartado:** não oferece consulta pública para isso.

## Cálculo ao abrir a página (pedido posterior)
- Começa sozinho na aba do próximo nível e libera a compra no primeiro plano completo com preços confirmados. A busca segue até o usuário comprar ou o cálculo terminar.
- Qualquer ação da pessoa interrompe o cálculo automático. Depois de um limite da Steam, ele espera 10 minutos.
- Preços ficam guardados por 10 minutos entre recargas. As cartas da pessoa são sempre relidas, para não repetir uma compra.
- **Limite da Steam, verificado em 22/12/2026:** 100 cartas diferentes por página de compra; com 101 ela recusa. Na venda, uma lista de 134 também foi recusada, e usamos o mesmo teto.
- **Busca discreta (ajuste posterior):** a busca automática roda sem mudar a tela, porque os contadores davam impressão de página travada. O painel mostra só "Ver preços para o nível N", e o resto aparece depois do clique.
