export default function DishesLoading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="dish-browser space-y-4 motion-safe:animate-pulse"
    >
      <div className="flex items-end justify-between">
        <div className="space-y-2">
          <div className="h-7 w-24 rounded-full bg-trough" />
          <div className="h-4 w-32 rounded-full bg-trough" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-9 rounded-full bg-trough" />
          <div className="h-9 w-20 rounded-2xl bg-trough" />
        </div>
      </div>
      <div className="h-10 w-full rounded-2xl bg-trough" />
      <div className="flex gap-2 overflow-hidden">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-8 w-16 shrink-0 rounded-full bg-trough" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="overflow-hidden rounded-[19px] bg-surface">
            <div className="aspect-[4/3] w-full bg-trough" />
            <div className="space-y-2 p-3.5">
              <div className="h-4 w-2/3 rounded-full bg-trough" />
              <div className="h-3 w-1/2 rounded-full bg-trough" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
