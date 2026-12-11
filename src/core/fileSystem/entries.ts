import { Effect, type FileSystem } from "effect";

import { joinPath } from "./path";

/**
 * `readDirectoryEntries` for a file system with no cheaper way to type its
 * children: list the names, then stat each one. The memory and OPFS stores
 * have no symbolic links, so there `lstat` is `stat` and this is exact; on
 * desktop a linked folder reads as the folder it points to.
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
