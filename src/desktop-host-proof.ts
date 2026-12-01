import { z } from 'zod';
import { stableJson } from './routine-fingerprint.js';

// Reuse original Codync Ed25519 host identity; this is a signed software/session binding, not TPM attestation.
export const desktopHostProofSchema=z.object({version:z.literal(1),type:z.literal('kada/system-desktop-host/v1'),computerId:z.string().regex(/^[A-Za-z0-9_-]{22}$/),scopeId:z.string().regex(/^[a-f0-9]{64}$/),driverKey:z.string().regex(/^[a-f0-9]{64}$/),deviceId:z.string().min(1).max(100),sessionId:z.string().min(1).max(80),physicalSession:z.string().regex(/^win-[a-f0-9]{64}$/),nonce:z.string().regex(/^[A-Za-z0-9_-]{43}$/),issuedAt:z.number().int().positive().safe(),expiresAt:z.number().int().positive().safe()}).strict().refine(value=>value.expiresAt>value.issuedAt&&value.expiresAt-value.issuedAt<=30000,'Use the same short-lived original desktop identity proof.');
export type DesktopHostProof=z.output<typeof desktopHostProofSchema>;
export const desktopHostProofBytes=(value:DesktopHostProof)=>Buffer.from(stableJson(desktopHostProofSchema.parse(value)),'utf8');
