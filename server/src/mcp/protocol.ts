import { z } from "zod";

import {
  JsonObjectSchema,
  type JsonObject,
  type JsonValue,
  type McpToolContext,
  type McpToolRegistry,
} from "./tools.ts";

export const SUPPORTED_MCP_PROTOCOL_VERSIONS = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

export type McpProtocolVersion = (typeof SUPPORTED_MCP_PROTOCOL_VERSIONS)[number];

export const DEFAULT_MCP_PROTOCOL_VERSION: McpProtocolVersion = "2025-06-18";

const JsonRpcIdSchema = z.union([z.string(), z.number()]);

const JsonRpcMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: JsonRpcIdSchema.optional(),
  method: z.string().min(1),
  params: JsonObjectSchema.optional(),
});

const InitializeParamsSchema = z.object({
  protocolVersion: z.string().optional(),
  capabilities: JsonObjectSchema.optional(),
  clientInfo: z
    .object({
      name: z.string(),
      version: z.string().optional(),
    })
    .optional(),
});

const ToolCallParamsSchema = z.object({
  name: z.string().min(1),
  arguments: JsonObjectSchema.optional(),
});

export interface JsonRpcSuccess {
  jsonrpc: "2.0";
  id: string | number;
  result: JsonObject;
}

export interface JsonRpcErrorResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: JsonValue;
  };
}

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcErrorResponse;

export interface McpServerOptions {
  tools: McpToolRegistry;
  serverVersion: string;
}

export interface McpDispatchResult {
  /** Empty for pure notifications (respond HTTP 202 Accepted). */
  body: JsonRpcResponse | JsonRpcResponse[] | null;
  protocolVersion: McpProtocolVersion;
}

const MCP_INSTRUCTIONS =
  "Tools for tasks, task lists, vault documents, vault search, internal issues, and study tracking. " +
  "Respect optimistic locking (version on tasks, baseHash on vault files and issues). " +
  "Check existing documents with list_documents before creating duplicates. " +
  "Vault writes commit with the agent: prefix and respect read-only and privacy rules.";

export const MAX_MCP_BATCH_SIZE = 32;

export function isSupportedProtocolVersion(value: string): value is McpProtocolVersion {
  return SUPPORTED_MCP_PROTOCOL_VERSIONS.some((version) => version === value);
}

function errorResponse(
  id: string | number | null,
  code: number,
  message: string,
  data?: JsonValue,
): JsonRpcErrorResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

function parseJsonObject(serialized: string): JsonObject {
  return JsonObjectSchema.parse(JSON.parse(serialized));
}

export function createMcpProtocolHandler(options: McpServerOptions) {
  async function handleOne(
    raw: JsonValue,
    context: McpToolContext,
    headerVersion: McpProtocolVersion,
  ): Promise<{ response: JsonRpcResponse | null; protocolVersion: McpProtocolVersion }> {
    const parsed = JsonRpcMessageSchema.safeParse(raw);

    if (!parsed.success) {
      return {
        response: errorResponse(null, -32600, "Invalid JSON-RPC request"),
        protocolVersion: headerVersion,
      };
    }

    const message = parsed.data;
    const isNotification = message.id === undefined;

    if (
      message.method === "notifications/initialized" ||
      message.method === "notifications/cancelled"
    ) {
      return { response: null, protocolVersion: headerVersion };
    }

    if (isNotification) {
      return { response: null, protocolVersion: headerVersion };
    }

    const id = message.id;

    if (id === undefined) {
      return { response: null, protocolVersion: headerVersion };
    }

    if (message.method === "initialize") {
      const init = InitializeParamsSchema.safeParse(message.params ?? {});

      if (!init.success) {
        return {
          response: errorResponse(id, -32602, "Invalid initialize params"),
          protocolVersion: headerVersion,
        };
      }

      const requested = init.data.protocolVersion;

      const negotiated: McpProtocolVersion =
        requested && isSupportedProtocolVersion(requested)
          ? requested
          : DEFAULT_MCP_PROTOCOL_VERSION;

      const privacyNote = context.visibility.includePrivate
        ? " This token has access to private vault items."
        : " This token is limited to non-private vault items.";

      const accessNote = context.readOnly ? " This token can read but not change anything." : "";

      return {
        protocolVersion: negotiated,
        response: {
          jsonrpc: "2.0",
          id,
          result: parseJsonObject(
            JSON.stringify({
              protocolVersion: negotiated,
              capabilities: {
                tools: { listChanged: false },
              },
              serverInfo: {
                name: "brain-app",
                version: options.serverVersion,
              },
              instructions: `${MCP_INSTRUCTIONS}${privacyNote}${accessNote}`,
            }),
          ),
        },
      };
    }

    if (message.method === "ping") {
      return {
        protocolVersion: headerVersion,
        response: {
          jsonrpc: "2.0",
          id,
          result: {},
        },
      };
    }

    if (message.method === "tools/list") {
      return {
        protocolVersion: headerVersion,
        response: {
          jsonrpc: "2.0",
          id,
          result: parseJsonObject(
            JSON.stringify({
              tools: options.tools.list(context),
            }),
          ),
        },
      };
    }

    if (message.method === "tools/call") {
      const callParams = ToolCallParamsSchema.safeParse(message.params ?? {});

      if (!callParams.success) {
        return {
          protocolVersion: headerVersion,
          response: errorResponse(id, -32602, "Invalid tools/call params"),
        };
      }

      const { name, arguments: args = {} } = callParams.data;

      if (!options.tools.has(name)) {
        return {
          protocolVersion: headerVersion,
          response: errorResponse(id, -32602, `Unknown tool: ${name}`),
        };
      }

      try {
        const outcome = await options.tools.call(name, args, context);

        if (!outcome.ok) {
          return {
            protocolVersion: headerVersion,
            response: {
              jsonrpc: "2.0",
              id,
              result: parseJsonObject(
                JSON.stringify({
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify({ code: outcome.code, message: outcome.message }),
                    },
                  ],
                }),
              ),
            },
          };
        }

        return {
          protocolVersion: headerVersion,
          response: {
            jsonrpc: "2.0",
            id,
            result: parseJsonObject(
              JSON.stringify({
                content: [{ type: "text", text: JSON.stringify(outcome.data, null, 2) }],
                structuredContent: outcome.data,
              }),
            ),
          },
        };
      } catch (error) {
        console.error("MCP tool execution failed", { tool: name }, error);

        return {
          protocolVersion: headerVersion,
          response: errorResponse(id, -32603, "Internal server error"),
        };
      }
    }

    return {
      protocolVersion: headerVersion,
      response: errorResponse(id, -32601, `Method not found: ${message.method}`),
    };
  }

  async function dispatch(
    payload: JsonValue,
    context: McpToolContext,
    headerVersion: McpProtocolVersion,
  ): Promise<McpDispatchResult> {
    if (Array.isArray(payload)) {
      if (payload.length === 0 || payload.length > MAX_MCP_BATCH_SIZE) {
        return {
          body: errorResponse(null, -32600, "Invalid JSON-RPC batch"),
          protocolVersion: headerVersion,
        };
      }

      const responses: JsonRpcResponse[] = [];
      let negotiated = headerVersion;

      for (const entry of payload) {
        const outcome = await handleOne(entry, context, negotiated);
        negotiated = outcome.protocolVersion;

        if (outcome.response !== null) responses.push(outcome.response);
      }

      return {
        body: responses.length > 0 ? responses : null,
        protocolVersion: negotiated,
      };
    }

    const outcome = await handleOne(payload, context, headerVersion);

    return {
      body: outcome.response,
      protocolVersion: outcome.protocolVersion,
    };
  }

  return { dispatch };
}
