export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="h-6 w-48 animate-pulse rounded-lg bg-[#18181B]" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-2xl bg-[#121214]" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-2xl bg-[#121214]" />
    </div>
  );
}
