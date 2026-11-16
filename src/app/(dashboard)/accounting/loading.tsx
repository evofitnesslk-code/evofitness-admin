export default function Loading() {
  return (
    <div className="space-y-3" aria-busy="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-14 animate-pulse rounded-2xl border border-[#27272A] bg-[#121214]" />
      ))}
    </div>
  );
}
