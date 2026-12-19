import { LocateFixed } from "lucide-react";

export function RecenterButton({
  following,
  disabled,
  onClick,
  label = "Recenter on my location",
}: {
  following: boolean;
  disabled: boolean;
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="recenter"
      aria-label={label}
      aria-pressed={following}
      disabled={disabled}
      onClick={onClick}
    >
      <LocateFixed size={22} strokeWidth={1.9} aria-hidden="true" />
    </button>
  );
}
