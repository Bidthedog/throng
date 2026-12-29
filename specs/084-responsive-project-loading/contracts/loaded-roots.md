# Contract: loaded roots and the sliced watch

## `throng:files:loadedRoots` (renderer → UI main, one way)

`window.throng.files.setLoadedRoots(roots: string[])`

- Sent by the main window whenever its loaded projects, or one of their folders, change. Always the whole set.
- Main releases the watch and the index of any root not in it. A root in it that was never shown gets neither: watching
  starts with `setRoot`.
- Main may release a loaded root that is not active sooner, to stay within the machine's watch limit. `setRoot` opens it
  again.
- Anything but an array of strings is read as an empty set.
- `throng:files:setRoot` keeps its meaning (the active root). It no longer ends the previous root's watch while that root
  is loaded.
- `throng:files:changed` is still sent for the active root only. Find in Files hears of every loaded root.

## Directory-tree watch

- `watchDirectoryTree(root, listener, onError, excluded)` watches the root before it returns and throws if it cannot. The
  folders below are followed in slices.
- `ensure(dir)`: follow `dir` and the folders above it now. No effect on an excluded, missing or already followed folder.
- A folder modified since the walk began reports a change in itself as it is reached.
- After `close()` returns no event is reported, though handles may still be closing in slices.
