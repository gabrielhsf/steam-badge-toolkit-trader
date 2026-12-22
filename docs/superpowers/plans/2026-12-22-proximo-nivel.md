# Próximo nível e compra de cartas: plano de implementação

**Objetivo:** corrigir o contador e acrescentar o painel de próximo nível, com preços e compra finalizada na página da Steam.

**Arquitetura:** um único userscript, com as regras em funções puras (testáveis no Node) e a interface por cima. Na página de insígnias ele calcula; na página de compra múltipla ele só preenche os preços que o usuário mandou.

**Tecnologia:** JavaScript puro, Tampermonkey, `node --test`.

**Desenho:** `docs/superpowers/specs/2026-12-22-proximo-nivel-design.md`

## Restrições
- O script nunca envia compra nem ordem, nem marca a caixa de aceite da Steam.
- 100 XP por set; nível máximo 5 na insígnia comum e 1 na brilhante; evento sem limite.
- Ordem sugerida: maior ordem + 1 centavo, sem passar da menor venda.
- Preços só a pedido, com pausa entre consultas e cache de 10 minutos.
- O arquivo 3.1 original fica intacto na pasta steam-trade; a nova versão vai em `steam-badge-set-counter.user.js` (4.0.0), com o mesmo nome e namespace.

## Fatos verificados em 22/12/2026
- Ordens: `GET /market/orderbook?q=Load&qp=[753,"<hash>"]`, cabeçalho `x-valve-request-type: queryAction`. Valores em centavos; livros em pares preço, quantidade.
- Conferência do item: `GET /market/actions?q=QueryDescription&qp=[753,"<hash>"]`, com as tags `item_class_2`, `cardborder_0` ou `cardborder_1`, e `market_fee_app`.
- Compra: `/market/multibuy?appid=753&items[]=<hash>&qty[]=<n>`; campos `.market_multi_price` editáveis, e o total acompanha.

## Atenção na revisão
1. Consulta bloqueada (429): para e avisa, sem contar set nem inventar preço.
2. Carta com o mesmo nome de um fundo ou emoticon: só entra se a Steam confirmar que é carta do jogo.
3. Carta sem venda ou sem ordem: o jogo fica fora da sugestão, com aviso.
4. Várias cópias da mesma carta: o preço cobre a quantidade toda, não só a primeira.
5. Link de compra vencido ou aberto por fora: nenhum preço é preenchido.

## Tarefas
- [x] **1. Regras** (`tests/regras.test.js`): `xpForLevel(77) === 33600`; de 33.439 XP ao 77 são 2 sets; `readySets`, `maxNewSets`, `buyNowPrice`, `orderPrice`, `newSetCost`, `planSets` (com e sem sets prontos), `formatLike`, `buildMultibuyUrls`.
- [x] **2. Leitura das páginas** (`parseBadgePage`, `parseBadgeRows`, `lastPage`), testada com HTML no formato real.
- [x] **3. Contador corrigido:** todas as páginas, sem repetir na rolagem, falhas mostradas à parte.
- [x] **4. Painel:** nível, usar sets prontos ou completar novos, comprar agora ou criar ordem, remover jogo, editar preço, total e saldo.
- [x] **5. Página de compra:** preenche preços por token, com validade de 15 minutos, e mostra aviso para conferir.
- [x] **6. Verificação:** testes no Node, painel em página simulada e leitura real de preços. Nenhuma compra.
