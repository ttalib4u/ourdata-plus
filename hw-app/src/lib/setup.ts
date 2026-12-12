import { api, type SessionUser } from './api';
import {
  generateDataKey,
  PBKDF2_ITERATIONS,
  pinWrappingKey,
  randomSalt,
  recoveryWrappingKey,
  wrapDataKey,
} from './crypto';
import { saveSetup, type DeviceInfo } from './db';

/** Registers this phone for a signed-in health worker and protects its data with their PIN. */
export async function registerThisPhone(
  user: SessionUser,
  label: string,
  pin: string,
  onProgress: (text: string) => void = () => {},
): Promise<{ device: DeviceInfo; dataKey: CryptoKey }> {
  onProgress('Registering this phone…');
  const registration = await api<{ deviceId: string; recoverySecret: string }>('/devices/register', {
    method: 'POST',
    body: { label, userAgent: navigator.userAgent.slice(0, 300) },
  });

  onProgress('Securing this phone…');
  const dataKey = await generateDataKey();
  const salt = randomSalt();
  const pinKey = await pinWrappingKey(pin, salt, PBKDF2_ITERATIONS);
  const recoveryKey = await recoveryWrappingKey(registration.recoverySecret);
  const [wrappedByPin, wrappedByRecovery] = await Promise.all([
    wrapDataKey(dataKey, pinKey),
    wrapDataKey(dataKey, recoveryKey),
  ]);

  const device: DeviceInfo = {
    deviceId: registration.deviceId,
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    phcId: user.phcId ?? '',
    phcName: user.phcName ?? '',
    label,
    registeredAt: new Date().toISOString(),
  };
  await saveSetup(device, { salt, iterations: PBKDF2_ITERATIONS, wrappedByPin, wrappedByRecovery });

  try {
    await navigator.storage?.persist?.();
  } catch {
    // Not critical.
  }
  return { device, dataKey };
}