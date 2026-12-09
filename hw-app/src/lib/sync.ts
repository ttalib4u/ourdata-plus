import { api } from './api';
import type { DeviceInfo } from './db';
import { deleteVisit, displayName, loadVisits, type Visit } from './visits';

export interface RejectedVisit {
  localId: string;
  name: string;
  message: string;
}

export interface UploadOutcome {
  uploaded: number;
  rejected: RejectedVisit[];
}

interface UploadResult {
  localId: string;
  status: 'accepted' | 'already_received' | 'rejected' | 'error';
  message?: string;
}

const BATCH_SIZE = 10;

/** What the server needs: the visit without the full copies of questionnaire definitions. */
function toPayload(visit: Visit) {
  const { screening, returning, followUp, ...rest } = visit;
  return {
    ...rest,
    returning: returning ? { followUpId: returning.followUpId } : undefined,
    followUp: followUp ?? undefined,
    screening: screening
      ? {
          results: screening.results.map((r) => ({
            versionId: r.versionId,
            answers: r.answers,
            complete: r.complete,
            completedAt: r.completedAt,
          })),
        }
      : undefined,
  };
}

/** Uploads every completed visit, and deletes each one from the phone once the server confirms it. */
export async function uploadCompletedVisits(device: DeviceInfo, dataKey: CryptoKey): Promise<UploadOutcome> {
  const completed = (await loadVisits(dataKey)).filter((v) => v.status === 'screened');
  const outcome: UploadOutcome = { uploaded: 0, rejected: [] };

  for (let i = 0; i < completed.length; i += BATCH_SIZE) {
    const batch = completed.slice(i, i + BATCH_SIZE);
    const { results } = await api<{ results: UploadResult[] }>('/sync/visits', {
      method: 'POST',
      body: { visits: batch.map(toPayload) },
      headers: { 'X-Device-Id': device.deviceId },
    });

    for (const result of results) {
      if (result.status === 'accepted' || result.status === 'already_received') {
        await deleteVisit(result.localId);
        outcome.uploaded++;
      } else if (result.status === 'rejected') {
        const visit = batch.find((v) => v.localId === result.localId);
        outcome.rejected.push({
          localId: result.localId,
          name: visit ? displayName(visit) : 'A visit',
          message: result.message ?? 'Not accepted',
        });
      }
      // 'error' stays on the phone and is retried next time.
    }
  }
  return outcome;
}