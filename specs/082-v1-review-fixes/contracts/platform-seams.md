# Contract: platform seams for spec 082

Each seam is an interface in `packages/platform` (or core where it is pure) with one implementation per OS and a
contract test every implementation answers (Principle II, V).

| Seam | Methods | Contract test asserts |
|---|---|---|
| `ExecutableProbe` | `probe(absPath): { isDirectory, mode, header: Uint8Array(4) }` | Never executes; returns within one stat and one 4-byte read |
| `HostLocality` | `localIdentity(): { hostNames, addresses, wslHosts }`, `networkVolumes(): string[]` | Contacts no host; loopback and own host name count as local |
| `ProgramDetection` | `detect(entry, { launchDir, projectRoots }): string \| null` | Never returns a path under a skipped folder or from a relative PATH entry; never spawns |
| `EndpointSecurity` | `createOwnerOnly(address)`, `confirmPeerIsCurrentUser(address): boolean` (the endpoint address; Node exposes no peer handle) | A peer of another identity (simulated) is refused before any byte is read |
| `RuntimeDir` | `ipcDirectory(): string` | Returns a location only the current user can reach, also when the preferred one is unusable |
| `TrashRestore` | `restore(path, trashedAt)`, `canRestore(path, trashedAt)` | Locale-independent on Windows; on Linux only from locations the freedesktop Trash spec trusts for the user |
| `ProtectionCopy` | `capture(path)`, `applyTo(tmpPath, captured): boolean` | Mode, group, ACL and DACL survive; `false` when it cannot reproduce them |
