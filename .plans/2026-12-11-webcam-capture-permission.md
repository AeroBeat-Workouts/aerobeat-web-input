# Explicit webcam measurement permission

Owner: delegated native calibration Lead. Bead: `aerobeat-web-input-o6a` in the canonical Input database. Parent owns supplier intake and assembled acceptance.

## Approved scope and baseline
C4 authorizes one measurement-permission gate, default enabled. Disabled permission blocks new initial, recovery and healthy T-pose measurements, not saved restoration, tracking or the real measured checklist used for Pause.

Parent authorized this isolated linked worktree on `review/explicit-webcam-capture-permission`, based on accepted producer commit `d030218e2790c9acf943e61cf2d6ae4274d962ef`. Its original `src/` was byte-identical to Root's accepted supplier. Canonical main and the foreign `.accessibility-input` worktree are not modified by this patch. The earlier canonical Beads initialization generated metadata-only commit `468c406`; it is not an intake candidate.

## Implementation
- Add `service.setCalibrationCaptureEnabled(enabled)`, default true. Gate only new measurement qualification. Keep measured checklist, restoration and tracking logic unchanged. Clear unfinished measurement accumulation when permission changes; repeated same-value calls do not reset a hold.
- Add focused native regression coverage for default/on/off, initial/recovery/healthy holds, saved restore, tracking and raw Pause checklist. Run standard native/static checks.
- Root adds `setWebcamCalibrationCaptureEnabled(enabled)` and preserves desired permission across graph recreation. Explicit webcam calibration entry enables permission; host exit disables it while Home framing may stay live. XR retains its existing cancellation+clear path. A delegated coder owns only Root index and relevant native tests; no app edits.
- Push the producer commit/tree first. Parent performs normal authentic supplier intake. Only then validate Root against that actual SDK, including the real T-pose-to-Pause consumer, and commit/push Root. No old-SDK shim or staged source mutation.

## Current state
Producer complete: all six native validation scripts and four static checks in `npm test` pass, plus syntax/diff checks. The focused test caught permission-off falsely satisfying physical release; separating pose qualification from measurement permission fixed that RED case without changing default behavior. Producer commit/tree goes to Parent first for normal supplier intake. Root coder is implementing the approved seam in parallel; combined runtime tests wait for that intake. Earlier Root sticky committed-profile work is already accepted at `4dcd5966` and is not being reworked.

## Limits
Source-only tests are not installed acceptance. No build, browser/device/model work, extra audit, parallel detector, schema, fingerprint/config change or supplier snapshot edit is authorized here. Stop after focused native/static checks pass and explicitly hand index custody back to Parent.
