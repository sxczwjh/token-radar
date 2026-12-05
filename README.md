# Token Radar

Ranks pre-token protocols by implied token value, with a static dashboard.

Built for the make.fun bounty **"Build the best token launch radar"** (December 2026).
Submitted 2026-11-24; results due 2026-12-28.

## What it does

Given a sealed snapshot of 758 protocols (TVL >= $5M each), Token Radar scores
every protocol that has no token yet and ranks the top 200 by implied value.

The value model is computed entirely from the snapshot at runtime — no protocol
name or value is hardcoded:

- **Multiple** — for each category, the median `mcap_usd / tvl_usd` over the
  protocols in that category that already have a token (fewer than 3
  comparables: the global median).
- **Base value** — `tvl_usd x multiple`.
- **Growth factor** — `1 + 0.5 x clamp(change_7d, -30, +100) / 100`, clamped to
  `[0.85, 1.5]` (unreported 7-day change: 1).
- **Age factor** — `0.9 + 0.3 x min(ageDays, 1095) / 1095`, range `[0.9, 1.2]`.
  Rewards a long track record with no token.
- **Implied value** — `round(base x growth x ageFactor)`.

The board holds all 40 watchlist protocols (TVL >= $50M, no token, not a
wrapped/staked/bridged product of a token that already trades) plus the 160
other pre-token protocols with the highest implied value. Token protocols are
never ranked rows; they appear only as the comparables behind the multiples,
shown in the dashboard's "How the model works" section.

## Run it

Node 22, standard library only. No dependencies to install.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

This writes the ranked board to `out/board.json`, the dashboard data to
`out/data.js`, and copies `dashboard/` and `screenshots/` into `out/`.
Open `out/index.html` — a static page with no network requests.

## Layout

- `main.ts` — entrypoint: read snapshot, score, write board, data and dossier.
- `lib/model.ts` — the value model and board builder.
- `dashboard/` — static page (`index.html`, `app.js`, `app.css`).
- `screenshots/` — board, detail and filtered views of the dashboard.
- `vendor/makefun-board.ts` — vendored make.fun board library.

## License

MIT.
