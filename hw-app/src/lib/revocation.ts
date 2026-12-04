/** true = revoked, false = still allowed, null = could not check (offline or server unreachable). */
export async function isRevoked(deviceId: string): Promise<boolean | null> {
  if (!navigator.onLine) return null;
  try {
    const res = await fetch(`/api/devices/${deviceId}/revocation`);
    if (!res.ok) return null;
    return ((await res.json()) as { revoked: boolean }).revoked;
  } catch {
    return null;
  }
}