import { LocateFixed } from "lucide-react";

export function RecenterButton({
  following,
  disabled,
  onClick,
}: {
  following: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="recenter"
      aria-label="Recenter on my location"
      aria-pressed={following}
      disabled={disabled}
      onClick={onClick}
    >
      <LocateFixed size={22} strokeWidth={1.9} aria-hidden="true" />
    </button>
  );
}
