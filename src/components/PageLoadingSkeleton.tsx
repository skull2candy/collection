export function PageLoadingSkeleton({
  title = "Loading workspace...",
}: {
  title?: string;
}) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Sidebar Placeholder */}
      <aside className="hidden md:block md:w-68 md:fixed md:inset-y-0 bg-slate-950 border-r border-slate-800/90" />

      {/* Mobile Header Placeholder */}
      <div className="md:hidden sticky top-0 z-30 bg-slate-950 text-white px-4 py-3 flex items-center justify-between border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-lg bg-teal-600/80 animate-pulse" />
          <div className="space-y-1">
            <div className="h-3.5 w-28 rounded bg-slate-700 animate-pulse" />
            <div className="h-2.5 w-20 rounded bg-slate-800 animate-pulse" />
          </div>
        </div>
      </div>

      {/* Content Skeleton */}
      <main className="flex-1 md:pl-68 pb-24 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 md:py-8 space-y-5">
          <div className="space-y-2 border-b border-slate-200/80 pb-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-teal-700">
              {title}
            </p>
            <div className="h-7 w-56 rounded-xl bg-slate-200 animate-pulse" />
            <div className="h-4 w-72 max-w-full rounded-lg bg-slate-200/70 animate-pulse" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs space-y-3"
              >
                <div className="h-3 w-24 rounded bg-slate-200 animate-pulse" />
                <div className="h-7 w-32 rounded-lg bg-slate-200 animate-pulse" />
                <div className="h-3 w-40 rounded bg-slate-100 animate-pulse" />
              </div>
            ))}
          </div>

          <div className="h-64 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs space-y-3">
            <div className="h-4 w-44 rounded bg-slate-200 animate-pulse" />
            <div className="h-10 w-full rounded-xl bg-slate-100 animate-pulse" />
            <div className="h-10 w-full rounded-xl bg-slate-100 animate-pulse" />
            <div className="h-10 w-full rounded-xl bg-slate-100 animate-pulse" />
          </div>
        </div>
      </main>

      {/* Mobile Bottom Nav Placeholder so bar stays rock-steady during RSC streaming */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 h-[58px] bg-white border-t border-slate-200 flex items-center justify-around px-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex flex-col items-center gap-1">
            <div className="h-5 w-5 rounded-md bg-slate-200 animate-pulse" />
            <div className="h-2 w-8 rounded bg-slate-200 animate-pulse" />
          </div>
        ))}
      </div>
    </div>
  );
}
