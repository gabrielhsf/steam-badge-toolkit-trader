# Steam Badge Set Counter

Userscript para a página de insígnias da Steam. Conta os sets completos, mostra quanto falta para o nível desejado e prepara a compra das cartas faltantes. Funciona sozinho, sem outras extensões além do gerenciador de scripts.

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

## Limites
- Os sets mais baratos são escolhidos entre as insígnias analisadas: 25 por vez, começando pelas que faltam menos cartas.
- O contrato da Steam proíbe scripts e automação. O script não compra sozinho, mas o risco para a conta não é zero.
- Usa consultas internas do Mercado, que podem mudar sem aviso.

## Testar
```bash
npm install
npm test
```
