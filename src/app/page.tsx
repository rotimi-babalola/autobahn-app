export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[1200px] flex-col justify-center px-4 py-8 sm:px-8">
      <div className="max-w-xl rounded-card border border-surface-pressed bg-canvas p-6">
        <span className="inline-flex items-center rounded-pill bg-surface-soft px-4 py-1.5 text-sm font-medium text-ink">
          Autobahn Co-Pilot
        </span>
        <h1 className="font-display mt-4 text-4xl leading-[44px] font-bold text-ink">
          Plan smarter Autobahn drives
        </h1>
        <p className="mt-3 text-base leading-6 text-ink-body">
          Live closures, roadworks, weather alerts, and off-exit fuel or EV stops along German
          motorways.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3 text-sm font-medium text-ink">
          <span className="tabular-nums rounded-pill bg-surface-soft px-4 py-2">EN / DE</span>
          <span className="tabular-nums rounded-pill bg-surface-soft px-4 py-2">A1 – A999</span>
        </div>
      </div>
    </main>
  );
}
