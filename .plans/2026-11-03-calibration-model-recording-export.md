# Export the calibration model for numeric movement recordings

Status: approved supporting slice of Derrick's movement recording/Test replay request. He selected recording/replay before publishing the gameplay fix. Owner: Pico; bounded input implementation delegated. Bead: aerobeat-web-assembly-4zvi (assembly ledger).

Current status: source implementation and normal tests complete; pending parent review of the local unpushed commit. Next check: parent repins/builds Assembly and verifies recorded model plus numeric movement against Test replay. Parent owns capture schema/collector/UI/model-record frequency and final acceptance. Public 149/153 artifacts remain unchanged.

## Outcome and boundary

Expose `getCalibrationModel()` on the existing body-grid service. Assembly needs the actual numerical interpretation model, not just a calibration ID, to make captured marker positions meaningful. Public snapshots already contain bounds/grids/shoulder height but omit the private normalized nose baseline and source aspect.

This method is read-only. It must not import/restore calibration, emit evidence, notify subscribers, update clocks, invalidate state, or change any calibration/tracking/scoring predicate. It must not grant recorded data live-camera authority. Assembly owns storage, schema framing, UI and Test replay.

## Smallest implementation

- Return a JSON-safe deeply immutable model with a versioned observation schema, calibration ID and source identity/aspect, current bounds, normalized nose baseline (label its coordinate space accurately), calibrated shoulder world height, grid/subgrid, and input interpretation settings/defaults used for these markers (padding, hysteresis, direction tuning and calibration/tracking thresholds as relevant).
- Before calibration and after reset/source changes, represent unavailable/current state honestly; do not invent a baseline. Retained dim bounds must not imply a valid calibration.
- Avoid a cache/invalidation system or new setters. Assembly can record model changes only at calibration/source transitions; a read need not run on every display tick.
- Add focused tests using real measured T-pose calibration, reset/aspect/source changes, immutable JSON round-trip, and unchanged snapshots/listener count around reads. Wire into the existing normal test path or extend an already-normal relevant script.
- Update README/public local service typedef and this plan. Run focused and full input tests, commit coherent source/tests/docs on current main; parent reviews and handles push, assembly pin and built export/replay verification.

## Implementation and observed results

- Added only a read method and local service JSDoc type in `src/body-grid-service.js`; no contracts changes, setters, import/restore, new validity gates, cache/invalidation infrastructure or marker/calibration/tracking behavior changes.
- Model schema `aerobeat/calibration_model` v1 carries service time; retained calibration ID/state/readiness/invalidation/fresh-required/dim flags; current source identity/aspect; actual copied bounds, normalized nose baseline, shoulder world Y and grid/subgrid; normalized interpretation tunings and shared calibration/tracking/freshness/straight defaults. Current knee-visibility and mid-game recalibration switches are observed too. README documents every field.
- Source verification: `calibratedGeometry` averages the measured hold, transforms camera to athlete `(1-x,y)`, then normalizes the nose against padded bounds. The exported baseline is therefore calibrated-bounds-normalized X right/Y down, not provider/camera/world or signed deflection. No new transform is introduced.
- Reads create fresh immutable copied records, never freeze or expose mutable internal state. They never call publish, process, advance or invalidate. Existing snapshot API and the private measured nose sample remain unchanged.
- Before calibration: null ID/bounds/baseline/shoulder and disconnected source identity; configured default aspect remains numerical. After reset/source change: retained old geometry/baseline/ID/shoulder with truthful invalid/fresh-required/dim flags, while source identity/aspect describe the current source. New measured holds atomically replace the observed generation. Destroy reflects existing behavior: invalid/destroyed, baseline/shoulder null, old invalid geometry/ID retained.
- Extended already-normal `scripts/validate-body-grid-service.js`: actual measured nine-frame T-pose with averaged nonconstant nose, nondefault asymmetric padding/aspect and bounded direction settings; model numerically explains all seven measured markers, shoulder world height and actual measured nose parallax/headroom offset. Deep-freeze mutation attempts and JSON round-trip pass. Repeated reads preserve snapshot identity, evidence/history, listener count and clock. Tests cover no calibration, reset, source/mirror/media/aspect invalidation, new measured replacement generations and destroy.
- Focused `node scripts/validate-body-grid-service.js` exited 0. `npm test` exited 0: four static checks plus predictive routing, body-grid service, private measured nose parallax and eight-way Flow direction/scoring scripts. New assertions are in the existing normal test command; no separate orphan runner.
- Updated README and local typedef/method documentation. Parent's intentional untracked plan is included in the coherent commit. No unrelated dirty files existed before implementation.
- Limits: source service evidence only; no Assembly recording/replay implementation/build, browser run, public artifact update or human-playability claim. A model observes numerical interpretation, not temporal history to restore evidence. Parent owns integration and publishing decisions; do not push this source commit before review.

## Acceptance

A real calibration's exported model numerically explains the existing marker mapping and nose offset. Reads have zero observable service mutation. Existing confidence, freshness, source identity, tracking loss and calibration gates stay green. No Assembly files, public deployment or unrelated prediction/router work in this slice.
