import { ChevronDown } from "lucide-react";

/** "∨ Hide": tucks a panel away (matches the filters' Hide button) */
export default function HideButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="tap flex items-center gap-1 shrink-0 pl-2 pr-2.5 py-1 rounded-full text-[12px] font-medium ring-1 ring-white/15 text-muted-foreground hover:text-foreground transition active:scale-95"
      aria-label="Hide"
    >
      <ChevronDown className="w-3.5 h-3.5" />
      Hide
    </button>
  );
}
