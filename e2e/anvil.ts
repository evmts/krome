import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { stripVTControlCharacters } from 'node:util'

/** Only probe an endpoint the child has reported binding successfully. */
export async function startAnvil(bin: string, chainId: number) {
  const child = spawn(bin, ['--host', '127.0.0.1', '--port', '0', '--chain-id', String(chainId)],
    { stdio: ['ignore', 'pipe', 'pipe'] })
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  const lifetime = new AbortController()
  const { signal } = lifetime
  child.on('error', error => lifetime.abort(error))
  child.once('exit', (code, reason) => lifetime.abort(new Error(`Anvil exited (${reason ?? code})`)))

  async function shutdown() {
    if (child.pid && child.exitCode === null && child.signalCode === null) child.kill()
    const force = setTimeout(() => child.kill('SIGKILL'), 2000)
    try {
      await closed
    } finally {
      clearTimeout(force)
    }
  }

  const listening = Promise.withResolvers<string>()
  signal.addEventListener('abort', () => listening.reject(signal.reason), { once: true })
  for (const input of [child.stdout, child.stderr]) {
    // Drain both pipes without logging the development account banner.
    createInterface({ input }).on('line', line => {
      const match = /^Listening on 127\.0\.0\.1:(\d+)$/.exec(stripVTControlCharacters(line).trim())
      if (match && Number(match[1]) > 0 && Number(match[1]) <= 65535) {
        listening.resolve(`http://127.0.0.1:${match[1]}`)
      }
    })
  }

  const deadline = setTimeout(() => lifetime.abort(new Error('Anvil startup timed out')), 8000)
  try {
    const rpc = await listening.promise
    signal.throwIfAborted()
    const response = await fetch(rpc, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }),
      signal,
    })
    const { result } = await response.json() as { result?: string }
    signal.throwIfAborted()
    if (!response.ok || result !== `0x${chainId.toString(16)}`) {
      throw new Error(`Anvil did not report chain ID ${chainId}`)
    }
    return {
      get rpc() {
        signal.throwIfAborted()
        return rpc
      },
      async stop() {
        const failure = signal.reason
        await shutdown()
        if (failure) throw failure
      },
    }
  } catch (error) {
    await shutdown()
    throw error
  } finally {
    clearTimeout(deadline)
  }
}
