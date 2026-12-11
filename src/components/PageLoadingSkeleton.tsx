export function PageLoadingSkeleton({
  title = "Loading workspace...",
}: {
  title?: string;
}) {
  return (
    <div className="min-h-screen bg-[#F5F7FA] flex flex-col">
      {/* Desktop Sidebar Placeholder */}
      <aside className="hidden lg:block lg:w-64 lg:fixed lg:inset-y-0 bg-[#101B2D] border-r border-slate-800/80" />

      <div className="flex-1 flex flex-col lg:pl-64">
        {/* Topbar Placeholder */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-[#E5EAF0] px-4 sm:px-6 flex items-center justify-between">
          <div className="h-4 w-40 rounded bg-[#E5EAF0] animate-pulse" />
          <div className="h-9 w-28 rounded-lg bg-[#F5F7FA] border border-[#E5EAF0] animate-pulse" />
        </header>

        {/* Content Skeleton */}
        <main className="flex-1 pb-24 md:pb-10">
          <div className="max-w-[1440px] mx-auto px-3 sm:px-5 lg:px-8 py-5 space-y-5">
            <div className="space-y-2 border-b border-[#E5EAF0] pb-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#16856B]">
                {title}
              </p>
              <div className="h-7 w-56 rounded-lg bg-[#E5EAF0] animate-pulse" />
              <div className="h-4 w-72 max-w-full rounded bg-[#E5EAF0]/70 animate-pulse" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-28 rounded-xl border border-[#E5EAF0] bg-white p-4 space-y-3"
                >
                  <div className="h-3 w-24 rounded bg-[#E5EAF0] animate-pulse" />
                  <div className="h-7 w-32 rounded-lg bg-[#E5EAF0] animate-pulse" />
                  <div className="h-3 w-40 rounded bg-[#F5F7FA] animate-pulse" />
                </div>
              ))}
            </div>

            <div className="h-64 rounded-xl border border-[#E5EAF0] bg-white p-5 space-y-3">
              <div className="h-4 w-44 rounded bg-[#E5EAF0] animate-pulse" />
              <div className="h-10 w-full rounded-lg bg-[#F5F7FA] animate-pulse" />
              <div className="h-10 w-full rounded-lg bg-[#F5F7FA] animate-pulse" />
              <div className="h-10 w-full rounded-lg bg-[#F5F7FA] animate-pulse" />
            </div>
          </div>
        </main>
      </div>

      {/* Mobile Bottom Nav Placeholder */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 h-[56px] bg-white border-t border-[#E5EAF0] flex items-center justify-around px-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="h-4 w-4 rounded bg-[#E5EAF0] animate-pulse" />
            <div className="h-2 w-8 rounded bg-[#E5EAF0] animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
