import shoplaneMarkUrl from "@/assets/shoplane-mark.svg";

export default function LoadingScreen() {
  return (
    <main aria-busy="true" className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background animate-fade-in">
      <div className="flex flex-col items-center gap-3">
        <img src={shoplaneMarkUrl} alt="" className="h-14 w-14 rounded-2xl" />
        <h1 className="font-wide text-[28px] leading-none text-foreground">Shoplane</h1>
      </div>
      <div className="h-1.5 w-48 overflow-hidden rounded-full bg-hatch">
        <div className="h-full w-1/3 rounded-full animate-indeterminate bg-ink dark:bg-glow" />
      </div>
      <p className="text-sm text-muted-foreground">Loading your workspace...</p>
    </main>
  );
}
