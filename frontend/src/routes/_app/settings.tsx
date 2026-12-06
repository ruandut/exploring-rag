import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProviderConfig } from "@/features/settings/api";
import { Connections } from "@/features/settings/connections";
import { ProviderForm } from "@/features/settings/provider-form";
import { Security } from "@/features/settings/security";

const TABS = ["provider", "connections", "security"] as const;
type Tab = (typeof TABS)[number];

export const Route = createFileRoute("/_app/settings")({
  staticData: { title: "Settings" },
  // ?tab=security opens that tab directly, so a link can point at it.
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(search.tab as Tab) ? { tab: search.tab as Tab } : {},
  component: SettingsPage,
});

function SettingsPage() {
  const provider = useProviderConfig();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <Tabs
        value={tab ?? "provider"}
        onValueChange={(next) => void navigate({ search: { tab: next as Tab }, replace: true })}
      >
        <TabsList>
          <TabsTrigger value="provider">LLM provider</TabsTrigger>
          <TabsTrigger value="connections">Connections</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
        </TabsList>

        <TabsContent value="provider">
          <Card>
            <CardHeader>
              <CardTitle>OpenAI-compatible provider</CardTitle>
              <CardDescription>
                Any endpoint that speaks the OpenAI API: OpenAI, OpenRouter, Ollama, vLLM, Groq…
                Used for chat when answering, and by embeddings that pick it as their endpoint.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {provider.isPending ? (
                <FormSkeleton />
              ) : (
                // Remount when the saved row changes so the form re-initialises from it.
                <ProviderForm
                  key={provider.data?.updated_at ?? "new"}
                  saved={provider.data ?? null}
                />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="connections">
          <Card>
            <CardHeader>
              <CardTitle>Model connections</CardTitle>
              <CardDescription>
                More OpenAI-compatible endpoints — like Ollama running your own models locally — to
                chat with, or to embed with: each embedding names its own endpoint and model.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Connections />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security">
          <Security />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="grid gap-4">
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-2/3" />
    </div>
  );
}
