export default function Hero({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className="border-b border-cream-300 px-1 pb-4" data-testid="hero">
      <h1 className="font-display text-3xl leading-tight text-ink-900">{title}</h1>
      <p className="mt-2 max-w-prose text-sm text-ink-600">{subtitle}</p>
    </header>
  );
}
