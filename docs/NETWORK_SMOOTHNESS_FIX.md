# Co-op motion correction — 1.2.1

This upgrade continues the latest Free Hosting project. It changes the presentation/prediction bridge and one authoritative acknowledgement field; the existing missions, fleet coefficients, physics substep rate, assets, room capacity and deployment endpoints remain intact.

## Reproduced defects and fixes

- The previous bridge summed entire unacknowledged packet durations, reset predicted motion at each snapshot, and then added the rendering delta again. This made the prediction clock depend on packet/render phase. The server now publishes `ackSince`, the authoritative simulation time when the acknowledged control first entered physics. A bounded, smoothed mapping between that clock and retained local inputs produces a continuous replay timeline.
- The client advances prediction from monotonic time, independently of any clamped animation delta. Each interval is integrated once. New controls start at their sampling time, including after a long frame; they are not retroactively applied across a rendering stall.
- Only the error introduced by an authoritative correction is visually smoothed. The previous whole-position chasing filter added control delay and repeated acceleration/braking pulses. Replay remains bounded to 500 ms; large/accumulated corrections of 12 metres, including vertical displacement, reset safely.
- Adaptive interpolation changes playback speed by at most 10% while filling/draining its buffer. Previously an increase in interpolation delay could abruptly slow or hold remote movement. A genuine whole-team outage resets the source-clock mapping when mission time was paused, so reconnection does not leave several seconds of non-interpolated snapshots.
- Attached vehicles, cargo and passengers share their carrier's presentation transform. `presentationTime` separately exposes a smoothed clock for decorative animations; authoritative mission time is unchanged.

## Executed numerical comparison

Environment: Node 24.22.3 in the available Linux development workspace. The before/after comparison ran the real shared expedition simulation, one local prediction bridge and simulated ordered input/state delivery for a five-second straight truck acceleration. It used 20 ms deterministic jitter per direction, a 30 Hz authoritative tick, 20 Hz snapshots and a synthetic 60 Hz render clock. This is not a measured browser FPS or a production/WAN benchmark.

The values below are the 95th percentile of the raw per-snapshot prediction correction, before visual correction smoothing, and the maximum after the fix:

| Simulated RTT | Before: p95 correction | After: p95 correction | After: maximum correction |
| --- | --- | --- | --- |
| 50 ms | 0.923 m | 0.013 m | 0.047 m |
| 100 ms | 0.815 m | 0.035 m | 0.041 m |
| 150 ms | 0.667 m | 0.036 m | 0.046 m |
| 200 ms | 0.782 m | 0.030 m | 0.049 m |
| 300 ms | 0.804 m | 0.036 m | 0.061 m |

The same test also passed with 15 Hz and 30 Hz synthetic rendering. No backward-moving presentation frames occurred in any of the fifteen updated straight-driving scenarios. The corresponding new regression asserts p95 below 0.10 m and maximum below 0.15 m, while checking that prediction never changes shared mission facts.

For a separate constant 20 m/s remote-motion test with ±75 ms jitter and one complete presentation snapshot omitted every 29 updates, the minimum/maximum displayed speeds changed from 4.34/22.10 m/s to 17.89/20.68 m/s after warm-up. These are interpolation values in a deterministic model, not real vehicle acceleration measurements. Reliable WebSocket delta packets are never dropped by this test.

## Essential checks executed

- `node --import tsx --test tests/predictionSmoothness.test.ts`: nine passing tests, including all fifteen RTT/render-rate cases, new-input chronology, a 250 ms rendering stall with turning/braking, carrier attachments and recovery after a ten-second paused mission clock.
- Existing prediction, fleet, jump and physical-response tests were rerun successfully. Time-based prediction tests now explicitly start an input at t=0 and integrate the subsequent elapsed interval; they retain tight tolerances for fractional rendering steps.
- `tests/networkConditions.test.ts`: four real SDK clients through a local HTTP/WebSocket latency relay passed 50/100/150/200/300 ms RTT conditions, jitter, omitted complete application snapshots/inputs, convergence after braking and reconnection. This is real local WebSocket transport with simulated delay, not cross-country testing or IP packet loss.
- Frontend and backend type checking passed during integration. The complete release report records the final production builds and browser checks separately.

## Production requirements and practical limits

Both frontend and multiplayer backend must deploy version **1.2.1** from this package. Version checking intentionally rejects an older endpoint. Existing rooms end when the backend process restarts.

The fixes do not promise zero latency, uninterrupted free hosting or 60 FPS on unmeasured hardware. Large browser stalls, WebSocket head-of-line delays, network outages and free-server CPU scheduling can still interrupt play. The HUD diagnostics expose snapshot age, jitter, interpolation delay, replay depth and correction distance so these conditions can be distinguished from rendering load.
