import {
  BufferTarget,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
} from "mediabunny";

export const LOCAL_MP4_BUFFER_TARGET_LIMIT = 100 * 1024 * 1024;

export class LocalMp4StorageError extends Error {}

export type LocalMp4OutputHandle = {
  output: Output;
  storage: "opfs" | "memory";
  getFile: () => Promise<Blob>;
  removePartialFile: () => Promise<void>;
};

type StorageManagerWithOpfs = StorageManager & {
  getDirectory?: () => Promise<FileSystemDirectoryHandle>;
};

export async function createLocalMp4Output(
  fileName: string,
  estimatedBytes: number,
): Promise<LocalMp4OutputHandle> {
  if (!fileName.toLowerCase().endsWith(".mp4")) throw new Error("Output file name must end in .mp4.");
  if (!Number.isFinite(estimatedBytes) || estimatedBytes <= 0) throw new Error("Estimated output size must be positive.");

  const storage = typeof navigator !== "undefined" ? navigator.storage as StorageManagerWithOpfs : undefined;
  if (storage?.getDirectory) {
    let directory: FileSystemDirectoryHandle | null = null;
    try {
      const root = await storage.getDirectory();
      const opfsDirectory = await root.getDirectoryHandle("burma-gameplay-local-exports", { create: true });
      directory = opfsDirectory;
      const fileHandle = await opfsDirectory.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable({ keepExistingData: false });
      const target = new StreamTarget(
        writable as unknown as WritableStream<StreamTargetChunk>,
        { chunked: true, chunkSize: 1024 * 1024 },
      );
      return {
        output: new Output({ format: new Mp4OutputFormat(), target }),
        storage: "opfs",
        getFile: async () => fileHandle.getFile(),
        removePartialFile: async () => {
          try { await opfsDirectory.removeEntry(fileName); } catch { /* File may already be removed. */ }
        },
      };
    } catch {
      try { await directory?.removeEntry(fileName); } catch { /* File may not have been created. */ }
      if (estimatedBytes > LOCAL_MP4_BUFFER_TARGET_LIMIT) {
        throw new LocalMp4StorageError("This browser could not open local OPFS storage for a large export. Free browser storage or use a browser with Origin Private File System support.");
      }
    }
  }

  if (estimatedBytes > LOCAL_MP4_BUFFER_TARGET_LIMIT) {
    throw new LocalMp4StorageError("This browser has no local streaming file storage. For memory safety, exports above 100 MB are disabled on this browser.");
  }

  const target = new BufferTarget();
  return {
    output: new Output({ format: new Mp4OutputFormat(), target }),
    storage: "memory",
    getFile: async () => {
      if (!target.buffer) throw new Error("MP4 output buffer is empty.");
      return new Blob([target.buffer], { type: "video/mp4" });
    },
    removePartialFile: async () => undefined,
  };
}
