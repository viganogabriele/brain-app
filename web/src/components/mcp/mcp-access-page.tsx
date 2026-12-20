import {
  McpTokenActionResultSchema,
  McpTokenCreateResultSchema,
  McpTokenSummarySchema,
  type McpTokenCreateResult,
  type McpTokenSummary,
} from "@brain/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Lock, ShieldAlert, Trash2, X } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import { useApiClient } from "../../lib/queries.ts";
import { Badge } from "../ui/badge.tsx";
import { Button } from "../ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card.tsx";
import { ConfirmAction } from "../ui/confirm-action.tsx";
import { EmptyState } from "../ui/empty-state.tsx";
import { IconBadge } from "../ui/icon-badge.tsx";
import { Input } from "../ui/input.tsx";
import { PageHeader } from "../ui/page-header.tsx";
import { Switch } from "../ui/switch.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";

const EXPIRY_OPTIONS = [
  { value: "", label: "Never expires" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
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

  return parsed.toLocaleString(undefined, {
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

function claudeCodeSnippet(endpoint: string): string {
  return `claude mcp add --transport http brain ${endpoint} --header "Authorization: Bearer \${BRAIN_MCP_TOKEN}"`;
}

function codexSnippet(endpoint: string): string {
  return `[mcp_servers.brain]
url = "${endpoint}"
bearer_token_env_var = "BRAIN_MCP_TOKEN"`;
}

function genericJsonSnippet(endpoint: string, tokenPlaceholder: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        brain: {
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

  const [name, setName] = useState("");
  const [allowPrivate, setAllowPrivate] = useState(false);
  const [expiryDays, setExpiryDays] = useState("");
  const [createdToken, setCreatedToken] = useState<McpTokenCreateResult | null>(null);

  const endpoint = mcpEndpointUrl();

  const tokensQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => api.get("/api/mcp-tokens", McpTokenSummarySchema.array()),
  });

  const createMutation = useMutation({
    mutationFn: (input: { name: string; allowPrivate: boolean; expiresInDays: number | null }) =>
      api.post("/api/mcp-tokens", input, McpTokenCreateResultSchema),
    onSuccess: (result) => {
      setCreatedToken(result);
      setName("");
      setAllowPrivate(false);
      setExpiryDays("");
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success(`Token "${result.record.name}" created`);
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not create token");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/api/mcp-tokens/${encodeURIComponent(id)}/revoke`, {}, McpTokenActionResultSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success("Token revoked");
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not revoke token");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      api.post(`/api/mcp-tokens/${encodeURIComponent(id)}/delete`, {}, McpTokenActionResultSchema),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      toast.success("Token removed");
    },
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Could not remove token");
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
      expiresInDays: Number.isFinite(parsedExpiry) ? parsedExpiry : null,
    });
  }

  return (
    <div className="page-content space-y-6">
      <PageHeader
        title="MCP access"
        count={activeCount}
        description="Issue revocable bearer tokens so coding agents can manage tasks, vault documents, search, and internal issues over Streamable HTTP."
        icon={<IconBadge icon={KeyRound} tone="lime" size="lg" />}
      />

      {createdToken && (
        <Card variant="raised">
          <CardHeader>
            <CardTitle>Copy your new token now</CardTitle>
            <CardDescription>
              Token for <strong>{createdToken.record.name}</strong> (
              {createdToken.record.allowPrivate ? "private items allowed" : "public items only"}).
              It is stored hashed and will never be shown again.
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
                <CopyButton value={createdToken.token} label="MCP token copied" text="Copy token" />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label="Dismiss token"
                  onClick={() => setCreatedToken(null)}
                >
                  <X aria-hidden="true" />
                  Dismiss
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-6 desk:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Create token</CardTitle>
            <CardDescription>
              Create one token per client or machine so you can revoke access individually.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={handleSubmit}>
              <div className="space-y-1.5">
                <label htmlFor={nameId} className="text-sm font-medium">
                  Client name
                </label>
                <Input
                  id={nameId}
                  placeholder="e.g. Claude Code — laptop"
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor={expiryId} className="text-sm font-medium">
                  Expiration
                </label>
                <select
                  id={expiryId}
                  className="flex h-10 w-full rounded-2xl border bg-background px-3 text-sm"
                  value={expiryDays}
                  onChange={(event) => setExpiryDays(event.target.value)}
                >
                  {EXPIRY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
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
                    Off by default. When off, private files, private lines, private issues, and
                    private attachments stay hidden from this token.
                  </p>
                </div>
                <Switch
                  id={privateId}
                  checked={allowPrivate}
                  onCheckedChange={setAllowPrivate}
                  aria-label="Allow private items"
                />
              </div>

              {createMutation.error && (
                <p role="alert" className="text-sm text-destructive">
                  {createMutation.error.message}
                </p>
              )}

              <Button type="submit" disabled={createMutation.isPending || name.trim() === ""}>
                {createMutation.isPending ? "Creating…" : "Create token"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Connect a client</CardTitle>
            <CardDescription>
              Streamable HTTP MCP endpoint. Every request requires a Bearer token.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border bg-raised p-3">
                <code className="min-w-0 flex-1 break-all font-mono text-xs">{endpoint}</code>
                <CopyButton value={endpoint} label="Endpoint URL copied" text="Copy URL" />
              </div>

              <Tabs defaultValue="claude">
                <TabsList>
                  <TabsTrigger value="claude">Claude Code</TabsTrigger>
                  <TabsTrigger value="codex">Codex</TabsTrigger>
                  <TabsTrigger value="json">JSON</TabsTrigger>
                </TabsList>
                <TabsContent value="claude">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {claudeCodeSnippet(endpoint)}
                    </pre>
                    <p className="text-xs text-muted-foreground">
                      Set <code>BRAIN_MCP_TOKEN</code> in your environment first so the token stays
                      out of shell history.
                    </p>
                    <CopyButton
                      value={claudeCodeSnippet(endpoint)}
                      label="Claude Code command copied"
                      text="Copy command"
                    />
                  </div>
                </TabsContent>
                <TabsContent value="codex">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {codexSnippet(endpoint)}
                    </pre>
                    <CopyButton
                      value={codexSnippet(endpoint)}
                      label="Codex config copied"
                      text="Copy TOML"
                    />
                  </div>
                </TabsContent>
                <TabsContent value="json">
                  <div className="space-y-2 pt-2">
                    <pre className="overflow-x-auto rounded-2xl border bg-raised p-3 font-mono text-xs">
                      {genericJsonSnippet(endpoint, snippetToken)}
                    </pre>
                    <CopyButton
                      value={genericJsonSnippet(endpoint, snippetToken)}
                      label="MCP JSON config copied"
                      text="Copy JSON"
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
          <CardTitle>Tokens</CardTitle>
          <CardDescription>
            Revoking a token takes effect immediately. Tokens can only call /mcp and never access
            account or session settings.
          </CardDescription>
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
              title="No MCP tokens yet"
              description="Create a bearer token above to connect Claude Code, Codex, T3 Code, or another Streamable HTTP MCP client."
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
                            Private allowed
                          </Badge>
                        ) : (
                          <Badge variant="outline">Public only</Badge>
                        )}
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
                          description="Any MCP client using this token will immediately lose access."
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
                        description="This removes the token record permanently. Active clients using it will immediately lose access."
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
