import {
  McpTokenActionResultSchema,
  McpTokenCreateResultSchema,
  McpTokenSummarySchema,
  type McpTokenCreateResult,
  type McpTokenSummary,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Eye, KeyRound, Lock, ShieldAlert, Trash2, X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { useTheme } from "../../lib/cockpit.tsx";
import { useApiClient } from "../../lib/queries.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { Input } from "../ui/input.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { SelectField } from "../ui/select-field.tsx";
import { Switch } from "../ui/switch.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";

const EXPIRY_OPTIONS = [
  { value: "", label: "Never" },
  { value: "30", label: "In 30 days" },
  { value: "90", label: "In 90 days" },
  { value: "365", label: "In a year" },
] as const;

const QUERY_KEY = ["mcp-tokens"] as const;

function mcpEndpointUrl(): string {
  const origin = globalThis.location?.origin;

  return origin && origin !== "null" ? `${origin}/mcp` : "/mcp";
}

function formatDate(iso: string | null): string {
  if (!iso) return "Never";

  const parsed = new Date(iso);

  if (Number.isNaN(parsed.getTime())) return iso;

  return parsed.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function tokenStatus(token: McpTokenSummary, nowMs: number): "active" | "revoked" | "expired" {
  if (token.revokedAt !== null) return "revoked";

  if (token.expiresAt !== null && Date.parse(token.expiresAt) <= nowMs) return "expired";

  return "active";
}

function copyText(value: string, label: string, onCopied?: () => void) {
  const clipboard = navigator.clipboard;

  if (!clipboard?.writeText) {
    toast.error("Copy unavailable");

    return;
  }

  void clipboard.writeText(value).then(
    () => {
      toast.success(label);
      onCopied?.();
    },
    () => toast.error("Copy unavailable"),
  );
}

/** The app's name as an agent lists it among its servers: letters, digits and dashes only. */
function serverAlias(appName: string): string {
  return (
    appName
      .normalize("NFKD")
      .replace(/[^\p{ASCII}]/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "vault"
  );
}

function claudeCodeSnippet(alias: string, endpoint: string): string {
  return `claude mcp add --transport http ${alias} ${endpoint} --header "Authorization: Bearer \${BRAIN_MCP_TOKEN}"`;
}

function codexSnippet(alias: string, endpoint: string): string {
  return `[mcp_servers.${alias}]
url = "${endpoint}"
bearer_token_env_var = "BRAIN_MCP_TOKEN"`;
}

function genericJsonSnippet(alias: string, endpoint: string, tokenPlaceholder: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        [alias]: {
          type: "http",
          url: endpoint,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2,
  );
}

function CopyButton({
  value,
  label,
  text = "Copy",
}: {
  value: string;
  label: string;
  text?: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() =>
        copyText(value, label, () => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        })
      }
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? "Copied" : text}
    </Button>
  );
}

export function McpAccessPage() {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const nameId = useId();
  const expiryId = useId();
  const privateId = useId();
  const readOnlyId = useId();

  const [name, setName] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [expiryDays, setExpiryDays] = useState("");
  const [createdToken, setCreatedToken] = useState<McpTokenCreateResult | null>(null);

  const endpoint = mcpEndpointUrl();
  const { appName } = useTheme();
  const alias = serverAlias(appName);

  const tokensQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => api.get("/api/mcp-tokens", McpTokenSummarySchema.array()),
  });

  const createMutation = useMutation({
    mutationFn: (input: {
      name: string;
      allowPrivate: boolean;
      readOnly: boolean;
      expiresInDays: number | null;
    }) => api.post("/api/mcp-tokens", input, McpTokenCreateResultSchema),
    onSuccess: (result) => {
      setCreatedToken(result);
      setName("");
      setAllowPrivate(false);
      setReadOnly(false);
      setExpiryDays("");
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success(`Key for "${result.record.name}" created`);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not create the key");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/api/mcp-tokens/${encodeURIComponent(id)}/revoke`, {}, McpTokenActionResultSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success("Key revoked");
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not revoke the key");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/api/mcp-tokens/${encodeURIComponent(id)}/delete`, {}, McpTokenActionResultSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success("Key deleted");
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not delete the key");
    },
  });

  const tokens = tokensQuery.data ?? [];
  const nowMs = Date.now();
  const activeCount = tokens.filter((token) => tokenStatus(token, nowMs) === "active").length;
  const snippetToken = createdToken?.token ?? "<your-token>";

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();

    if (!trimmed) return;

    const parsedExpiry = expiryDays ? Number.parseInt(expiryDays, 10) : null;

    createMutation.mutate({
      name: trimmed,
      allowPrivate,
      readOnly,
      expiresInDays: Number.isFinite(parsedExpiry) ? parsedExpiry : null,
    });
  }

  return (
    <div className="page-content space-y-6">
      <PageHeader
        title="AI agents"
        count={activeCount}
        description="Let an assistant such as Claude Code or Codex read and edit your vault. Each one gets its own access key, which you can take back at any time."
        icon={<IconBadge icon={KeyRound} tone="lime" size="lg" />}
      />

      {createdToken && (
        <Card variant="raised">
          <CardHeader>
            <CardTitle>Copy your new key now</CardTitle>
            <CardDescription>
              For <strong>{createdToken.record.name}</strong>,{" "}
              {createdToken.record.allowPrivate
                ? "private items included"
                : "without private items"}
              . It is shown only this once.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center gap-2 rounded-2xl border bg-background p-3"
              >
                <code className="min-w-0 flex-1 break-all font-mono text-xs">
                  {createdToken.token}
                </code>
                <CopyButton value={createdToken.token} label="Access key copied" text="Copy key" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Hide the key"
                  onClick={() => setCreatedToken(null)}
                >
                  <X aria-hidden="true" />
                  Hide
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 *:min-w-0 desk:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>New access key</CardTitle>
            <CardDescription>
              Make one for each assistant or computer, so each can be removed on its own.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-1.5">
                <label htmlFor={nameId} className="block text-sm font-medium">
                  Name
                </label>
                <Input
                  id={nameId}
                  placeholder="Claude Code on my laptop"
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={expiryId} className="block text-sm font-medium">
                  Expires
                </label>
                <SelectField
                  id={expiryId}
                  label="Expires"
                  value={expiryDays}
                  options={[...EXPIRY_OPTIONS]}
                  onChange={setExpiryDays}
                />
              </div>

              <div className="flex items-start justify-between gap-4 rounded-2xl border bg-raised p-4">
                <div className="space-y-1">
                  <label
                    htmlFor={privateId}
                    className="flex items-center gap-2 text-sm font-medium"
                  >
                    <Lock aria-hidden="true" className="size-4 text-muted-foreground" />
                    Allow private items
                  </label>
                  <p className="text-xs text-muted-foreground">
                    When off, everything marked private stays hidden from this assistant.
                  </p>
                </div>
                <Switch
                  id={privateId}
                  checked={allowPrivate}
                  onCheckedChange={setAllowPrivate}
                  aria-label="Allow private items"
                />
              </div>

              <div className="flex items-start justify-between gap-4 rounded-2xl border bg-raised p-4">
                <div className="space-y-1">
                  <label
                    htmlFor={readOnlyId}
                    className="flex items-center gap-2 text-sm font-medium"
                  >
                    <Eye aria-hidden="true" className="size-4 text-muted-foreground" />
                    Read only
                  </label>
                  <p className="text-xs text-muted-foreground">
                    When on, this assistant can look things up but not change or delete anything.
                  </p>
                </div>
                <Switch
                  id={readOnlyId}
                  checked={readOnly}
                  onCheckedChange={setReadOnly}
                  aria-label="Read only"
                />
              </div>

              {createMutation.error && (
                <p role="alert" className="text-sm text-destructive">
                  {createMutation.error.message}
                </p>
              )}

              <Button type="submit" disabled={createMutation.isPending || name.trim() === ""}>
                {createMutation.isPending ? "Creating…" : "Create key"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Connect an assistant</CardTitle>
            <CardDescription>Give it this address and one of your keys.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-raised p-3">
                <code className="min-w-0 flex-1 break-all font-mono text-xs">{endpoint}</code>
                <CopyButton value={endpoint} label="Address copied" text="Copy" />
              </div>

              <Tabs defaultValue="claude">
                <TabsList>
                  <TabsTrigger value="claude">Claude Code</TabsTrigger>
                  <TabsTrigger value="codex">Codex</TabsTrigger>
                  <TabsTrigger value="json">Other</TabsTrigger>
                </TabsList>
                <TabsContent value="claude">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {claudeCodeSnippet(alias, endpoint)}
                    </pre>
                    <p className="text-xs text-muted-foreground">
                      Save the key as <code>BRAIN_MCP_TOKEN</code> on that computer first.
                    </p>
                    <CopyButton
                      value={claudeCodeSnippet(alias, endpoint)}
                      label="Claude Code command copied"
                      text="Copy command"
                    />
                  </div>
                </TabsContent>
                <TabsContent value="codex">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {codexSnippet(alias, endpoint)}
                    </pre>
                    <CopyButton
                      value={codexSnippet(alias, endpoint)}
                      label="Codex settings copied"
                      text="Copy settings"
                    />
                  </div>
                </TabsContent>
                <TabsContent value="json">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {genericJsonSnippet(alias, endpoint, snippetToken)}
                    </pre>
                    <CopyButton
                      value={genericJsonSnippet(alias, endpoint, snippetToken)}
                      label="Settings copied"
                      text="Copy settings"
                    />
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Access keys</CardTitle>
          <CardDescription>A revoked key stops working at once.</CardDescription>
        </CardHeader>
        <CardContent>
          {tokensQuery.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {tokensQuery.error && (
            <p role="alert" className="text-sm text-destructive">
              {tokensQuery.error.message}
            </p>
          )}
          {!tokensQuery.isLoading && !tokensQuery.error && tokens.length === 0 && (
            <EmptyState
              icon={KeyRound}
              title="No access keys yet"
              description="Create one above to connect an assistant."
            />
          )}
          {tokens.length > 0 && (
            <div className="divide-y">
              {tokens.map((token) => {
                const status = tokenStatus(token, nowMs);

                return (
                  <div
                    key={token.id}
                    className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 desk:flex-row desk:items-center desk:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-medium">{token.name}</span>
                        <code className="rounded-lg bg-raised px-2 py-0.5 font-mono text-xs text-muted-foreground">
                          {token.prefix}…
                        </code>
                        {status === "active" && <Badge variant="secondary">Active</Badge>}
                        {status === "revoked" && <Badge variant="destructive">Revoked</Badge>}
                        {status === "expired" && <Badge variant="outline">Expired</Badge>}
                        {token.allowPrivate ? (
                          <Badge variant="default">
                            <ShieldAlert aria-hidden="true" />
                            Private items
                          </Badge>
                        ) : (
                          <Badge variant="outline">No private items</Badge>
                        )}
                        {token.readOnly && <Badge variant="outline">Read only</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Created {formatDate(token.createdAt)} · Last used{" "}
                        {formatDate(token.lastUsedAt)}
                        {token.expiresAt ? ` · Expires ${formatDate(token.expiresAt)}` : ""}
                        {token.revokedAt ? ` · Revoked ${formatDate(token.revokedAt)}` : ""}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {status === "active" && (
                        <ConfirmAction
                          title={`Revoke "${token.name}"?`}
                          description="The assistant using this key loses access at once."
                          actionLabel="Revoke"
                          disabled={revokeMutation.isPending}
                          onConfirm={async () => {
                            await revokeMutation.mutateAsync(token.id);
                          }}
                          trigger={
                            <Button type="button" size="sm" variant="outline">
                              Revoke
                            </Button>
                          }
                        />
                      )}
                      <ConfirmAction
                        title={`Delete "${token.name}"?`}
                        description="The key is removed from this list, and an assistant still using it loses access at once."
                        actionLabel="Delete"
                        disabled={deleteMutation.isPending}
                        onConfirm={async () => {
                          await deleteMutation.mutateAsync(token.id);
                        }}
                        trigger={
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${token.name}`}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
