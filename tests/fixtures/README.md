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

`VerificationReportFlow/` holds the verification report flow fixtures of
OpenChargingCloud/ChargyCore.TS at `dc8c3e3` (tag `v0.28.0`), under AGPL-3.0-only:
the exported report, a report checked without the meter-key trust, a tampered
export, and the four answers of a verification service, with `expected.json`
naming what an application has to show for each file. `keys.json` holds the
public test keys, the time quorum and the long-term policy, and
`historical.key-policy.json` is the meter-key trust those reports were checked
with, copied from `tests/fixtures/VerificationReport/` of the same commit. All
keys are public TEST keys and all times are simulated. `tests/verificationReportFlow.test.ts`
checks the GUI's display against `expected.json`; regenerate the files in
ChargyCore.TS and copy them again after a Core version change.

`core-0.27.0-export.vep` is `VerificationReportFlow/step1-export.vep` of
ChargyCore.TS `v0.27.0`, kept unchanged to show how a report of an earlier
version is explained.

`chargycore-rs-v7.json` is a report of ChargyCore.RS, copied from
`tests/fixtures/VerificationReport/` of ChargyCore.TS `v0.28.0`.

`stored-by-gui-0.9.0.json` holds the local database entries the published GUI
0.9.0 with WWCP/POI 0.9.0 wrote in Chromium. WWCP/POI 0.10.0 refuses some of
them; the file states which and why. Do not regenerate it with a later version.
