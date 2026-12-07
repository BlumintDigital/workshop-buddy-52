import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <main className="grid min-h-svh place-items-center bg-background p-4">
      <div className="w-full max-w-md rounded-3xl bg-card p-8 text-center sm:p-10">
        <p className="font-wide text-[64px] leading-none text-muted-foreground/40">404</p>
        <h1 className="mt-4 font-wide text-[28px] leading-tight">Oops! Page not found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old, or the page has moved.
        </p>
        <Button asChild size="lg" className="mt-6">
          <Link to="/">Return to Home</Link>
        </Button>
      </div>
    </main>
  );
};

export default NotFound;
