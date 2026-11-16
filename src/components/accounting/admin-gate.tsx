import { ShieldAlert } from 'lucide-react';

export function AdminOnly() {
  return (
    <div className="card-luxury mx-auto max-w-md rounded-2xl bg-[#121214] p-10 text-center">
      <ShieldAlert className="mx-auto mb-2 h-8 w-8 text-[#F59E0B]" />
      <p className="text-sm font-semibold text-[#F4F4F5]">Administrators only</p>
      <p className="mt-1 text-xs text-[#A1A1AA]">The accounting area is restricted to admin users.</p>
    </div>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-xs text-[#EF4444]">
      Could not load this page: {message}
    </div>
  );
}
