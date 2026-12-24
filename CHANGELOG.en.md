# Changelog

[Português](CHANGELOG.md) | **English**

What changed for people using the script, newest version first. Versions up to 5.18.2 came out on December 22, 2026.

## 5.24.2
- **Packs** panel and **Gems** tab: when Steam takes long to recover, the script gives up on the bulk request sooner and reads the items one by one, which finishes earlier.

## 5.24.1
- Faster **packs** panel and **Gems** tab when Steam fails for a few seconds: the script only retries the part that failed, instead of reading the items one by one.

## 5.24.0
- On the **trade offers** page, each open offer gets a summary: what you give, what you get and how much each side is worth. It warns you when the trade breaks a complete set, takes your last copy of a card or is worth less than what you give. It only warns: accepting or declining is still up to you.
- The script now runs on one more Steam page, `tradeoffers`.

## 5.23.0
- New panel on Steam's **booster pack creator** page: compares the gem cost of each pack with what you get by selling it right away, listing it or opening it. It has search, sorting and the 24-hour sales of the best ones. It only compares: you are the one who creates the pack.
- Faster **Gems** tab: looking for buyers now reads up to 50 items per request.
- The script now runs on one more Steam page, `tradingcards/boostercreator`.

## 5.22.2
- Fixed: on the **Gems** tab, the lowest price ran past the edge of its column.

## 5.22.1
- **Gems** tab: below what you receive you now see what the buyer pays, with an explanation of Steam's minimum fee.

## 5.22.0
- **Gems** tab: filters to see only backgrounds, only emoticons and only duplicates, keeping one copy of each.
- Check the items you want, one by one or the whole group, to **sell** or **turn into gems**. Converting only starts after you check the list and confirm.
- The value of the sack of 1,000 gems used here is shown at the top, with the time it was read, and is read again on every comparison.

## 5.21.1
- Fixed: the **Gems** tab said "no buyer" for every item, even when there were open buy orders.

## 5.21.0
- New **Gems** tab: compares how much your backgrounds and emoticons are worth as gems and how much you get by selling. It only compares, and never converts or sells.

## 5.20.0
- Fixed: with **Make an offer**, Steam's page canceled within seconds any offer nobody filled right away. They now stay open on the Market.
- After a purchase, the page shows what was bought and what is missing, and opens a new purchase of the missing cards at the current price.
- **I want to spend up to:** type an amount and see which level it takes you to.
- **Craft my complete sets** right from the panel, after you check and confirm the list.
- With **Make an offer**, an isolated order far above the others no longer raises the suggestion.

## 5.19.0
- Working out several levels is faster: the script no longer checks prices of cards that would leave the plan right after.
- One slow answer from Steam no longer holds back the other requests.
- The **Use my complete sets** box now starts unchecked. Check it to use the sets you already have.

## 5.18.2
- Fixed: when the page was reopened within 10 minutes, some cheap games could be left out of the calculation, and the total came out higher. The bug had been there since 5.10.0.

## 5.18.1
- Fewer reads when working out several levels at once.

## 5.18.0
- Faster search when the page opens: prices come first, and only the badges that could still be cheaper are read.
- Cards with no listing are no longer checked one by one.

## 5.17.0
- Faster prices: Steam is asked about up to 10 games at a time, instead of one by one.

## 5.16.2
- Fixed: the label with the number of missing cards was too low on badges with many cards.

## 5.16.1
- Fixed: a version that was just published might not show up when checking for updates.

## 5.16.0
- The version is checked every time you open the settings.
- **Reload page** button to use after updating.

## 5.15.0
- While the search goes on, the buy button shows a spinner and "up to ...", because the amount may still drop.

## 5.14.0
- Warnings when a badge or a price could not be read and when your Steam session expires. Contributed by [jpthimotheo](https://github.com/jpthimotheo).
- The result shows up right away when your complete sets are enough.

## 5.13.0
- A single button: **See prices** becomes **Buy cards**, with the amount.
- **refresh prices** link to check Steam again.

## 5.12.0
- The ways to buy are now called **Buy now** and **Make an offer**.

## 5.11.1
- Hovering over the two ways to buy explains them.

## 5.11.0
- The price search runs in the background, without changing the screen.
- **Use my complete sets** checkbox replaces the previous options.
- Purchase and sale pages are opened again up to 3 times when Steam fails.

## 5.10.0
- The calculation starts when the page opens. You can turn it off in the settings.
- The purchase fits in a single link, up to 100 different cards.
- Fixed: the pending balance showed up twice.

## 5.9.0
- The calculation includes games you don't have, when they are cheaper.
- Reading starts with the games likely to cost less.

## 5.8.1
- Selling is now mentioned in the script description.

## 5.8.0
- Sale of leftover cards, with a suggested price, your own price or **Quick sell**.

## 5.7.0
- The trade search goes on after the first match and shows other options for the same card.

## 5.6.0
- Duplicates summary: the ones still useful and the ones no longer useful, with a list to copy.
- Cards with an open buy order are left out of the purchase.

## 5.5.1
- Fixed: an accepted trade stayed on the list after the badge was crafted.

## 5.5.0
- All incomplete badges are considered in the level calculation.
- The report shows complete sets and partial badges.

## 5.4.0
- Ignored bots can be added and removed in the settings.
- Notice when there is a newer version.

## 5.3.0
- The settings open in a window.

## 5.2.1
- Explanations of **My bots** and **Ignored bots** in the panel.

## 5.2.0
- **Trade duplicates** tab, for those who only want to trade.
- Settings under the gear icon.

## 5.1.0
- Panel in Portuguese and English.

## 5.0.0
- New name: Steam Badge Toolkit Trader, formerly Steam Badge Set Counter. Tampermonkey treats it as a new script.

## 4.2.0
- Prices are read per game, and only the cards in the purchase are double-checked.

## 4.1.1
- The value of both sides of a trade is shown before you open the offer.

## 4.1.0
- Trade duplicates with bots before buying.

## 4.0.0
- Next level calculation, with your complete sets and the cheapest games.
- Purchase prepared on Steam's page, without confirming anything.
