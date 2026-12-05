# Native persistent calibration for 0.1.4

Status: native source implementation, public API regression tests and documentation complete. Integration's actual client/return runtime check is next.
Owner: C19, session-c19cd218-3f85-4a64-bfcb-ac617b1fc6bc.
Coordinator: pico/session-43415b9f-d800-4133-977e-393b093a76a8.
Bead: aerobeat-web-assembly-m8bm2, existing assembly ledger (input has no Beads database).
Goal: same session goal-b2161f31-009b-4f2a-9ed6-ff2de4ef5803.

## Decision and next action

C4 assigned this source/API lane Dec5 17:12 under Derrick's16:53 approval. C4 clarified17:30: portable native calibration and honest source-specific labels ARE the approved seam. Literal measured full height and shoulder width were examples, not extra measurement requirements. Do not invent dimensions or describe policy constants as measurements.

Delivery: the input commit introducing this plan is the tested source successor of2eb22ab6ea4fb074d2c195cf46e0f57629357eea. Deliver on the existing accessibility-one-arm-input ref and verify its remote SHA at handoff; this plan does not claim an assembled candidate. Integration owns the next actual first-use/return/Settings Recalibrate client journeys. Backend2 owns athlete prefs.bodyMetrics validation/storage. No client UI, deployment, public artifact or newly admitted browser case belongs to this lane.

XR source committed separately as ab9eb406eb6a1cd29f1ff9cd84c5577317f9b48a, tree6c4004e60ca07ce8e8671aa71c279595f8bc19c1, in .vr-height-dec3. Additive new helper/test plus public export/test-list/docs only. Do NOT overwrite Integration's current index or xr-equipment-source WIP with this donor tree.

## Delivered native APIs

### Webcam

Public input service methods:
- captureBodyMetrics(): detached frozen profile or null unless a committed generation is current, valid, fresh, visible, not dim/frozen/paused.
- restoreBodyMetrics(profile): validate before mutation; invalid/incompatible required arm throws TypeError. Otherwise clear histories and queue restore, returning current invalidated service snapshot. No cached frame or request alone creates readiness.
- getFramingSnapshot(): immutable current measured framing observation; no clock/listener/evidence mutation.
- Public package export isBodyMetricsProfile(value).

Exact W profile: {version:1,units:'projected_world',shoulderWidthWorldUnits,shoulderToWristWorldUnits:{left:number|null,right:number|null},padding:{left,right,top,bottom}}. Dimensions positive finite, padding nonnegative finite, at least one measured arm, all key sets closed. No camera bounds, baseline, identities, global active hand or raw frames are stored. Projected shoulder width/reach are not physical metres, full-body height, anatomical lengths or overhead range of motion.

A new current measured nose/both shoulders/current required elbows+wrists re-anchor the saved proportions using current torso placement/aspect and saved padding. It creates fresh generation identity, current measured evidence and normal countdown, with calibrationMethod='restored_profile', without T-pose. Source/media/mirror/aspect/hand changes cancel pending restore; caller explicitly re-requests after reconfiguration. Incompatible/missing source data needs genuine first calibration. Save newly measured_t_pose commits rather than repeatedly overwriting a broader original profile after selected-hand restore.

Framing fields: {schema:'aerobeat/body_framing',version:1,measuredAt,fresh,fullBodyVisible,requiredAnchorNames,visible,confidence}. All13 named nose/shoulder/elbow/wrist/hip/knee/ankle points must be actually measured, confidence>=.5, normalized x/y within[0,1]. New absent/weak/out-of-frame data fails immediately; age>=750ms expires as normal input time advances. This is a landmark visibility proxy, not segmentation. It NEVER adds a leg requirement to upper-body/Onehand/Seated play or restore.

### XR

Public @aerobeat/web-assembly/xr-body-metrics entry:
- captureXrBodyMetrics({committed,calibrationId,calibration,head,grips,activeHand?,seated?}) -> frozen profile|null. Validates actual same-commit native T-pose and supplied committed geometry, including per-mode projections.
- isXrBodyMetrics(value) -> boolean.
- restoreXrBodyMetrics(profile,{head,grips,activeHand?}) -> frozen {calibration,modeCalibrations:{flow,boxing}}|null. Real current head/required controller(s), no T-pose; caller owns pose freshness and fresh commit ID. No readiness/evidence/history/score/ID is returned.

Exact X profile: {version:1,units:'metres',armSpanM,shoulderHeightM,eyeToShoulderM,spanMeasurement:'both'|'left-derived'|'right-derived'}. Dimensions positive finite, shoulder-plus-eye sum finite, closed keys/version. Existing native projection geometry is preserved: standing shoulder is head-ratio policy-derived, one-controller span is derived, not independently measured anatomy. Eye offset is actual commit head.y minus committed native shoulder geometry. Full height and measured shoulder width remain unavailable; do not relabel headset eye level or a constant as those measurements. Restore reanchors current yaw/local placement and shoulder=current head.y-saved offset, including Seated/new floor; existing native mode math is reused, no adult-default rescue.

## Storage/client contract

Backend2 accepted exact W/X whitelist. Envelope {schemaVersion:1,profiles:{webcam?:W,xr?:X}}, <=8KiB total, null clear. Source-profile updates merge with fresh stored other-source profile. PUT returns merged data; GETme returns current data. No active input mode, device identity, camera/world placement or landmark stream. Different sources require compatible own-source profile or genuine first calibration, never conversion/guessed readiness.

Integration467 owns Root client and ED worker. Root base97b1a8767338efa56971280325a465835309ae36 has protected WIP; only bounded additive helper/export/test-list changes may be integrated. No whole-donor index/XR overwrite. Source-only014 work is permitted; no014 browser/auth/publication while its01358 return work is owned there.

## Acceptance record

Live source: acceptance_tracker in C19 session; added required functional source-only keys persistent-webcam-native, persistent-xr-native, webcam-full-body-framing. Screenshot N/A: nonvisual native APIs. Prior21 required rows are preserved, not removed/downgraded. New source proof is not browser, installed, cross-device or physical acceptance.

Tasks:
1. COMPLETE: webcam source/profile/API + independent framing, worker03be7131-8487-477d-bf7d-51604bf952b8.
2. COMPLETE: XR new leaf/test, workera0c8a77f-4d7d-4d27-8810-42e7c21efa33; parent added public subpath/test-list/docs and reviewed actual APIs.
3. COMPLETE SOURCE REVIEW: parent input npm test PASS; parent XR public-export43/43 PASS (11 new). Full Root build check is NOT PASS; gap below. No new browser launched.
4. COMPLETE SOURCE/DOCS: README/API contracts and normal test-list wiring complete. Input source pin is this plan's enclosing feature commit; XR source commit named above is pushed and exact remote verified. Handoff source commits only; no public/runtime promotion.

## Actual validation

- Input final npm test PASS, including four existing check scripts and five normal unit scripts: predictive routing, body-grid/calibration/selected-hand safety, new body-metrics/framing public API, private nose parallax, eight-way Flow.
- Focused public regression: capture -> JSON -> fresh service restore WITHOUT T-pose, current changed placement/scale/aspect, current nose baseline, tilted torso and different nonzero saved/fresh padding; real commit replaces padding and recapture matches original. No ready before new real measurement; no-frame/stale/duplicate/weak/absent input; one-hand inactive span null; selected wrist pause; atomic invalid schema; retained-invalid capture refusal; source/hand cancellation; clear histories; framing749/750ms expiry; detached deep immutability and no read-side mutation.
- XR parent node --test --test-reporter=spec test/xr-body-metrics.test.js test/xr-equipment-source.test.js test/xr-capture.test.js PASS43/43 after public export changed test to package self-import.
- Root check:jsdoc/imports/components PASS. Root documentation coherence PASS. Both git diff --check PASS.
- Worker npm pack --dry-run FAILED: EROFS/read-only /home/derrick/.npm/_logs. No escalation/workaround or passing package claim. Git-archive source intake remains Integration's existing path.
- No optional fix-removal counterfactual, browser/server/fleet/source build/publication or physical proof claimed.

## Root full-check diagnosis (not a feature-code failure)

### Exact observed failure
Parent npm run check exited1 in check:console: 'Release dependency provenance drifted for @aerobeat/web-content-authoring'. Stack: Vite config -> computeReleaseFingerprint -> readReleaseDependencyProvenance. Console validator line20 creates Vite; configuration fails before line21 listen and line30 chromium.launch. No server/browser/context launched.

### Expected behavior and execution path
A coherent release dependency tuple is required before that build/browser collector can run. npm check reaches validate-playwright-console-noise.js; createViteServer loads vite.config.js, which compares canonical sibling Git HEAD/tree to releaseDependencyPins.

### Root cause and evidence
scripts/release-fingerprint.js pins authoringc35f10937587386b1594b3c981c3fa654c7a23b4/tree9c2fc63c58ff0d4c4ac0e41320607e68ef41134d. Actual canonical sibling HEAD is d5007521baed89561695f39f349fd82b746b4224/tree96e40881f2cc6a2996104d59671f84761a191d9b. This ambient source tuple is not the frozen release tuple. No body-metric code is reached by that failure.

### Alternatives, previous fixes and unknowns
New helper/export failure is contradicted by the specific authoring pin exception and passing public-helper43 tests. No fixes/retries of full check attempted; no release pins were weakened or repinned. Actual new-client runtime behavior remains unknown until Integration's admitted candidate test.

### Reproduction, verification and recommendation
Full npm check reproduces the mismatch on this ambient tree; do NOT rerun because its later stages launch a browser outside this source-only lane. Comparing actual HEAD/tree to declared pins confirms cause. Leave release provenance untouched. Integration should run its actual coherent0.1.4 tuple and bounded first-use/return tests; no frozen/public knee repin for docs/source helpers.

### Compact debugging record
Problem: ambient Root full check unavailable.
Observed symptom: authoring provenance drift during Vite configuration.
Root cause: canonical authoringd500752 != releasepinc35f109.
Evidence: declared pins/source validator path and actual GitHEAD/tree.
Failed approaches: one full check; no speculative fix.
Corrective action: preserve gate/pins; validate native public source APIs independently.
Verification test: input npm test PASS; public XR43/43 PASS; actual tuple build deferred to Integration.
Related components: release-fingerprint.js, vite.config.js, console collector.
Remaining uncertainty: actual integrated014 client/return/runtime proof.

## Prior delivery and boundaries

Old knee/height/guard human acceptance stays open and unchanged. Published knee3be and its independent46file/190protected-response proof are untouched. Height accepted; original driver exit2 retained; no rerun. Guard nativeGreat100 remains strict-mediaFAIL; noR6 without C4. No stale Spark claim/window reuse or release of C4's standing claim. Protect old8d/7e/3be/raw/compiled artifacts and eight foreign untracked files in Root. No new cleanup.
