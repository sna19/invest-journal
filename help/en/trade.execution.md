# Stop fills

**What it is.** A check of the broker: every sale made while a stop stood at the broker (or recorded with the reason «Stop») is set against the stop's level and that day's prices. The broker is the portfolio.

**The idea.** A stop protects only if the broker sells where it promised. A slippage of 1–2% on every stop quietly eats the protection, and a fill under the limit breaks the order outright. The numbers give you something to take to the broker.

**How to use it.**

- **Reliability** — the share of sales filled fairly: within the tolerance of the stop, or near the open when the day opened under the stop (a gap is the market, not the broker).
- **The trade's candle** — for every sale: the body from the purchase to the sale (green — in profit, red — in a loss), the wicks — the lowest and the highest price while held, the red zone — the risk to the stop, the green one — the way to the target. Icons: the shield — the stop, ⊕ — the buy, ⊖ — the sale, the target mark; a tap on a mark shows its price. On the right — the result in **R** (in risks: −1R — lost exactly the planned risk) and the verdict's icon. The numbers and the explanation — under the row, on a tap.
- **Deviation** — the sale price against the fair price; **Cost** — how much money it took.
- **Slippage** — sold well under the stop without a gap. **Under the limit** — a stop-limit filled under its limit: it must not. **Late** — the price reached the stop on another day, the sale came later. **Over the stop** — the day's low did not reach the stop: either you sold by hand or the broker fired early.
- The link here is in the sale form with the exit reason «Stop» and on the «More» screen.

**Reminder.** Record the stop you place («I placed it at the broker»), then the app knows what to check against.

**Trap.** Blaming the broker for a gap: when the day opens under the stop, a market stop sells at the open — only a stop-limit saves you from that, at the risk of not selling at all.
