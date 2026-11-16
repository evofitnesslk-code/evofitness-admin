export default function LiabilitiesLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading liabilities">
      <div className="h-7 w-40 animate-pulse rounded-lg bg-[#18181B]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="h-20 animate-pulse rounded-2xl bg-[#121214]" />
        <div className="h-20 animate-pulse rounded-2xl bg-[#121214]" />
        <div className="h-20 animate-pulse rounded-2xl bg-[#121214]" />
      </div>
      <div className="h-96 animate-pulse rounded-2xl bg-[#121214]" />
    </div>
  );
}
