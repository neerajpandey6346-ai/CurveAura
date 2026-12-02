import Link from "next/link";

const STEPS = [
  ["Add a photo of yourself", "One waist-up photo and your height. We read your colouring, not your identity."],
  ["Photograph your clothes", "Each item is tagged automatically: colour, pattern, fabric, formality."],
  ["Pick an occasion", "Get three ranked outfits from what you own, with the reasons they work."],
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 py-14">
      <p className="font-display text-2xl font-semibold text-brand">CurveAura</p>
      <h1 className="mt-6 font-display text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
        Know what to wear, from the clothes you already own.
      </h1>
      <p className="mt-4 max-w-xl text-lg text-muted">
        A personal stylist that pairs your own wardrobe for your colouring, your height and the occasion.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          href="/signup"
          className="inline-flex min-h-11 items-center rounded-full bg-brand px-6 font-medium text-white hover:bg-brand-dark"
        >
          Get started
        </Link>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-6 font-medium hover:border-brand"
        >
          Log in
        </Link>
      </div>
      <ol className="mt-12 grid gap-4 sm:grid-cols-3">
        {STEPS.map(([title, body], i) => (
          <li key={title} className="rounded-2xl border border-line bg-card p-4">
            <span className="font-display text-xl font-semibold text-brand">{i + 1}</span>
            <h2 className="mt-1 font-medium">{title}</h2>
            <p className="mt-1 text-sm text-muted">{body}</p>
          </li>
        ))}
      </ol>
    </main>
  );
}
