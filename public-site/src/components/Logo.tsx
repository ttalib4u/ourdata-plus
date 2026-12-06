export function Logo({ size = 36 }: { size?: number }) {
  return <img src="/icon.svg" width={size} height={size} alt="" className="logo" />;
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <span>OurData</span>
      <span className="plus" aria-hidden="true">
        +
      </span>
    </span>
  );
}