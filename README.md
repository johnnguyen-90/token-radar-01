# Token Launch Radar

[![make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/johnnguyen-90/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/johnnguyen-90/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for the make.fun bounty [Build the best token launch radar](https://make.fun/bounty/token-radar-01).

The program (`main.ts`, Node 22, standard library only, no network) reads the
competition's sealed snapshot of 758 DefiLlama protocols and produces a ranked
board of pre-token protocols worth farming next: for each one an implied value
from a peer-calibrated model and a concrete, data-derived farm plan, rendered
as a self-contained dashboard (`dashboard/`) with screenshots.

- Model: each category's cap/TVL multiple is its peers' median shrunk toward
  the global median, then adjusted by bounded momentum, protocol age and chain
  breadth — every multiplier is published on the dashboard so any row's implied
  value can be recomputed by hand.
- Board: all 40 watchlist protocols plus every pre-token protocol passing the
  launch screen (198 rows), each with 8 farm steps derived from its own record.
- Deterministic: two runs on the same snapshot produce byte-identical output.

Run it with:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Licensed under the MIT License (see `LICENSE`).
