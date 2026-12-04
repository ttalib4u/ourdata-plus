import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Smartphone } from 'lucide-react';
import { api } from '../api/client';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';

interface Device {
  id: string;
  label: string;
  registeredAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  revokedBy: string | null;
}

export function DevicesSection({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['devices', userId],
    queryFn: () => api<{ devices: Device[] }>(`/devices?userId=${userId}`),
  });

  const revoke = useMutation({
    mutationFn: (deviceId: string) =>
      api(`/devices/${deviceId}/revoke`, { method: 'POST', body: { reason: 'Revoked from the dashboard' } }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['devices', userId] });
    },
  });

  const devices = query.data?.devices ?? [];

  return (
    <section className="access-zone" aria-label="Phones">
      <div>
        <h3>Phones</h3>
        <p className="muted small">
          Phones this health worker has set up. Revoke a lost or replaced phone to erase OurData+ data on it the next
          time it connects.
        </p>
      </div>
      {query.isError && <div className="alert error">{errorMessage(query.error)}</div>}
      {revoke.isError && <div className="alert error">{errorMessage(revoke.error)}</div>}
      {query.data && devices.length === 0 && <p className="muted small">No phones set up yet.</p>}
      {devices.map((device) => (
        <div key={device.id} className="access-row">
          <div className="device-text">
            <Smartphone size={18} aria-hidden="true" />
            <div>
              <h3>{device.label}</h3>
              <p className="muted">
                {device.revokedAt
                  ? `Revoked ${formatDateTime(device.revokedAt)}${device.revokedBy ? ` by ${device.revokedBy}` : ''}`
                  : `Set up ${formatDateTime(device.registeredAt)}, last seen ${formatDateTime(device.lastSeenAt)}`}
              </p>
            </div>
          </div>
          {device.revokedAt ? (
            <span className="status status-off">Revoked</span>
          ) : (
            <button
              type="button"
              className="danger small"
              disabled={revoke.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Revoke "${device.label}"? OurData+ data on that phone will be erased the next time it connects, including any records not yet synced.`,
                  )
                ) {
                  revoke.mutate(device.id);
                }
              }}
            >
              Revoke
            </button>
          )}
        </div>
      ))}
    </section>
  );
}