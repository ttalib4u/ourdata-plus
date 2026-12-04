import { Screen } from '../components/ui';

interface Props {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function MessageScreen({ title, body, actionLabel, onAction }: Props) {
  return (
    <Screen title={title} intro={body}>
      {actionLabel && onAction && (
        <button type="button" className="block" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </Screen>
  );
}