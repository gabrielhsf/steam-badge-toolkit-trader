# Steam Badge Set Counter

Userscript para a página de insígnias da Steam. Conta os sets completos, mostra quanto falta para o nível desejado e prepara a troca das repetidas com bots e a compra das cartas faltantes. Funciona sozinho, sem outras extensões além do gerenciador de scripts.

## Instalar
1. Instale o Tampermonkey no navegador.
2. Crie um script novo, apague o conteúdo e cole o arquivo `steam-badge-set-counter.user.js`.
3. Salve e desative a versão 3.1, se ela ainda estiver ativa.
4. Abra a sua página de insígnias na Steam.

## Usar
1. Escolha o nível desejado.
2. Escolha entre usar os sets prontos ou completar sets novos.
3. Escolha entre comprar pelo menor preço ou criar ordem (maior ordem atual + R$ 0,01, editável em "ver preços").
4. Clique em "Calcular preços" e depois em "Abrir compra na Steam".
5. Confira quantidades, preços e total na página da Steam. A confirmação é sempre sua.

## Trocar repetidas antes de comprar
1. Depois de calcular os preços, clique em "Buscar trocas". São consultados 25 bots por vez, e dá para parar.
2. Clique em "Abrir proposta". O script coloca as cartas dos dois lados na página da Steam.
3. Confira e envie. O envio é sempre seu; o script nunca envia a proposta.
4. Se o bot recusar, clique em "não deu certo" para a carta voltar à compra.

Só entram cartas repetidas, 1 por 1 e do mesmo jogo. As cartas dos sets prontos nunca são oferecidas.

Em "Meus bots" você cola os seus links de troca, um por linha. Eles são consultados primeiro.

### Inventários grandes
- A busca lê só a página da insígnia de cada jogo, nunca o inventário do bot.
- Na proposta, o inventário é lido em partes e a leitura para quando acha as cartas. Se a Steam falhar, o botão "Continuar" retoma da parte em que parou.
- Ordem dos bots: de 20 a 100 mil itens, de 5 a 20 mil, acima de 100 mil e, por fim, os pequenos, que quase nunca têm a carta.

## Limites
- Troca não é garantida: o bot pode recusar ou já não ter a carta.
- A lista pública de bots vem de `asf.justarchi.net`, consultada sem cookies.
- Os sets mais baratos são escolhidos entre as insígnias analisadas: 25 por vez, começando pelas que faltam menos cartas.
- O contrato da Steam proíbe scripts e automação. O script não compra sozinho, mas o risco para a conta não é zero.
- Na lista de insígnias, "cerca de" indica preço estimado. O total e a compra usam sempre o preço confirmado.
- Usa consultas internas do Mercado, que podem mudar sem aviso.

## Testar
```bash
npm install
npm test
```

## Créditos
A ideia das trocas com bots vem do ASF STM, de Rudokhvist (Apache-2.0), que tem partes do STM-UserScript, de Tithen-Firion (MIT). O código daqui é próprio.
