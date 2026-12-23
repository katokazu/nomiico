/** 提灯。灯っているかどうかで「行けた」を表す(ストーリーズ共通の絵)。 */
export function Lantern({ size, lit, label }: { size: number; lit: boolean; label?: string }) {
  return (
    <svg
      className={lit ? "wr-lantern is-lit" : "wr-lantern"}
      width={size}
      height={size * 1.3}
      viewBox="0 0 100 130"
      aria-hidden
    >
      <path d="M50 0V14" className="wr-lantern-line" />
      <rect x="32" y="12" width="36" height="9" rx="2" className="wr-lantern-cap" />
      <path d="M34 21C6 32 6 98 34 109H66C94 98 94 32 66 21Z" className="wr-lantern-body" />
      <path d="M21 36H79M14 50H86M12 65H88M14 80H86M21 94H79" className="wr-lantern-rib" />
      <rect x="32" y="109" width="36" height="9" rx="2" className="wr-lantern-cap" />
      {label && (
        <text x="50" y="77" textAnchor="middle" className="wr-lantern-text">
          {label}
        </text>
      )}
    </svg>
  );
}
