"use client";

/** One centred column for every step of a wizard, so moving between steps never shifts the layout. */
export const WIZARD_COLUMN = "mx-auto w-full max-w-[720px]";

/** Bottom bar shared by every step: Back on the left, the step's one primary action on the right. */
export function StepBar({ onBack, note, children }: { onBack?: () => void; note?: string; children: React.ReactNode }) {
  return (
    <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-6 flex items-center gap-3 border-t border-line bg-paper px-4 py-3 sm:-mx-5 sm:px-5 lg:bottom-0 lg:mx-0 lg:px-0">
      {onBack ? <button type="button" onClick={onBack} className="h-11 shrink-0 rounded-full bg-tray px-5 text-sm font-semibold hover:bg-tray-hover">Back</button> : <span className="w-0" />}
      {note && <p className="min-w-0 flex-1 truncate text-center text-sm text-ink-2">{note}</p>}
      <div className={note ? "shrink-0" : "ml-auto"}>{children}</div>
    </div>
  );
}

/**
 * Where you are in a multi-step flow. Done steps are filled red with a check, the current one is outlined in red,
 * the rest are grey. Any step you can reach is a button, so you can jump back without hunting for a Back link.
 */
export function Steps({ labels, current, reachable, onSelect }: {
  labels: string[];
  current: number;
  reachable: (index: number) => boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <ol aria-label="Progress" className="flex items-center justify-center gap-1 sm:gap-2">
      {labels.map((label, i) => {
        const done = i < current;
        const on = i === current;
        const canGo = !on && reachable(i);
        return (
          <li key={label} className="flex items-center gap-1 sm:gap-2">
            <button type="button" disabled={!canGo} onClick={() => onSelect(i)} aria-current={on ? "step" : undefined}
              className={`flex min-h-10 items-center gap-2 rounded-full pl-1.5 pr-3 text-[13px] font-semibold transition-colors sm:pr-4 ${
                canGo ? "hover:bg-tray" : ""} ${on ? "text-ink" : done ? "text-ink" : "text-ink-3"}`}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-[12px] ${
                done ? "border-brand bg-brand text-white" : on ? "border-brand bg-brand/10 text-brand" : "border-transparent bg-tray text-ink-3"}`}>
                {done ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12 5 5 9-10" /></svg> : i + 1}
              </span>
              <span className={on ? "whitespace-nowrap" : "hidden whitespace-nowrap sm:inline"}>{label}</span>
            </button>
            {i < labels.length - 1 && <span aria-hidden className={`h-0.5 w-4 rounded sm:w-10 ${done ? "bg-brand" : "bg-line"}`} />}
          </li>
        );
      })}
    </ol>
  );
}
