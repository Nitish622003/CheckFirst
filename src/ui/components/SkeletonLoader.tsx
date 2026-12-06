/**
 * Clean native-style loading shimmer cards for initial vault hydration and lazy screen chunks.
 */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="card-atelier p-4 space-y-2.5 animate-pulse">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-xl shrink-0" style={{ backgroundColor: 'var(--bg-subtle)' }} />
              <div className="space-y-2 flex-1 min-w-0">
                <div className="h-3.5 rounded-full w-3/4" style={{ backgroundColor: 'var(--bg-subtle)' }} />
                <div className="h-2.5 rounded-full w-1/2" style={{ backgroundColor: 'var(--bg-subtle)' }} />
              </div>
            </div>
            <div className="h-4 rounded-full w-14 shrink-0" style={{ backgroundColor: 'var(--bg-subtle)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
