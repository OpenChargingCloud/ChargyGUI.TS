# Security Policy

The following document gives you an overview of the security policy of the ChargyGUI library (`@open-charging-cloud/chargy-gui`).

## Supported Versions

The following versions are actively supported for security updates:

| Version   | Supported          |
| --------- | ------------------ |
| >= 0.10.0 | :white_check_mark: |
| < 0.10.0  | :x:                |

Versions before 0.10.0 allow only `@open-charging-cloud/chargy-core` up to
0.27.x. Those versions do not compare every reading shown by a charge
transparency record read as JSON with its signed data, so an edited record can
show another unit, scale, time or meter, and for ChargePoint also another value,
as validly signed. In OCMF sessions this applies to the value of the last reading
when its signed document was removed. A calibration certificate (DCC) can also
stall them for minutes. Core 0.28.0 fixes this. Load a record again that was
checked with an earlier version, if it was a converted file (`.chargy`, CTR JSON)
and not the original file of the manufacturer.
See the [Core release notes](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/dc8c3e35b36c7d5b8c2dbaef8a5ae1094ede1300/CHANGELOG.md).

Versions before 0.8.0 allow only `@open-charging-cloud/chargy-core` 0.22.x,
whose EV reconciliation accepts unsigned station uncertainty and declared cable
and on-board charger losses as reference terms. Core 0.23.0 excludes them, and
the `^0.22.2` range of 0.7.x cannot install that release, so the floor moves
with it: as with 0.7.1, the dependency range of ChargyGUI decides which
verification core an application actually verifies with
([`src/index.ts`](src/index.ts) re-exports it). Applications on 0.7.x should
treat existing reconciliation verdicts as requiring review and repeat the check
from the original inputs.
See the [Core release notes](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/644cd3480c5f1ee21669bc982078ab2b7329fe9a/CHANGELOG.md).

Versions before 0.7.1 allow `@open-charging-cloud/chargy-core` 0.22.1 and
earlier, whose verification of a charge transparency record read as JSON takes
the verification status an EDL40 or PCDF document carries at face value and
does not compare a BSM reading's displayed value with its signed RCR. A forged
record can therefore show a changed meter value as validly signed. Because
[`src/index.ts`](src/index.ts) re-exports the verification core, an
application that verifies through ChargyGUI is affected by this as well. 0.7.1
raises the floor to `^0.22.2`; see the
[ChargyCore security policy](https://github.com/OpenChargingCloud/ChargyCore.TS/blob/master/SECURITY.md).

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, please use GitHub's private vulnerability reporting ("Report a vulnerability" in the Security tab of this repository) or send an encrypted report via email to `info@graphdefined.com` (PGP Key ID `0xC6CBE6A4`, Fingerprint `3CD0 09F4 0008 616A 91D0 7646 2DD3 B48B C6CB E6A4`).

Please include as much detail as possible to help reproduce and assess the issue (affected component, minimal input sample, expected vs. actual behavior).

Vulnerabilities will be fixed as soon as possible, but remember that the transparency software built on this library has to be certified by German regulators (e.g. PTB) to remain a lawful software under the German calibration law (*Eichrecht*). Release and certification cycles can take days, weeks, or months.
