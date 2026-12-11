# aerobeat-web-input

Normalized measured pose data to calibrated AeroBeat athlete-space input evidence.

## Responsibility

This repository owns device-independent pose routing, fake/replay pose input, bounded diagnostic prediction, athlete calibration with explicit portable body-profile capture/restore, calibrated 4x3/8x6 interpretation, measured Boxing/Flow evidence, and tracking-loss safety.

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

- Automatic measured-only T-pose capture remains the first-calibration path. Explicit `restoreBodyMetrics(profile)` can instead seed a new geometric generation from saved body proportions and current real torso/required-arm measurements, without a T-pose. Storage and return-flow policy belong to the composing client, not this service.
- Restore uses only a new accepted measurement aged **0–<750ms** against the service clock. Genuine asynchronous frames may arrive after an idle tick; their original timestamps and frame identities are never changed. Duplicate/out-of-order samples and missing required anchors cannot place a profile. A pending request does not block ordinary T-pose calibration; a successful measured calibration, explicit reset/Recalibrate or a genuine context change cancels the request. Restore does not relax the separate fresh-evidence or measured-hold rules.
- By default, seven upper-body anchors—nose, left/right shoulders, elbows, and wrists—individually require confidence `>= 0.5`. When the composing game enables the Boxing Knee strikes calibration requirement, both measured knees also need `>= 0.5` confidence in the **same T-pose frames**, even if Knee strike chance is 0%; Flow and knee-disabled Boxing still require only the original seven. Knee calibration visibility does not replace the stricter hip+knee+ankle evidence for scoring.
- A T-pose requires nonzero shoulder width; each wrist and elbow must be within `0.35 × shoulder width` vertically of its shoulder, and each shoulder–elbow–wrist angle must be `>= 130°`. A nonzero wrist span is also needed to form the calibrated bounds.
- `setCalibrationCaptureEnabled(false)` prevents **new measurements**, including initial, recovery and healthy T-pose captures. Default is `true`. Saved-profile restoration, live tracking and the measured `calibrationChecklist` remain enabled, so a host's T-pose-to-Pause gesture still works. Changing permission clears unfinished measurement accumulation; enabling again requires a full real hold. This is separate from the existing gameplay-only `setMidGameRecalibrationEnabled` control.
- Qualified hold and cooldown are both **2000ms**; all qualified hold samples are averaged. The captured average shoulder center is exposed as `calibratedShoulderWorldY` in the same judge/world Y space used by measured wrist and knee evidence; a new calibration atomically replaces it alongside the bounds. Pose release is required before a later recalibration refire.
- Ordinary no-frame ticks preserve the last measured calibration checklist, visibility, and hold in both knee modes until the real measurement is **750ms** old. They do not refresh `measuredAt`, add hold samples, or commit calibration. Newly measured absent/low-confidence joints fail their gates immediately; genuine silence expires the checklist and unfinished hold.
- Source/media identity, mirror, or source-aspect changes invalidate scoring. Old bounds remain only as dim display geometry during loss/recalibration and are atomically replaced.
- Once the consecutive-failure hysteresis has latched and nose or wrist tracking has been missing for **750ms** (including a no-frame gap), the loss gate trips. With existing calibrated bounds and held evidence, the input freezes anchors instead of immediately pausing or demanding a new T-pose; the next good frame clears the freeze. Without that state, tracking pauses and requires fresh calibration. Selected-hand runs instead pause and invalidate scoring when the **chosen wrist** is missing beyond that **750ms** gate, even if nose/shoulders/elbow remain visible. Complete camera loss and a **750ms** measured-frame gap also pause. Torso/elbow-only losses and the default two-hand freeze behavior are unchanged.
- Malformed, duplicate-anchor, duplicate-frame, and timestamp-rollback input cannot mutate scoring truth; one failing subscriber cannot interrupt other subscribers or pose processing.

The source owns preview mirroring. Input applies exactly one public transform: camera `(x,y)` becomes athlete `(1-x,y)`. The calibrated grid is top-left row-major (`0..11`) with an 8x6 subgrid (`0..47`). Mapping never clamps; out-of-grid anchors preserve raw diagnostics and expose null scoring cells.

## One-handed input

`service.setActiveHand('left' | 'right' | null)` selects the measured arm used for calibration and tracking. The default `null` retains the two-arm behavior. Selecting the same value is a no-op; changing it invalidates calibration, clears evidence/history and unfinished holds, and requires a new measured calibration or explicit compatible body-profile restore. Old bounds/ID remain dim, invalid display geometry until replaced. Invalid values throw `TypeError`.

With a selected hand, calibration requires the nose, both shoulders, and the selected elbow/wrist at confidence `>= 0.5`. Only that arm must satisfy the existing level/extended geometry gates. Grid width is twice the horizontal reach from the measured shoulder center to the selected wrist; the grid is centered on the measured shoulder center, retaining the existing aspect and padding rules. This infers only grid extent, never another limb, anchor, equipment position or evidence. Missing inactive elbow/wrist measurements neither block calibration nor trip tracking loss. Missing selected-arm joints, either shoulder or nose still fail the selected-mode safety gates. The 2000ms hold/cooldown, release, source identity, aspect and freshness rules remain active. Isolated chosen-wrist loss beyond the existing 750ms gate publishes `gameplayPaused`, `freshCalibrationRequired` and `paused_tracking`, clears scoring evidence, and leaves old bounds/ID for display only; a single returning wrist frame cannot silently restore scoring. Elbow/torso-only loss retains the existing freeze/recovery behavior.

`calibrationChecklist.activeHand` and `requiredAnchorNames` describe the active gates; `visible` still truthfully reports each measured joint, including absent inactive joints as false. The calibration model's `interpretation.activeHand`, `upperBodyAnchorNames` and `lossDecisionAnchorNames` describe the actual requirements. Evidence includes real anchors only. Both-hand semantic guards still require both real wrists and never become a synthetic one-hand guard; chart composition owns mapping two-hand targets to selected-hand targets. Seated input needs no special geometry here because calibration is already upper-body-only; the composing game separately disables knee requirements.

## Portable webcam body profile

The public service APIs are `captureBodyMetrics()`, `restoreBodyMetrics(profile)` and `getFramingSnapshot()`. The package also exports `isBodyMetricsProfile(value)`.

A profile is exactly `{version:1, units:"projected_world", shoulderWidthWorldUnits, shoulderToWristWorldUnits:{left,right}, padding:{left,right,top,bottom}}`. Dimensions are positive finite numbers; unused arms are null, at least one arm is measured, and padding is nonnegative finite. Unknown keys or versions reject. These are projected scene proportions, **not physical metres, full-body height, anatomical limb lengths or overhead range of motion**. No image bounds, nose baseline, source identity, temporal history or active-hand choice is persisted.

`captureBodyMetrics()` returns a detached deeply frozen profile, or null unless the current committed generation is valid, fresh, visible and neither paused, frozen nor dim. Capture a new `measured_t_pose` generation for persistence. Repeatedly saving a selected-hand restored generation can discard a broader saved profile's unused-arm measurements; return flow should use the stored profile rather than recapture it.

`restoreBodyMetrics(profile)` validates first and throws `TypeError` atomically if invalid or missing a currently required arm span. It returns the invalidated service snapshot and queues the request; it cannot make cached data ready. A **new current measured** nose, both shoulders, and current required elbow/wrist(s) re-anchor the saved proportions against current torso placement, source aspect and saved padding. That frame creates a fresh generation and current evidence, with `calibrationMethod:"restored_profile"` and ordinary countdown readiness. No T-pose, synthetic wrist, saved readiness or replayed evidence is involved. A genuine source/media/mirror/aspect/hand change cancels an outstanding request; request again explicitly after reconfiguration. A missing or incompatible source profile needs an actual first calibration, not a cross-source guess. Existing tracking-loss safety still applies.

`getFramingSnapshot()` is a read-only observation `{schema:"aerobeat/body_framing",version:1,measuredAt,fresh,fullBodyVisible,requiredAnchorNames,visible,confidence}`. Full visibility requires all 13 named nose/shoulder/elbow/wrist/hip/knee/ankle landmarks to be measured at confidence >=0.5 within normalized image bounds. Absence, low confidence and out-of-frame measurements fail immediately; data expires at age >=750ms as normal input time advances. This is a landmark-framing proxy, not a guarantee of complete body segmentation. It never becomes a leg requirement for upper-body gameplay or profile restore.

The native service stores no profile itself. The composing client/backend own the athlete's source-specific persistent envelope, first-use/return flow and explicit recalibration control. These APIs have source regression coverage; no new browser, cross-device or physical acceptance is claimed here.

## Read-only calibration model

`service.getCalibrationModel()` returns a fresh, deeply immutable JSON-safe `aerobeat/calibration_model` v1 observation for numeric movement recordings. It reads existing state only: no clock advancement, snapshot replacement, listener notification, evidence emission or calibration change. This observation grants no restore, live-camera or scoring authority. The separate `restoreBodyMetrics` API accepts only the portable profile below, never this full observation or its readiness/evidence/history. Assembly owns recording frequency/storage and Test replay; this method does not record anything itself.

The model contains:

- `timestampMs`, `calibrationId`, `calibrationState`, `calibrationMethod` (`measured_t_pose`, `restored_profile`, or null for no generation), `readiness`, `invalidationReason`, `freshCalibrationRequired`, and `retainedGeometryDimmed`;
- current `sourceIdentity` (media/pose/mirror/aspect) and `sourceAspectRatio` (source pixel width/height);
- actual `bounds`, `normalizedNoseBaseline`, `calibratedShoulderWorldY`, `grid` and `subgrid`;
- `calibratedArmMetrics: null | {activeHand, shoulderWidthWorldUnits, shoulderToWristWorldUnits:{left,right}}`, committed from the qualified averaged T-pose or explicitly restored from its saved proportions;
- `interpretation`: actual normalized `padding`, `hysteresisRatio`, `directionHistoryWindowMs`, `directionMinimumMagnitude`, shared `calibrationDefaults`, `trackingLossHysteresisConsecutiveFails`, `recoveryHoldMs`, `lossDecisionAnchorNames`, `upperBodyAnchorNames`, `checkpointFreshnessMs`, `straightQualificationMs`, `straightContinuityGapMs`, `minimumParallaxHeadroom`, `activeHand`, and current `kneeVisibilityRequired` / `midGameRecalibrationEnabled` switches.

Bounds are in source-normalized athlete top-left space after the single camera `(1-x,y)` transform. They may extend outside `[0,1]` with padding. A measured camera landmark maps to calibrated marker coordinates as `x = (1-cameraX-left)/(right-left)`, `y = (cameraY-top)/(bottom-top)`, without clamping. The nose baseline is the hold-window averaged nose in **these calibrated bounds-normalized coordinates**, X right-positive/Y down-positive, not camera coordinates, world coordinates or signed parallax deflection. Nose offset is measured position minus that baseline. Signed parallax divides the offset by baseline-to-selected-edge headroom and clamps to `[-1,1]`. Shoulder world Y is `2.5 - 3 * normalizedShoulderY`.

Arm metrics measure distances between the **averaged measured** shoulders and each required same-side wrist at successful calibration commit. Each averaged point uses the same camera-to-athlete transform and calibrated bounds as wrist evidence, then judge/world `X = 4*x - 0.5`, `Y = 2.5 - 3*y`; spans are Euclidean distances in this **2D projected scene space**, not physical meters, anatomical 3D arm lengths or measured overhead range of motion. Bounds include the existing source-aspect and padding behavior. Subsequent moving poses never update these committed values. Default mode measures both arms; global One-handed measures only its required arm and leaves the inactive span **null even if visible**, never mirrored or invented. The nested result is frozen. `activeHand` belongs to that committed generation, not the current selection; compare existing calibration validity/freshness flags before consuming retained metrics.

Before calibration, ID/bounds/baseline/shoulder/arm metrics are null; source identity is null until connected, while aspect reports the configured default. Reset/source/aspect/active-hand changes retain the old geometry, ID, baseline, shoulder and arm metrics exactly as the service does, with invalidation/fresh-calibration/dim flags: **retained does not mean valid**. Source identity/aspect always describe the current source, not the source that produced invalid retained geometry. A new measured hold or explicit profile restore on a current measured torso/required-arm frame replaces the generation atomically. Destroy reports destroyed readiness and clears baseline/shoulder/arm metrics, retaining only the service's existing invalid geometry/ID. These observations are not sufficient to restore temporal hysteresis/tracking history or create evidence.

## Evidence contract

Only real measurements can commit a new measured calibration, advance tracking safety, emit cell entries, satisfy checkpoint evidence, or accumulate the 100ms straight interval. Explicit saved-profile restore can seed calibration geometry, but still needs a new current real torso/required-arm frame and never imports evidence or temporal history. Predictions remain separately tagged diagnostics. Optional left/right hip–knee–ankle triples are projected into unbounded calibrated athlete coordinates on *the current measured frame only*: an incomplete or low-confidence leg is omitted, and frozen frames cannot replay knee evidence. Separately, the internal top-level `latestKneeVisualPose` contains measured hip/knee geometry for visual placement with an optional measured ankle; it is cleared on unavailable/frozen frames and must never be used for scoring. Default two-arm calibration and Flow evidence remain unchanged; selected-hand requirements are described above.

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
