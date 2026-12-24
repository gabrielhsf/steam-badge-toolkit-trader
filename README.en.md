# Steam Badge Toolkit Trader

[Português](README.md) | **English**

A userscript for the Steam badges page, with summaries on the trade offers and booster pack creator pages too. It shows how far you are from the level you want and the cheapest way to get there: using the sets you already have, trading duplicate cards with bots, or buying the missing ones. It also helps you sell what is left. If you don't care about your level, use just the trading tab.

**The script never buys, sells or sends a trade on its own.** It prepares everything, and you review and confirm on Steam's own page. The panel itself only does two things, always after you confirm the list: crafting badges and turning items into gems.

> The panel is available in English and Portuguese. It opens in Portuguese when Steam or your browser is in Portuguese, and in English otherwise. You can change it under the gear icon.

## What it does

![Next level tab, with sample games and the purchase total](docs/prints/nivel-en.png)

*The games, cards, bots and prices in the images are made up.*

- **Counts complete sets** and shows how many cards each badge is missing.
- **Works out your next level:** the XP you still need and how many sets that takes.
- **Picks the cheapest games** to complete, including games you don't have.
- **Trades duplicates with bots,** one card for another from the same game, showing the value of both sides.
- **Prepares the purchase** at the lowest price or as a buy order.
- **Compares backgrounds and emoticons:** what they are worth as gems and how much you get by selling. Then it sells or turns into gems the ones you choose.
- **Checks open trade offers:** how much each side is worth and whether the trade completes or breaks a set.
- **Shows which booster packs pay off** on the Steam page that creates packs with gems.
- **Prepares the sale** of leftover cards and shows what you receive, with fees already taken out.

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
3. The panel, with the **Next level**, **Trade duplicates** and **Gems** tabs, should appear right below the XP bar.

## How to use it

### Work out the next level
1. Set the level you want in **Target level**.
2. The calculation completes new sets only. To use the sets you already have, check **Use my complete sets**.
3. Under **How to buy**, choose:
   - **Buy now**: buys right away at the lowest listing.
   - **Make an offer**: places a buy order 0.01 above the highest current one. It is usually cheaper, but someone has to sell to you. The offer stays open on the Market until it is filled or you cancel it. An isolated order, far above the others, is not counted. You can change the amount under **see prices**.
4. Click **See prices**. The same button then says **Buy cards**, with the amount. To check Steam again, click **refresh prices**, next to the total.

When the page opens, the panel looks for next level prices in the background, without changing the screen. Click **See prices** whenever you want to see the amount and the cards. If the search is not over yet, it shows what it has found and keeps looking for cheaper options: the button shows a spinner and the amount reads "up to ...", because it may still drop. You can change the level or switch tabs without waiting. To search only when you ask, turn the option off under the gear icon.

With that box checked, if your complete sets are enough, the panel tells you there is nothing to buy.

**I have an amount to spend:** type it in **I want to spend up to** and click **see how far it goes**. The panel shows the highest level that fits the amount and what the next one would cost. Larger amounts take longer, and you can stop it.

**Games you don't have:** Steam lets you craft their badges, as long as you have the cards. They join the plan when they are cheaper than yours, marked "outside your list". To leave them out, turn the option off under the gear icon.

**Open orders:** if you already have a buy order for a card, it is left out of the purchase and shown separately, because the set is only complete once the order is filled. If you don't want to wait, click **buy anyway** and cancel the order on the Market before buying. The script never creates or cancels orders on its own.

### Trade duplicates

![Trade duplicates tab, with trades found on sample bots](docs/prints/trocas-en.png)

If you only want to trade, open the **Trade duplicates** tab. It doesn't ask for a level or a purchase.

1. Click **Scan ASF STM bots**. The panel reads your cards and looks for trades for cards you are missing in the same game. Each search checks up to 8 games on 25 bots, and you can stop it.
   Trades show up as soon as they are found, and you can open one right away. The search goes on looking for other options for the same card, up to 5 per game.
2. Click **Find more trades** to move on to the next games and bots.
3. Compare the value of what you give and what you get. The panel warns you when you would give more.
4. Click **Open offer** and wait for the message "Offer ready".
5. Check both sides and send it from Steam's page. Steam may ask you to confirm on your phone.
6. If the bot declines, click **it didn't work** in the panel to put the card back on the list.

To trade and level up, calculate prices on the **Next level** tab and click **Find trades**. Traded cards are left out of the purchase.

Cards from your complete sets are never offered in a trade, and badges at the maximum level are left out of the search.

#### See your duplicates

![Duplicates summary, with sample games](docs/prints/repetidas-en.png)

Click **See my duplicates** to split your cards into two groups, without checking any bot:

- **Still useful to level a badge:** they can be traded for cards you are missing in the same game.
- **No longer useful for your badges:** they belong to badges at the highest level, or are more than the badge can still use. The trade search does not use them.

**Copy list** copies them as `Game - Card (quantity)`, one card per line, ready to post in a group. The list may include cards that Steam does not let you trade yet.

#### Sell what is left

![Selling cards, with sample games](docs/prints/vender-en.png)

1. In **See my duplicates**, click **Sell cards** on the group you want.
2. Choose the price:
   - **Lowest listing:** same as the cheapest listing. It may take a while for someone to buy.
   - **Quick sell:** matches the open buy orders, counting the quantity. It tends to sell right away, for less.
   - Or type the amount the buyer pays.
3. Tick the cards and adjust the quantities. The panel shows what you receive, with fees already taken out.
4. Click **Open sale on Steam**, check everything and confirm there. Steam may ask you to confirm on your phone.

Fees have a minimum amount and weigh more on cheap cards. Cards from your complete sets, cards in open trade offers and cards the Market does not accept are left out.

Each sale takes up to 60 different cards. After selling, reload the badges page to update the list.

### Check a trade offer

![Trade offers with the script's summary, with sample games](docs/prints/propostas-en.png)

On Steam's [trade offers](https://steamcommunity.com/my/tradeoffers) page, incoming or sent, each open offer gets a summary:

- **You give** and **You get:** how many cards and items are on each side and how much they are worth, at the lowest Market listing.
- **Warnings in orange:** the trade breaks a complete set, takes your last copy of a card you still need, is worth less than what you give or brings nothing in return.
- **In green:** sets the trade completes, cards you do not have and a gain in value.

The first five are checked when the page opens; for the others, click **Check this trade**. Items from other games, such as skins, and gems show up as "without a price". When any item has no price, the summary does not say whether you gain or lose money. Each offer is checked on its own: if two of them ask for the same card, their effects are not added up. The script only warns you: accepting or declining is still up to you.

### Sell or turn into gems

![Gems tab, with sample items](docs/prints/gemas-en.png)

The **Gems** tab shows what pays off more for your backgrounds and emoticons.

1. Click **Compare my items**. The first time takes longer, because the script reads the gem value of each game. Those values are kept for next time.
2. At the top you see the value of the sack of 1,000 gems used here: what the buyer pays, what you receive and when it was read. It is read again on every comparison.
3. If you like, filter by **Backgrounds** or **Emoticons** and choose **Duplicates only**, which keeps one copy of each item.
4. Check the three groups:
   - **Worth more as gems.** This also includes items that cannot be sold and those at the lowest Market price with no buyer.
   - **Worth more selling now:** there is already a buyer paying more than the gems.
   - **May be worth more if listed:** a listing would bring in more, but it may take long or never sell.
5. Check the items you want, one by one or the whole group with the box at the top, and adjust the quantities. The box at the top also checks items that only appear under **show all**.
6. Click the group's button:
   - **Sell** opens the Steam page with the prices filled in. You review and confirm there.
   - **Turn into gems** shows the list and the total. Converting only starts when you confirm with the second button. It goes item by item, you can stop it, and the script stops on its own if Steam answers with an error or if the gem value has changed.

**Turning items into gems cannot be undone.** The script does not know which backgrounds and emoticons you use on your profile: check the list before you confirm.

To turn gems into wallet balance, you need to pack them into sacks of 1,000 and sell those on the Market; the amounts already exclude the fees. Cards are not on this tab: for those, use **Sell cards** on the trade tab.

### See which booster packs pay off

![Packs panel, with sample games](docs/prints/pacotes-en.png)

On Steam's [booster pack creator](https://steamcommunity.com/tradingcards/boostercreator/) page, click **Compare packs**. For each game, the panel shows the gem cost and what you receive, with fees already taken out:

- **Selling now:** what the highest buyer pays for the pack.
- **Listing:** the amount of the lowest listing. It may take long or never sell, so check **Sold in 24 h**, read for the 10 most promising packs.
- **Opening:** the average of three cards of the game, listed at the lowest price. The real result depends on the cards you get.

Gems you already own count as what they would sell for, and missing ones as the price of buying the sack. Click a game's name to select it on the page. The script only compares: you are the one who creates the pack, with Steam's button, and spent gems do not come back.

### Settings

![Settings opened from the gear icon](docs/prints/config-en.png)

Click the gear at the top of the panel. The options open in a window; close it with the X, Esc or a click outside:

- **Language:** automatic, Portuguese or English.
- **Bots per search:** 25, 50 or 100. With more bots the search takes longer, and Steam may limit the requests.
- **Hide trades where I give cards worth more.**
- **Look for next level prices when the page opens:** on by default. Prices already read are kept for 10 minutes.
- **Include games I don't have in the level calculation:** on by default.
- **My bots:** your own list of bots or people you prefer to trade cards with. Paste the trade link of each one, one per line. The search starts with them, then moves on to the public ASF STM list.
- **Ignored bots:** they are left out of the next searches, even if they are in My bots. Click **ignore bot** next to a trade that was found, or paste a profile link, a trade link or a SteamID64 in the window, one per line. To undo it, click **stop ignoring**.

### Buy what is missing
1. Click **Buy cards**, or **Make offers** if you chose that option. Each Steam page takes up to 100 different cards; above that, the panel splits it into parts.
2. Check the cards, quantities, prices and total.
3. Confirm the purchase on Steam's page.

Keep the page open until the end. The note at the top shows how many cards were bought and which ones are missing. For those, click **See the current price of the missing cards** and open a new purchase, already filled in. Cards with an open order are left out, so you don't pay twice.

### Craft the badges
Once the cards arrive, reload the badges page:

1. Click **craft my complete sets**.
2. Uncheck the games you want to leave out.
3. Click **Craft badges**. The cards are used up, and this cannot be undone.
4. At the end, click **Reload page** to see your new level.

If you prefer, craft the badges on Steam as usual.

### Export the report
Click **Export report** at the top of the panel. The report opens in a new tab and shows:

- **Complete sets:** how many you have for each game and which cards are spare.
- **Partial badges:** which cards are missing from each one. Badges with no cards at all are left out.
- **Card lists:** missing cards, duplicates still useful and cards no longer useful, as `Game - Card (quantity)`, each with a copy button.

You can download it as a spreadsheet (.csv), text (.txt) or .md, or copy it as text. The first time, the script reads the cards of each badge, and the button shows the progress. If the browser does not open the tab, click **Open report**.

## Troubleshooting

| What happened | What to do |
|---|---|
| The panel doesn't appear | Check the permission in step 1, make sure the script is on in Tampermonkey and reload the page |
| Two similar panels appear | Turn off the old version, called Steam Badge Set Counter |
| "Steam limited the requests" | Wait a few minutes and try again. What was already read is kept while the page stays open |
| "Your Steam session expired" | Sign in to Steam again and reload the badges page |
| "Could not read" one of your badges | It was left out of the calculation, and the total may change. Click **Try again** |
| No trades found | Click **Find more trades** (or **Search more bots** on the level tab) or buy the cards |
| The offer stopped halfway | Click **Continue** to pick up where it stopped, or choose another bot |
| A card has no price in the sale | There is no listing for it right now or, in quick sell, not enough buy orders. Type a price or choose the other option |
| "The chosen prices expired" | The prices on screen are the ones Steam suggests. Go back to the panel and open the sale again |
| The purchase or sale page shows a communication error | It is a temporary Steam failure. The script tries to open it again up to 3 times; if that does not help, wait a little and reload the page |
| Comparing packs or the Gems tab takes long | Steam sometimes needs a few seconds to answer. The script tries again and, if needed, reads the items one by one. Just wait |
| The bot declined | It may no longer have the card. Click **it didn't work** and look for another one |

## Update

When you open the settings, the panel shows the installed version and tells you when there is a newer one. A version that was just published may take a few minutes to show up.

1. Under the gear icon, click **Update**.
2. Confirm the update on the Tampermonkey page.
3. Go back to the Steam page and click **Reload page**.

If you prefer, open the [install link](https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js) again and reload the Steam page.

See what changed in each version in the [changelog](CHANGELOG.en.md).

**If you used Steam Badge Set Counter:** the name changed in version 5.0.0, and Tampermonkey treats this as a new script. Install it with the steps above and delete the old one. You need to paste your **My bots** links again.

## Good to know

- **Risk:** Steam's agreement forbids scripts and automation. The script never confirms purchases, sales or trades for you, but the risk to your account is not zero.
- **Prices:** they are the ones at the time of the calculation and may change before you buy. "About" means an estimated price, in "Make an offer". Check the values on the Steam page before buying or selling.
- **Games checked:** all your incomplete badges are considered, plus the 300 cheapest sets outside your list. The check starts with the ones likely to cost less and stops when the rest should not be cheaper.
- **Price list:** the reading order and the games outside your list come from [Steam Card Exchange](https://www.steamcardexchange.net/), which may be a few hours behind. The price used in the plan is always read from Steam. The list is kept for 12 hours; if it fails, the calculation uses only your badges.
- **Privacy:** the script never asks for your password or Steam API key. The public bot list comes from `asf.justarchi.net`, requested without your cookies. The Steam Card Exchange price list is read the same way.
- **Changes on Steam:** the script uses internal requests of the site, which can change without notice.
- **Updates:** every time you open the settings, the script checks the version published on GitHub, without sending any account data.
- **Other extensions:** it works on its own and needs none of them.

## Development

Requires Node.js 20.19, 22.12 or 24 (or newer).

```bash
npm install
npm test
```

To rebuild the images in this guide, with Google Chrome installed: `node docs/prints/gerar.js`.

## Where it came from

The project brings three pieces together:

1. **Steam Badge Set Counter,** the original version of this script, which counted complete sets.
2. **steam-trade,** trading scripts by the same author. They contributed reading large inventories in parts, with waiting and resuming, and the list of your own bots.
3. **ASF STM,** by Rudokhvist (Apache-2.0), which includes parts of STM-UserScript by Tithen-Firion (MIT). It inspired trading duplicates with the bots on ASF's public list. The code here is our own.

## License

[MIT](LICENSE). You may use, modify and redistribute it, as long as you keep the copyright notice.
