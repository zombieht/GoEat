export default function AppLoading() {
  return (
    <div
      aria-busy="true"
      className="space-y-5 animate-pulse"
    >
      <div className="mf-raised h-28 rounded-3xl opacity-70" />
      <div className="space-y-3">
        <div className="mf-raised h-20 rounded-2xl opacity-65" />
        <div className="mf-raised h-20 rounded-2xl opacity-55" />
        <div className="mf-raised h-20 rounded-2xl opacity-45" />
      </div>
    </div>
  )
}
