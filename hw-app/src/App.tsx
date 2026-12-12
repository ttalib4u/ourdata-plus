import { useCallback, useEffect, useState } from 'react';
import { ChangePasswordForm } from './components/ChangePasswordForm';
import { Screen } from './components/ui';
import { logout, type SessionUser } from './lib/api';
import { eraseAll, getDevice, getLock, type DeviceInfo } from './lib/db';
import { useAutoLock } from './lib/hooks';
import { isRevoked } from './lib/revocation';
import type { DueFollowUp } from './lib/followUps';
import type { Visit } from './lib/visits';
import { ChoicesScreen } from './screens/ChoicesScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { HomeScreen } from './screens/HomeScreen';
import { MessageScreen } from './screens/MessageScreen';
import { PinScreen } from './screens/PinScreen';
import { RecoveryScreen } from './screens/RecoveryScreen';
import { SetupScreen } from './screens/SetupScreen';
import { SignInScreen } from './screens/SignInScreen';
import { VisitFlow } from './screens/VisitFlow';

type View =
  | { name: 'home' }
  | { name: 'history' }
  | { name: 'choices' }
  | { name: 'visit'; visit?: Visit; followUp?: DueFollowUp; key: string };

type Stage =
  | { name: 'loading' }
  | { name: 'signIn' }
  | { name: 'changePassword' }
  | { name: 'setup'; user: SessionUser }
  | { name: 'locked'; device: DeviceInfo }
  | { name: 'recovery'; device: DeviceInfo; reason: 'lockedOut' | 'forgot' }
  | { name: 'unlocked'; device: DeviceInfo; dataKey: CryptoKey; view: View }
  | { name: 'message'; title: string; body: string };

export default function App() {
  const [stage, setStage] = useState<Stage>({ name: 'loading' });

  const handleRevoked = useCallback(async () => {
    await eraseAll();
    setStage({
      name: 'message',
      title: 'This phone has been revoked',
      body: 'An administrator revoked this phone, so the OurData+ data on it has been erased. Sign in to set it up again.',
    });
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function start() {
      const device = await getDevice();
      if (cancelled) return;
      if (!device) {
        setStage({ name: 'signIn' });
        return;
      }
      const lock = await getLock();
      if (cancelled) return;
      setStage(lock.lockedOut ? { name: 'recovery', device, reason: 'lockedOut' } : { name: 'locked', device });
      if ((await isRevoked(device.deviceId)) === true && !cancelled) await handleRevoked();
    }

    const onOnline = () => {
      void (async () => {
        const device = await getDevice();
        if (device && (await isRevoked(device.deviceId)) === true) await handleRevoked();
      })();
    };

    void start();
    window.addEventListener('online', onOnline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', onOnline);
    };
  }, [handleRevoked]);

  const lock = useCallback(() => {
    setStage((current) => (current.name === 'unlocked' ? { name: 'locked', device: current.device } : current));
  }, []);

  useAutoLock(stage.name === 'unlocked', lock);

  const showView = useCallback((view: View) => {
    setStage((current) => (current.name === 'unlocked' ? { ...current, view } : current));
  }, []);

  const unlocked = (device: DeviceInfo, dataKey: CryptoKey): Stage => ({
    name: 'unlocked',
    device,
    dataKey,
    view: { name: 'home' },
  });

  const continueAfterSignIn = useCallback((user: SessionUser) => {
    if (!user.roles.includes('health_worker')) {
      void logout();
      setStage({
        name: 'message',
        title: 'For health workers only',
        body: 'This app is for health workers. Other roles use the council dashboard.',
      });
      return;
    }
    if (user.mustChangePassword) {
      setStage({ name: 'changePassword' });
      return;
    }
    if (!user.phcId) {
      void logout();
      setStage({
        name: 'message',
        title: 'No PHC assigned yet',
        body: 'Ask an administrator to assign you to your PHC, then sign in again.',
      });
      return;
    }
    setStage({ name: 'setup', user });
  }, []);

  switch (stage.name) {
    case 'loading':
      return <div className="loading">Opening OurData+…</div>;

    case 'signIn':
      return <SignInScreen onSignedIn={continueAfterSignIn} onDemoReady={(device, dataKey) => setStage(unlocked(device, dataKey))} />;

    case 'changePassword':
      return (
        <Screen title="Choose your password" intro="Replace the temporary password your administrator gave you.">
          <ChangePasswordForm onDone={continueAfterSignIn} />
        </Screen>
      );

    case 'setup':
      return <SetupScreen user={stage.user} onDone={(device, dataKey) => setStage(unlocked(device, dataKey))} />;

    case 'locked':
      return (
        <PinScreen
          device={stage.device}
          onUnlocked={(dataKey) => setStage(unlocked(stage.device, dataKey))}
          onLockedOut={() => setStage({ name: 'recovery', device: stage.device, reason: 'lockedOut' })}
          onForgot={() => setStage({ name: 'recovery', device: stage.device, reason: 'forgot' })}
          onDemoReady={(device, dataKey) => setStage(unlocked(device, dataKey))}
        />
      );

    case 'recovery':
      return (
        <RecoveryScreen
          device={stage.device}
          reason={stage.reason}
          onRecovered={(dataKey) => setStage(unlocked(stage.device, dataKey))}
          onRevoked={() => void handleRevoked()}
          onBack={() => setStage({ name: 'locked', device: stage.device })}
        />
      );

    case 'unlocked':
      if (stage.view.name === 'visit') {
        return (
          <VisitFlow
            key={stage.view.key}
            device={stage.device}
            dataKey={stage.dataKey}
            existing={stage.view.visit}
            followUp={stage.view.followUp}
            onClose={() => showView({ name: 'home' })}
          />
        );
      }
      if (stage.view.name === 'choices') {
        return <ChoicesScreen device={stage.device} onClose={() => showView({ name: 'home' })} />;
      }
      if (stage.view.name === 'history') {
        return (
          <HistoryScreen
            device={stage.device}
            onBack={() => showView({ name: 'home' })}
            onRevoked={() => void handleRevoked()}
          />
        );
      }
      return (
        <HomeScreen
          device={stage.device}
          dataKey={stage.dataKey}
          onLock={lock}
          onRevoked={() => void handleRevoked()}
          onStartVisit={() => showView({ name: 'visit', key: crypto.randomUUID() })}
          onOpenVisit={(visit) => showView({ name: 'visit', visit, key: visit.localId })}
          onOpenHistory={() => showView({ name: 'history' })}
          onStartFollowUp={(followUp) => showView({ name: 'visit', followUp, key: crypto.randomUUID() })}
          onOpenChoices={() => showView({ name: 'choices' })}
        />
      );

    case 'message':
      return (
        <MessageScreen
          title={stage.title}
          body={stage.body}
          actionLabel="Sign in"
          onAction={() => setStage({ name: 'signIn' })}
        />
      );
  }
}