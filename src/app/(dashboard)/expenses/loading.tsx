export default function ExpensesLoading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading expenses">
      <div className="h-7 w-40 animate-pulse rounded-lg bg-[#18181B]" />
      <div className="h-64 animate-pulse rounded-2xl bg-[#121214]" />
      <div className="h-96 animate-pulse rounded-2xl bg-[#121214]" />
    </div>
  );
}
