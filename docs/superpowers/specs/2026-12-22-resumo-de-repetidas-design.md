# Resumo das repetidas e ordens abertas

Data: 22/12/2026. Desenho aprovado na conversa.

**Por quê:** a aba de trocas só contava as repetidas que ajudam a fechar outro set. As cartas de insígnias no nível máximo não apareciam em lugar nenhum. E o cálculo ignorava as ordens de compra abertas: podia pedir de novo uma carta já encomendada ou sugerir uma ordem contra a do próprio usuário.

## Resumo
- Botão **Ver minhas repetidas**, na aba de trocas. Não consulta bots e só lê quando pedido.
- **Ainda ajudam:** cópias além do próximo set, em insígnias que ainda sobem. Primeiro os jogos mais perto de fechar.
- **Sem uso:** cartas de insígnias no máximo e cópias que sobrariam mesmo depois de trocar por tudo o que falta até o máximo. Uma cópia extra que ainda pode virar carta faltante conta como "ainda ajuda".
- Sets prontos não contam. Brilhantes têm máximo 1. Eventos não têm máximo.
- Formato único, na tela, na cópia e no texto do relatório: `Jogo - Carta (qtde)`, uma carta por linha, para publicar em grupos. No CSV, os campos seguem em colunas.

## Ordens abertas
- A carta encomendada continua faltando, mas sai da compra e aparece à parte, com a opção "comprar mesmo assim".
- A busca de trocas inclui essas cartas e lembra de cancelar a ordem.
- Se a maior ordem é a do próprio usuário, a sugestão não passa por cima dela.
- Se a leitura falhar, o painel avisa e segue sem elas. O script não cria nem cancela ordens.

## Dados (verificado em 22/12/2026)
- A página de insígnias não mostra as cartas das que estão no máximo. O inventário (`/inventory/<id>/753/6`) diz quais jogos têm cartas fora da lista, e só essas insígnias são consultadas.
- Ordens: `/market/actions`, `QueryMyBuyOrders(início, quantidade, true)`. Não foi possível testar com mais de uma página; se vier menos que o total, o painel avisa.

## Alternativas descartadas
- **Consultar todas as insígnias no máximo:** mais de cem leituras, contra uma do inventário.
- **Contar a carta encomendada como sua:** a ordem pode nunca ser atendida.
