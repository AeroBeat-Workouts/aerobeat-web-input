// @ts-check

import {
  athleteBodyGrid4x3,
  athleteBodySubgrid8x6,
  calibrationDefaults,
  cameraPreviewToAthlete,
  lossDecisionAnchorNames,
  normalizedPointToGridCell,
  prototypeJudgementDefaults,
  recoveryHoldMs,
  trackingLossHysteresisConsecutiveFails,
  upperBodyAnchorNames
} from "@aerobeat/web-contracts";

import { copyBodyMetricsProfile, isBodyMetricsProfile } from "./body-metrics-profile.js";

/** @typedef {import("./body-metrics-profile.js").AeroBodyMetricsProfile} AeroBodyMetricsProfile */
/** @typedef {Readonly<{schema:"aerobeat/body_framing",version:1,measuredAt:number|null,fresh:boolean,fullBodyVisible:boolean,requiredAnchorNames:readonly string[],visible:Readonly<Record<string,boolean>>,confidence:Readonly<Record<string,number|null>>}>} AeroBodyFramingSnapshot */
/** @typedef {import("@aerobeat/web-contracts").AeroPoseRoutingSample} AeroPoseRoutingSample */
/** @typedef {import("@aerobeat/web-contracts").NormalizedPoseFrame} NormalizedPoseFrame */
/** @typedef {import("@aerobeat/web-contracts").NormalizedPoseLandmark} NormalizedPoseLandmark */
/** @typedef {import("@aerobeat/web-contracts").AeroUpperBodyAnchorName} AeroUpperBodyAnchorName */
/** @typedef {import("@aerobeat/web-contracts").AeroBodyGridAnchorSnapshot} AeroBodyGridAnchorSnapshot */
/** @typedef {import("@aerobeat/web-contracts").AeroBodyGridCellEntry} AeroBodyGridCellEntry */
/** @typedef {import("@aerobeat/web-contracts").AeroGameplayEvidenceSnapshot} AeroGameplayEvidenceSnapshot */
/** @typedef {import("@aerobeat/web-contracts").AeroBoxingAction} AeroBoxingAction */
/** @typedef {import("@aerobeat/web-contracts").AeroMeasuredKneePoseSnapshot} AeroMeasuredKneePoseSnapshot */
/** @typedef {import("@aerobeat/web-contracts").AeroMeasuredKneeLeg} AeroMeasuredKneeLeg */
/** @typedef {import("@aerobeat/web-contracts").AeroCalibratedBounds} AeroCalibratedBounds */

/** @type {"aero.input.body-grid"} */
export const aeroBodyGridServiceId = "aero.input.body-grid";

const internalMeasuredNoseParallaxSymbol = Symbol.for("aerobeat.web-input.internal-measured-nose-parallax");
const minimumParallaxHeadroom = 1e-6;
const measuredKneeLandmarkNames = Object.freeze(["left_hip", "left_knee", "left_ankle", "right_hip", "right_knee", "right_ankle"]);
const calibrationVisibilityNames = Object.freeze([...upperBodyAnchorNames, "left_knee", "right_knee"]);

/**
 * @typedef {Readonly<{
 *   calibrationId: string,
 *   sourceIdentity: string,
 *   measurementTimestampMs: number,
 *   measuredSourceFrameId: string,
 *   xDeflection: number,
 *   yDeflection: number
 * }>} InternalMeasuredNoseParallaxSample
 */

/**
 * @typedef {Readonly<{
 *   schema: "aerobeat/measured_knee_visual_pose",
 *   version: 1,
 *   calibrationId: string,
 *   measuredSourceFrameId: string,
 *   measurementTimestampMs: number,
 *   legs: readonly Readonly<{
 *     side: "left" | "right",
 *     hip: Readonly<{x: number, y: number}>,
 *     knee: Readonly<{x: number, y: number}>,
 *     ankle: Readonly<{x: number, y: number}> | null,
 *     confidence: number
 *   }>[]
 * }>} InternalMeasuredKneeVisualPose
 */

/**
 * @typedef {Object} AeroBodyGridPadding
 * @property {number} left Non-negative fraction of calibrated base width.
 * @property {number} right Non-negative fraction of calibrated base width.
 * @property {number} top Non-negative fraction of calibrated base height.
 * @property {number} bottom Non-negative fraction of calibrated base height.
 */

/**
 * @typedef {Object} AeroBodyGridSampleContext
 * @property {number} [sourceAspectRatio] Source pixel width divided by height.
 * @property {string} [sourceChangeId] Media lifecycle source identity.
 */

/**
 * @typedef {Object} AeroStraightQualificationSnapshot
 * @property {"left" | "right"} hand Athlete hand.
 * @property {number | null} semanticStartTimestampMs Start of uninterrupted measured straight pose.
 * @property {number} semanticDurationMs Current semantic straight duration.
 * @property {boolean} semanticQualified Whether semantic continuity reached 100ms.
 * @property {number | null} spatialStartTimestampMs Start of uninterrupted measured accepted-subcell occupancy.
 * @property {number} spatialDurationMs Current spatial straight duration.
 * @property {boolean} spatialQualified Whether pose plus accepted-subcell occupancy reached 100ms.
 * @property {readonly number[]} acceptedSubcellColumns Accepted 8x6 subcolumns.
 */

/**
 * @typedef {Object} AeroBodyGridServiceSnapshot
 * @property {"aerobeat/body_grid_service_snapshot"} schema Snapshot schema.
 * @property {1} version Snapshot version.
 * @property {"aero.input.body-grid"} serviceId Service ID.
 * @property {number} timestampMs Latest service timestamp.
 * @property {Readonly<Record<string, unknown>>} calibration Public calibration contract plus service display state.
 * @property {Readonly<Record<string, unknown>>} tracking Public tracking-safety contract.
 * @property {readonly AeroBodyGridAnchorSnapshot[]} anchors Latest measured anchors against retained geometry.
 * @property {readonly AeroBodyGridCellEntry[]} entries Entries produced by the latest measurement.
 * @property {AeroGameplayEvidenceSnapshot | null} latestEvidence Latest evidence: the most recent measured frame, or — while `tracking.anchorsFrozen` is true — the held last-measured frame republished under `provenance:"frozen"` with an incrementing `frozenTickId`.
 * @property {InternalMeasuredKneeVisualPose | null} latestKneeVisualPose Current calibrated measured hip/knee geometry for display only; never scoring evidence.
 * @property {number | null} calibratedShoulderWorldY Average T-pose shoulder height projected into judge/world Y; retained with the current calibration generation.
 * @property {Readonly<{activeHand:"left"|"right"|null,requiredAnchorNames:readonly string[],kneesRequired:boolean,measuredAt:number|null,visible:Readonly<Record<string,boolean>>,armsLevel:boolean,elbowsStraight:boolean,validSpan:boolean,qualified:boolean}>} calibrationChecklist Current measured-frame calibration conditions; never scoring evidence.
 * @property {readonly AeroStraightQualificationSnapshot[]} straightQualifications Measured continuity state.
 * @property {boolean} retainedGeometryDimmed Whether retained geometry must be displayed dimmed.
 * @property {boolean} countdownFrozen Whether tracking safety freezes countdown time.
 * @property {string | null} sourceIdentity Current source/mirror/aspect identity.
 * @property {Readonly<{sampleCount: number, latestTargetTimestampMs: number | null}>} predictedDiagnostics Separate non-scoring prediction diagnostics.
 */

/**
 * Measured averaged T-pose spans in projected scene units, not anatomical lengths.
 * @typedef {Object} AeroCalibratedArmMetrics
 * @property {"left" | "right" | null} activeHand Hand requirements at the successful commit, not current selection.
 * @property {number} shoulderWidthWorldUnits Projected distance between measured shoulders.
 * @property {Readonly<{left:number|null,right:number|null}>} shoulderToWristWorldUnits Projected measured spans; inactive one-handed arm is always null.
 */

/**
 * Read-only numerical observation, not restorable calibration or live evidence.
 * Source identity/aspect describe the current source; bounds, baseline, shoulder
 * and arm metrics may be retained from an invalidated generation.
 * @typedef {Object} AeroCalibrationModel
 * @property {"aerobeat/calibration_model"} schema Observation schema.
 * @property {1} version Observation version.
 * @property {number} timestampMs Current service time; reading never advances it.
 * @property {string | null} calibrationId Retained calibration generation, if any.
 * @property {import("@aerobeat/web-contracts").AeroCalibrationState} calibrationState Current calibration state.
 * @property {"measured_t_pose" | "restored_profile" | null} calibrationMethod Origin of the retained generation, not a live evidence claim.
 * @property {import("@aerobeat/web-contracts").AeroReadinessState} readiness Current readiness.
 * @property {string | null} invalidationReason Current invalidation reason.
 * @property {boolean} freshCalibrationRequired Whether a new calibration is required.
 * @property {boolean} retainedGeometryDimmed Whether retained geometry is dim display-only state.
 * @property {string | null} sourceIdentity Current source/mirror/aspect identity; null until connected.
 * @property {number} sourceAspectRatio Current source width/height, initially the configured default.
 * @property {Readonly<AeroCalibratedBounds> | null} bounds Athlete top-left source-normalized bounds, not calibrated-grid coordinates.
 * @property {Readonly<{x:number,y:number}> | null} normalizedNoseBaseline Averaged calibration nose normalized against bounds: X right-positive, Y down-positive; not camera, world or [-1,1] deflection coordinates.
 * @property {number | null} calibratedShoulderWorldY Averaged shoulder in judge/world Y.
 * @property {Readonly<AeroCalibratedArmMetrics> | null} calibratedArmMetrics Committed projected T-pose spans in judge/world scene units, not meters or overhead range of motion.
 * @property {Readonly<import("@aerobeat/web-contracts").AeroGridDescriptor>} grid Body grid.
 * @property {Readonly<import("@aerobeat/web-contracts").AeroGridDescriptor>} subgrid Body subgrid.
 * @property {Readonly<{padding:Readonly<AeroBodyGridPadding>,hysteresisRatio:number,directionHistoryWindowMs:number,directionMinimumMagnitude:number,calibrationDefaults:typeof calibrationDefaults,trackingLossHysteresisConsecutiveFails:number,recoveryHoldMs:number,lossDecisionAnchorNames:readonly AeroUpperBodyAnchorName[],upperBodyAnchorNames:readonly AeroUpperBodyAnchorName[],checkpointFreshnessMs:number,straightQualificationMs:number,straightContinuityGapMs:number,minimumParallaxHeadroom:number,activeHand:"left"|"right"|null,kneeVisibilityRequired:boolean,midGameRecalibrationEnabled:boolean}>} interpretation Actual normalized tuning and calibration/tracking defaults; no prediction or gameplay authority.
 */

/**
 * @typedef {Object} AeroBodyGridService
 * @property {"aero.input.body-grid"} serviceId Service ID.
 * @property {(sample: AeroPoseRoutingSample | NormalizedPoseFrame, context?: AeroBodyGridSampleContext) => AeroBodyGridServiceSnapshot} processPoseSample Process one measured or explicitly predicted sample.
 * @property {(timestampMs: number) => AeroBodyGridServiceSnapshot} advanceTime Detect no-frame tracking loss without inventing pose evidence. While the anchors are frozen, also ticks the held-evidence publication (new frozenTickId) without touching the anchors.
 * @property {(reason?: string) => AeroBodyGridServiceSnapshot} resetCalibration Explicitly invalidate and retain dim geometry pending replacement.
 * @property {(hand:"left" | "right" | null) => AeroBodyGridServiceSnapshot} setActiveHand Select measured arm requirements; changes invalidate calibration and evidence. Null requires both arms.
 * @property {(required:boolean) => AeroBodyGridServiceSnapshot} setKneeVisibilityRequired Restart an in-progress hold when the active calibration mode changes.
 * @property {(timestampMs: number, maximumAgeMs?: number) => AeroGameplayEvidenceSnapshot | null} getFreshEvidence Return current measured evidence only when safe and fresh.
 * @property {() => readonly AeroGameplayEvidenceSnapshot[]} getEvidenceHistory Return bounded immutable measured history.
 * @property {() => Readonly<AeroCalibrationModel>} getCalibrationModel Return a deeply immutable JSON-safe numerical observation without changing snapshots, listeners, clocks or evidence. No import/restore authority.
 * @property {() => AeroBodyMetricsProfile | null} captureBodyMetrics Capture only a current valid committed generation.
 * @property {(profile:unknown) => AeroBodyGridServiceSnapshot} restoreBodyMetrics Validate and request restore on the next current measured torso/required-arm frame; throws atomically for invalid/incompatible input.
 * @property {() => AeroBodyFramingSnapshot} getFramingSnapshot Read measured full-body landmark visibility only, independent of gameplay gates.
 * @property {() => AeroBodyGridServiceSnapshot} getSnapshot Return latest immutable snapshot.
 * @property {(listener: (snapshot: AeroBodyGridServiceSnapshot) => void) => () => void} subscribe Subscribe to immutable snapshots.
 * @property {() => void} destroy Destroy session-only state and subscribers.
 */

/** @typedef {{semanticStart: number | null, semanticLast: number | null, spatialStart: number | null, spatialLast: number | null}} StraightState */
/** @typedef {{point: {x: number, y: number} | null, cell: import("@aerobeat/web-contracts").AeroGridCellRef | null, subcell: import("@aerobeat/web-contracts").AeroGridCellRef | null}} AnchorHistory */
/** @typedef {{timestampMs: number, x: number, y: number}} WristMotionPoint */

let bodyGridInstanceSequence = 0;

/**
 * Create one session-only calibrated body-grid service per game instance.
 *
 * @param {{
 *   sourceAspectRatio?: number,
 *   padding?: Partial<AeroBodyGridPadding>,
 *   hysteresisRatio?: number,
 *   historyCapacity?: number,
 *   directionHistoryWindowMs?: number,
 *   directionMinimumMagnitude?: number,
 *   calibrationIdPrefix?: string,
 *   onListenerError?: (error: unknown) => void
 * }} [options] Service options.
 * @returns {AeroBodyGridService} Service.
 */
export function createAeroBodyGridService(options = {}) {
  const defaultAspect = positive(options.sourceAspectRatio, 16 / 9);
  let padding = normalizePadding(options.padding);
  /** @type {AeroBodyMetricsProfile | null} */
  let pendingRestore = null;
  /** @type {Map<string, NormalizedPoseLandmark> | null} */
  let framingLandmarks = null;
  /** @type {number | null} */
  let framingMeasuredAt = null;
  const hysteresisRatio = bounded(options.hysteresisRatio, 0.025, 0, 0.2);
  const historyCapacity = Math.max(8, Math.trunc(positive(options.historyCapacity, 120)));
  const directionHistoryWindowMs = bounded(options.directionHistoryWindowMs, 180, 40, 500);
  const directionMinimumMagnitude = bounded(options.directionMinimumMagnitude, 0.12, 0.01, 2);
  const instanceId = options.calibrationIdPrefix ?? `body-grid-${++bodyGridInstanceSequence}`;
  const onListenerError = typeof options.onListenerError === "function" ? options.onListenerError : null;
  /** @type {Set<(snapshot: AeroBodyGridServiceSnapshot) => void>} */
  const listeners = new Set();
  /** @type {AeroGameplayEvidenceSnapshot[]} */
  const evidenceHistory = [];
  /** @type {Map<AeroUpperBodyAnchorName, AnchorHistory>} */
  const anchorHistory = new Map();
  /** @type {Map<"left" | "right", WristMotionPoint[]>} */
  const wristMotionHistories = new Map([
    ["left", []],
    ["right", []]
  ]);
  /** @type {Map<"left" | "right", StraightState>} */
  const straightStates = new Map([
    ["left", emptyStraightState()],
    ["right", emptyStraightState()]
  ]);
  /** @type {NormalizedPoseLandmark[][]} */
  let holdFrames = [];
  let holdStartedAt = /** @type {number | null} */ (null);
  let cooldownUntil = 0;
  let releaseObserved = true;
  // Set by a commit that satisfied the fresh-calibration requirement (a recovery
  // recalibration or the initial T-pose). It tells the cooldown/release gates that
  // countdown readiness is allowed while that commit's T-pose is still physically
  // held. A plain held-pose RE-FIRE does NOT set it: that generation must stay
  // calibration-required until a real non-T-pose frame observes release.
  let recoveryReleaseSatisfied = false;
  let calibrationSequence = 0;
  /** @type {"measured_t_pose" | "restored_profile" | null} */
  let calibrationMethod = null;
  let calibrationId = /** @type {string | null} */ (null);
  let bounds = /** @type {AeroCalibratedBounds | null} */ (null);
  let calibratedShoulderWorldY = /** @type {number | null} */ (null);
  let calibratedArmMetrics = /** @type {Readonly<AeroCalibratedArmMetrics> | null} */ (null);
  let baselineNose = /** @type {{x: number, y: number} | null} */ (null);
  let calibrationState = /** @type {import("@aerobeat/web-contracts").AeroCalibrationState} */ ("uncalibrated");
  let readiness = /** @type {import("@aerobeat/web-contracts").AeroReadinessState} */ ("calibration_required");
  let invalidationReason = /** @type {string | null} */ (null);
  let sourceIdentity = /** @type {string | null} */ (null);
  let sourceAspect = defaultAspect;
  let timestampMs = 0;
  let lossStartedAt = /** @type {number | null} */ (null);
  let lossConsecutiveFails = 0;
  let lastMeasuredAt = /** @type {number | null} */ (null);
  let lastMeasuredSourceFrameKey = /** @type {string | null} */ (null);
  let lossDurationMs = 0;
  // 0.0.60 F4 anchor freeze (calibrated mid-run loss): the session keeps
  // playing, anchors hold their last positions, and the last measured frame is
  // republished as provenance:"frozen" evidence with a per-tick identity.
  let anchorsFrozen = false;
  let frozenTickId = 0;
  let heldEvidence = /** @type {AeroGameplayEvidenceSnapshot | null} */ (null);
  /** Loss-decision anchors currently below requiredConfidence (drives the per-marker dim). */
  let degradedAnchors = /** @type {AeroUpperBodyAnchorName[]} */ ([]);
  let recoveryHoldStartedAt = /** @type {number | null} */ (null);
  let recoveryHoldElapsedMs = 0;
  let recoveryInProgress = false;
  // Partial auto-recovery is a post-loss exit path, never the initial setup:
  // it only runs once this service has actually published calibration bounds.
  let recoveryArmed = false;
  /** Alias for the contracts constant; the local accumulator is named after its semantics. */
  const recoveryHoldMsContract = recoveryHoldMs;
  let allRequiredAnchorsVisible = false;
  let kneeVisibilityRequired = false;
  /** @type {"left" | "right" | null} */
  let activeHand = null;
  const requiredUpperBodyNames = () => activeHand === null ? upperBodyAnchorNames : selectedArmAnchorNames(activeHand);
  const requiredLossNames = () => activeHand === null ? lossDecisionAnchorNames : selectedArmAnchorNames(activeHand);
  let calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
  let trackingPaused = false;
  let freshCalibrationRequired = true;
  // Mid-game T-pose recalibration gesture gate. The assembly disables this while
  // the session is in active gameplay (playing/countdown) so a T-pose held during
  // a move never commits a new calibration generation (which would mint a fresh
  // calibrationId, force the coordinator to pause, and run the resume countdown).
  // Initial calibration (bounds null) and pause-screen / recovery recalibration
  // (freshCalibrationRequired or trackingPaused) are unaffected by this gate.
  let midGameRecalibrationEnabled = true;
  let calibrationCaptureEnabled = true;
  let latestEvidence = /** @type {AeroGameplayEvidenceSnapshot | null} */ (null);
  let latestKneeVisualPose = /** @type {InternalMeasuredKneeVisualPose | null} */ (null);
  /** @type {AeroBodyGridAnchorSnapshot[]} */
  let latestAnchors = [];
  /** @type {AeroBodyGridCellEntry[]} */
  let latestEntries = [];
  let predictedSampleCount = 0;
  let latestPredictedTimestamp = /** @type {number | null} */ (null);
  let latestMeasuredNoseParallax = /** @type {InternalMeasuredNoseParallaxSample | null} */ (null);
  let destroyed = false;
  let latestSnapshot = buildSnapshot();

  /** @returns {AeroBodyGridServiceSnapshot} */
  function buildSnapshot() {
    const holdProgressMs = holdStartedAt === null ? 0 : Math.min(calibrationDefaults.holdDurationMs, Math.max(0, timestampMs - holdStartedAt));
    const cooldownRemainingMs = Math.max(0, cooldownUntil - timestampMs);
    const calibration = {
      schema: "aerobeat/calibration_snapshot",
      version: 1,
      state: destroyed ? "invalidated" : calibrationState,
      readiness: destroyed ? "destroyed" : readiness,
      calibrationId,
      timestampMs,
      holdDurationMs: calibrationDefaults.holdDurationMs,
      holdProgressMs,
      cooldownRemainingMs,
      releaseRequired: !releaseObserved,
      bounds,
      grid: athleteBodyGrid4x3,
      subgrid: athleteBodySubgrid8x6,
      invalidationReason
    };
    const tracking = {
      schema: "aerobeat/tracking_safety_snapshot",
      version: 1,
      timestampMs,
      lossThresholdMs: calibrationDefaults.trackingLossPauseMs,
      lossDurationMs,
      allRequiredAnchorsVisible,
      gameplayPaused: trackingPaused,
      freshCalibrationRequired,
      anchorsFrozen,
      degradedAnchors: [...degradedAnchors],
      recoveryInProgress
    };
    return deepFreeze({
      schema: "aerobeat/body_grid_service_snapshot",
      version: 1,
      serviceId: aeroBodyGridServiceId,
      timestampMs,
      calibration,
      tracking,
      anchors: latestAnchors,
      entries: latestEntries,
      latestEvidence,
      latestKneeVisualPose,
      calibratedShoulderWorldY,
      calibrationChecklist,
      straightQualifications: qualificationSnapshots(timestampMs, straightStates),
      retainedGeometryDimmed: bounds !== null && (freshCalibrationRequired || calibrationState === "recalibrating" || calibrationState === "tracking_lost" || calibrationState === "invalidated"),
      countdownFrozen: trackingPaused,
      sourceIdentity,
      predictedDiagnostics: {
        sampleCount: predictedSampleCount,
        latestTargetTimestampMs: latestPredictedTimestamp
      }
    });
  }

  /** @returns {AeroBodyGridServiceSnapshot} */
  function publish() {
    latestSnapshot = buildSnapshot();
    for (const listener of [...listeners]) {
      notifyListener(listener, latestSnapshot);
    }
    return latestSnapshot;
  }

  /** @param {(snapshot: AeroBodyGridServiceSnapshot) => void} listener @param {AeroBodyGridServiceSnapshot} snapshot */
  function notifyListener(listener, snapshot) {
    try {
      listener(snapshot);
    } catch (error) {
      if (onListenerError !== null) {
        try {
          onListenerError(error);
        } catch {
          // Observer diagnostics must not break calibrated input processing.
        }
      }
    }
  }

  /**
   * Full calibration invalidation: source change, manual reset, uncalibrated
   * tracking loss, or loss of the selected scoring wrist. Other calibrated
   * mid-run loss uses enterTrackingFreeze and retains its held geometry.
   *
   * @param {string} reason
   */
  function invalidateCalibration(reason) {
    pendingRestore = null;
    framingLandmarks = null;
    framingMeasuredAt = null;
    calibrationState = reason === "tracking_lost" ? "tracking_lost" : "invalidated";
    readiness = reason === "tracking_lost" ? "paused_tracking" : "calibration_required";
    invalidationReason = reason;
    freshCalibrationRequired = true;
    latestEvidence = null;
    latestKneeVisualPose = null;
    latestEntries = [];
    latestMeasuredNoseParallax = null;
    holdStartedAt = null;
    holdFrames = [];
    releaseObserved = true;
    recoveryReleaseSatisfied = false;
    cooldownUntil = 0;
    // Partial auto-recovery is only for tracking losses: the player was lost
    // mid-song and the same calibration bounds are still valid. Source changes,
    // badge resets, and other invalidations require a full T-pose recalibration
    // because the geometry itself has changed.
    recoveryArmed = reason === "tracking_lost" && bounds !== null;
    // A full invalidation voids any in-flight anchor freeze (the held frame
    // belonged to a calibration generation that is going away).
    anchorsFrozen = false;
    frozenTickId = 0;
    degradedAnchors = [];
    heldEvidence = null;
    resetLossAndRecoveryClocks();
    resetMeasuredHistories();
  }

  /**
   * Enter the anchor freeze (0.0.60 F4, calibrated mid-run loss). Consequence
   * of the tracking-loss gate CHANGES from pause to freeze when calibrated:
   * - readiness stays "countdown"; trackingPaused and freshCalibrationRequired
   *   stay false; the calibration generation and bounds are untouched;
   * - latestAnchors and the held frame keep the last measured positions, so
   *   the markers freeze at their last location;
   * - calibrationState reads "tracking_lost" so the grid's retained-geometry
   *   debug dim applies, while the per-marker dim reads degradedAnchors;
   * - the last measured frame is republished as provenance:"frozen" evidence
   *   on every subsequent tick, so scoring stays live on the held positions.
   *
   * The degraded set comes from the caller: a failing measured sample
   * already refreshed it from the current frame's confidences, a no-frame
   * trigger keeps the last measured set, and an empty set (player absent,
   * nothing below-gate on record) counts every loss-decision anchor as
   * degraded.
   */
  function enterTrackingFreeze() {
    latestKneeVisualPose = null;
    anchorsFrozen = true;
    frozenTickId = 0;
    calibrationState = "tracking_lost";
    // Markers freeze at their last position: the failing frame that tripped
    // the gate (or the preceding failing frames) already left invalid anchor
    // entries in the live list, so restore the held frame's anchors for the
    // published snapshot. The held anchor snapshots are the byte-identical
    // objects the good frame originally published.
    if (heldEvidence !== null) {
      latestAnchors = heldEvidence.anchors;
    }
    if (degradedAnchors.length === 0) {
      degradedAnchors = [...requiredLossNames()];
    }
  }

  /**
   * Exit the anchor freeze on the first passing sample (all loss-decision
   * anchors back above the gate): normal measured frames resume on the very
   * next good frame — no hold, no gesture, no T-pose. updateCalibration then
   * reconciles the calibration state (restoring "cooldown" if the
   * post-calibration window is still open).
   */
  function clearTrackingFreeze() {
    anchorsFrozen = false;
    frozenTickId = 0;
    degradedAnchors = [];
    calibrationState = "calibrated";
    readiness = "countdown";
  }

  /**
   * Republish the held last-measured frame as the latest evidence under a
   * fresh per-tick identity. The held position data, calibrationId,
   * measuredSourceFrameId, and measurementTimestampMs stay byte-identical to
   * the last measured frame (a frozen frame is never a re-stamped measured
   * frame); only frozenTickId advances, so every frozen publication is a
   * distinct per-tick identity the coordinator can re-evaluate new events
   * against. Frozen frames carry no new semantic or motion evidence, and
   * they never enter the measured evidence history.
   */
  function publishFrozenEvidence() {
    latestKneeVisualPose = null;
    if (heldEvidence === null || calibrationId === null) {
      return;
    }
    frozenTickId += 1;
    latestEvidence = deepFreeze({
      schema: "aerobeat/gameplay_evidence_snapshot",
      version: 1,
      calibrationId,
      measuredSourceFrameId: heldEvidence.measuredSourceFrameId,
      measurementTimestampMs: heldEvidence.measurementTimestampMs,
      provenance: "frozen",
      frozenTickId,
      activeBoxingActions: [],
      anchors: heldEvidence.anchors,
      entries: []
    });
  }

  /**
   * The tracking-loss gate has tripped. Losing the selected scoring wrist
   * pauses and invalidates scoring even with calibrated bounds/held evidence.
   * Other calibrated losses freeze; absent bounds/evidence use the existing
   * full-pause + fresh-calibration path.
   *
   * @param {number} sampleTimestamp
   */
  function triggerTrackingPause(sampleTimestamp) {
    timestampMs = Math.max(timestampMs, sampleTimestamp);
    lossDurationMs = Math.max(calibrationDefaults.trackingLossPauseMs, lossDurationMs);
    // The chosen wrist is the player's only scoring hand: losing it must
    // pause, even with other joints visible. Torso/elbow-only and default
    // two-hand losses retain their existing freeze behavior.
    const selectedInputLost = activeHand !== null && (
      degradedAnchors.includes(`${activeHand}_wrist`) ||
      (lastMeasuredAt !== null && sampleTimestamp - lastMeasuredAt >= calibrationDefaults.trackingLossPauseMs)
    );
    if (bounds === null || heldEvidence === null || selectedInputLost) {
      trackingPaused = true;
      // A reset/source change has already required a new T-pose. A subsequent
      // camera gap must not relabel it as ordinary loss and arm partial recovery
      // against the retained (but invalidated) calibration bounds.
      if (freshCalibrationRequired && invalidationReason !== null && invalidationReason !== "tracking_lost") {
        resetLossAndRecoveryClocks();
        return;
      }
      invalidateCalibration("tracking_lost");
      return;
    }
    if (anchorsFrozen) {
      // Already frozen: the gate stays latched and the loss window keeps
      // counting; the per-tick republish happens at the publish sites.
      return;
    }
    enterTrackingFreeze();
  }

  /** Resets both loss and recovery hysteresis clocks. */
  function resetLossAndRecoveryClocks() {
    lossStartedAt = null;
    lossConsecutiveFails = 0;
    lossDurationMs = 0;
    recoveryHoldStartedAt = null;
    recoveryHoldElapsedMs = 0;
    recoveryInProgress = false;
  }

  /** @param {number} sampleTimestamp */
  function commitTrackingRecovery(sampleTimestamp) {
    // Partial auto-recovery: anchors are visible and stable, so clear the
    // recalibration requirement WITHOUT minting a new calibrationId. Bounds stay
    // byte-identical; the invalidated-ID guard in the coordinator keeps this
    // recovery from silently resuming on the old calibration. Only reachable
    // while already calibrated (bounds non-null), so committed bounds never change.
    freshCalibrationRequired = false;
    trackingPaused = false;
    calibrationState = "calibrated";
    readiness = "countdown";
    invalidationReason = null;
    holdStartedAt = null;
    holdFrames = [];
    resetLossAndRecoveryClocks();
  }

  /** @param {AeroPoseRoutingSample | NormalizedPoseFrame} input @param {AeroBodyGridSampleContext} context */
  function processPoseSample(input, context = {}) {
    if (destroyed) {
      return latestSnapshot;
    }
    const sample = normalizeSample(input);
    if (sample === null) {
      latestMeasuredNoseParallax = null;
      if (latestKneeVisualPose !== null) {
        latestKneeVisualPose = null;
        return publish();
      }
      return latestSnapshot;
    }
    if (sample.provenance === "predicted") {
      latestKneeVisualPose = null;
      predictedSampleCount += 1;
      latestPredictedTimestamp = sample.targetTimestampMs;
      return publish();
    }
    if (lastMeasuredAt !== null && sample.measurementTimestampMs < lastMeasuredAt) {
      latestMeasuredNoseParallax = null;
      resetWristMotionHistories();
      if (latestKneeVisualPose !== null) {
        latestKneeVisualPose = null;
        return publish();
      }
      return latestSnapshot;
    }
    if (
      (lastMeasuredAt !== null && sample.measurementTimestampMs === lastMeasuredAt) ||
      `${sample.sourceId}\u0000${sample.measuredSourceFrameId}` === lastMeasuredSourceFrameKey
    ) {
      latestMeasuredNoseParallax = null;
      if (latestKneeVisualPose !== null) {
        latestKneeVisualPose = null;
        return publish();
      }
      return latestSnapshot;
    }
    if (lastMeasuredAt !== null && sample.measurementTimestampMs - lastMeasuredAt >= calibrationDefaults.trackingLossPauseMs) {
      // A full silent window counts as the required consecutive misses, so
      // the loss clock latches immediately without inventing intermediate samples.
      lossConsecutiveFails = trackingLossHysteresisConsecutiveFails;
      lossStartedAt = lastMeasuredAt;
      lossDurationMs = sample.measurementTimestampMs - lastMeasuredAt;
      triggerTrackingPause(sample.measurementTimestampMs);
    }
    timestampMs = Math.max(timestampMs, sample.measurementTimestampMs);
    lastMeasuredAt = sample.measurementTimestampMs;
    lastMeasuredSourceFrameKey = `${sample.sourceId}\u0000${sample.measuredSourceFrameId}`;
    const nextAspect = positive(context.sourceAspectRatio, sourceAspect);
    const nextSourceIdentity = `media:${context.sourceChangeId ?? ""}|pose:${sample.sourceId}|mirror:${sample.mirrored ? "1" : "0"}|aspect:${nextAspect}`;
    if (sourceIdentity === null) {
      sourceIdentity = nextSourceIdentity;
      sourceAspect = nextAspect;
    } else if (sourceIdentity !== nextSourceIdentity) {
      sourceIdentity = nextSourceIdentity;
      sourceAspect = nextAspect;
      trackingPaused = calibrationId !== null;
      invalidateCalibration("source_changed");
    }

    const landmarks = measuredLandmarkMap(sample);
    framingLandmarks = new Map([...landmarks].map(([name, point]) => [name, { ...point }]));
    framingMeasuredAt = sample.measurementTimestampMs;
    calibrationChecklist = calibrationStatus(landmarks, kneeVisibilityRequired, sample.measurementTimestampMs, activeHand);
    const lossAnchorsVisible = requiredLossNames().every((name) => (landmarks.get(name)?.confidence ?? 0) >= calibrationDefaults.requiredConfidence);
    allRequiredAnchorsVisible = lossAnchorsVisible && requiredUpperBodyNames().every((name) => (landmarks.get(name)?.confidence ?? 0) >= calibrationDefaults.requiredConfidence);
    if (lossAnchorsVisible) {
      // Passing sample: reset the consecutive-fail counter and the 750 ms clock.
      lossStartedAt = null;
      lossConsecutiveFails = 0;
      lossDurationMs = 0;
      degradedAnchors = [];
      if (anchorsFrozen) {
        // 0.0.60 F4: the very next good frame clears the anchor freeze — no
        // hold, no gesture, no T-pose. Normal measured frames resume from
        // this sample.
        clearTrackingFreeze();
      } else if (freshCalibrationRequired && recoveryArmed) {
        updateRecoveryHold(sample.measurementTimestampMs);
      }
    } else {
      // The per-anchor degraded set tracks the latest measured frame even
      // before the freeze latches, so the per-marker dim shows the dropout
      // as it happens; an anchor leaves the set when it passes again.
      degradedAnchors = degradedSetFromLandmarks(landmarks, requiredLossNames());
      lossConsecutiveFails += 1;
      lossStartedAt ??= sample.measurementTimestampMs;
      lossDurationMs = Math.max(0, sample.measurementTimestampMs - lossStartedAt);
      latestEntries = [];
      resetWristMotionHistories();
      resetRecoveryHold();
      // The loss clock only starts accumulating after the hysteresis latch:
      // a single dropped frame can never trip the pause window.
      if (lossConsecutiveFails >= trackingLossHysteresisConsecutiveFails) {
        if (lossDurationMs >= calibrationDefaults.trackingLossPauseMs) {
          triggerTrackingPause(sample.measurementTimestampMs);
        }
      }
    }

    let restoredThisFrame = false;
    if (pendingRestore !== null) {
      // A request is not a qualified T-pose hold. Only a new, current, real
      // required upper-body measurement can give the saved proportions placement.
      // Inference may arrive after an idle tick: use the existing freshness
      // window without changing either the measurement or monotonic clock.
      const measurementAgeMs = timestampMs - sample.measurementTimestampMs;
      if (allRequiredAnchorsVisible && measurementAgeMs >= 0 &&
          measurementAgeMs < calibrationDefaults.trackingLossPauseMs) {
        const geometry = restoredGeometry(landmarks, sourceAspect, pendingRestore);
        if (geometry !== null) {
          const profile = pendingRestore;
          padding = { ...profile.padding };
          bounds = geometry.bounds;
          baselineNose = geometry.nose;
          calibratedShoulderWorldY = 2.5 - 3 * geometry.normalizedShoulderY;
          calibratedArmMetrics = deepFreeze({ activeHand,
            shoulderWidthWorldUnits: profile.shoulderWidthWorldUnits,
            shoulderToWristWorldUnits: {
              left: activeHand === "right" ? null : profile.shoulderToWristWorldUnits.left,
              right: activeHand === "left" ? null : profile.shoulderToWristWorldUnits.right
            } });
          calibrationId = `${instanceId}-${++calibrationSequence}`;
          calibrationMethod = "restored_profile";
          pendingRestore = null;
          invalidationReason = null;
          freshCalibrationRequired = false;
          trackingPaused = false;
          calibrationState = "calibrated";
          readiness = "countdown";
          recoveryArmed = false;
          resetLossAndRecoveryClocks();
          resetMeasuredHistories();
          restoredThisFrame = true;
        }
      }
    }
    if (!restoredThisFrame) {
      // An outstanding profile request must not starve normal measured T-pose
      // calibration when this frame cannot place the saved geometry.
      updateCalibration(sample, landmarks);
    }
    if (calibrationId !== null && bounds !== null) {
      mapMeasuredAnchors(sample, landmarks);
    } else {
      latestAnchors = [];
      latestEntries = [];
    }
    return publish();
  }

  /** @param {number} sampleTimestamp */
  function updateRecoveryHold(sampleTimestamp) {
    // Partial auto-recovery accumulates measured time while the loss-decision
    // anchors stay visible; the same hysteresis discipline applies, so any
    // failed sample restarts the hold from zero.
    if (recoveryHoldStartedAt === null) {
      recoveryHoldStartedAt = sampleTimestamp;
    }
    recoveryHoldElapsedMs = sampleTimestamp - recoveryHoldStartedAt;
    recoveryInProgress = true;
    if (recoveryHoldElapsedMs >= recoveryHoldMsContract) {
      commitTrackingRecovery(sampleTimestamp);
    }
  }

  function resetRecoveryHold() {
    recoveryHoldStartedAt = null;
    recoveryHoldElapsedMs = 0;
    recoveryInProgress = false;
  }

  /** @param {AeroPoseRoutingSample} sample @param {Map<string, NormalizedPoseLandmark>} landmarks */
  function updateCalibration(sample, landmarks) {
    const ordinaryHealthyRefire = calibrationId !== null && bounds !== null && !freshCalibrationRequired && !trackingPaused;
    // A mid-game T-pose recalibration gesture is suppressed while the session is
    // in active gameplay (the assembly disables midGameRecalibrationEnabled).
    // Only the initial calibration and pause-screen / recovery recalibration
    // remain active, so a T-pose held during a move no longer commits a new
    // calibration generation that would pause the game.
    const midGameGestureBlocked = ordinaryHealthyRefire && !midGameRecalibrationEnabled;
    const poseQualified = !midGameGestureBlocked && calibrationChecklist.qualified &&
      (!ordinaryHealthyRefire || wristsInsideCalibratedBounds(landmarks, bounds, activeHand));
    // Permission gates measurement, not the real checklist/Pause or pose release.
    const qualified = calibrationCaptureEnabled && poseQualified;
    if (calibrationId !== null && !releaseObserved && !poseQualified) {
      releaseObserved = true;
      recoveryReleaseSatisfied = false;
    }
    if (calibrationId !== null && timestampMs < cooldownUntil) {
      calibrationState = "cooldown";
      // The current window's own commit decides its readiness:
      //   • recovery/initial commit (fresh was required): the player IS in the
      //     holding pose at commit time, so the release is implied and readiness
      //     becomes countdown immediately — otherwise the fresh generation can
      //     never reach countdown and the session cannot resume gameplay (the
      //     input side of the D1 recovery seam reds);
      //   • held-pose RE-FIRE commit (fresh already cleared): the release is NOT
      //     yet observed for the new window, so readiness stays
      //     calibration_required until a real standing frame is seen — the
      //     player must physically release the T-pose.
      // In both cases the persisted commit context, not freshCalibrationRequired
      // (which the commit clears), decides whether held frames may report countdown.
      readiness = trackingPaused
        ? "paused_tracking"
        : (releaseObserved || recoveryReleaseSatisfied ? "countdown" : "calibration_required");
      return;
    }
    if (calibrationId !== null && !releaseObserved) {
      calibrationState = "cooldown";
      readiness = trackingPaused
        ? "paused_tracking"
        : (recoveryReleaseSatisfied ? "countdown" : "calibration_required");
      return;
    }
    if (calibrationId !== null && !freshCalibrationRequired && !qualified) {
      // Keep the post-loss auto-recovery state (calibrated/countdown) intact;
      // only reconcile a cooldown or plain calibrated state here.
      if (!trackingPaused && (calibrationState === "cooldown" || calibrationState === "calibrated")) {
        calibrationState = "calibrated";
        readiness = "countdown";
      } else if (calibrationState === "recalibrating") {
        // 0.0.60 W6 (in0o): this non-hold frame interrupted an in-progress
        // mid-song recalibration hold; cancel the incomplete hold and
        // reconcile back to the healthy state the player left (the bounds
        // are still valid — the aborted hold committed nothing).
        holdStartedAt = null;
        holdFrames = [];
        calibrationState = "calibrated";
        readiness = "countdown";
      }
      return;
    }
    if (!qualified) {
      holdStartedAt = null;
      holdFrames = [];
      if (freshCalibrationRequired) {
        calibrationState = trackingPaused && !allRequiredAnchorsVisible
          ? "tracking_lost"
          : bounds === null ? "uncalibrated" : "recalibrating";
        readiness = trackingPaused ? "paused_tracking" : "calibration_required";
      }
      return;
    }
    if (holdStartedAt === null) {
      holdStartedAt = sample.measurementTimestampMs;
      holdFrames = [];
    }
    holdFrames.push([...landmarks.values()].map((item) => ({ ...item })));
    calibrationState = bounds === null ? "holding" : "recalibrating";
    readiness = trackingPaused ? "paused_tracking" : "calibration_required";
    if (sample.measurementTimestampMs - holdStartedAt < calibrationDefaults.holdDurationMs) {
      return;
    }
    const averaged = averageLandmarks(holdFrames);
    const nextGeometry = calibratedGeometry(averaged, sourceAspect, padding, activeHand);
    if (nextGeometry === null) {
      holdStartedAt = null;
      holdFrames = [];
      invalidationReason = "invalid_calibration_geometry";
      return;
    }
    // The cooldown/release gate distinguishes two commits:
    //   • RECOVERY/initial — freshCalibrationRequired is true at commit time:
    //     the service was in a recalibrating/holding state, so the holding pose
    //     IS currently being held and the player's release from it is implied by
    //     the commit itself (the next scored standing frame follows). The gate
    //     must not re-arm on frames of the same held pose — readiness has to be
    //     countdown immediately, or the fresh generation can never resume (the
    //     input side of the D1 recovery seam reds).
    //   • HELD-POSE RE-FIRE — fresh already false: a second T-pose hold completed
    //     inside the previous generation's cooldown window. There the release
    //     observation genuinely remains outstanding, readiness stays
    //     calibration_required through the new cooldown, and the player must
    //     physically release before the refired generation counts.
    recoveryReleaseSatisfied = freshCalibrationRequired;
    calibrationSequence += 1;
    const priorCalibrationId = calibrationId;
    calibrationId = `${instanceId}-${calibrationSequence}`;
    calibrationMethod = "measured_t_pose";
    pendingRestore = null;
    // A committed recalibration replaces the evidence stream: any latestEvidence
    // still published belongs to the PREVIOUS calibration generation (a loss or
    // source change keeps the last measured frame alive until it is explicitly
    // cleared). Keeping it would hand the coordinator a snapshot whose evidence
    // identity contradicts its own calibration, and the coordinator's contract
    // rejection then freezes the whole session. Drop the stale frame; the very
    // next scored standing frame re-adopts the new geometry through
    // mapMeasuredAnchors (bounds are live by that point).
    if (priorCalibrationId !== null && latestEvidence !== null) {
      latestEvidence = null;
      resetStraightStates();
    }
    bounds = nextGeometry.bounds;
    calibratedShoulderWorldY = 2.5 - 3 * nextGeometry.normalizedShoulderY;
    calibratedArmMetrics = deepFreeze(nextGeometry.armMetrics);
    baselineNose = nextGeometry.nose;
    invalidationReason = null;
    freshCalibrationRequired = false;
    trackingPaused = false;
    calibrationState = "cooldown";
    readiness = recoveryReleaseSatisfied ? "countdown" : "calibration_required";
    releaseObserved = false;
    cooldownUntil = sample.measurementTimestampMs + calibrationDefaults.cooldownDurationMs;
    holdStartedAt = null;
    holdFrames = [];
    resetMeasuredHistories();
  }

  /** @param {AeroPoseRoutingSample} sample @param {Map<string, NormalizedPoseLandmark>} landmarks */
  function mapMeasuredAnchors(sample, landmarks) {
    latestMeasuredNoseParallax = null;
    if (calibrationId === null || bounds === null) {
      return;
    }
    const scoringValid = allRequiredAnchorsVisible && !trackingPaused && !freshCalibrationRequired;
    latestKneeVisualPose = null;
    /** @type {AeroBodyGridAnchorSnapshot[]} */
    const anchors = [];
    /** @type {AeroBodyGridCellEntry[]} */
    const entries = [];
    /** @type {Map<AeroUpperBodyAnchorName, AeroBodyGridAnchorSnapshot>} */
    const byName = new Map();
    if (scoringValid) {
      recordWristMotionSamples(sample.measurementTimestampMs, landmarks, bounds);
    } else {
      resetWristMotionHistories();
    }
    for (const name of upperBodyAnchorNames) {
      const landmark = landmarks.get(name);
      if (!landmark) {
        continue;
      }
      const athlete = cameraPreviewToAthlete(landmark);
      const raw = normalizeAgainstBounds(athlete, bounds);
      const history = anchorHistory.get(name) ?? { point: null, cell: null, subcell: null };
      const signalValid = scoringValid && landmark.confidence >= calibrationDefaults.requiredConfidence;
      const cell = signalValid ? hystereticGridCell(raw, athleteBodyGrid4x3, history.cell, hysteresisRatio) : null;
      const subcell = signalValid ? hystereticGridCell(raw, athleteBodySubgrid8x6, history.subcell, hysteresisRatio) : null;
      const inGrid = signalValid && normalizedPointToGridCell(raw, athleteBodyGrid4x3) !== null;
      // D1(b): off-grid anchors are now staged — valid follows signal validity
      // (scoringValid + confidence gate) with finite raw x/y, so the app keeps
      // rendering and tracking the marker and its equipment outside the
      // calibrated grid. cell/subcell stay gated on inGrid, so an off-grid
      // point can never occupy a grid cell or produce a scoring entry.
      const anchor = /** @type {AeroBodyGridAnchorSnapshot} */ ({
        schema: "aerobeat/body_grid_anchor_snapshot",
        version: 1,
        anchor: name,
        calibrationId,
        measurementTimestampMs: sample.measurementTimestampMs,
        valid: signalValid,
        confidence: clamp01(landmark.confidence),
        rawX: raw.x,
        rawY: raw.y,
        x: signalValid ? raw.x : null,
        y: signalValid ? raw.y : null,
        cell: inGrid ? cell?.id ?? null : null,
        subcell: inGrid ? subcell?.id ?? null : null
      });
      anchors.push(anchor);
      byName.set(name, anchor);
      if ((name === "nose" || name === "left_wrist" || name === "right_wrist") && inGrid && history.cell !== null && cell !== null && history.cell.id !== cell.id && history.point !== null) {
        const direction = name === "nose"
          ? cardinalDirection(history.point, raw)
          : rollingWristDirection(name === "left_wrist" ? "left" : "right", sample.measurementTimestampMs);
        const entry = {
          schema: /** @type {const} */ ("aerobeat/body_grid_cell_entry"),
          version: /** @type {const} */ (1),
          anchor: name,
          calibrationId,
          measurementTimestampMs: sample.measurementTimestampMs,
          fromCell: history.cell.id,
          toCell: cell.id
        };
        entries.push(direction === null
          ? { ...entry, provenance: "measured" }
          : { ...entry, direction, provenance: "measured" });
      }
      anchorHistory.set(name, {
        point: inGrid ? raw : null,
        cell: inGrid ? cell : null,
        subcell: inGrid ? subcell : null
      });
    }
    if (anchorsFrozen) {
      // Freeze: failing/absent frames never clobber the held anchors or
      // positions. Republish the held frame under a fresh per-tick identity
      // so the coordinator keeps re-evaluating new events against it.
      publishFrozenEvidence();
      return;
    }
    latestAnchors = anchors;
    latestEntries = entries;
    if (scoringValid) {
      // A passing frame ends both the latched freeze and the provisional
      // pre-latch hold; only the next loss window may reuse frozen tick IDs.
      frozenTickId = 0;
      latestMeasuredNoseParallax = measuredNoseParallaxSample(sample, landmarks.get("nose"));
    }
    if (!scoringValid) {
      resetStraightStates();
      if (!trackingPaused && !freshCalibrationRequired && heldEvidence !== null) {
        // Low-confidence measured frames are not scoring measurements. Hold
        // the last good anchors as provisional frozen evidence throughout the
        // hysteresis window; the loss latch still controls anchorsFrozen and
        // the uncalibrated/full-invalidation path remains unchanged.
        latestAnchors = heldEvidence.anchors;
        latestEntries = [];
        publishFrozenEvidence();
      } else {
        latestEvidence = null;
      }
      return;
    }
    const actions = detectBoxingActions(sample, landmarks, byName);
    const kneePose = measuredKneePose(sample, landmarks, bounds, calibrationId);
    latestKneeVisualPose = measuredKneeVisualPose(sample, landmarks, bounds, calibrationId);
    latestEvidence = deepFreeze({
      schema: "aerobeat/gameplay_evidence_snapshot",
      version: 1,
      calibrationId,
      measuredSourceFrameId: sample.measuredSourceFrameId,
      measurementTimestampMs: sample.measurementTimestampMs,
      provenance: "measured",
      activeBoxingActions: actions,
      ...(kneePose === null ? {} : { kneePose }),
      anchors,
      entries
    });
    // The measured frame just published becomes the frame a future anchor
    // freeze would hold (held separately from latestEvidence, which a
    // failing frame may already have nulled by the time the gate trips).
    heldEvidence = latestEvidence;
    evidenceHistory.push(latestEvidence);
    if (evidenceHistory.length > historyCapacity) {
      evidenceHistory.splice(0, evidenceHistory.length - historyCapacity);
    }
  }

  /** @param {AeroPoseRoutingSample} sample @param {NormalizedPoseLandmark | undefined} nose */
  function measuredNoseParallaxSample(sample, nose) {
    if (
      nose === undefined ||
      nose.confidence < calibrationDefaults.requiredConfidence ||
      calibrationId === null ||
      sourceIdentity === null ||
      bounds === null ||
      baselineNose === null ||
      !allRequiredAnchorsVisible ||
      trackingPaused ||
      freshCalibrationRequired
    ) {
      return null;
    }
    const current = normalizeAgainstBounds(cameraPreviewToAthlete(nose), bounds);
    if (
      normalizedPointToGridCell(current, athleteBodyGrid4x3) === null ||
      !hasDirectionalParallaxHeadroom(baselineNose.x) ||
      !hasDirectionalParallaxHeadroom(baselineNose.y)
    ) {
      return null;
    }
    const xDeflection = directionalDeflection(current.x, baselineNose.x);
    const yDeflection = directionalDeflection(current.y, baselineNose.y);
    if (!Number.isFinite(xDeflection) || !Number.isFinite(yDeflection)) {
      return null;
    }
    return Object.freeze({
      calibrationId,
      sourceIdentity,
      measurementTimestampMs: sample.measurementTimestampMs,
      measuredSourceFrameId: sample.measuredSourceFrameId,
      xDeflection,
      yDeflection
    });
  }

  /**
   * @param {AeroPoseRoutingSample} sample
   * @param {Map<string, NormalizedPoseLandmark>} landmarks
   * @param {Map<AeroUpperBodyAnchorName, AeroBodyGridAnchorSnapshot>} anchors
   * @returns {readonly AeroBoxingAction[]}
   */
  function detectBoxingActions(sample, landmarks, anchors) {
    /** @type {AeroBoxingAction[]} */
    const actions = [];
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const shoulder = landmarks.get(`${hand}_shoulder`);
      const elbow = landmarks.get(`${hand}_elbow`);
      const wrist = landmarks.get(`${hand}_wrist`);
      const wristAnchor = anchors.get(/** @type {AeroUpperBodyAnchorName} */ (`${hand}_wrist`));
      if (!shoulder || !elbow || !wrist || !wristAnchor?.valid) {
        resetStraightHand(hand);
        continue;
      }
      const elbowAngle = angleDegrees(shoulder, elbow, wrist);
      const athleteElbow = cameraPreviewToAthlete(elbow);
      const athleteWrist = cameraPreviewToAthlete(wrist);
      const dx = athleteWrist.x - athleteElbow.x;
      const dy = athleteWrist.y - athleteElbow.y;
      const straightPose = elbowAngle >= calibrationDefaults.minimumElbowAngleDeg;
      const acceptedColumns = hand === "left" ? [2, 3, 4] : [3, 4, 5];
      const spatialAccepted = straightPose && wristAnchor.subcell !== null && acceptedColumns.includes(wristAnchor.subcell % 8);
      const straight = updateStraightHand(hand, sample.measurementTimestampMs, straightPose, spatialAccepted);
      if (straight.semanticQualified) {
        actions.push(hand === "left" ? "straight_left" : "straight_right");
      } else if (elbowAngle < calibrationDefaults.minimumElbowAngleDeg && Math.abs(dx) > Math.abs(dy) * 1.15) {
        actions.push(hand === "left" ? "hook_left" : "hook_right");
      } else if (elbowAngle < calibrationDefaults.minimumElbowAngleDeg && dy < 0 && Math.abs(dy) > Math.abs(dx) * 1.05) {
        actions.push(hand === "left" ? "uppercut_left" : "uppercut_right");
      }
    }
    const nose = anchors.get("nose");
    const left = anchors.get("left_wrist");
    const right = anchors.get("right_wrist");
    if (nose?.valid && left?.valid && right?.valid && left.x !== null && left.y !== null && right.x !== null && right.y !== null && nose.x !== null && nose.y !== null) {
      const handsNearFace = Math.max(Math.abs(left.x - nose.x), Math.abs(right.x - nose.x)) <= 0.38 &&
        Math.max(Math.abs(left.y - nose.y), Math.abs(right.y - nose.y)) <= 0.34 &&
        Math.abs(left.y - right.y) <= 0.24;
      if (handsNearFace) {
        actions.push("guard");
      }
      if (baselineNose !== null) {
        if (nose.y - baselineNose.y >= 0.12) {
          actions.push("squat");
        }
        const lateral = nose.x - baselineNose.x;
        if (lateral <= -0.12) {
          actions.push("weave_left");
        } else if (lateral >= 0.12) {
          actions.push("weave_right");
        }
      }
    }
    return Object.freeze(actions);
  }

  /** @param {"left" | "right"} hand @param {number} now @param {boolean} semantic @param {boolean} spatial */
  function updateStraightHand(hand, now, semantic, spatial) {
    const state = straightStates.get(hand) ?? emptyStraightState();
    updateContinuity(state, "semanticStart", "semanticLast", now, semantic);
    updateContinuity(state, "spatialStart", "spatialLast", now, spatial);
    straightStates.set(hand, state);
    return {
      semanticQualified: state.semanticStart !== null && now - state.semanticStart >= prototypeJudgementDefaults.straightQualificationMs,
      spatialQualified: state.spatialStart !== null && now - state.spatialStart >= prototypeJudgementDefaults.straightQualificationMs
    };
  }

  /** @param {"left" | "right"} hand */
  function resetStraightHand(hand) {
    straightStates.set(hand, emptyStraightState());
  }

  function resetStraightStates() {
    resetStraightHand("left");
    resetStraightHand("right");
  }

  /** @param {number} atTimestampMs @param {Map<string, NormalizedPoseLandmark>} landmarks @param {AeroCalibratedBounds} calibratedBounds */
  function recordWristMotionSamples(atTimestampMs, landmarks, calibratedBounds) {
    for (const hand of /** @type {const} */ (["left", "right"])) {
      const wrist = landmarks.get(`${hand}_wrist`);
      const shoulder = landmarks.get(`${hand}_shoulder`);
      if (!wrist || !shoulder || wrist.confidence < calibrationDefaults.requiredConfidence || shoulder.confidence < calibrationDefaults.requiredConfidence) {
        wristMotionHistories.set(hand, []);
        continue;
      }
      const wristRaw = normalizeAgainstBounds(cameraPreviewToAthlete(wrist), calibratedBounds);
      const shoulderRaw = normalizeAgainstBounds(cameraPreviewToAthlete(shoulder), calibratedBounds);
      const history = wristMotionHistories.get(hand) ?? [];
      history.push({
        timestampMs: atTimestampMs,
        x: (wristRaw.x - shoulderRaw.x) * athleteBodyGrid4x3.columns,
        y: (wristRaw.y - shoulderRaw.y) * athleteBodyGrid4x3.rows
      });
      const cutoff = atTimestampMs - directionHistoryWindowMs;
      while (history.length > 0 && history[0].timestampMs < cutoff) history.shift();
      if (history.length > 64) history.splice(0, history.length - 64);
      wristMotionHistories.set(hand, history);
    }
  }

  /** @param {"left" | "right"} hand @param {number} atTimestampMs @returns {import("@aerobeat/web-contracts").AeroBodyGridDirection | null} */
  function rollingWristDirection(hand, atTimestampMs) {
    const history = (wristMotionHistories.get(hand) ?? []).filter((point) => point.timestampMs >= atTimestampMs - directionHistoryWindowMs && point.timestampMs <= atTimestampMs);
    if (history.length < 2) return null;
    const origin = history[0].timestampMs;
    const elapsed = history.at(-1).timestampMs - origin;
    if (elapsed <= 0) return null;
    let meanTime = 0;
    let meanX = 0;
    let meanY = 0;
    for (const point of history) {
      meanTime += point.timestampMs - origin;
      meanX += point.x;
      meanY += point.y;
    }
    meanTime /= history.length;
    meanX /= history.length;
    meanY /= history.length;
    let denominator = 0;
    let numeratorX = 0;
    let numeratorY = 0;
    for (const point of history) {
      const centeredTime = point.timestampMs - origin - meanTime;
      denominator += centeredTime * centeredTime;
      numeratorX += centeredTime * (point.x - meanX);
      numeratorY += centeredTime * (point.y - meanY);
    }
    if (denominator <= Number.EPSILON) return null;
    const dx = numeratorX / denominator * elapsed;
    const dy = numeratorY / denominator * elapsed;
    if (Math.hypot(dx, dy) < directionMinimumMagnitude) return null;
    return eightWayDirection(dx, dy);
  }

  function resetWristMotionHistories() {
    wristMotionHistories.set("left", []);
    wristMotionHistories.set("right", []);
  }

  function resetMeasuredHistories() {
    anchorHistory.clear();
    resetWristMotionHistories();
    resetStraightStates();
    latestAnchors = [];
    latestEntries = [];
    latestEvidence = null;
    latestKneeVisualPose = null;
    heldEvidence = null;
    evidenceHistory.length = 0;
  }

  /** @param {number} nextTimestamp */
  function advanceTime(nextTimestamp) {
    if (destroyed || !Number.isFinite(nextTimestamp) || nextTimestamp < timestampMs) {
      return latestSnapshot;
    }
    timestampMs = nextTimestamp;
    latestMeasuredNoseParallax = null;
    latestKneeVisualPose = null;
    // Waiting for inference is not a measured failure. Retain the last
    // checklist and qualified samples until the real measurement expires;
    // idle ticks never add hold samples or refresh the checklist timestamp.
    if (lastMeasuredAt === null || nextTimestamp - lastMeasuredAt >= calibrationDefaults.trackingLossPauseMs) {
      allRequiredAnchorsVisible = false;
      calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
      holdStartedAt = null;
      holdFrames = [];
      if (calibrationState === "holding") calibrationState = "uncalibrated";
    }
    // No fresh measured sample arrived: the missed frame counts as one
    // consecutive failure. The latch is what admits the measured window;
    // before it the window keeps counting but cannot trip the pause.
    lossConsecutiveFails += 1;
    lossStartedAt ??= lastMeasuredAt ?? nextTimestamp;
    lossDurationMs = Math.max(0, nextTimestamp - lossStartedAt);
    resetRecoveryHold();
    if (lossConsecutiveFails >= trackingLossHysteresisConsecutiveFails &&
        lossDurationMs >= calibrationDefaults.trackingLossPauseMs) {
      triggerTrackingPause(nextTimestamp);
    }
    if (anchorsFrozen) {
      // Frozen: tick the held-evidence publication (fresh per-tick identity)
      // and keep counting the loss window; the anchors themselves are never
      // touched by a no-frame tick.
      publishFrozenEvidence();
    } else if (bounds !== null && heldEvidence !== null && !trackingPaused && !freshCalibrationRequired &&
        lastMeasuredAt !== null && nextTimestamp - lastMeasuredAt >= 100) {
      // A no-frame gap precedes the 500ms loss latch. Do not let the old
      // measured evidence expire while gameplay's audio clock keeps running:
      // score provisionally on the last measured position until either a
      // passing frame arrives or the ordinary hysteresis latches F4.
      latestAnchors = heldEvidence.anchors;
      latestEntries = [];
      publishFrozenEvidence();
    }
    return publish();
  }

  /** @param {string} reason */
  function resetCalibration(reason = "manual_reset") {
    if (destroyed) {
      return latestSnapshot;
    }
    trackingPaused = true;
    invalidateCalibration(reason);
    calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
    return publish();
  }

  /** @param {number} atTimestampMs @param {number} maximumAgeMs */
  function getFreshEvidence(atTimestampMs, maximumAgeMs = prototypeJudgementDefaults.checkpointFreshnessMs) {
    if (latestEvidence === null || trackingPaused || freshCalibrationRequired || !Number.isFinite(atTimestampMs)) {
      return null;
    }
    const age = atTimestampMs - latestEvidence.measurementTimestampMs;
    return age >= 0 && age <= Math.max(0, maximumAgeMs) ? latestEvidence : null;
  }

  function destroy() {
    if (destroyed) {
      return;
    }
    destroyed = true;
    calibrationState = "invalidated";
    readiness = "destroyed";
    invalidationReason = "destroyed";
    trackingPaused = true;
    freshCalibrationRequired = true;
    anchorsFrozen = false;
    frozenTickId = 0;
    degradedAnchors = [];
    heldEvidence = null;
    latestEvidence = null;
    latestKneeVisualPose = null;
    calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
    latestMeasuredNoseParallax = null;
    baselineNose = null;
    calibratedShoulderWorldY = null;
    calibratedArmMetrics = null;
    latestAnchors = [];
    latestEntries = [];
    holdFrames = [];
    anchorHistory.clear();
    resetWristMotionHistories();
    evidenceHistory.length = 0;
    publish();
    listeners.clear();
  }

  function readMeasuredNoseParallax() {
    const sample = latestMeasuredNoseParallax;
    if (
      destroyed ||
      sample === null ||
      calibrationId === null ||
      sourceIdentity === null ||
      sample.calibrationId !== calibrationId ||
      sample.sourceIdentity !== sourceIdentity ||
      sample.measurementTimestampMs !== lastMeasuredAt ||
      trackingPaused ||
      freshCalibrationRequired ||
      !allRequiredAnchorsVisible
    ) {
      return null;
    }
    return sample;
  }

  /** @returns {AeroBodyMetricsProfile | null} */
  function captureBodyMetrics() {
    if (destroyed || calibrationId === null || calibratedArmMetrics === null ||
        freshCalibrationRequired || trackingPaused || anchorsFrozen ||
        latestSnapshot.retainedGeometryDimmed || !allRequiredAnchorsVisible ||
        lastMeasuredAt === null || timestampMs - lastMeasuredAt >= calibrationDefaults.trackingLossPauseMs) return null;
    const profile = { version: 1, units: "projected_world",
      shoulderWidthWorldUnits: calibratedArmMetrics.shoulderWidthWorldUnits,
      shoulderToWristWorldUnits: { ...calibratedArmMetrics.shoulderToWristWorldUnits }, padding: { ...padding } };
    return isBodyMetricsProfile(profile) ? copyBodyMetricsProfile(profile) : null;
  }

  /** @param {unknown} profile */
  function restoreBodyMetrics(profile) {
    // All validation precedes any state mutation, including hand compatibility.
    const next = copyBodyMetricsProfile(profile);
    /** @type {("left" | "right")[]} */
    const requiredHands = activeHand === null ? ["left", "right"] : [activeHand];
    if (requiredHands.some((hand) => next.shoulderToWristWorldUnits[hand] === null)) {
      throw new TypeError("Body metrics profile lacks a required measured arm span");
    }
    if (destroyed) return latestSnapshot;
    invalidateCalibration("body_metrics_restore");
    pendingRestore = next;
    trackingPaused = calibrationId !== null;
    allRequiredAnchorsVisible = false;
    calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
    return publish();
  }

  /** @returns {AeroBodyFramingSnapshot} */
  function getFramingSnapshot() {
    const requiredAnchorNames = [...upperBodyAnchorNames, ...measuredKneeLandmarkNames];
    const fresh = !destroyed && framingMeasuredAt !== null && timestampMs - framingMeasuredAt >= 0 &&
      timestampMs - framingMeasuredAt < calibrationDefaults.trackingLossPauseMs;
    const visible = Object.fromEntries(requiredAnchorNames.map((name) => {
      const point = fresh ? framingLandmarks?.get(name) : null;
      return [name, Boolean(point && point.confidence >= calibrationDefaults.requiredConfidence &&
        point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)];
    }));
    const confidence = Object.fromEntries(requiredAnchorNames.map((name) =>
      [name, fresh ? framingLandmarks?.get(name)?.confidence ?? null : null]));
    return deepFreeze({ schema: "aerobeat/body_framing", version: 1,
      measuredAt: framingMeasuredAt, fresh, fullBodyVisible: requiredAnchorNames.every((name) => visible[name]),
      requiredAnchorNames, visible, confidence });
  }

  /** @returns {Readonly<AeroCalibrationModel>} */
  function getCalibrationModel() {
    return deepFreeze({
      schema: "aerobeat/calibration_model",
      version: 1,
      timestampMs,
      calibrationId,
      calibrationState: destroyed ? "invalidated" : calibrationState,
      calibrationMethod,
      readiness: destroyed ? "destroyed" : readiness,
      invalidationReason,
      freshCalibrationRequired,
      retainedGeometryDimmed: latestSnapshot.retainedGeometryDimmed,
      sourceIdentity,
      sourceAspectRatio: sourceAspect,
      bounds: bounds === null ? null : { ...bounds },
      normalizedNoseBaseline: baselineNose === null ? null : { ...baselineNose },
      calibratedShoulderWorldY,
      calibratedArmMetrics: calibratedArmMetrics === null ? null : { ...calibratedArmMetrics, shoulderToWristWorldUnits: { ...calibratedArmMetrics.shoulderToWristWorldUnits } },
      grid: { ...athleteBodyGrid4x3 },
      subgrid: { ...athleteBodySubgrid8x6 },
      interpretation: {
        padding: { ...padding },
        hysteresisRatio,
        directionHistoryWindowMs,
        directionMinimumMagnitude,
        calibrationDefaults: { ...calibrationDefaults },
        trackingLossHysteresisConsecutiveFails,
        recoveryHoldMs,
        lossDecisionAnchorNames: [...requiredLossNames()],
        upperBodyAnchorNames: [...requiredUpperBodyNames()],
        activeHand,
        checkpointFreshnessMs: prototypeJudgementDefaults.checkpointFreshnessMs,
        straightQualificationMs: prototypeJudgementDefaults.straightQualificationMs,
        straightContinuityGapMs: prototypeJudgementDefaults.straightContinuityGapMs,
        minimumParallaxHeadroom,
        kneeVisibilityRequired,
        midGameRecalibrationEnabled
      }
    });
  }

  const serviceValue = {
    serviceId: aeroBodyGridServiceId,
    processPoseSample,
    advanceTime,
    resetCalibration,
    /** @param {"left" | "right" | null} hand */
    setActiveHand(hand) {
      if (hand !== null && hand !== "left" && hand !== "right") throw new TypeError("Active hand must be left, right or null");
      if (destroyed || activeHand === hand) return latestSnapshot;
      activeHand = hand;
      trackingPaused = calibrationId !== null;
      invalidateCalibration("active_hand_changed");
      allRequiredAnchorsVisible = false;
      calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
      return publish();
    },
    setKneeVisibilityRequired(required) {
      if (destroyed || kneeVisibilityRequired === required) return latestSnapshot;
      if (typeof required !== "boolean") throw new TypeError("Knee calibration requirement must be boolean");
      kneeVisibilityRequired = required;
      holdStartedAt = null;
      holdFrames = [];
      calibrationChecklist = calibrationStatus(null, kneeVisibilityRequired, null, activeHand);
      if (calibrationState === "holding") calibrationState = "uncalibrated";
      else if (calibrationState === "recalibrating" && !freshCalibrationRequired) calibrationState = "calibrated";
      return publish();
    },
    setMidGameRecalibrationEnabled(enabled) {
      if (destroyed) return;
      midGameRecalibrationEnabled = enabled === true;
    },
    /** Permit new T-pose measurements without disabling restore, tracking or Pause. @param {boolean} enabled */
    setCalibrationCaptureEnabled(enabled) {
      if (destroyed || calibrationCaptureEnabled === (enabled === true)) return;
      calibrationCaptureEnabled = enabled === true;
      holdStartedAt = null;
      holdFrames = [];
    },
    getFreshEvidence,
    captureBodyMetrics,
    restoreBodyMetrics,
    getFramingSnapshot,
    getCalibrationModel,
    getEvidenceHistory() {
      return Object.freeze([...evidenceHistory]);
    },
    getSnapshot() {
      return latestSnapshot;
    },
    subscribe(listener) {
      if (destroyed || typeof listener !== "function") {
        return () => {};
      }
      listeners.add(listener);
      notifyListener(listener, latestSnapshot);
      return () => listeners.delete(listener);
    },
    destroy
  };
  Object.defineProperty(serviceValue, internalMeasuredNoseParallaxSymbol, {
    configurable: false,
    enumerable: false,
    get() {
      return destroyed || sourceIdentity === null ? undefined : readMeasuredNoseParallax;
    }
  });
  return serviceValue;
}

/** @param {AeroPoseRoutingSample | NormalizedPoseFrame} input @returns {AeroPoseRoutingSample | null} */
function normalizeSample(input) {
  try {
    if (input === null || typeof input !== "object") {
      return null;
    }
    if ("provenance" in input) {
      if (
        (input.provenance !== "measured" && input.provenance !== "predicted") ||
        !isNonEmptyString(input.sourceId) ||
        !isNonEmptyString(input.measuredSourceFrameId) ||
        !isNonNegativeFinite(input.measurementTimestampMs) ||
        !isNonNegativeFinite(input.targetTimestampMs) ||
        !Array.isArray(input.landmarks) ||
        typeof input.mirrored !== "boolean"
      ) {
        return null;
      }
      return input;
    }
    if (
      !isNonEmptyString(input.sourceId) ||
      !isNonNegativeFinite(input.timestampMs) ||
      !Array.isArray(input.landmarks) ||
      typeof input.mirrored !== "boolean"
    ) {
      return null;
    }
    return {
      schema: "aerobeat/pose_routing_sample",
      version: 1,
      sourceId: input.sourceId,
      routeEpoch: "measured-frame",
      measuredSourceFrameId: `measured-frame:${input.sourceId}:${input.timestampMs}`,
      targetTimestampMs: input.timestampMs,
      measurementTimestampMs: input.timestampMs,
      predictionHorizonMs: 0,
      provenance: "measured",
      landmarks: input.landmarks,
      mirrored: input.mirrored
    };
  } catch {
    return null;
  }
}

/**
 * The loss-decision anchors that are below the required confidence in a
 * measured frame — the per-anchor degraded set that drives the per-marker
 * dim. Returns an empty list for a null landmark map, or when every
 * loss-decision anchor passes the confidence gate.
 *
 * @param {Map<string, NormalizedPoseLandmark> | null} landmarks
 * @param {readonly AeroUpperBodyAnchorName[]} requiredNames
 * @returns {AeroUpperBodyAnchorName[]}
 */
function degradedSetFromLandmarks(landmarks, requiredNames) {
  if (landmarks === null) {
    return [];
  }
  return requiredNames.filter((name) => (landmarks.get(name)?.confidence ?? 0) < calibrationDefaults.requiredConfidence);
}

/**
 * Project only complete, confident hip/knee/ankle triples from this measured
 * frame. Do not reuse the held wrist/nose evidence during a dropout: a frozen
 * upper-body frame must never score another knee or leave a visible knee pad.
 * @param {AeroPoseRoutingSample} sample
 * @param {Map<string, NormalizedPoseLandmark>} landmarks
 * @param {AeroCalibratedBounds} calibratedBounds
 * @param {string} activeCalibrationId
 * @returns {AeroMeasuredKneePoseSnapshot | null}
 */
function measuredKneePose(sample, landmarks, calibratedBounds, activeCalibrationId) {
  /** @type {AeroMeasuredKneeLeg[]} */
  const legs = [];
  for (const side of [/** @type {const} */ ("left"), /** @type {const} */ ("right")]) {
    const hip = landmarks.get(`${side}_hip`);
    const knee = landmarks.get(`${side}_knee`);
    const ankle = landmarks.get(`${side}_ankle`);
    if (!hip || !knee || !ankle || [hip, knee, ankle].some((joint) => joint.confidence < calibrationDefaults.requiredConfidence)) continue;
    /** @param {NormalizedPoseLandmark} joint */
    const position = (joint) => normalizeAgainstBounds(cameraPreviewToAthlete(joint), calibratedBounds);
    const points = { hip: position(hip), knee: position(knee), ankle: position(ankle) };
    if (Object.values(points).some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) continue;
    legs.push({ side, ...points, confidence: Math.min(hip.confidence, knee.confidence, ankle.confidence) });
  }
  return legs.length === 0 ? null : {
    schema: "aerobeat/measured_knee_pose",
    version: 1,
    calibrationId: activeCalibrationId,
    measuredSourceFrameId: sample.measuredSourceFrameId,
    measurementTimestampMs: sample.measurementTimestampMs,
    legs
  };
}

/**
 * Display-only measured leg geometry; the scored knee pose above deliberately
 * retains its three-joint confidence gate. Both use the same unbounded athlete
 * calibration transform, but no ankle is inferred from a visible hip/knee.
 * @param {AeroPoseRoutingSample} sample
 * @param {Map<string, NormalizedPoseLandmark>} landmarks
 * @param {AeroCalibratedBounds} calibratedBounds
 * @param {string} activeCalibrationId
 * @returns {InternalMeasuredKneeVisualPose | null}
 */
function measuredKneeVisualPose(sample, landmarks, calibratedBounds, activeCalibrationId) {
  /** @type {InternalMeasuredKneeVisualPose["legs"][number][]} */
  const legs = [];
  for (const side of /** @type {const} */ (["left", "right"])) {
    const hip = landmarks.get(`${side}_hip`);
    const knee = landmarks.get(`${side}_knee`);
    const ankle = landmarks.get(`${side}_ankle`);
    if (!hip || !knee || hip.confidence < calibrationDefaults.requiredConfidence || knee.confidence < calibrationDefaults.requiredConfidence) continue;
    /** @param {NormalizedPoseLandmark} joint */
    const position = (joint) => normalizeAgainstBounds(cameraPreviewToAthlete(joint), calibratedBounds);
    const hipPoint = position(hip);
    const kneePoint = position(knee);
    if (![hipPoint, kneePoint].every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) continue;
    const anklePoint = ankle && ankle.confidence >= calibrationDefaults.requiredConfidence ? position(ankle) : null;
    legs.push({
      side,
      hip: hipPoint,
      knee: kneePoint,
      ankle: anklePoint && Number.isFinite(anklePoint.x) && Number.isFinite(anklePoint.y) ? anklePoint : null,
      confidence: Math.min(hip.confidence, knee.confidence)
    });
  }
  return legs.length === 0 ? null : {
    schema: "aerobeat/measured_knee_visual_pose",
    version: 1,
    calibrationId: activeCalibrationId,
    measuredSourceFrameId: sample.measuredSourceFrameId,
    measurementTimestampMs: sample.measurementTimestampMs,
    legs
  };
}

/** @param {AeroPoseRoutingSample} sample @returns {Map<string, NormalizedPoseLandmark>} */
function measuredLandmarkMap(sample) {
  /** @type {Map<string, NormalizedPoseLandmark>} */
  const map = new Map();
  const rejectedNames = new Set();
  for (const candidate of sample.landmarks) {
    if (candidate === null || typeof candidate !== "object") {
      continue;
    }
    const name = candidate.name;
    if ((!upperBodyAnchorNames.includes(/** @type {AeroUpperBodyAnchorName} */ (name)) && !measuredKneeLandmarkNames.includes(name)) || rejectedNames.has(name)) {
      continue;
    }
    if (map.has(name)) {
      map.delete(name);
      rejectedNames.add(name);
      continue;
    }
    if (
      !Number.isFinite(candidate.x) ||
      !Number.isFinite(candidate.y) ||
      !isNormalized(candidate.confidence)
    ) {
      rejectedNames.add(name);
      continue;
    }
    map.set(name, /** @type {NormalizedPoseLandmark} */ (candidate));
  }
  return map;
}

/** @param {"left" | "right"} hand @returns {readonly AeroUpperBodyAnchorName[]} */
function selectedArmAnchorNames(hand) {
  return ["nose", "left_shoulder", "right_shoulder", `${hand}_elbow`, `${hand}_wrist`];
}

/**
 * Read-only current measured-frame checklist. Calibration consumes this same
 * result, so displayed conditions never disagree with the T-pose hold gate.
 * @param {Map<string, NormalizedPoseLandmark> | null} landmarks
 * @param {boolean} kneesRequired
 * @param {number | null} measuredAt
 * @param {"left" | "right" | null} activeHand
 */
function calibrationStatus(landmarks, kneesRequired, measuredAt, activeHand = null) {
  const visible = Object.fromEntries(calibrationVisibilityNames.map((name) => [name, (landmarks?.get(name)?.confidence ?? 0) >= calibrationDefaults.requiredConfidence]));
  const leftShoulder = landmarks?.get("left_shoulder");
  const rightShoulder = landmarks?.get("right_shoulder");
  const leftElbow = landmarks?.get("left_elbow");
  const rightElbow = landmarks?.get("right_elbow");
  const leftWrist = landmarks?.get("left_wrist");
  const rightWrist = landmarks?.get("right_wrist");
  const shoulderWidth = leftShoulder && rightShoulder ? distance(leftShoulder, rightShoulder) : 0;
  if (activeHand !== null) {
    const shoulder = landmarks?.get(`${activeHand}_shoulder`);
    const elbow = landmarks?.get(`${activeHand}_elbow`);
    const wrist = landmarks?.get(`${activeHand}_wrist`);
    const centerX = leftShoulder && rightShoulder ? (leftShoulder.x + rightShoulder.x) / 2 : 0;
    const validSpan = Boolean(shoulderWidth > Number.EPSILON && wrist && Math.abs(wrist.x - centerX) > Number.EPSILON);
    const armsLevel = Boolean(validSpan && shoulder && elbow && wrist && [
      Math.abs(wrist.y - shoulder.y) / shoulderWidth,
      Math.abs(elbow.y - shoulder.y) / shoulderWidth
    ].every((ratio) => ratio <= calibrationDefaults.wristElbowVerticalRatio));
    const elbowsStraight = Boolean(validSpan && shoulder && elbow && wrist &&
      angleDegrees(shoulder, elbow, wrist) >= calibrationDefaults.minimumElbowAngleDeg);
    const requiredAnchorNames = [...selectedArmAnchorNames(activeHand), ...(kneesRequired ? ["left_knee", "right_knee"] : [])];
    const requiredVisible = requiredAnchorNames.every((name) => visible[name]);
    return Object.freeze({ activeHand, requiredAnchorNames: Object.freeze(requiredAnchorNames), kneesRequired, measuredAt,
      visible: Object.freeze(visible), armsLevel, elbowsStraight, validSpan,
      qualified: Boolean(requiredVisible && armsLevel && elbowsStraight) });
  }
  const validSpan = shoulderWidth > Number.EPSILON && leftWrist && rightWrist
    ? Math.abs(leftWrist.x - rightWrist.x) > Number.EPSILON : false;
  const armsLevel = Boolean(validSpan && leftElbow && rightElbow && [
    Math.abs(leftWrist.y - leftShoulder.y) / shoulderWidth,
    Math.abs(rightWrist.y - rightShoulder.y) / shoulderWidth,
    Math.abs(leftElbow.y - leftShoulder.y) / shoulderWidth,
    Math.abs(rightElbow.y - rightShoulder.y) / shoulderWidth
  ].every((ratio) => ratio <= calibrationDefaults.wristElbowVerticalRatio));
  const elbowsStraight = Boolean(validSpan && leftElbow && rightElbow &&
    angleDegrees(leftShoulder, leftElbow, leftWrist) >= calibrationDefaults.minimumElbowAngleDeg &&
    angleDegrees(rightShoulder, rightElbow, rightWrist) >= calibrationDefaults.minimumElbowAngleDeg);
  const requiredVisible = upperBodyAnchorNames.every((name) => visible[name]) &&
    (!kneesRequired || (visible.left_knee && visible.right_knee));
  return Object.freeze({ activeHand, requiredAnchorNames: Object.freeze([...upperBodyAnchorNames, ...(kneesRequired ? ["left_knee", "right_knee"] : [])]), kneesRequired, measuredAt, visible: Object.freeze(visible), armsLevel, elbowsStraight,
    validSpan: Boolean(validSpan), qualified: Boolean(requiredVisible && armsLevel && elbowsStraight) });
}

/** @param {Map<string, NormalizedPoseLandmark>} landmarks @param {AeroCalibratedBounds | null} activeBounds @param {"left" | "right" | null} activeHand */
function wristsInsideCalibratedBounds(landmarks, activeBounds, activeHand) {
  if (activeBounds === null) {
    return false;
  }
  return (activeHand === null ? ["left_wrist", "right_wrist"] : [`${activeHand}_wrist`]).every((name) => {
    const wrist = landmarks.get(name);
    if (!wrist) {
      return false;
    }
    const raw = normalizeAgainstBounds(cameraPreviewToAthlete(wrist), activeBounds);
    return Number.isFinite(raw.x) && Number.isFinite(raw.y) &&
      raw.x >= -Number.EPSILON && raw.x <= 1 + Number.EPSILON &&
      raw.y >= -Number.EPSILON && raw.y <= 1 + Number.EPSILON;
  });
}

/** @param {readonly NormalizedPoseLandmark[][]} frames */
function averageLandmarks(frames) {
  /** @type {Map<string, {x: number, y: number, confidence: number, count: number}>} */
  const sums = new Map();
  for (const frame of frames) {
    for (const landmark of frame) {
      const sum = sums.get(landmark.name) ?? { x: 0, y: 0, confidence: 0, count: 0 };
      sum.x += landmark.x;
      sum.y += landmark.y;
      sum.confidence += landmark.confidence;
      sum.count += 1;
      sums.set(landmark.name, sum);
    }
  }
  /** @type {Map<string, NormalizedPoseLandmark>} */
  const averaged = new Map();
  for (const [name, sum] of sums) {
    averaged.set(name, { name, x: sum.x / sum.count, y: sum.y / sum.count, confidence: sum.confidence / sum.count });
  }
  return averaged;
}

/** @param {Map<string, NormalizedPoseLandmark>} landmarks @param {number} aspect @param {AeroBodyGridPadding} padding @param {"left" | "right" | null} activeHand */
function calibratedGeometry(landmarks, aspect, padding, activeHand) {
  const leftWrist = landmarks.get("left_wrist");
  const rightWrist = landmarks.get("right_wrist");
  const leftShoulder = landmarks.get("left_shoulder");
  const rightShoulder = landmarks.get("right_shoulder");
  const nose = landmarks.get("nose");
  const selectedWrist = activeHand === null ? null : landmarks.get(`${activeHand}_wrist`);
  if (!leftShoulder || !rightShoulder || !nose ||
      (activeHand === null ? !leftWrist || !rightWrist : !selectedWrist)) {
    return null;
  }
  const athleteLeftShoulder = cameraPreviewToAthlete(leftShoulder);
  const athleteRightShoulder = cameraPreviewToAthlete(rightShoulder);
  const athleteNose = cameraPreviewToAthlete(nose);
  const shoulderCenterX = (athleteLeftShoulder.x + athleteRightShoulder.x) / 2;
  // Infer a grid extent only. Never insert a mirrored wrist into measured data.
  let wristXs;
  if (activeHand === null && leftWrist && rightWrist) {
    wristXs = [cameraPreviewToAthlete(leftWrist).x, cameraPreviewToAthlete(rightWrist).x];
  } else if (selectedWrist) {
    wristXs = [shoulderCenterX, cameraPreviewToAthlete(selectedWrist).x];
  } else {
    return null;
  }
  const baseWidth = Math.abs(wristXs[0] - wristXs[1]) * (activeHand === null ? 1 : 2);
  const baseHeight = baseWidth * aspect * (athleteBodyGrid4x3.rows / athleteBodyGrid4x3.columns);
  if (!(baseWidth > Number.EPSILON) || !(baseHeight > Number.EPSILON)) {
    return null;
  }
  const centerX = activeHand === null ? (wristXs[0] + wristXs[1]) / 2 : shoulderCenterX;
  const centerY = (athleteLeftShoulder.y + athleteRightShoulder.y) / 2;
  const bounds = {
    left: centerX - baseWidth / 2 - baseWidth * padding.left,
    right: centerX + baseWidth / 2 + baseWidth * padding.right,
    top: centerY - baseHeight / 2 - baseHeight * padding.top,
    bottom: centerY + baseHeight / 2 + baseHeight * padding.bottom
  };
  // Same unbounded source -> athlete -> calibrated -> judge projection as
  // wrist evidence: world X=4*x-.5, Y=2.5-3*y. Translation cancels in spans.
  /** @param {NormalizedPoseLandmark} from @param {NormalizedPoseLandmark} to */
  const projectedSpan = (from, to) => {
    const a = normalizeAgainstBounds(cameraPreviewToAthlete(from), bounds);
    const b = normalizeAgainstBounds(cameraPreviewToAthlete(to), bounds);
    return Math.hypot(4 * (a.x - b.x), 3 * (a.y - b.y));
  };
  const armMetrics = {
    activeHand,
    shoulderWidthWorldUnits: projectedSpan(leftShoulder, rightShoulder),
    shoulderToWristWorldUnits: {
      left: activeHand !== "right" && leftWrist ? projectedSpan(leftShoulder, leftWrist) : null,
      right: activeHand !== "left" && rightWrist ? projectedSpan(rightShoulder, rightWrist) : null
    }
  };
  return { bounds, nose: normalizeAgainstBounds(athleteNose, bounds), normalizedShoulderY: normalizeAgainstBounds({ x: centerX, y: centerY }, bounds).y, armMetrics };
}

/**
 * Invert the existing judge projection using current measured shoulder separation.
 * Saved spans are dimensionless projected proportions; they cannot yield metres.
 * Current shoulder tilt and source aspect determine the scale, and placement is
 * centered on the current shoulders. No saved/current wrist is invented.
 * @param {Map<string, NormalizedPoseLandmark>} landmarks
 * @param {number} aspect
 * @param {AeroBodyMetricsProfile} profile
 */
function restoredGeometry(landmarks, aspect, profile) {
  const left = landmarks.get("left_shoulder");
  const right = landmarks.get("right_shoulder");
  const nose = landmarks.get("nose");
  if (!left || !right || !nose) return null;
  const p = profile.padding;
  const heightPerWidth = aspect * (athleteBodyGrid4x3.rows / athleteBodyGrid4x3.columns) *
    (1 + p.top + p.bottom) / (1 + p.left + p.right);
  const width = Math.hypot(4 * (left.x - right.x), 3 * (left.y - right.y) / heightPerWidth) /
    profile.shoulderWidthWorldUnits;
  const baseWidth = width / (1 + p.left + p.right);
  const baseHeight = baseWidth * aspect * (athleteBodyGrid4x3.rows / athleteBodyGrid4x3.columns);
  if (![width, baseWidth, baseHeight].every((value) => Number.isFinite(value) && value > Number.EPSILON)) return null;
  const centerX = 1 - (left.x + right.x) / 2;
  const centerY = (left.y + right.y) / 2;
  const bounds = {
    left: centerX - baseWidth / 2 - baseWidth * p.left,
    right: centerX + baseWidth / 2 + baseWidth * p.right,
    top: centerY - baseHeight / 2 - baseHeight * p.top,
    bottom: centerY + baseHeight / 2 + baseHeight * p.bottom
  };
  if (!Object.values(bounds).every(Number.isFinite)) return null;
  const normalizedNose = normalizeAgainstBounds(cameraPreviewToAthlete(nose), bounds);
  if (![normalizedNose.x, normalizedNose.y].every(Number.isFinite)) return null;
  return { bounds, nose: normalizedNose,
    normalizedShoulderY: normalizeAgainstBounds({ x: centerX, y: centerY }, bounds).y };
}

/** @param {{x: number, y: number}} point @param {AeroCalibratedBounds} bounds */
function normalizeAgainstBounds(point, bounds) {
  return {
    x: (point.x - bounds.left) / (bounds.right - bounds.left),
    y: (point.y - bounds.top) / (bounds.bottom - bounds.top)
  };
}

/** @param {number} baseline */
function hasDirectionalParallaxHeadroom(baseline) {
  return Number.isFinite(baseline) && baseline > minimumParallaxHeadroom && 1 - baseline > minimumParallaxHeadroom;
}

/** @param {number} current @param {number} baseline */
function directionalDeflection(current, baseline) {
  const delta = current - baseline;
  const headroom = delta < 0 ? baseline : 1 - baseline;
  return Math.min(1, Math.max(-1, delta / headroom));
}

/**
 * @param {{x: number, y: number}} point
 * @param {import("@aerobeat/web-contracts").AeroGridDescriptor} descriptor
 * @param {import("@aerobeat/web-contracts").AeroGridCellRef | null} previous
 * @param {number} margin
 */
function hystereticGridCell(point, descriptor, previous, margin) {
  const direct = normalizedPointToGridCell(point, descriptor);
  if (direct === null || previous === null || direct.id === previous.id) {
    return direct;
  }
  const left = previous.column / descriptor.columns - margin;
  const right = (previous.column + 1) / descriptor.columns + margin;
  const top = previous.row / descriptor.rows - margin;
  const bottom = (previous.row + 1) / descriptor.rows + margin;
  return point.x >= left && point.x < right && point.y >= top && point.y < bottom ? previous : direct;
}

/** @param {{x: number, y: number}} from @param {{x: number, y: number}} to @returns {import("@aerobeat/web-contracts").AeroBodyGridDirection} */
function cardinalDirection(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) + Number.EPSILON * 8 >= Math.abs(dy)) {
    return dx >= 0 ? "right" : "left";
  }
  return dy >= 0 ? "down" : "up";
}

/** @param {number} dx @param {number} dy @returns {import("@aerobeat/web-contracts").AeroBodyGridDirection} */
function eightWayDirection(dx, dy) {
  const directions = /** @type {const} */ (["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"]);
  const angle = Math.atan2(dy, dx);
  const sector = Math.floor((angle + Math.PI / 8 + Math.PI * 2) % (Math.PI * 2) / (Math.PI / 4));
  return directions[sector];
}

/** @param {StraightState} state @param {"semanticStart" | "spatialStart"} startKey @param {"semanticLast" | "spatialLast"} lastKey @param {number} now @param {boolean} active */
function updateContinuity(state, startKey, lastKey, now, active) {
  if (!active) {
    state[startKey] = null;
    state[lastKey] = null;
    return;
  }
  const last = state[lastKey];
  if (last === null || now - last > prototypeJudgementDefaults.straightContinuityGapMs || now < last) {
    state[startKey] = now;
  }
  state[lastKey] = now;
}

/** @returns {StraightState} */
function emptyStraightState() {
  return { semanticStart: null, semanticLast: null, spatialStart: null, spatialLast: null };
}

/** @param {number} now @param {Map<"left" | "right", StraightState>} states @returns {readonly AeroStraightQualificationSnapshot[]} */
function qualificationSnapshots(now, states) {
  return Object.freeze(["left", "right"].map((value) => {
    const hand = /** @type {"left" | "right"} */ (value);
    const state = states.get(hand) ?? emptyStraightState();
    const semanticDuration = state.semanticStart === null || state.semanticLast === null ? 0 : Math.max(0, state.semanticLast - state.semanticStart);
    const spatialDuration = state.spatialStart === null || state.spatialLast === null ? 0 : Math.max(0, state.spatialLast - state.spatialStart);
    return Object.freeze({
      hand,
      semanticStartTimestampMs: state.semanticStart,
      semanticDurationMs: semanticDuration,
      semanticQualified: semanticDuration >= prototypeJudgementDefaults.straightQualificationMs,
      spatialStartTimestampMs: state.spatialStart,
      spatialDurationMs: spatialDuration,
      spatialQualified: spatialDuration >= prototypeJudgementDefaults.straightQualificationMs,
      acceptedSubcellColumns: Object.freeze(hand === "left" ? [2, 3, 4] : [3, 4, 5])
    });
  }));
}

/** @param {NormalizedPoseLandmark} a @param {NormalizedPoseLandmark} b */
function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** @param {NormalizedPoseLandmark} a @param {NormalizedPoseLandmark} vertex @param {NormalizedPoseLandmark} c */
function angleDegrees(a, vertex, c) {
  const firstX = a.x - vertex.x;
  const firstY = a.y - vertex.y;
  const secondX = c.x - vertex.x;
  const secondY = c.y - vertex.y;
  const denominator = Math.hypot(firstX, firstY) * Math.hypot(secondX, secondY);
  if (denominator <= Number.EPSILON) {
    return 0;
  }
  const cosine = Math.min(1, Math.max(-1, (firstX * secondX + firstY * secondY) / denominator));
  return Math.acos(cosine) * 180 / Math.PI;
}

/** @param {Partial<AeroBodyGridPadding> | undefined} value @returns {AeroBodyGridPadding} */
function normalizePadding(value) {
  return {
    left: nonNegative(value?.left, 0),
    right: nonNegative(value?.right, 0),
    top: nonNegative(value?.top, 0),
    bottom: nonNegative(value?.bottom, 0)
  };
}

/** @param {number | undefined} value @param {number} fallback */
function positive(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** @param {number | undefined} value @param {number} fallback */
function nonNegative(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** @param {number | undefined} value @param {number} fallback @param {number} minimum @param {number} maximum */
function bounded(value, fallback, minimum, maximum) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;
}

/** @param {number} value */
function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/** @param {unknown} value */
function isNonEmptyString(value) {
  return typeof value === "string" && value.length > 0;
}

/** @param {unknown} value */
function isNonNegativeFinite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** @param {unknown} value */
function isNormalized(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** @template T @param {T} value @returns {Readonly<T>} */
function deepFreeze(value) {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value)) {
      deepFreeze(nested);
    }
    Object.freeze(value);
  }
  return value;
}
