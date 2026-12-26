import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, expect, test, vi } from 'vitest'
import { startAnvil } from './anvil.js'

vi.mock('node:child_process', () => ({ spawn: vi.fn() }))

function launch() {
  const child = Object.assign(new EventEmitter(), {
    pid: 42, exitCode: null, signalCode: null,
    stdout: new PassThrough(), stderr: new PassThrough(),
    kill: vi.fn(),
  })
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess)
  const fetch = vi.fn(async () => Response.json({ result: '0x7a69' }))
  vi.stubGlobal('fetch', fetch)
  const ready = startAnvil('test-anvil', 31337)
  return { child, fetch, ready }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('a bind failure never probes an unrelated RPC, even if it would answer', async () => {
  const { child, fetch, ready } = launch()
  child.stderr.write('Address already in use: 127.0.0.1:8545\n')
  child.emit('exit', 1)
  child.emit('close', 1)
  await expect(ready).rejects.toThrow('Anvil exited')
  expect(fetch).not.toHaveBeenCalled()
})

test('a missing executable surfaces the spawn error', async () => {
  const { child, ready } = launch()
  child.emit('error', new Error('spawn ENOENT'))
  child.emit('close', -2)
  await expect(ready).rejects.toThrow('ENOENT')
})

test('a child that exits during readiness cannot become ready', async () => {
  const { child, fetch, ready } = launch()
  child.stdout.write('Listening on 127.0.0.1:48002\n')
  await Promise.resolve()
  expect(fetch).toHaveBeenCalledTimes(1)
  child.emit('exit', 1)
  child.emit('close', 1)
  await expect(ready).rejects.toThrow('Anvil exited')
})

test('a wrong chain ID fails startup and closes the child', async () => {
  const { child, fetch, ready } = launch()
  fetch.mockResolvedValueOnce(Response.json({ result: '0x1' }))
  child.stdout.write('Listening on 127.0.0.1:48002\n')
  await vi.waitFor(() => expect(child.kill).toHaveBeenCalledTimes(1))
  child.emit('close', null, 'SIGTERM')
  await expect(ready).rejects.toThrow('chain ID 31337')
})

test('startup has a deadline and escalates shutdown if the child ignores termination', async () => {
  vi.useFakeTimers()
  const { child, ready } = launch()
  await vi.advanceTimersByTimeAsync(8000)
  expect(child.kill).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(child.kill).toHaveBeenLastCalledWith('SIGKILL')
  child.emit('close', null, 'SIGKILL')
  await expect(ready).rejects.toThrow('timed out')
  expect(vi.getTimerCount()).toBe(0)
})

test('reads the allocated port from this child and waits for close on shutdown', async () => {
  const { child, fetch, ready } = launch()
  expect(spawn).toHaveBeenCalledWith('test-anvil', expect.arrayContaining(['--port', '0']), expect.anything())
  child.stdout.write('Listening on 127.')
  child.stdout.write('0.0.1:48001\n')
  const node = await ready
  expect(node.rpc).toBe('http://127.0.0.1:48001')
  expect(fetch).toHaveBeenCalledWith(node.rpc, expect.objectContaining({ method: 'POST' }))
  const finished = vi.fn()
  const stopping = node.stop().then(finished)
  expect(child.kill).toHaveBeenCalledTimes(1)
  child.emit('exit', null, 'SIGTERM')
  await Promise.resolve()
  expect(finished).not.toHaveBeenCalled()
  child.emit('close', null, 'SIGTERM')
  await stopping
  expect(finished).toHaveBeenCalledTimes(1)
})
