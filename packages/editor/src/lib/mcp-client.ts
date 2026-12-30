import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { version } from "../../../../package.json";
import type { CallTool, ToolResult } from "./adapter.js";

/**
 * Connects to the editor's MCP endpoint over Streamable HTTP and exposes it as
 * a `callTool` adapter. The endpoint sets `actor: "human"` server-side; the
 * browser cannot choose it.
 */
export async function connectEditorClient(url = "/mcp"): Promise<{ callTool: CallTool; close: () => Promise<void> }> {
  const transport = new StreamableHTTPClientTransport(new URL(url, window.location.origin));
  const client = new Client({ name: "taflux-editor", version });
  await client.connect(transport);

  const callTool: CallTool = async (name, args) => (await client.callTool({ name, arguments: args })) as ToolResult;

  return {
    callTool,
    close: async () => {
      await client.close();
    },
  };
}
