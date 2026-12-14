import type { MeasurementCertificateTrust, MeasurementKeySource, VerifiedMeterKeyBinding } from '@open-charging-cloud/wwcp-poi';

/**
 * The provenance facts that @open-charging-cloud/wwcp-poi verifies for every measurement key
 * (SPECIFICATION.md 14.1): which meter the key belongs to, and how far its X.509 certificate chain
 * was trusted. Both `VerifiedMeterKeyBinding` and `HistoricalMeterKeyBinding` satisfy this shape.
 */
type MeterKey = VerifiedMeterKeyBinding['key'];
export interface MeterKeyProvenance extends Pick<VerifiedMeterKeyBinding, 'meterSource' | 'certificateTrust'> {
    readonly key: Pick<MeterKey, 'certificateChain' | 'certificateThumbprints' | 'certificateNotBefore' | 'certificateNotAfter'> &
                  Partial<Pick<MeterKey, 'algorithm' | 'canonicalId' | 'sourceFormat'>>;
    readonly evidence?: Pick<VerifiedMeterKeyBinding['evidence'], 'verifiedAt' | 'validUntil'>;
}

/**
 * Localization keys for `MeasurementKeySource`. Exhaustive on purpose: a source added by a later
 * wwcp-poi fails the build here instead of reaching a view as a raw identifier.
 */
export const meterSourceLabelKeys: Readonly<Record<MeasurementKeySource, string>> = {
    'evse-meter':       'poiMeterSourceEVSEMeter',
    'station-meter':    'poiMeterSourceStationMeter',
    'charging-station': 'poiMeterSourceChargingStation'
};

/** Localization keys for `MeasurementCertificateTrust`. Exhaustive, as `meterSourceLabelKeys` is. */
export const certificateTrustLabelKeys: Readonly<Record<MeasurementCertificateTrust, string>> = {
    none:             'poiMeterCertificateTrustNone',
    'chain-verified': 'poiMeterCertificateTrustChainVerified',
    'ca-anchored':    'poiMeterCertificateTrustCAAnchored'
};

/**
 * States the source of a measurement key and the trust of its certificate chain, as wwcp-poi
 * verified them. Reports, never decides: a chain that is absent (`none`) is said to be absent and
 * is not turned into a warning, because chargy-gui asks for no chain (`requireCertificateChain`).
 */
export function renderMeterKeyProvenance(binding:  MeterKeyProvenance,
                                         localize: (key: string) => string,
                                         language: string,
                                         doc:      Document = document): readonly HTMLElement[] {
    const rows: HTMLElement[] = [];
    const row = (text: string): HTMLElement => {
        const element = doc.createElement('p');
        element.textContent = text;
        rows.push(element);
        return element;
    };

    row(`${localize('poiMeterSource')}: ${localize(meterSourceLabelKeys[binding.meterSource])}`)
        .setAttribute('data-meter-source', binding.meterSource);
    row(`${localize('poiMeterCertificateTrust')}: ${localize(certificateTrustLabelKeys[binding.certificateTrust])}`)
        .setAttribute('data-certificate-trust', binding.certificateTrust);

    if (binding.key.algorithm)
        row(`${localize('poiMeterKeyProfile')}: ${binding.key.algorithm}`)
            .setAttribute('data-key-algorithm', binding.key.algorithm);
    if (binding.key.sourceFormat === 'spki-der' && binding.key.canonicalId)
        row(`${localize('poiMeterKeySPKI')}: ${binding.key.canonicalId}`)
            .setAttribute('data-spki-sha256', binding.key.canonicalId);
    if (binding.evidence) {
        const { verifiedAt, validUntil } = binding.evidence;
        row(`${localize('poiMeterLocalAuthorization')}: ` +
            new Date(verifiedAt).toLocaleString(language) + ' – ' + new Date(validUntil).toLocaleString(language));
    }

    if (binding.key.certificateChain.length > 0)
        row(`${localize('poiMeterCertificateChain')}: ${binding.key.certificateChain.length}`);

    const notBefore = binding.key.certificateNotBefore;
    const notAfter  = binding.key.certificateNotAfter;
    if (notBefore !== undefined || notAfter !== undefined)
        row(`${localize('poiMeterCertificateValidity')}: ` +
            `${notBefore === undefined ? '…' : new Date(notBefore).toLocaleString(language)} – ` +
            (notAfter === undefined ? '…' : new Date(notAfter).toLocaleString(language)));

    for (const thumbprint of binding.key.certificateThumbprints) {
        const element = doc.createElement('p');
        element.setAttribute('data-certificate-thumbprint', thumbprint);
        element.appendChild(doc.createElement('code')).textContent = thumbprint;
        rows.push(element);
    }

    return rows;
}
