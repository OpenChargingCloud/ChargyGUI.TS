import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    env: {
      TZ: "UTC"
    },
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      exclude: [
        "src/index.ts",
        "src/wwcpPoi.ts"
      ],
      // Minimum per-file branch-coverage gates for Layer A (legally-relevant
      // verification detail rendering), Layer B (security & trust-boundary
      // helpers), and pure-logic Layer C WWCP-POI modules (PTB WELMEC 7.2 /
      // EU MID & EU CRA regression guard).
      thresholds: {
        // Layer A — Legally-relevant verification detail rendering & safe DOM
        "src/sessionUIState.ts":           { branches: 100 },
        "src/measurementDetailsRenderer.ts": { branches: 85 },
        "src/domHelpers.ts":               { branches: 80 },

        // Layer B — Security & trust-boundary helpers
        "src/poiURLs.ts":                  { branches: 100 },
        "src/poiTransport.ts":             { branches: 95 },
        "src/securityFingerprintView.ts":  { branches: 95 },
        "src/liveLinkTrust.ts":            { branches: 95 },
        "src/roamingNetworks.ts":          { branches: 85 },
        "src/browserFiles.ts":             { branches: 85 },
        "src/trustedPublicKeys.ts":        { branches: 85 },
        "src/securityFingerprint.ts":      { branches: 85 },

        // Layer C — Pure-logic WWCP-POI, CTR-EV & historical verification views/loaders
        "src/anchorKeyTrust.ts":           { branches: 95 },
        "src/poiConsistencyView.ts":       { branches: 95 },
        "src/sessionMeterKeyView.ts":      { branches: 90 },
        "src/meterKeyProvenance.ts":       { branches: 100 },
        "src/evLocalization.ts":           { branches: 85 },
        "src/trustAnchorPreview.ts":       { branches: 75 },
        "src/historicalSessionPanel.ts":   { branches: 75 },
        "src/stationProofData.ts":         { branches: 75 },
        "src/evSessionPanel.ts":           { branches: 75 },
        "src/evVerificationViews.ts":      { branches: 60 },
        "src/evBalanceView.ts":            { branches: 75 },
        "src/sessionVerificationView.ts":  { branches: 70 },
        "src/sessionNotices.ts":           { branches: 90 },
        "src/poiVerificationView.ts":      { branches: 75 },
        "src/longTermView.ts":             { branches: 90 },
        "src/poiVerification.ts":          { branches: 80 },
        "src/verificationEvidence.ts":     { branches: 75 },
        "src/verificationService.ts":      { branches: 90 },
        "src/verificationServiceView.ts":  { branches: 75 },
        "src/applicationCheckView.ts":     { branches: 65 },
        "src/verificationTexts.ts":        { branches: 60 },
        "src/measurementTrace.ts":         { branches: 85 },
        "src/dccVerificationView.ts":      { branches: 90 }
      }
    }
  }
});
