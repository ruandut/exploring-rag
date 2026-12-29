import { useQueryClient } from "@tanstack/react-query";
import {
  createFileRoute,
  ErrorComponent,
  type ErrorComponentProps,
  Outlet,
  redirect,
  useMatches,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { useEffect } from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { ensureSession, onSessionEnd, SessionCheckError } from "@/lib/auth";
import { socket } from "@/lib/socket";

// Pathless layout: every authenticated page renders inside the navigation drawer.
export const Route = createFileRoute("/_app")({
  // Link previews run this too, so it has to be free once the page has its access token.
  beforeLoad: async () => {
    if (!(await ensureSession())) throw redirect({ to: "/login" });
  },
  component: AppLayout,
  errorComponent: AppError,
});

/** The session couldn't be checked, which isn't the same as being signed out: offer a retry. */
function AppError(props: ErrorComponentProps) {
  const router = useRouter();
  if (!(props.error instanceof SessionCheckError)) return <ErrorComponent {...props} />;
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Couldn't open RAG Lab</h1>
      <p className="text-sm text-muted-foreground">{props.error.message}</p>
      <Button onClick={() => void router.invalidate()}>Try again</Button>
    </main>
  );
}

function AppLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Signed out here or in another tab, or the server ended the session.
  useEffect(
    () =>
      onSessionEnd(() => {
        socket.stop();
        queryClient.clear();
        void navigate({ to: "/login" });
      }),
    [navigate, queryClient],
  );

  useEffect(() => {
    socket.start();
    return () => socket.stop();
  }, []);

  const matches = useMatches();
  const title = matches.findLast((m) => m.staticData?.title)?.staticData.title;

  return (
    <SidebarProvider>
      <AppSidebar />
      {/* Fixed viewport height: pages scroll inside the content area, so Chat can pin its composer. */}
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
          <h1 className="text-sm font-medium">{title}</h1>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    title?: string;
  }
}
