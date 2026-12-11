// Server MCP sederhana tanpa paket tambahan: JSON-RPC lewat stdin dan stdout.
import { createInterface } from 'node:readline'

const tools = [
  {
    name: 'jam_sekarang',
    description: 'Jam dan tanggal di PC ini.',
    inputSchema: { type: 'object', properties: {} },
    run: () => new Date().toLocaleString()
  }
]

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')

createInterface({ input: process.stdin }).on('line', async (line) => {
  let request
  try {
    request = JSON.parse(line)
  } catch {
    return
  }
  const { id, method, params } = request
  if (id === undefined) return
  if (method === 'initialize') {
    return send({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'plugin', version: '0.1.0' } } })
  }
  if (method === 'ping') return send({ id, result: {} })
  if (method === 'tools/list') return send({ id, result: { tools: tools.map(({ run, ...tool }) => tool) } })
  if (method === 'tools/call') {
    const tool = tools.find((t) => t.name === params?.name)
    if (!tool) return send({ id, error: { code: -32602, message: 'alat tidak dikenal' } })
    try {
      return send({ id, result: { content: [{ type: 'text', text: String(await tool.run(params.arguments ?? {})) }] } })
    } catch (error) {
      return send({ id, result: { isError: true, content: [{ type: 'text', text: String(error) }] } })
    }
  }
  send({ id, error: { code: -32601, message: 'method not found' } })
})
