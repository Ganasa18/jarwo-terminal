// Jarwo Buddy's design tools in Pi, which has no MCP of its own: this
// extension starts the same server the other agents use and registers its
// tools. Written by Buddy (MCP view) to ~/.pi/agent/extensions/; removed there.
// With Buddy closed the tools answer with an error text and Pi carries on.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";

const RELAY = "__JARWO_RELAY__";

type Reply = { result?: any; error?: { message?: string } };

class Server {
  private child: ChildProcessWithoutNullStreams | null = null;
  private next = 1;
  private readonly waiting = new Map<number, (r: Reply) => void>();

  private start(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child;
    const child = spawn(RELAY, ["mcp-design"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    child.on("error", (e) => this.gone(child, e.message));
    child.on("exit", () => this.gone(child, "jarwo-terminal-hook berhenti"));
    child.stderr.resume();
    createInterface({ input: child.stdout }).on("line", (line) => {
      let m: { id?: number } & Reply;
      try {
        m = JSON.parse(line);
      } catch {
        return;
      }
      const done = m.id === undefined ? undefined : this.waiting.get(m.id);
      if (!done) return;
      this.waiting.delete(m.id!);
      done(m);
    });
    this.child = child;
    return child;
  }

  private gone(child: ChildProcessWithoutNullStreams, why: string): void {
    if (this.child !== child) return;
    this.child = null;
    for (const done of this.waiting.values()) done({ error: { message: why } });
    this.waiting.clear();
  }

  request(method: string, params: unknown): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.waiting.set(id, (r) => (r.error ? reject(new Error(r.error.message ?? "gagal")) : resolve(r.result)));
      this.start().stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  stop(): void {
    this.child?.stdin.end();
    this.child = null;
  }
}

export default async function (pi: any) {
  const server = new Server();
  let tools: any[] = [];
  let instructions = "";
  try {
    const hello = await server.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pi", version: "1" } });
    instructions = hello?.instructions ?? "";
    tools = (await server.request("tools/list", {}))?.tools ?? [];
  } catch {
    return; // jarwo-terminal-hook is not there: Pi runs without these tools.
  }
  tools.forEach((tool, i) => {
    pi.registerTool({
      name: tool.name,
      label: tool.name,
      description: tool.description,
      promptSnippet: String(tool.description).split(". ")[0],
      // Once, for the whole set: when and how to use them.
      promptGuidelines: i === 0 && instructions ? [instructions] : [],
      // Plain JSON Schema: the import for TypeBox differs between Pi versions.
      parameters: tool.inputSchema,
      async execute(_id: string, params: unknown) {
        const out = await server.request("tools/call", { name: tool.name, arguments: params ?? {} });
        const content = (out?.content ?? []).map((c: any) => (c.type === "image" ? { type: "image", data: c.data, mimeType: c.mimeType } : { type: "text", text: String(c.text ?? "") }));
        if (out?.isError) throw new Error(content.map((c: any) => c.text ?? "").join("\n") || "gagal");
        return { content, details: {} };
      },
    });
  });
  pi.on("session_shutdown", () => server.stop());
}
