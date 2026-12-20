import { createFileRoute } from "@tanstack/react-router";

import { McpAccessPage } from "../components/mcp/mcp-access-page.tsx";

export const Route = createFileRoute("/access")({ component: McpAccessPage });
