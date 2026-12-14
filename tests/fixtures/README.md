Signed public test vectors copied from OpenChargingCloud/ChargyCore.TS at
`723c48b9f4e9c8aa9461ae6d1c3392bf5e56af73`, under AGPL-3.0-only.
Sources are `tests/fixtures/POILive/*.json`, `tests/fixtures/ALFEN/signed-negative-scale.alfen`
and `tests/fixtures/VerificationReport/{ptb.json,ptb.mcbor,historical*.report.json}`.
The live tests use a fixed verification clock and authorize only these test keys in memory.

`ev.report.json` was generated with ChargyCore 0.23.0 from its
`CTR-EV/full-session-ctr-ev.json` using the energy balance policy in
`scripts/test-poi-vectors.mjs`, without a creation timestamp.

`transition.json` contains the public bootstrap, clock, signed policy and target
from OpenChargingCloud/WWCP_POI.TS `tests/vectors/trust-transitions.json`
at `fbccd66a8d0499baf5f8069d5b3825730cb2b049` (AGPL-3.0-only).
