'use client';

export default function ReportError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
      <p>Could not load this report: {error.message || 'unexpected error'}.</p>
      <button
        type="button"
        onClick={reset}
        className="mt-2 min-h-11 rounded-xl border border-[#EF4444]/40 px-4 text-sm text-[#EF4444]"
      >
        Try again
      </button>
    </div>
  );
}
