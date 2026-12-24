# Steam Badge Toolkit Trader

**Português** | [English](README.en.md)

Script para a página de insígnias da Steam, com resumos também nas páginas de propostas de troca e de criação de pacotes. Ele mostra quanto falta para o nível que você quer e o caminho mais barato para chegar lá: usar os sets que você já tem, trocar cartas repetidas com bots ou comprar as que faltam. Também ajuda a vender as que sobram. Se você não liga para o nível, use só a aba de trocas.

**O script nunca compra, vende nem envia trocas sozinho.** Ele prepara tudo, e você confere e confirma na página da Steam. O próprio painel só faz duas ações, sempre depois que você confirma a lista: criar insígnias e transformar itens em gemas.

## O que ele faz

![Aba Próximo nível, com jogos de exemplo e o total da compra](docs/prints/nivel-pt.png)

*Os jogos, cartas, bots e valores das imagens são fictícios.*

- **Conta os sets prontos** e mostra, em cada insígnia, quantas cartas faltam.
- **Calcula o próximo nível:** quanto XP falta e quantos sets são necessários.
- **Escolhe os jogos mais baratos** para completar, inclusive de jogos que você não tem.
- **Troca repetidas com bots,** uma carta por outra do mesmo jogo, e mostra o valor dos dois lados.
- **Prepara a compra** pelo menor preço ou com uma ordem de compra.
- **Compara fundos e emoticons:** quanto valem em gemas e quanto você recebe vendendo. Depois, vende ou transforma em gemas os que você escolher.
- **Analisa as propostas de troca em aberto:** o valor de cada lado e se a troca completa ou desfaz algum set.
- **Mostra quais pacotes de cartas compensam** na página da Steam que cria pacotes com gemas.
- **Prepara a venda** das cartas que sobram e mostra quanto você recebe, já sem as taxas.

## Instalar do zero

Você precisa de um computador com Chrome, Edge ou outro navegador parecido, e da sua conta da Steam.

### 1. Instale o Tampermonkey
O Tampermonkey é a extensão que roda o script.

1. Abra [tampermonkey.net](https://www.tampermonkey.net/) e instale a versão do seu navegador.
2. Abra `chrome://extensions` (no Edge, `edge://extensions`).
3. No Tampermonkey, clique em **Detalhes** e ligue **Permitir scripts do usuário**. Se essa opção não existir, ligue o **Modo do desenvolvedor** no canto da página de extensões.

### 2. Adicione o script
1. Abra [este link de instalação](https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js).
2. O Tampermonkey mostra uma tela com o nome do script. Clique em **Instalar**.

Se a tela não abrir, clique no ícone do Tampermonkey, escolha **Criar um novo script**, apague tudo, cole o conteúdo do arquivo `steam-badge-toolkit-trader.user.js` e salve com Ctrl+S (no Mac, Cmd+S).

### 3. Confira
1. Entre na Steam pelo navegador, em [steamcommunity.com](https://steamcommunity.com).
2. Abra o seu perfil e clique em **Insígnias**.
3. O painel, com as abas **Próximo nível**, **Trocar repetidas** e **Gemas**, deve aparecer logo abaixo da barra de XP.

## Usar

### Calcular o próximo nível
1. Escolha o nível desejado.
2. O cálculo completa só sets novos. Para aproveitar os sets que você já tem, marque a caixinha **Usar meus sets prontos**.
3. Em "Como comprar", escolha:
   - **Comprar agora:** compra na hora, pelo menor valor à venda.
   - **Fazer oferta:** cria uma ordem de compra R$ 0,01 acima da maior atual. Costuma sair mais barato, mas depende de alguém vender. A oferta fica aberta no Mercado até ser atendida ou você cancelar. Uma ordem isolada, bem acima das outras, não entra na conta. O valor pode ser mudado em "ver preços".
4. Clique em **Ver preços**. O mesmo botão passa a dizer **Comprar cartas**, com o valor. Para consultar a Steam de novo, clique em **atualizar preços**, ao lado do total.

Ao abrir a página, o painel busca os preços do próximo nível em segundo plano, sem mudar a tela. Clique em **Ver preços** quando quiser ver o valor e as cartas. Se a busca ainda não tiver acabado, ele mostra o que já achou e continua atrás de opções mais baratas: o botão fica com um indicador girando e o valor aparece como "até R$ ...", porque ainda pode cair. Você pode mudar o nível ou trocar de aba sem esperar. Para buscar só quando pedir, desligue a opção na engrenagem.

Com a caixinha marcada, se os sets prontos já bastarem, o painel avisa que não é preciso comprar nada.

**Tenho um valor para gastar:** digite em **Quero gastar até** e clique em **ver até que nível dá**. O painel mostra o maior nível que cabe no valor e quanto custaria o seguinte. Valores maiores demoram mais, e dá para parar.

**Jogos que você não tem:** a Steam deixa fazer a insígnia deles, basta ter as cartas. Eles entram no plano quando saem mais baratos que os seus, com o aviso "fora da sua lista". Para não usar, desligue a opção na engrenagem.

**Ordens abertas:** se você já tem uma ordem de compra para uma carta, ela sai da compra e aparece à parte, porque o set só fecha quando a ordem for atendida. Para não esperar, clique em **comprar mesmo assim** e cancele a ordem no Mercado antes de comprar. O script não cria nem cancela ordens sozinho.

### Trocar repetidas

![Aba Trocar repetidas, com trocas encontradas em bots de exemplo](docs/prints/trocas-pt.png)

Se você só quer trocar, abra a aba **Trocar repetidas**: ela não pede nível nem compra.

1. Clique em **Buscar nos bots do ASF STM**. O painel lê as suas cartas e procura trocas por cartas que faltam no mesmo jogo. Cada busca consulta até 8 jogos em 25 bots, e dá para parar.
   As trocas aparecem assim que são encontradas, e você já pode abrir uma. A busca continua atrás de outras opções para a mesma carta, até 5 por jogo.
2. Clique em **Buscar mais trocas** para passar aos próximos jogos e bots.
3. Compare o valor do que você dá e do que recebe. O painel avisa quando você daria mais.
4. Clique em **Abrir proposta** e espere o aviso "Proposta montada".
5. Confira os dois lados e envie pela página da Steam. A Steam pode pedir a confirmação no celular.
6. Se o bot recusar, clique em **não deu certo** no painel para a carta voltar à lista.

Para trocar e subir de nível, calcule os preços na aba **Próximo nível** e clique em **Buscar trocas**. As cartas trocadas saem da compra.

As cartas dos seus sets prontos nunca são oferecidas em troca, e insígnias no nível máximo ficam de fora da busca.

#### Ver as suas repetidas

![Resumo das repetidas, com jogos de exemplo](docs/prints/repetidas-pt.png)

Clique em **Ver minhas repetidas** para separar as cartas em dois grupos, sem consultar nenhum bot:

- **Ainda ajudam a subir insígnia:** podem ser trocadas por cartas que faltam no mesmo jogo.
- **Sem uso nas suas insígnias:** são de insígnias no nível máximo ou passam do que a insígnia ainda usa. A busca de trocas não usa essas cartas.

**Copiar lista** copia no formato `Jogo - Carta (qtde)`, uma carta por linha, pronto para publicar em um grupo. A lista pode incluir cartas que a Steam ainda não deixa trocar.

#### Vender as que sobram

![Venda de cartas, com jogos de exemplo](docs/prints/vender-pt.png)

1. Em **Ver minhas repetidas**, clique em **Vender cartas** no grupo que quiser.
2. Escolha o preço:
   - **Menor venda atual:** igual ao anúncio mais barato. Pode demorar até alguém comprar.
   - **Venda rápida:** casa com as ordens de compra abertas, contando a quantidade. Tende a vender na hora, por um valor menor.
   - Ou digite o valor que o comprador paga.
3. Marque as cartas e ajuste as quantidades. O painel mostra quanto você recebe, já sem as taxas.
4. Clique em **Abrir venda na Steam**, confira tudo e confirme por lá. A Steam pode pedir a confirmação no celular.

As taxas têm um valor mínimo e pesam mais em carta barata. As cartas dos seus sets prontos, as que estão em propostas de troca abertas e as que o Mercado não aceita ficam de fora.

Cada venda leva até 60 cartas diferentes. Depois de vender, recarregue a página de insígnias para atualizar a lista.

### Conferir uma proposta de troca

![Propostas de troca com o resumo do script, com jogos de exemplo](docs/prints/propostas-pt.png)

Na página de [propostas de troca](https://steamcommunity.com/my/tradeoffers) da Steam, recebidas ou enviadas, cada proposta em aberto ganha um resumo:

- **Você dá** e **Você recebe:** quantas cartas e itens há de cada lado e quanto valem, pelo menor anúncio do Mercado.
- **Avisos em laranja:** a troca desfaz um set pronto, leva a sua última cópia de uma carta que ainda serve, vale menos do que você entrega ou não traz nada em troca.
- **Em verde:** sets que a troca completa, cartas que você não tem e ganho no valor.

As cinco primeiras são analisadas ao abrir a página; nas outras, clique em **Analisar esta troca**. Itens de outros jogos, como skins, e gemas aparecem como "sem preço". Quando há algum item sem preço, o resumo não diz se você ganha ou perde dinheiro. Cada proposta é analisada sozinha: se duas pedem a mesma carta, o efeito das duas não é somado. O script só avisa: aceitar ou recusar continua com você.

### Vender ou transformar em gemas

![Aba Gemas, com itens de exemplo](docs/prints/gemas-pt.png)

A aba **Gemas** mostra o que compensa mais para os seus fundos e emoticons.

1. Clique em **Comparar meus itens**. A primeira vez demora mais, porque o script lê o valor em gemas de cada jogo. Esses valores ficam guardados para as próximas.
2. No alto aparece o valor do saco de 1.000 gemas usado na conta: quanto o comprador paga, quanto você recebe e a hora da leitura. Ele é lido de novo a cada comparação.
3. Se quiser, filtre por **Fundos** ou **Emoticons** e escolha **Só repetidos**, que guarda uma cópia de cada item.
4. Veja os três grupos:
   - **Valem mais em gemas.** Entram aqui também os itens que não podem ser vendidos e os que estão no preço mínimo do Mercado sem comprador.
   - **Valem mais vendendo agora:** já existe comprador pagando mais que as gemas.
   - **Podem valer mais anunciando:** o anúncio renderia mais, mas pode demorar ou não vender.
5. Marque os itens que quiser, um a um ou o grupo inteiro pela caixinha do alto, e ajuste as quantidades. A caixinha do alto marca também os itens que só aparecem em **ver todos**.
6. Clique no botão do grupo:
   - **Vender** abre a página da Steam com os preços preenchidos. Você confere e confirma lá.
   - **Transformar em gemas** mostra a lista e o total. A conversão só começa quando você confirma no segundo botão. Ela vai de item em item, dá para parar, e o script para sozinho se a Steam responder com erro ou se o valor em gemas tiver mudado.

**Virar gemas não pode ser desfeito.** O script não sabe quais fundos e emoticons você usa no perfil: confira a lista antes de confirmar.

Para transformar gemas em saldo, é preciso juntar sacos de 1.000 e vendê-los no Mercado; os valores já descontam as taxas. As cartas ficam de fora desta aba: para elas, use **Vender cartas** na aba de trocas.

### Ver quais pacotes de cartas compensam

![Painel de pacotes, com jogos de exemplo](docs/prints/pacotes-pt.png)

Na página da Steam de [criação de pacotes](https://steamcommunity.com/tradingcards/boostercreator/), clique em **Comparar pacotes**. Para cada jogo, o painel mostra o custo das gemas e quanto você recebe, já sem as taxas:

- **Vendendo agora:** o que o maior comprador paga pelo pacote.
- **Anunciando:** o valor do menor anúncio. Pode demorar ou não vender, então olhe as **Vendas em 24 h**, lidas para os 10 pacotes que mais prometem.
- **Abrindo:** a média de três cartas do jogo, anunciadas pelo menor preço. O resultado real depende das cartas que vierem.

As gemas que você já tem contam pelo valor que renderiam à venda, e as que faltam, pelo preço de compra do saco. Clique no nome do jogo para selecioná-lo na página. O script só compara: quem cria o pacote é você, no botão da Steam, e as gemas gastas não voltam.

### Configurar

![Configurações abertas pela engrenagem](docs/prints/config-pt.png)

Clique na engrenagem, no alto do painel. As opções abrem em uma janela, e você fecha no X, com Esc ou clicando fora:

- **Idioma:** automático, português ou inglês.
- **Bots por busca:** 25, 50 ou 100. Com mais bots, a busca demora mais, e a Steam pode limitar as consultas.
- **Esconder trocas em que eu dou cartas de maior valor.**
- **Buscar os preços do próximo nível ao abrir a página:** vem ligada. Os preços lidos ficam guardados por 10 minutos.
- **Incluir jogos que não tenho no cálculo do nível:** vem ligada.
- **Meus bots:** sua lista de bots ou pessoas com quem prefere trocar cartas. Cole o link de troca de cada um, um por linha. A busca começa por eles e depois segue para a lista pública do ASF STM.
- **Bots ignorados:** ficam fora das próximas buscas, mesmo que estejam em Meus bots. Clique em **ignorar bot** ao lado de uma troca encontrada ou cole na janela o link do perfil, o link de troca ou o SteamID64, um por linha. Para desfazer, clique em **deixar de ignorar**.

### Comprar o que falta
1. Clique em **Comprar cartas** (ou **Fazer ofertas**, se escolheu essa opção). Cada página da Steam aceita até 100 cartas diferentes; acima disso, o painel divide em partes.
2. Confira cartas, quantidades, preços e total.
3. Confirme a compra na página da Steam.

Deixe a página aberta até o fim. O aviso no alto mostra quantas cartas foram compradas e quais faltaram. Para estas, clique em **Ver o preço atual das que faltaram** e abra uma nova compra já preenchida. Cartas com ordem aberta ficam de fora, para você não pagar duas vezes.

### Criar as insígnias
Depois que as cartas chegarem, recarregue a página de insígnias:

1. Clique em **criar insígnias dos sets prontos**.
2. Desmarque os jogos que quer deixar de fora.
3. Clique em **Criar insígnias**. As cartas são gastas, e isso não pode ser desfeito.
4. No fim, clique em **Recarregar página** para ver o novo nível.

Se preferir, crie as insígnias na própria Steam, como sempre.

### Exportar o relatório
Clique em **Exportar relatório**, no alto do painel. O relatório abre em outra aba e mostra:

- **Sets completos:** quantos você tem de cada jogo e as cartas que sobram.
- **Insígnias parciais:** quais cartas faltam em cada uma. As que você ainda não tem nenhuma carta ficam de fora.
- **Listas de cartas:** as que faltam, as repetidas que ainda ajudam e as sem uso, no formato `Jogo - Carta (qtde)`, com um botão para copiar cada uma.

Dá para baixar em planilha (.csv), texto (.txt) ou .md, ou copiar como texto. Na primeira vez, o script lê as cartas de cada insígnia, e o botão mostra o andamento. Se o navegador não abrir a aba, clique em **Abrir relatório**.

## Se algo não funcionar

| O que aconteceu | O que fazer |
|---|---|
| O painel não aparece | Confira a permissão do passo 1, veja se o script está ligado no Tampermonkey e recarregue a página |
| Aparecem dois painéis parecidos | Desative a versão antiga, chamada Steam Badge Set Counter |
| "A Steam limitou as consultas" | Espere alguns minutos e tente de novo. O que já foi lido fica guardado enquanto a página estiver aberta |
| "A sua sessão na Steam expirou" | Entre de novo na Steam e recarregue a página de insígnias |
| "Não foi possível ler" uma insígnia sua | Ela ficou fora do cálculo, e o total pode mudar. Clique em **Tentar de novo** |
| Nenhuma troca encontrada | Clique em "Buscar mais trocas" (ou "Buscar em mais bots", na aba do nível) ou compre as cartas |
| A proposta parou no meio | Clique em "Continuar" para retomar de onde parou, ou escolha outro bot |
| Uma carta aparece sem preço na venda | Não há anúncio dela no momento ou, na venda rápida, faltam ordens de compra. Digite um preço ou escolha a outra opção |
| "Os valores escolhidos venceram" | Os preços na tela são os sugeridos pela Steam. Volte ao painel e abra a venda de novo |
| A página de compra ou de venda mostra um erro de comunicação | É uma falha passageira da Steam. O script tenta abrir de novo até 3 vezes; se não resolver, espere um pouco e recarregue a página |
| A comparação de pacotes ou da aba Gemas demora | A Steam às vezes leva alguns segundos para responder. O script tenta de novo e, se preciso, lê os itens um a um. É só esperar |
| O bot recusou | Ele pode já não ter a carta. Clique em "não deu certo" e busque outro |

## Atualizar

Ao abrir a engrenagem, o painel mostra a versão instalada e avisa quando existe uma mais nova. Uma versão recém-publicada pode levar alguns minutos para aparecer.

1. Na engrenagem, clique em **Atualizar**.
2. Confirme a atualização na tela do Tampermonkey.
3. Volte à página da Steam e clique em **Recarregar página**.

Se preferir, abra de novo o [link de instalação](https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js) e recarregue a página da Steam.

Veja o que mudou em cada versão no [histórico de versões](CHANGELOG.md).

**Quem usava o Steam Badge Set Counter:** o nome mudou na versão 5.0.0, e o Tampermonkey trata este como um script novo. Instale-o pelos passos acima e apague o antigo. Os links de "Meus bots" precisam ser colados de novo.

## Bom saber

- **Risco:** o contrato da Steam proíbe scripts e automação. O script não confirma compras, vendas nem trocas por você, mas o risco para a conta não é zero.
- **Preços:** valem no momento do cálculo e podem mudar até a compra. "Cerca de" indica preço estimado, em "Fazer oferta". Confira os valores na página da Steam antes de comprar ou vender.
- **Jogos analisados:** todas as suas insígnias incompletas são consideradas, e também os 300 sets mais baratos de fora da sua lista. A leitura começa pelos que devem custar menos e para quando os restantes não devem sair mais baratos.
- **Lista de preços:** a ordem de leitura e os jogos de fora vêm do [Steam Card Exchange](https://www.steamcardexchange.net/), que pode estar algumas horas atrasado. O preço usado no plano é sempre lido na Steam. A lista fica guardada por 12 horas; se ela falhar, o cálculo usa só as suas insígnias.
- **Privacidade:** o script não pede senha nem chave da Steam. A lista pública de bots vem de `asf.justarchi.net`, consultada sem os seus cookies. A lista de preços do Steam Card Exchange é lida do mesmo jeito.
- **Mudanças na Steam:** o script usa consultas internas do site, que podem mudar sem aviso.
- **Idioma:** o painel abre em português se a Steam ou o navegador estiver em português, e em inglês nos demais casos. Dá para trocar na engrenagem.
- **Atualizações:** toda vez que você abre as configurações, o script consulta a versão publicada no GitHub, sem enviar dados da sua conta.
- **Outras extensões:** ele funciona sozinho e não depende de nenhuma.

## Para desenvolver

Precisa do Node.js 20.19, 22.12 ou 24 (ou mais novo).

```bash
npm install
npm test
```

Para refazer as imagens deste guia, com o Google Chrome instalado: `node docs/prints/gerar.js`.

## De onde veio

O projeto reúne três frentes:

1. **Steam Badge Set Counter,** a versão original deste script, que contava os sets completos.
2. **steam-trade,** os scripts de troca do mesmo autor. De lá vieram a leitura de inventários grandes em partes, com espera e retomada, e a lista de bots próprios.
3. **ASF STM,** de Rudokhvist (Apache-2.0), que tem partes do STM-UserScript, de Tithen-Firion (MIT). De lá veio a ideia de trocar repetidas com os bots da lista pública do ASF. O código daqui é próprio.

## Licença

[MIT](LICENSE). Você pode usar, modificar e redistribuir, desde que mantenha o aviso de autoria.
