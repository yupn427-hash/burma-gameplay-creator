import {
  parseVoiceoverHistory,
  type VoiceoverProject,
} from "@/lib/voiceover-history";

const DATABASE_NAME = "bgc-voiceover-studio";
const DATABASE_VERSION = 1;
const PROJECT_STORE = "projects";
const AUDIO_STORE = "audio";
const MAX_RECOVERED_AUDIO_PROJECTS = 8;

type StoredAudio = { id: string; blob: Blob; savedAt: number };

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_STORE)) {
        database.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(AUDIO_STORE)) {
        database.createObjectStore(AUDIO_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open local project storage."));
    request.onblocked = () => reject(new Error("Local project storage is blocked by another browser tab."));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Local storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Local storage transaction was aborted."));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Local storage request failed."));
  });
}

export async function loadVoiceoverProjects(legacyRaw: string | null): Promise<VoiceoverProject[]> {
  const database = await openDatabase();
  try {
    const readTransaction = database.transaction(PROJECT_STORE, "readonly");
    const readDone = transactionDone(readTransaction);
    const stored = await requestResult(readTransaction.objectStore(PROJECT_STORE).getAll());
    await readDone;
    const projects = parseVoiceoverHistory(JSON.stringify(stored));
    if (projects.length > 0) return projects;

    const legacyProjects = parseVoiceoverHistory(legacyRaw);
    if (legacyProjects.length === 0) return [];
    await saveVoiceoverProjects(legacyProjects);
    return legacyProjects;
  } finally {
    database.close();
  }
}

export async function saveVoiceoverProjects(projects: VoiceoverProject[]): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(PROJECT_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(PROJECT_STORE);
    store.clear();
    for (const project of projects) store.put(project);
    await done;
  } finally {
    database.close();
  }
}

export async function saveVoiceoverAudio(projectId: string, blob: Blob): Promise<void> {
  if (!projectId || blob.size < 44 || blob.size > 24_000_000 || blob.type !== "audio/wav") {
    throw new Error("The audio file is not eligible for local recovery storage.");
  }
  const database = await openDatabase();
  try {
    const readTransaction = database.transaction(AUDIO_STORE, "readonly");
    const readDone = transactionDone(readTransaction);
    const stored = await requestResult(readTransaction.objectStore(AUDIO_STORE).getAll()) as StoredAudio[];
    await readDone;
    const retainedIds = new Set(
      stored
        .filter((item) => item.id !== projectId)
        .sort((left, right) => right.savedAt - left.savedAt)
        .slice(0, MAX_RECOVERED_AUDIO_PROJECTS - 1)
        .map((item) => item.id),
    );
    const transaction = database.transaction(AUDIO_STORE, "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore(AUDIO_STORE);
    store.put({ id: projectId, blob, savedAt: Date.now() } satisfies StoredAudio);
    for (const item of stored) {
      if (item.id !== projectId && !retainedIds.has(item.id)) store.delete(item.id);
    }
    await done;
  } finally {
    database.close();
  }
}

export async function loadVoiceoverAudio(projectId: string): Promise<Blob | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(AUDIO_STORE, "readonly");
    const readDone = transactionDone(transaction);
    const stored = await requestResult(transaction.objectStore(AUDIO_STORE).get(projectId)) as StoredAudio | undefined;
    await readDone;
    return stored?.blob instanceof Blob ? stored.blob : null;
  } finally {
    database.close();
  }
}

export async function deleteVoiceoverAudio(projectId: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(AUDIO_STORE, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(AUDIO_STORE).delete(projectId);
    await done;
  } finally {
    database.close();
  }
}
