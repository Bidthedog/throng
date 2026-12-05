# Linux packaging — the layout and why it has that shape

The `deb`, `rpm` and `tarball` roles come from electron-builder's Linux targets, with maintainer scripts and the
launcher in `packaging/linux/`. How they are verified is [verification.md](verification.md#linux).

## Versions

electron-builder maps the SemVer `-` to `~` for deb and rpm, so `1.0.0-alpha12` becomes `1.0.0~alpha12`, which
both package managers sort below `1.0.0`. No mapping of our own is needed; the harness asserts the recorded package
version.

## A running copy never runs from the package-owned tree

The package owns `/opt/throng`. The post-install builds `/opt/throng-versions/<version>` as a folder of hard links to
that tree (`cp -al`) and points `/opt/throng-versions/current` at it. `/usr/bin/throng` goes through `current`, and so
does the launcher at `/opt/throng/throng`, because electron-builder fixes the desktop entry's `Exec` there.

It holds because dpkg and rpm replace a file by writing a temporary and renaming it over the target, and unlink files
that left the package. Neither writes into an existing inode, so a link taken before an upgrade keeps the old bytes.
A running version's folder stays complete at its own path: a new window, a reload, a respawned pty-agent and a lazily
loaded native module all read the version that is running.

- **Ruled out:** relying on Chromium's zygote and `/proc/self/exe` (they cover Electron's own children, not throng's
  renderer files, daemon modules or natives); a payload tarball the post-install extracts (the package manager no
  longer knows the files); a per-user copy at start (about 300 MB per account, per launch).
- **Pruning:** links cost no space while they share inodes. The next package operation removes a version an upgrade
  left behind once no process runs from it; the scripts run as root, so they can read every account's
  `/proc/<pid>/exe`.
- **rpm ordering:** rpm installs the new files, runs `%post`, and only then removes the old package's obsolete files,
  so the links are taken in `%posttrans`. rpm passes `%post` and `%posttrans` the same argument, so `%post` is a stub of
  its own rather than a branch of one script. dpkg removes obsolete files before `postinst`.

## The launcher

A sandbox failure kills Electron before any JavaScript runs, so nothing inside throng can report it. `afterPack`
renames Electron's binary to `throng-bin` and writes a POSIX shell `throng` in its place, in all three formats. It:

1. passes when `chrome-sandbox` is setuid root, or when `unshare --user --map-root-user true` succeeds (plain
   `unshare --user` succeeds under Ubuntu's restriction, so it proves nothing);
2. otherwise writes the problem and the exact fix (setuid `chrome-sandbox` in that folder) to stderr, shows it in the
   first dialog tool it finds, and exits 1;
3. adds `--ozone-platform=x11` unless the user's `settings.json` opts in to native Wayland.

## The sandbox from a package

Where AppArmor is enabled and accepts `abi/4.0`, the post-install loads a profile granting `userns` to
`/opt/throng-versions/*/throng-bin` only. It then runs the launcher's test as `nobody` through `setpriv`, because root
passes it regardless, and sets `chrome-sandbox` setuid root only if that fails (0755 otherwise). No sysctl is touched.
Ubuntu 22.04's AppArmor rejects `abi/4.0`, so the profile is skipped with a message; that kernel has no restriction.

## Downgrade refusal

`dpkg -i` installs an older package, and `dnf install` treats one as a downgrade and exits 0. Each package's
pre-install compares the installed version with its own and exits 1 when its own is older: `dpkg --compare-versions`
for the `.deb`, `rpm.vercmp` through `rpm --eval` for the `.rpm`. Removing first is the deliberate way past it.

The version reaches the scripts through `stage-runtime.mjs`, which fills `@VERSION@` into copies under
`packages/ui/build/linux`. electron-builder's own `${word}` macro throws on unknown names, so the scripts never use
that spelling.
