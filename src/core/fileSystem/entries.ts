import { Effect, type FileSystem } from "effect";

import { joinPath } from "./path";

/**
 * `readDirectoryEntries` for a file system with no cheaper way to type its
 * children: list the names, then stat each one. None of our stores has
 * symbolic links, so `lstat` is `stat` and this is exact.
 */
export const entriesVia =
  (
    readDirectory: FileSystem.FileSystem["readDirectory"],
    stat: FileSystem.FileSystem["stat"],
  ): FileSystem.FileSystem["readDirectoryEntries"] =>
  (path) =>
    Effect.flatMap(readDirectory(path), (names) =>
      Effect.forEach(names, (name) =>
        Effect.map(stat(joinPath(path, name)), (info) => ({ name, type: info.type })),
      ),
    );
