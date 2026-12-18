# Stop fills

**What it is.** A check of the broker: every sale made while a stop stood at the broker (or recorded with the reason «Stop») is set against the stop's level and that day's prices. The broker is the portfolio.

**The idea.** A stop protects only if the broker sells where it promised. A slippage of 1–2% on every stop quietly eats the protection, and a fill under the limit breaks the order outright. The numbers give you something to take to the broker.

**How to use it.**

- **Reliability** — the share of sales filled fairly: within the tolerance of the stop, or near the open when the day opened under the stop (a gap is the market, not the broker).
- **The trade's cycle** — every sale has its own small price axis: the purchase dot, the dashed stop (the light red band — the risk to it, in price and percent), the limit, the grey band — the sale day's range (the tick — the open), and the sale: green in profit, red in a loss, the line from the purchase shows the way. Under the axis — in numbers: the stop from the purchase, the trade's result, the deviation from the stop.
- **Deviation** — the sale price against the fair price; **Cost** — how much money it took.
- **Slippage** — sold well under the stop without a gap. **Under the limit** — a stop-limit filled under its limit: it must not. **Late** — the price reached the stop on another day, the sale came later. **Over the stop** — the day's low did not reach the stop: either you sold by hand or the broker fired early.
- The link here is in the sale form with the exit reason «Stop» and on the «More» screen.

**Reminder.** Record the stop you place («I placed it at the broker»), then the app knows what to check against.

**Trap.** Blaming the broker for a gap: when the day opens under the stop, a market stop sells at the open — only a stop-limit saves you from that, at the risk of not selling at all.
