import { isObject, parseJSON, prettyJSON, TrustAnchor, parseHistoricalMeterEvidence, parseSessionPriceEvidence } from '@open-charging-cloud/wwcp-poi';
import type { JSONObject } from '@open-charging-cloud/wwcp-poi';
import type { ChargyInterfaces, IChargingSession } from '@open-charging-cloud/chargy-core';
import { getSessionSourceFile } from '@open-charging-cloud/chargy-core';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import type { StationProofDocument } from './stationProofData.js';
import type { StoredTrustAnchorData } from './trustAnchorData.js';
import { keyStatementURL, parseTrustAnchorData } from './trustAnchorData.js';
import { stationEVSEId } from './poiURLs.js';

export const sessionPOIContext = 'https://open.charging.cloud/contexts/chargy/poiEvidence/v1';
export interface SessionPOIEvidence {
    /** Local association only. Never read from, or written to, the evidence envelope. */
    readonly sourceSha256?: string;
    readonly evseId: string;
    readonly sessionId?: string;
    readonly roamingNetworkId?: string;
    readonly document?: StationProofDocument;
    readonly historicalEvidence?: string;
    readonly priceEvidence?: string;
    /** Original live envelopes for audit/export only; never restored as authorization. */
    readonly liveDocuments?: readonly string[];
    readonly priceSource?: {readonly origin:'embedded'|'network';readonly sourceURL:string;readonly receivedAt:string};
    readonly historicalSource?: { readonly source: string; readonly receivedAt: string };
    /** Untrusted audit metadata; never consumed by a trust resolver. */
    readonly archiveAudit?: string;
    readonly bootstrap?: { readonly anchor: TrustAnchor; readonly document: StoredTrustAnchorData };
    readonly error?: string;
}

function sourceDigest(data: ArrayBuffer | Uint8Array): string {
    return bytesToHex(sha256(data instanceof Uint8Array ? data : new Uint8Array(data)));
}

/** Capture before copying a session. Core owns the original expanded input in a WeakMap. */
export function sessionSourceDigest(session: IChargingSession): string | undefined {
    const data = getSessionSourceFile(session)?.data;
    return data === undefined ? undefined : sourceDigest(data);
}

function sourceScope(entries: readonly SessionPOIEvidence[], requested?: string): string | undefined {
    if (requested !== undefined) return requested;
    const scopes = new Set(entries.map(entry => entry.sourceSha256));
    if (scopes.size > 1) throw new Error('Multiple input sources require an explicit session source');
    return entries[0]?.sourceSha256;
}

/** Replace only the matching association inside the same input. */
export function replaceSessionPOIEvidence(sources:readonly SessionPOIEvidence[],updated:SessionPOIEvidence,sessionId:string,count:number):readonly SessionPOIEvidence[] {
    const scope = sourceScope(sources, updated.sourceSha256);
    const replacement = scope === undefined ? updated : { ...updated, sourceSha256: scope };
    const retained = sources.filter(item => item.sourceSha256 !== scope || item.evseId !== updated.evseId ||
        !(item.sessionId === sessionId || (count === 1 && item.sessionId === undefined)));
    return [...retained, replacement];
}

/** Read the original source with POI's lossless parser before Core performs its own conversion. No trust is imported. */
export function readSessionPOIEvidence(input: string | ChargyInterfaces.IFileInfo | readonly ChargyInterfaces.IFileInfo[]): readonly SessionPOIEvidence[] {
    const files = typeof input === 'string' ? [{ name: 'clipboard', data: new TextEncoder().encode(input) }]
        : Array.isArray(input) ? input as readonly ChargyInterfaces.IFileInfo[] : [input as ChargyInterfaces.IFileInfo];
    const result: SessionPOIEvidence[] = [];
    for (const file of files) {
        if (file.data === undefined || file.error !== undefined) continue;
        let text: string;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(file.data); }
        catch { continue; }
        if (!text.trimStart().startsWith('{') || !text.includes('poiEvidence')) continue;
        try {
            if (text.length > 8 * 1024 * 1024) throw new Error('POI session input exceeds 8 MiB');
            const value = parseJSON(text);
            if (!isObject(value) || value['poiEvidence'] === undefined) continue;
            const evidence = value['poiEvidence'];
            if (!isObject(evidence) || evidence['@context'] !== sessionPOIContext)
                throw new Error('Unsupported POI session evidence');
            const evseId = stationEVSEId(requiredText(evidence, 'EVSEId'));
            const suppliedSessionId = evidence['sessionId'];
            if (suppliedSessionId !== undefined && (typeof suppliedSessionId !== 'string' || suppliedSessionId.trim() === ''))
                throw new Error('Invalid POI session association');
            const proof = evidence['chargingStationProof'];
            const historical = evidence['historicalEvidence'];
            const historicalText = historical === undefined ? undefined : typeof historical === 'string' ? historical : prettyJSON(historical);
            if (historicalText !== undefined) {
                if (new TextEncoder().encode(historicalText).length > 4 * 1024 * 1024) throw new Error('Historical evidence exceeds 4 MiB');
                if (parseHistoricalMeterEvidence(parseJSON(historicalText)).evseId !== evseId) throw new Error('Historical evidence belongs to another EVSE');
            }
            const proofText = proof === undefined ? undefined : typeof proof === 'string' ? proof : prettyJSON(proof);
            if (proofText !== undefined && new TextEncoder().encode(proofText).length > 2 * 1024 * 1024)
                throw new Error('Embedded station proof exceeds 2 MiB');
            if (proofText !== undefined) parseJSON(proofText);
            const receivedAt = new Date().toISOString();
            const prices=evidence['priceEvidence'];
            const priceText=prices===undefined?undefined:typeof prices==='string'?prices:prettyJSON(prices);
            if(priceText!==undefined){
                if(new TextEncoder().encode(priceText).length>4*1024*1024)throw new Error('Price evidence exceeds 4 MiB');
                if(parseSessionPriceEvidence(parseJSON(priceText)).evseId!==evseId)throw new Error('Price evidence belongs to another EVSE');
            }
            const liveDocuments=evidence['liveDocuments'];
            if(liveDocuments!==undefined&&(!Array.isArray(liveDocuments)||liveDocuments.some(item=>typeof item!=='string')||new TextEncoder().encode(JSON.stringify(liveDocuments)).length>8*1024*1024))throw new Error('Invalid original live document archive');
            const archiveAudit = evidence['archiveAudit'];
            if (archiveAudit !== undefined && (typeof archiveAudit !== 'string' || archiveAudit.length > 2 * 1024 * 1024))
                throw new Error('Invalid archival audit metadata');
            let bootstrap: SessionPOIEvidence['bootstrap'];
            if (evidence['bootstrap'] !== undefined) {
                const supplied = evidence['bootstrap'];
                if (!isObject(supplied)) throw new Error('Invalid POI bootstrap');
                const anchor = TrustAnchor.parse(requiredText(supplied, 'trustAnchor'));
                const suppliedStatement = supplied['keyStatement'];
                const statementText = typeof suppliedStatement === 'string' ? suppliedStatement : prettyJSON(suppliedStatement ?? null);
                if (new TextEncoder().encode(statementText).length > 1024 * 1024)
                    throw new Error('Embedded KeyStatement exceeds 1 MiB');
                const document: StoredTrustAnchorData = { origin: 'embedded', sourceURL: keyStatementURL(anchor.urls[0] ?? ''),
                    downloadedAt: receivedAt, text: statementText };
                parseTrustAnchorData(anchor, document);
                bootstrap = { anchor, document };
            }
            const network = evidence['roamingNetworkId'];
            if (network !== undefined && typeof network !== 'string') throw new Error('Invalid network hint');
            result.push({ evseId, sourceSha256: sourceDigest(file.data),
                ...(Array.isArray(liveDocuments)?{liveDocuments:liveDocuments as string[]}:{}),
                ...(priceText===undefined?{}:{priceEvidence:priceText,priceSource:{origin:'embedded' as const,sourceURL:`input:${file.name}`,receivedAt}}),
                ...(typeof archiveAudit === 'string' ? { archiveAudit } : {}),
                ...(historicalText === undefined ? {} : { historicalEvidence: historicalText }),
                ...(historicalText === undefined ? {} : { historicalSource: {source:`input:${file.name}`,receivedAt} }),
                ...(typeof suppliedSessionId === 'string' ? { sessionId: suppliedSessionId } : {}),
                ...(typeof network === 'string' ? { roamingNetworkId: network } : {}),
                ...(proofText === undefined ? {} : { document: { origin: 'embedded' as const,
                    sourceURL: `input:${file.name}`, downloadedAt: receivedAt, text: proofText } }),
                ...(bootstrap === undefined ? {} : { bootstrap }) });
        }
        catch (error) { result.push({ evseId: '', sourceSha256: sourceDigest(file.data), error: error instanceof Error ? error.message : String(error) }); }
    }
    return result;
}

function requiredText(value: JSONObject, key: string): string {
    const text = value[key];
    if (typeof text !== 'string' || text.trim() === '') throw new Error(`Missing ${key}`);
    return text;
}

/** Conflicting imported/signed EVSE identities are never resolved by guessing from a proof or an EVSE prefix. */
export function sessionEVSEId(session: Pick<IChargingSession, 'EVSEId' | 'EVSE'> & { readonly ocmf?: { readonly chargePointIdentificationType?: string; readonly chargePointIdentification?: string } }): string | undefined {
    const ids = [session.EVSEId, session.EVSE?.['@id']];
    if (session.ocmf?.chargePointIdentificationType === 'EVSEID') ids.push(session.ocmf.chargePointIdentification);
    const known = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.trim() !== '').map(stationEVSEId))];
    if (known.length > 1) throw new Error('Conflicting EVSE identities in this session');
    return known[0];
}

/** True only when a record or live session actually carries WWCP_POI evidence or active live POI state. */
export function hasSessionPOIContext(sources: readonly SessionPOIEvidence[] | undefined, hasLiveState: boolean): boolean {
    return (sources?.length ?? 0) > 0 || hasLiveState;
}

/** sessionCount is local to the selected source. Never fall back to another source on a miss. */
export function evidenceForSession(entries: readonly SessionPOIEvidence[], evseId: string, sessionId: string,
                                   sessionCount: number, sourceSha256?: string): SessionPOIEvidence | undefined {
    const scope = sourceScope(entries, sourceSha256);
    const evidence = entries.filter(entry => entry.sourceSha256 === scope);
    const invalid = evidence.find(item => item.error !== undefined);
    if (invalid !== undefined) throw new Error(invalid.error);
    const matching = evidence.filter(item => item.evseId === evseId && (item.sessionId === sessionId || item.sessionId === undefined && sessionCount === 1));
    if (matching.length > 1) throw new Error('Multiple competing POI documents for this session');
    // A supplied association for this exact session must not silently turn into an unrelated lookup.
    if (matching.length === 0 && evidence.some(item => item.sessionId === sessionId || item.sessionId === undefined && sessionCount === 1))
        throw new Error('The supplied POI evidence belongs to another EVSE');
    return matching[0];
}

/** Resolve a merged CTR while the original Core session objects are still available. */
export function evidenceForChargingSession(entries: readonly SessionPOIEvidence[], session: IChargingSession,
    sessions: readonly IChargingSession[]): SessionPOIEvidence | undefined {
    const evse = sessionEVSEId(session);
    if (evse === undefined) return undefined;
    if (!sessions.includes(session)) throw new Error('The session is not part of this import');
    const source = sessionSourceDigest(session);
    if (source === undefined && sessions.length > 1 && entries.some(item => item.sourceSha256 !== undefined))
        throw new Error('Original input required for multi-session POI lookup');
    const count = source === undefined ? sessions.length :
        sessions.filter(candidate => sessionSourceDigest(candidate) === source).length;
    return evidenceForSession(entries, evse, session['@id'], count, source);
}

export function liveEVSEId(station: unknown): string | undefined {
    if (station === null || typeof station !== 'object') return undefined;
    const evse: unknown = (station as { EVSE?: unknown }).EVSE;
    if (evse === null || typeof evse !== 'object') return undefined;
    const id: unknown = (evse as { '@id'?: unknown })['@id'];
    return typeof id === 'string' ? stationEVSEId(id) : undefined;
}

/** Export as original JSON text so Core's ordinary JSON serializer cannot round signed decimal values. */
export function exportSessionPOIEvidence(evidence: SessionPOIEvidence): Record<string, unknown> {
    if (evidence.error !== undefined) throw new Error('Cannot export invalid POI evidence');
    return { '@context': sessionPOIContext, EVSEId: evidence.evseId,
        ...(evidence.liveDocuments===undefined?{}:{liveDocuments:[...evidence.liveDocuments]}),
        ...(evidence.priceEvidence===undefined?{}:{priceEvidence:evidence.priceEvidence}),
        ...(evidence.historicalEvidence === undefined ? {} : { historicalEvidence: evidence.historicalEvidence }),
        ...(evidence.archiveAudit === undefined ? {} : { archiveAudit: evidence.archiveAudit }),
        ...(evidence.sessionId === undefined ? {} : { sessionId: evidence.sessionId }),
        ...(evidence.roamingNetworkId === undefined ? {} : { roamingNetworkId: evidence.roamingNetworkId }),
        ...(evidence.document === undefined ? {} : { chargingStationProof: evidence.document.text }),
        ...(evidence.bootstrap === undefined ? {} : { bootstrap: {
            trustAnchor: evidence.bootstrap.anchor.toQRCode(), keyStatement: evidence.bootstrap.document.text } }) };
}
