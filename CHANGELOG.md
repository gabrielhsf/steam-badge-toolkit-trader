# Histórico de versões

**Português** | [English](CHANGELOG.en.md)

O que mudou para quem usa o script, da versão mais nova para a mais antiga. As versões até a 5.18.2 saíram em 22/12/2026.

## 5.24.2
- Painel de **pacotes** e aba **Gemas**: quando a Steam demora a voltar, o script desiste mais cedo da consulta em bloco e lê os itens um a um, o que termina antes.

## 5.24.1
- Painel de **pacotes** e aba **Gemas** mais rápidos quando a Steam falha por alguns segundos: o script insiste só na parte que falhou, em vez de ler os itens um a um.

## 5.24.0
- Na página de **propostas de troca**, cada proposta em aberto ganha um resumo: o que você dá, o que recebe e quanto vale cada lado. Avisa quando a troca desfaz um set pronto, leva a sua última cópia de uma carta ou vale menos do que você entrega. Só avisa: aceitar ou recusar continua com você.
- O script passa a funcionar em mais uma página da Steam, `tradeoffers`.

## 5.23.0
- Novo painel na página da Steam de **criação de pacotes de cartas:** compara o custo em gemas de cada pacote com o que você recebe vendendo na hora, anunciando ou abrindo o pacote. Tem busca, ordenação e as vendas em 24 horas dos melhores. Só compara: quem cria o pacote é você.
- Aba **Gemas** mais rápida: a procura por compradores lê até 50 itens por consulta.
- O script passa a funcionar em mais uma página da Steam, `tradingcards/boostercreator`.

## 5.22.2
- Corrigido: na aba **Gemas**, o preço mínimo passava da borda da coluna.

## 5.22.1
- Aba **Gemas:** embaixo do que você recebe aparece quanto o comprador paga, com a explicação da taxa mínima da Steam.

## 5.22.0
- Aba **Gemas:** filtros para ver só fundos, só emoticons e só os repetidos, guardando uma cópia de cada.
- Marque os itens que quiser, um a um ou o grupo inteiro, para **vender** ou **transformar em gemas**. A conversão só começa depois de você conferir a lista e confirmar.
- O valor do saco de 1.000 gemas usado na conta aparece no alto, com a hora da leitura, e é lido de novo a cada comparação.

## 5.21.1
- Corrigido: a aba **Gemas** dizia "sem comprador" em todos os itens, mesmo quando havia ordens de compra abertas.

## 5.21.0
- Nova aba **Gemas:** compara quanto os seus fundos e emoticons valem em gemas e quanto você recebe vendendo. Só compara, não converte nem vende.

## 5.20.0
- Corrigido: em **Fazer oferta**, a página da Steam cancelava em poucos segundos as ofertas que ninguém atendia na hora. Agora elas ficam abertas no Mercado.
- Depois da compra, a página mostra o que foi comprado e o que faltou, e abre uma nova compra das que faltaram com o preço atual.
- **Quero gastar até:** digite um valor e veja até que nível ele leva.
- **Criar insígnias dos sets prontos** direto do painel, depois de conferir e confirmar a lista.
- Em **Fazer oferta**, uma ordem isolada, bem acima das outras, não encarece mais a sugestão.

## 5.19.0
- Cálculo de vários níveis mais rápido: o script não confere mais preços de cartas que sairiam do plano logo depois.
- Uma resposta lenta da Steam não segura mais as outras consultas.
- A caixinha **Usar meus sets prontos** agora vem desmarcada. Marque para aproveitar os sets que você já tem.

## 5.18.2
- Corrigido: ao reabrir a página em menos de 10 minutos, alguns jogos baratos podiam ficar fora do cálculo, e o total saía mais alto. O erro existia desde a 5.10.0.

## 5.18.1
- Menos leituras ao calcular vários níveis de uma vez.

## 5.18.0
- Busca mais rápida ao abrir a página: os preços vêm primeiro, e só são lidas as insígnias que ainda podem sair mais baratas.
- Cartas sem nenhum anúncio não são mais consultadas uma por uma.

## 5.17.0
- Preços mais rápidos: a Steam é consultada para até 10 jogos por vez, em vez de um por um.

## 5.16.2
- Corrigido: a etiqueta "Faltam N cartas" mostrava um número menor que o real em insígnias com muitas cartas.

## 5.16.1
- Corrigido: uma versão recém-publicada podia não aparecer ao verificar atualizações.

## 5.16.0
- A versão é verificada toda vez que você abre as configurações.
- Botão **Recarregar página** para usar depois de atualizar.

## 5.15.0
- Enquanto a busca continua, o botão de compra mostra um indicador girando e "até R$ ...", porque o valor ainda pode cair.

## 5.14.0
- Avisos quando uma insígnia ou um preço não é lido e quando a sessão da Steam expira. Contribuição de [jpthimotheo](https://github.com/jpthimotheo).
- O resultado aparece direto quando os sets prontos já bastam.

## 5.13.0
- Um botão só: **Ver preços** vira **Comprar cartas**, com o valor.
- Link **atualizar preços** para consultar a Steam de novo.

## 5.12.0
- As formas de comprar passam a se chamar **Comprar agora** e **Fazer oferta**.

## 5.11.1
- Explicação das duas formas de comprar ao passar o mouse.

## 5.11.0
- A busca de preços roda em segundo plano, sem mudar a tela.
- Caixinha **Usar meus sets prontos** no lugar das opções anteriores.
- As páginas de compra e venda são reabertas até 3 vezes quando a Steam falha.

## 5.10.0
- O cálculo começa ao abrir a página. Dá para desligar nas configurações.
- A compra cabe em um link só, até 100 cartas diferentes.
- Corrigido: o saldo pendente aparecia duas vezes.

## 5.9.0
- O cálculo inclui jogos que você não tem, quando saem mais baratos.
- A leitura começa pelos jogos que devem custar menos.

## 5.8.1
- A venda passa a constar na descrição do script.

## 5.8.0
- Venda das cartas que sobram, com preço sugerido, digitado ou **Venda rápida**.

## 5.7.0
- A busca de trocas continua depois da primeira encontrada e mostra outras opções para a mesma carta.

## 5.6.0
- Resumo das repetidas: as que ainda ajudam e as sem uso, com lista para copiar.
- Cartas com ordem de compra aberta saem da compra.

## 5.5.1
- Corrigido: uma troca aceita continuava na lista depois de fazer a insígnia.

## 5.5.0
- Todas as insígnias incompletas entram no cálculo do nível.
- O relatório mostra os sets completos e as insígnias parciais.

## 5.4.0
- Bots ignorados podem ser adicionados e removidos nas configurações.
- Aviso quando existe uma versão nova.

## 5.3.0
- As configurações abrem em uma janela.

## 5.2.1
- Explicações de **Meus bots** e **Bots ignorados** no painel.

## 5.2.0
- Aba **Trocar repetidas**, para quem só quer trocar.
- Configurações na engrenagem.

## 5.1.0
- Painel em português e inglês.

## 5.0.0
- Novo nome: Steam Badge Toolkit Trader, antes Steam Badge Set Counter. O Tampermonkey trata como um script novo.

## 4.2.0
- Preços consultados por jogo, com conferência só das cartas que entram na compra.

## 4.1.1
- O valor dos dois lados da troca aparece antes de abrir a proposta.

## 4.1.0
- Troca de repetidas com bots antes de comprar.

## 4.0.0
- Cálculo do próximo nível, com os sets prontos e os jogos mais baratos.
- Compra preparada na página da Steam, sem confirmar nada.
