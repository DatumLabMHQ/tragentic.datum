// Shown in place of any presenter page when the browser does not carry the presenter cookie.
export function Locked() {
  return (
    <div className="flex flex-col gap-1.5 px-4 lg:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Locked</h1>
      <p className="max-w-[60ch] text-sm text-muted-foreground">
        This console moves money, so it opens only on the presenter laptop. Run <code className="font-mono">npm run links</code> in the project folder and open the unlock link it prints.
      </p>
    </div>
  );
}
