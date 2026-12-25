/** Judges a site's files off the main thread, with every way out of the worker removed first. */
import { draftRepair, evaluate, type AuditReport, type Repair, type SiteBundle } from '../packages/validator/src/index.ts';

for (const door of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker', 'RTCPeerConnection']) {
  Object.defineProperty(self, door, { value: undefined, configurable: false, writable: false });
}

export interface AuditJob { bundle: SiteBundle; trustedOrigins: string[]; repair: boolean }
export type AuditDone = { ok: true; report: AuditReport; repair: { repairs: Repair[]; report: AuditReport } | null } | { ok: false; error: string };

self.onmessage = async ({ data }: MessageEvent<AuditJob>) => {
  let done: AuditDone;
  try {
    const guard = { trustedOrigins: data.trustedOrigins };
    const report = await evaluate(data.bundle, guard);
    done = { ok: true, report, repair: data.repair ? await draftRepair(data.bundle, report, guard) : null };
  } catch (error) {
    done = { ok: false, error: (error as Error).message };
  }
  self.postMessage(done);
};
