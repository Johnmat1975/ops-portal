# Engine (unified app)

Since 0.11.0 Compliance Reports is part of the Ops Portal and scores with the Ops Portal's own engine in `src/main`
(api.js, stack.js, stack-catalog.js, catalog.js, compliance-rules.js, metric-signals.js, panels/, frameworks/).
There is no vendored copy any more, so there is nothing to port or re-vendor.

`VENDORED.json` keeps the sha256 of each engine file this version shipped, so the About screen can say the engine is
intact. After changing an engine file, run `node scripts/reports/engine-hashes.js` to rewrite it
(`--check` only compares). `test/reports/core-vendored.test.js` checks the hashes.

The shared scoring rules are switched off when a snapshot is scored (`evidence.js` passes `gates: false`): a snapshot
freezes the engine's own results, and `report/rollup.js` applies the same rules once, at roll-up, in the report's language.
