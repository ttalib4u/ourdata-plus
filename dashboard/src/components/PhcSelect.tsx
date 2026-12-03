import { useId } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

interface Phc {
  id: string;
  name: string;
  community: string;
  ward: string;
  lga: string;
  state: string;
}

interface Props {
  value: string | null;
  onChange: (phcId: string | null) => void;
  required: boolean;
}

export function PhcSelect({ value, onChange, required }: Props) {
  const id = useId();
  const query = useQuery({
    queryKey: ['phcs'],
    queryFn: () => api<{ phcs: Phc[] }>('/locations/phcs'),
  });

  const phcs = query.data?.phcs ?? [];
  const lgas = [...new Set(phcs.map((p) => `${p.lga}, ${p.state}`))];

  return (
    <div className="field">
      <label htmlFor={id}>{required ? 'Assigned PHC' : 'Assigned PHC (optional)'}</label>
      <select
        id={id}
        value={value ?? ''}
        required={required}
        disabled={query.isPending}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{query.isPending ? 'Loading PHCs…' : 'Choose a PHC'}</option>
        {lgas.map((lga) => (
          <optgroup key={lga} label={lga}>
            {phcs
              .filter((p) => `${p.lga}, ${p.state}` === lga)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.community}, {p.ward})
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      {query.data && phcs.length === 0 && (
        <p className="hint">No active PHCs yet. Add one under Locations first.</p>
      )}
      {required && <p className="hint">A health worker works at exactly one PHC.</p>}
    </div>
  );
}