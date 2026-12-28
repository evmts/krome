// Entry point for `pnpm contracts:deploy`. Setting the flag here instead of in
// the package script keeps the command working in Windows shells.
process.env.KROME_DEPLOY = '1'
await import('./deploy')

export {}
