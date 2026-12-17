import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import base from './vitest.config.js';

const executablePath = process.env.CHARGY_CHROMIUM_PATH;
const coverage = base.test.coverage;

export default defineConfig({
    test: {
        projects: [
            { test: { name: 'node', environment: 'node', env: base.test.env, include: base.test.include } },
            { optimizeDeps: { include: [
                '@open-charging-cloud/chargy-core', '@open-charging-cloud/wwcp-poi',
                '@noble/hashes/hmac.js', '@noble/hashes/sha2.js'
            ] }, test: {
                name: 'browser',
                include: ['tests/**/*.browser.ts'],
                browser: {
                    enabled: true,
                    headless: true,
                    provider: playwright({ launchOptions: executablePath ? { executablePath } : {} }),
                    instances: [{ browser: 'chromium' }]
                }
            } }
        ],
        coverage: {
            ...coverage,
            reportsDirectory: 'artifacts/combined-coverage',
            reporter: ['text', 'html', 'json-summary'],
            thresholds: {
                ...coverage.thresholds,
                'src/trustStore.ts': { branches: 50 },
                'src/livePOISession.ts': { branches: 65 },
                'src/verificationReviewView.ts': { branches: 75 },
                'src/measurementTrace.ts': { branches: 80 },
                'src/verificationEvidence.ts': { branches: 90 },
                'src/verificationService.ts': { branches: 60 },
                'src/verificationServiceView.ts': { branches: 75 }
            }
        }
    }
});
