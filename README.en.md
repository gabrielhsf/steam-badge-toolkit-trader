# Steam Badge Toolkit Trader

[Português](README.md) | **English**

A userscript for the Steam badges page. It shows how far you are from the level you want and the cheapest way to get there: using the sets you already have, trading duplicate cards with bots, or buying the missing ones.

**The script never buys anything or sends a trade on its own.** It prepares everything, and you review and confirm on Steam's own page.

> The panel is in Portuguese. This guide shows each label with its English meaning.

## What it does

- **Counts complete sets** and shows how many cards each badge is missing.
- **Works out your next level:** the XP you still need and how many sets that takes.
- **Picks the cheapest games** to complete.
- **Trades duplicates with bots,** one card for another from the same game, showing the value of both sides.
- **Prepares the purchase** at the lowest price or as a buy order.

## Install from scratch

You need a computer with Chrome, Edge or a similar browser, and your Steam account.

### 1. Install Tampermonkey
Tampermonkey is the extension that runs the script.

1. Open [tampermonkey.net](https://www.tampermonkey.net/) and install the version for your browser.
2. Open `chrome://extensions` (on Edge, `edge://extensions`).
3. On Tampermonkey, click **Details** and turn on **Allow User Scripts**. If you don't see that option, turn on **Developer mode** in the corner of the extensions page.

### 2. Add the script
1. Open [this install link](https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js).
2. Tampermonkey shows a page with the script's name. Click **Install**.

If that page doesn't open, click the Tampermonkey icon, choose **Create a new script**, delete everything, paste the contents of `steam-badge-toolkit-trader.user.js` and save with Ctrl+S (Cmd+S on Mac).

### 3. Check that it works
1. Sign in to Steam in your browser at [steamcommunity.com](https://steamcommunity.com).
2. Open your profile and click **Badges**.
3. The **Próximo nível** (Next level) panel should appear right below the XP bar.

## How to use it

### Work out the next level
1. Set the level you want in **Nível desejado** (Target level).
2. Under **Para fechar o nível** (To reach the level), choose **Usar meus sets prontos** (Use my complete sets) or **Completar sets novos** (Complete new sets).
3. Under **Como comprar** (How to buy), choose:
   - **Pelo menor preço** (Lowest price): buys right away at the lowest listing.
   - **Criar ordem** (Place an order): offers 0.01 more than the highest current order. It is usually cheaper, but someone has to sell to you. You can change the amount under **ver preços** (see prices).
4. Click **Calcular preços** (Calculate prices).

If your complete sets are enough, the panel tells you there is nothing to buy.

### Trade duplicates
1. After calculating, click **Buscar trocas** (Find trades). The button only appears when you have duplicates that help. It checks 25 bots at a time, and you can stop it.
2. Compare the value of what you give (**Você dá**) and what you get (**Você recebe**). The panel warns you when you would give more.
3. Click **Abrir proposta** (Open offer) and wait for the message **Proposta montada** (Offer ready).
4. Check both sides and send it from Steam's page. Steam may ask you to confirm on your phone.
5. If the bot declines, click **não deu certo** (it didn't work) in the panel so the card goes back to the shopping list.

Cards from your complete sets are never offered.

**Meus bots** (My bots): if you already have bots you trust, paste their trade links, one per line. They are checked first.

### Buy what is missing
1. Click **Abrir compra na Steam** (Open purchase on Steam), or **Comprar o restante na Steam** (Buy the rest on Steam) if there are trades.
2. Check the cards, quantities, prices and total.
3. Confirm the purchase on Steam's page.

Once the cards arrive, craft the badges on Steam.

## Troubleshooting

| What happened | What to do |
|---|---|
| The panel doesn't appear | Check the permission in step 1, make sure the script is on in Tampermonkey and reload the page |
| Two similar panels appear | Turn off the old version, called Steam Badge Set Counter |
| "A Steam limitou as consultas" (Steam limited the requests) | Wait a few minutes and try again. What was already read is kept while the page stays open |
| No trades found | Click **Buscar em mais bots** (Search more bots) or buy the cards |
| The offer stopped halfway | Click **Continuar** (Continue) to pick up where it stopped, or choose another bot |
| The bot declined | It may no longer have the card. Click **não deu certo** and look for another one |

## Update

Open the [install link](https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js) again, confirm the update in Tampermonkey and reload the Steam page.

**If you used Steam Badge Set Counter:** the name changed in version 5.0.0, and Tampermonkey treats this as a new script. Install it with the steps above and delete the old one. You need to paste your **Meus bots** links again.

## Good to know

- **Risk:** Steam's agreement forbids scripts and automation. The script confirms nothing for you, but the risk to your account is not zero.
- **Prices:** "cerca de" (about) marks an estimate. The total and the purchase always use the confirmed price.
- **Games checked:** 25 at a time, starting with those missing the fewest cards. Click **Analisar mais** (Check more) to widen the search.
- **Privacy:** the script never asks for your password or Steam API key. The public bot list comes from `asf.justarchi.net`, requested without your cookies.
- **Changes on Steam:** the script uses internal requests of the site, which can change without notice.
- **Other extensions:** it works on its own and needs none of them.

## Development

Requires Node.js 20.19, 22.12 or 24 (or newer).

```bash
npm install
npm test
```

Design decisions are in `docs/superpowers/specs`, in Portuguese.

## Where it came from

The project brings three pieces together:

1. **Steam Badge Set Counter,** the original version of this script, which counted complete sets.
2. **steam-trade,** trading scripts by the same author. They contributed reading large inventories in parts, with waiting and resuming, and the list of your own bots.
3. **ASF STM,** by Rudokhvist (Apache-2.0), which includes parts of STM-UserScript by Tithen-Firion (MIT). It inspired trading duplicates with the bots on ASF's public list. The code here is our own.
