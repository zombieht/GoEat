export default function Loading() {
  return (
    <div
      role="status"
      aria-busy="true"
      className="space-y-4 motion-safe:animate-pulse"
    >
      <div className="h-7 w-28 rounded-full bg-trough" />
      <div className="h-32 rounded-3xl bg-trough" />
      <div className="h-20 rounded-2xl bg-trough" />
      <div className="h-20 rounded-2xl bg-trough" />
    </div>
  )
}
