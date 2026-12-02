export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-md flex-1 px-5 py-8">
      <p className="mb-6 font-display text-xl font-semibold text-brand">CurveAura</p>
      {children}
    </main>
  );
}
