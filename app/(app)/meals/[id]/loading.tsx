export default function MealDetailLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="space-y-5 motion-safe:animate-pulse"
    >
      <div className="flex items-center justify-between">
        <div className="h-6 w-20 rounded-full bg-trough" />
        <div className="h-6 w-16 rounded-full bg-trough" />
      </div>
      <div className="rounded-[19px] bg-surface p-4">
        <div className="flex items-center gap-3">
          <div className="h-[76px] w-[76px] shrink-0 rounded-xl bg-trough" />
          <div className="flex-1 space-y-2">
            <div className="h-6 w-40 rounded-full bg-trough" />
            <div className="h-4 w-32 rounded-full bg-trough" />
          </div>
        </div>
      </div>
      <div className="order-layout space-y-4">
        <div className="space-y-3">
          <div className="h-10 w-full rounded-2xl bg-trough" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="overflow-hidden rounded-[19px] bg-surface"
              >
                <div className="aspect-[1.4] w-full bg-trough" />
                <div className="p-3">
                  <div className="h-4 w-2/3 rounded-full bg-trough" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div className="h-5 w-28 rounded-full bg-trough" />
          <div className="h-28 rounded-2xl bg-trough" />
        </div>
      </div>
    </div>
  )
}
