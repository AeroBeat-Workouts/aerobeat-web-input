# aerobeat-web-input

Normalized measured pose data to calibrated AeroBeat athlete-space input evidence.

## Responsibility

This repository owns device-independent pose routing, fake/replay pose input, bounded diagnostic prediction, session-only athlete calibration, calibrated 4x3/8x6 interpretation, measured Boxing/Flow evidence, and tracking-loss safety.

It does not own camera permissions, CV model selection, vendor adapters, UI components, gameplay judgement/scoring, countdown time, rendering, content conversion, or assembly policy.

## Public API

`src/index.js` is the only package entrypoint. It exports:

- `createAeroBodyGridService()` / `aeroBodyGridServiceId` for one reconnectable service per `aero-game`;
- immutable calibration, tracking, anchor, cell-entry, evidence, straight-qualification, and prediction-diagnostic snapshots;
- fresh-evidence/history queries, read-only `getCalibrationModel()` observations, subscriptions, explicit reset, no-frame timeout advancement, and destroy;
- `setActiveHand('left' | 'right' | null)` to select measured one-arm calibration/tracking requirements;
- existing measured/predicted routing, predictor, and held-out oracle exports.

The prior viewport-clamped bucketing path is removed. Legacy draft routing now uses the public camera-preview-to-athlete transform and no-clamp 4x3 descriptor, so athlete-facing columns are intentionally opposed to camera-image columns.

## Calibration contract

- Automatic measured-only T-pose capture; no bootstrap and no persistence.
- By default, seven upper-body anchors—nose, left/right shoulders, elbows, and wrists—individually require confidence `>= 0.5`. When the composing game enables the Boxing Knee strikes calibration requirement, both measured knees also need `>= 0.5` confidence in the **same T-pose frames**, even if Knee strike chance is 0%; Flow and knee-disabled Boxing still require only the original seven. Knee calibration visibility does not replace the stricter hip+knee+ankle evidence for scoring.
- A T-pose requires nonzero shoulder width; each wrist and elbow must be within `0.35 × shoulder width` vertically of its shoulder, and each shoulder–elbow–wrist angle must be `>= 130°`. A nonzero wrist span is also needed to form the calibrated bounds.
- Qualified hold and cooldown are both **2000ms**; all qualified hold samples are averaged. The captured average shoulder center is exposed as `calibratedShoulderWorldY` in the same judge/world Y space used by measured wrist and knee evidence; a new calibration atomically replaces it alongside the bounds. Pose release is required before a later recalibration refire.
- Ordinary no-frame ticks preserve the last measured calibration checklist, visibility, and hold in both knee modes until the real measurement is **750ms** old. They do not refresh `measuredAt`, add hold samples, or commit calibration. Newly measured absent/low-confidence joints fail their gates immediately; genuine silence expires the checklist and unfinished hold.
- Source/media identity, mirror, or source-aspect changes invalidate scoring. Old bounds remain only as dim display geometry during loss/recalibration and are atomically replaced.
- Once the consecutive-failure hysteresis has latched and nose or wrist tracking has been missing for **750ms** (including a no-frame gap), the loss gate trips. With existing calibrated bounds and held evidence, the input freezes anchors instead of immediately pausing or demanding a new T-pose; the next good frame clears the freeze. Without that state, tracking pauses and requires fresh calibration. Selected-hand runs instead pause and invalidate scoring when the **chosen wrist** is missing beyond that **750ms** gate, even if nose/shoulders/elbow remain visible. Complete camera loss and a **750ms** measured-frame gap also pause. Torso/elbow-only losses and the default two-hand freeze behavior are unchanged.
- Malformed, duplicate-anchor, duplicate-frame, and timestamp-rollback input cannot mutate scoring truth; one failing subscriber cannot interrupt other subscribers or pose processing.

The source owns preview mirroring. Input applies exactly one public transform: camera `(x,y)` becomes athlete `(1-x,y)`. The calibrated grid is top-left row-major (`0..11`) with an 8x6 subgrid (`0..47`). Mapping never clamps; out-of-grid anchors preserve raw diagnostics and expose null scoring cells.

## One-handed input

`service.setActiveHand('left' | 'right' | null)` selects the measured arm used for calibration and tracking. The default `null` retains the two-arm behavior. Selecting the same value is a no-op; changing it invalidates calibration, clears evidence/history and unfinished holds, and requires a new measured calibration generation. Old bounds/ID remain dim, invalid display geometry until replaced. Invalid values throw `TypeError`.

With a selected hand, calibration requires the nose, both shoulders, and the selected elbow/wrist at confidence `>= 0.5`. Only that arm must satisfy the existing level/extended geometry gates. Grid width is twice the horizontal reach from the measured shoulder center to the selected wrist; the grid is centered on the measured shoulder center, retaining the existing aspect and padding rules. This infers only grid extent, never another limb, anchor, equipment position or evidence. Missing inactive elbow/wrist measurements neither block calibration nor trip tracking loss. Missing selected-arm joints, either shoulder or nose still fail the selected-mode safety gates. The 2000ms hold/cooldown, release, source identity, aspect and freshness rules remain active. Isolated chosen-wrist loss beyond the existing 750ms gate publishes `gameplayPaused`, `freshCalibrationRequired` and `paused_tracking`, clears scoring evidence, and leaves old bounds/ID for display only; a single returning wrist frame cannot silently restore scoring. Elbow/torso-only loss retains the existing freeze/recovery behavior.

`calibrationChecklist.activeHand` and `requiredAnchorNames` describe the active gates; `visible` still truthfully reports each measured joint, including absent inactive joints as false. The calibration model's `interpretation.activeHand`, `upperBodyAnchorNames` and `lossDecisionAnchorNames` describe the actual requirements. Evidence includes real anchors only. Both-hand semantic guards still require both real wrists and never become a synthetic one-hand guard; chart composition owns mapping two-hand targets to selected-hand targets. Seated input needs no special geometry here because calibration is already upper-body-only; the composing game separately disables knee requirements.

## Read-only calibration model

`service.getCalibrationModel()` returns a fresh, deeply immutable JSON-safe `aerobeat/calibration_model` v1 observation for numeric movement recordings. It reads existing state only: no clock advancement, snapshot replacement, listener notification, evidence emission or calibration change. It has no import/restore counterpart and grants no live-camera or scoring authority. Assembly owns recording frequency/storage and Test replay; this method does not record anything itself.

The model contains:

- `timestampMs`, `calibrationId`, `calibrationState`, `readiness`, `invalidationReason`, `freshCalibrationRequired`, and `retainedGeometryDimmed`;
- current `sourceIdentity` (media/pose/mirror/aspect) and `sourceAspectRatio` (source pixel width/height);
- actual `bounds`, `normalizedNoseBaseline`, `calibratedShoulderWorldY`, `grid` and `subgrid`;
- `calibratedArmMetrics: null | {activeHand, shoulderWidthWorldUnits, shoulderToWristWorldUnits:{left,right}}`, committed from the qualified averaged T-pose;
- `interpretation`: actual normalized `padding`, `hysteresisRatio`, `directionHistoryWindowMs`, `directionMinimumMagnitude`, shared `calibrationDefaults`, `trackingLossHysteresisConsecutiveFails`, `recoveryHoldMs`, `lossDecisionAnchorNames`, `upperBodyAnchorNames`, `checkpointFreshnessMs`, `straightQualificationMs`, `straightContinuityGapMs`, `minimumParallaxHeadroom`, `activeHand`, and current `kneeVisibilityRequired` / `midGameRecalibrationEnabled` switches.

Bounds are in source-normalized athlete top-left space after the single camera `(1-x,y)` transform. They may extend outside `[0,1]` with padding. A measured camera landmark maps to calibrated marker coordinates as `x = (1-cameraX-left)/(right-left)`, `y = (cameraY-top)/(bottom-top)`, without clamping. The nose baseline is the hold-window averaged nose in **these calibrated bounds-normalized coordinates**, X right-positive/Y down-positive, not camera coordinates, world coordinates or signed parallax deflection. Nose offset is measured position minus that baseline. Signed parallax divides the offset by baseline-to-selected-edge headroom and clamps to `[-1,1]`. Shoulder world Y is `2.5 - 3 * normalizedShoulderY`.

Arm metrics measure distances between the **averaged measured** shoulders and each required same-side wrist at successful calibration commit. Each averaged point uses the same camera-to-athlete transform and calibrated bounds as wrist evidence, then judge/world `X = 4*x - 0.5`, `Y = 2.5 - 3*y`; spans are Euclidean distances in this **2D projected scene space**, not physical meters, anatomical 3D arm lengths or measured overhead range of motion. Bounds include the existing source-aspect and padding behavior. Subsequent moving poses never update these committed values. Default mode measures both arms; global One-handed measures only its required arm and leaves the inactive span **null even if visible**, never mirrored or invented. The nested result is frozen. `activeHand` belongs to that committed generation, not the current selection; compare existing calibration validity/freshness flags before consuming retained metrics.

Before calibration, ID/bounds/baseline/shoulder/arm metrics are null; source identity is null until connected, while aspect reports the configured default. Reset/source/aspect/active-hand changes retain the old geometry, ID, baseline, shoulder and arm metrics exactly as the service does, with invalidation/fresh-calibration/dim flags: **retained does not mean valid**. Source identity/aspect always describe the current source, not the source that produced invalid retained geometry. A new measured hold replaces the generation atomically. Destroy reports destroyed readiness and clears baseline/shoulder/arm metrics, retaining only the service's existing invalid geometry/ID. These observations are not sufficient to restore temporal hysteresis/tracking history or create evidence.

## Evidence contract

Only real measurements can calibrate, advance tracking safety, emit cell entries, satisfy checkpoint evidence, or accumulate the 100ms straight interval. Predictions remain separately tagged diagnostics. Optional left/right hip–knee–ankle triples are projected into unbounded calibrated athlete coordinates on *the current measured frame only*: an incomplete or low-confidence leg is omitted, and frozen frames cannot replay knee evidence. Separately, the internal top-level `latestKneeVisualPose` contains measured hip/knee geometry for visual placement with an optional measured ankle; it is cleared on unavailable/frozen frames and must never be used for scoring. Default two-arm calibration and Flow evidence remain unchanged; selected-hand requirements are described above.

Measured evidence supports:

- bounded cell/subcell hysteresis and measured in-grid transitions;
- every valid measured wrist cell transition, with per-wrist rolling shoulder-relative motion over a bounded tunable window attaching exact eight-way direction only above the minimum-magnitude ambiguity gate;
- independent semantic and spatial straight continuity with 150ms gap reset;
- semantic hook/uppercut observations;
- same-sample ordinary guard observations for hands near face, including physically swapped wrists while preserving named wrist anchors for gameplay scoring;
- squat/weave baseline observations;
- overlapping positive observations;
- 150ms fresh checkpoint lookup and bounded transition/evidence history.

Gameplay consumes these public facts and owns authored timing, target matching, action consumption, misses, and score.

## Adjacent repositories

- `aerobeat-web-contracts` owns all shared coordinate, calibration, evidence, ruleset, and safety shapes/defaults.
- `aerobeat-web-cv` produces normalized measured pose frames.
- `aerobeat-web-video` owns browser media lifecycle and source-change identity.
- `aerobeat-web-gameplay` consumes immutable measured evidence and owns judgement.
- `aerobeat-web-ui` presents calibration/safety state without owning math.
- `aerobeat-web-assembly` creates one service per game and coordinates countdown/media lifecycle.

Runtime code imports only public `@aerobeat/web-contracts` exports. It must not import sibling internals or vendor-native shapes.

## Validation

```bash
npm run check
npm test
npm run test:browser
npm pack --dry-run
```

Validation covers predictive separation, T-pose gates/averaging/release/refire, aspect/padding, source/mirror identity, exact corners, no-clamp invalidity, hysteresis/cardinal nose entries, rolling eight-way wrist octants/cadence/smoothing/shoulder translation/ambiguity/resets, same-sample and overlapping Boxing evidence, measured straight continuity, freshness, sustained/no-frame tracking loss, reset/recalibration, immutable subscriptions, teardown, package contents, and Chromium import/calibration smoke. Service and Chromium regressions include stable 4 FPS calibration with interleaved idle ticks in both knee modes. Service checks also cover measurement-only averaging, immediate measured failures, the exact 750ms expiry boundary, prolonged silence, and source/manual resets. The normal `validate-body-grid-service.js` check also verifies measured calibration-model bounds/mapping/averaged nose offset, padded/aspect-aware shoulder height, JSON/deep immutability, zero read-side snapshot/listener/evidence/clock mutation, retained-invalid reset/source/mirror/media/aspect state and measured replacement generations.

Repo decisions live under `docs/decisions/`; public contributor documentation belongs in `aerobeat-web-docs` after acceptance.

## License

The code is [MIT](LICENSE), Copyright (c) 2026 Gambit Games LLC.

AeroBeat, the AeroBeat logo and AeroBeat art are trademarks of Gambit Games LLC. The open-source license covers the code only and grants no right to use the AeroBeat name or branding; forks must use a different name.
