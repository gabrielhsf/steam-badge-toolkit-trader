# Vender as cartas que sobram

Data: 22/12/2026. Desenho apresentado na conversa e ajustado pelo usuário (venda rápida).

**Por quê:** as cartas sem uso nas insígnias não servem para a troca com bots. O caminho delas é o Mercado, e a Steam só ajuda a vender uma a uma ou sugere um preço baixo.

## O que faz
- Botão **Vender cartas** em cada grupo do resumo. Preços só são lidos depois do clique.
- Por carta: marcar, quantidade (até o que sobra e pode ser vendido) e preço que o comprador paga.
- Preço: menor venda atual, **venda rápida** (casada com as ordens de compra abertas, contando a quantidade) ou digitado.
- Mostra quanto a pessoa recebe por carta e no total, já sem a taxa.
- Abre a venda múltipla da Steam preenchida. O script nunca clica em "Create Listings" nem aceita o contrato.

## Regras
- Nada vem marcado. Sets prontos não entram. Carta prometida em proposta aberta e carta que não pode ir ao Mercado ficam de fora.
- A própria ordem de compra não conta como oferta na venda rápida.
- Taxa: 5% da Steam e 10% do jogo sobre o que se recebe, com mínimo em cada uma. Os valores vêm da própria Steam (`g_rgWalletInfo`), pois mudam por moeda.

## Verificado em 22/12/2026
- `/market/multisell?appid=753&contextid=6&items[]=...&qty[]=...` aceita várias cartas e recalcula "você recebe" quando o preço muda.
- Em reais, a taxa mínima é R$ 0,06 em cada parte, e o menor preço aceito é R$ 0,18.
- O preço preenchido pela Steam pode ser menor que a menor venda (0,23 contra 0,29 em uma carta).

## Alternativa descartada
- **Criar o anúncio direto pelo script:** menos cliques, mas venderia sem conferência na Steam e com mais risco para a conta.
