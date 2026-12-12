export type LocalVideoProjectRecord = {
  id: "active";
  clips: import("@/lib/local-video-timeline").TimelineClip[];
  videoFiles: Record<string, File>;
  audioTracks: Array<{ id: string; file: File; startAt?: number; trimStart?: number; trimEnd?: number; sourceDuration?: number; volume?: number; fadeIn?: number; fadeOut?: number }>;
  activeAudioId: string;
  overlayText: string;
  textLayers?: import("@/lib/local-video-multitrack").TextTimelineLayer[];
  updatedAt: number;
};

export function getReferencedVideoFiles<T>(clips: Array<{ sourceKey: string }>, videoFiles: Record<string, T>): Record<string, T> {
  const referenced = new Set(clips.map((clip) => clip.sourceKey));
  return Object.fromEntries(Object.entries(videoFiles).filter(([key]) => referenced.has(key)));
}

const DATABASE_NAME = "burma-gameplay-local-editor";
const DATABASE_VERSION = 1;
const STORE_NAME = "projects";

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is unavailable."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local project storage."));
    request.onblocked = () => reject(new Error("Local project storage upgrade is blocked by another tab."));
  });
}

export async function loadLocalVideoProject(): Promise<LocalVideoProjectRecord | null> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get("active");
      request.onsuccess = () => resolve((request.result as LocalVideoProjectRecord | undefined) ?? null);
      request.onerror = () => reject(request.error ?? new Error("Could not restore local project."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Local project restore was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function saveLocalVideoProject(project: LocalVideoProjectRecord): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(project);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save local project."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Local project save was aborted."));
    });
  } finally {
    database.close();
  }
}

export async function clearLocalVideoProject(): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete("active");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear local project."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Local project clear was aborted."));
    });
  } finally {
    database.close();
  }
}
