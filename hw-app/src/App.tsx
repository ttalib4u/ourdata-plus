import { useEffect, useState } from 'react';
import { decryptJson, deriveKey, encryptJson, PBKDF2_ITERATIONS, type EncryptedPayload } from './lib/crypto';
import { dbPromise, getSalt } from './lib/testDb';

interface Result {
  time: string;
  test: string;
  ok: boolean;
  detail: string;
}

interface TestRecord {
  id: number;
  name: string;
  answers: Record<string, number>;
  createdAt: string;
}

function makeRecord(id: number): TestRecord {
  const answers: Record<string, number> = {};
  for (let q = 1; q <= 9; q++) answers[`q${q}`] = Math.floor(Math.random() * 4);
  return { id, name: `Test Person ${id}`, answers, createdAt: new Date().toISOString() };
}

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return 'unknown';
  if (bytes > 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function App() {
  const [online, setOnline] = useState(navigator.onLine);
  const [installed] = useState(window.matchMedia('(display-mode: standalone)').matches);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [storage, setStorage] = useState('checking…');
  const [swActive, setSwActive] = useState(!!navigator.serviceWorker?.controller);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[]>([]);
  const [copied, setCopied] = useState(false);

  const log = (test: string, ok: boolean, detail: string) =>
    setResults((prev) => [{ time: new Date().toLocaleTimeString(), test, ok, detail }, ...prev]);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);

    navigator.serviceWorker?.ready.then(() => setSwActive(true)).catch(() => undefined);
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    navigator.storage
      ?.estimate?.()
      .then((e) => setStorage(`${formatBytes(e.usage)} used of ${formatBytes(e.quota)}`))
      .catch(() => setStorage('unknown'));

    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  async function requestPersistence() {
    if (!navigator.storage?.persist) {
      log('Persistent storage', false, 'Not supported by this browser');
      return;
    }
    const granted = await navigator.storage.persist();
    setPersisted(granted);
    log('Persistent storage', granted, granted ? 'Granted: Chrome will not clear this data automatically' : 'Not granted');
  }

  async function writeRecords() {
    if (pin.length < 4) return log('Write', false, 'Enter a PIN of at least 4 digits first');
    setBusy(true);
    try {
      const started = performance.now();
      const key = await deriveKey(pin, await getSalt());
      const keyMs = Math.round(performance.now() - started);

      const encryptStart = performance.now();
      const payloads: EncryptedPayload[] = [];
      for (let i = 1; i <= 200; i++) payloads.push(await encryptJson(key, makeRecord(i)));
      const encryptMs = Math.round(performance.now() - encryptStart);

      const db = await dbPromise;
      const tx = db.transaction('records', 'readwrite');
      await tx.store.clear();
      await Promise.all(payloads.map((p) => tx.store.add(p)));
      await tx.done;

      log(
        'Write 200 encrypted records',
        true,
        `Key from PIN: ${keyMs} ms (${PBKDF2_ITERATIONS.toLocaleString()} rounds). Encrypting 200 records: ${encryptMs} ms.`,
      );
    } catch (err) {
      log('Write 200 encrypted records', false, String(err));
    } finally {
      setBusy(false);
    }
  }

  async function readRecords() {
    if (pin.length < 4) return log('Read', false, 'Enter the PIN first');
    setBusy(true);
    try {
      const db = await dbPromise;
      const payloads = await db.getAll('records');
      if (payloads.length === 0) {
        log('Read records', false, 'No records found. Write them first, or the data was cleared.');
        return;
      }
      const started = performance.now();
      const key = await deriveKey(pin, await getSalt());
      const records: TestRecord[] = [];
      for (const payload of payloads) records.push(await decryptJson<TestRecord>(key, payload));
      const ms = Math.round(performance.now() - started);
      log('Read records', true, `Decrypted ${records.length} records in ${ms} ms. First: ${records[0].name}.`);
    } catch {
      log('Read records', false, 'Could not decrypt. This is expected if the PIN is wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function playAudio() {
    try {
      const audio = new Audio('/audio/test.mp3');
      await audio.play();
      log('Play audio', true, online ? 'Played (online)' : 'Played with no network');
    } catch (err) {
      log('Play audio', false, String(err));
    }
  }

  function copyReport() {
    const report = {
      device: navigator.userAgent,
      online,
      installed,
      serviceWorker: swActive,
      persistentStorage: persisted,
      storage,
      results: [...results].reverse(),
    };
    void navigator.clipboard.writeText(JSON.stringify(report, null, 2)).then(() => setCopied(true));
  }

  return (
    <main className="test-app">
      <header>
        <h1>
          OurData<span>+</span> phone test
        </h1>
        <p>Checks whether this phone can run the health worker app offline. Uses made-up data only.</p>
      </header>

      <section className="card">
        <h2>This phone</h2>
        <dl>
          <dt>Network</dt>
          <dd className={online ? 'good' : 'warn'}>{online ? 'Online' : 'Offline'}</dd>
          <dt>Opened as installed app</dt>
          <dd className={installed ? 'good' : 'warn'}>{installed ? 'Yes' : 'No, still in the browser'}</dd>
          <dt>Offline support ready</dt>
          <dd className={swActive ? 'good' : 'warn'}>{swActive ? 'Yes' : 'Not yet, reload once'}</dd>
          <dt>Persistent storage</dt>
          <dd className={persisted ? 'good' : 'warn'}>
            {persisted === null ? 'Unknown' : persisted ? 'Granted' : 'Not granted'}
          </dd>
          <dt>Storage</dt>
          <dd>{storage}</dd>
        </dl>
        <button type="button" onClick={() => void requestPersistence()}>
          Request persistent storage
        </button>
      </section>

      <section className="card">
        <h2>Encrypted records</h2>
        <label htmlFor="pin">Test PIN</label>
        <input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="4 to 6 digits"
        />
        <div className="row">
          <button type="button" disabled={busy} onClick={() => void writeRecords()}>
            Write 200 records
          </button>
          <button type="button" disabled={busy} className="secondary" onClick={() => void readRecords()}>
            Read them back
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Audio</h2>
        <button type="button" onClick={() => void playAudio()}>
          Play test audio
        </button>
      </section>

      <section className="card">
        <div className="row spread">
          <h2>Results</h2>
          <button type="button" className="secondary" disabled={results.length === 0} onClick={copyReport}>
            {copied ? 'Copied' : 'Copy report'}
          </button>
        </div>
        {results.length === 0 && <p className="muted">No tests run yet.</p>}
        <ul className="results">
          {results.map((r, i) => (
            <li key={i} className={r.ok ? 'good' : 'bad'}>
              <strong>
                {r.ok ? 'Passed' : 'Failed'}: {r.test}
              </strong>
              <span>{r.detail}</span>
              <small>{r.time}</small>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}