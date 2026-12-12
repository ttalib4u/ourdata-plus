import { useId } from 'react';
import { useDemo } from '../lib/demo';

interface PickProps {
  label: string;
  intro: string;
  options: { value: string; label: string }[];
  onPick: (value: string) => void;
}

/** Test mode only: a list of made-up records that fills in the form below. */
function DemoPick({ label, intro, options, onPick }: PickProps) {
  const id = useId();
  if (options.length === 0) return null;
  return (
    <div className="demo-pick">
      <p>
        <strong>Test mode.</strong> {intro}
      </p>
      <label htmlFor={id}>{label}</label>
      <select id={id} defaultValue="" onChange={(e) => e.target.value && onPick(e.target.value)}>
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Fills in a demo participant's card code and date of birth on the Your data page. */
export function DemoParticipantPick({ onPick }: { onPick: (code: string, dateOfBirth: string) => void }) {
  const { participants = [] } = useDemo();
  return (
    <DemoPick
      label="Demo participant"
      intro="Pick a made-up participant to fill in their card code and date of birth."
      options={participants.map((p) => ({ value: p.code, label: `${p.name}, ${p.phc}: ${p.choices}` }))}
      onPick={(value) => {
        const p = participants.find((x) => x.code === value);
        if (p) onPick(p.code, p.dateOfBirth);
      }}
    />
  );
}

/** Fills in a demo request's reference and private tracking key on the Track page. */
export function DemoRequestPick({ onPick }: { onPick: (reference: string, trackingKey: string) => void }) {
  const { requests = [] } = useDemo();
  return (
    <DemoPick
      label="Demo request"
      intro="Pick a made-up request to fill in its reference and private key."
      options={requests.map((r) => ({ value: r.reference, label: `${r.reference}: ${r.label}` }))}
      onPick={(value) => {
        const r = requests.find((x) => x.reference === value);
        if (r) onPick(r.reference, r.trackingKey);
      }}
    />
  );
}