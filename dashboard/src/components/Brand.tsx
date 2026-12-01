interface Props {
  size?: 'md' | 'lg';
  inverted?: boolean;
}

export function Brand({ size = 'md', inverted = false }: Props) {
  const className = ['brand', size === 'lg' ? 'brand-lg' : '', inverted ? 'brand-inverted' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <span className={className} aria-label="OurData+">
      <span aria-hidden="true">OurData</span>
      <span className="brand-plus" aria-hidden="true">
        +
      </span>
    </span>
  );
}