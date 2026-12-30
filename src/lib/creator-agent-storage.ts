import type { ContentPackageInput, ContentPackageItem } from "@/lib/services";

export type CreatorAgentProject = {
  id: string;
  createdAt: string;
  input: ContentPackageInput;
  planIdeas: string[];
  items: ContentPackageItem[];
  qualityScore: number;
  qualityIssues: Array<{ packageIndex: number; field: string; message: string }>;
  audioBlob?: Blob;
  thumbnailBlob?: Blob;
  voiceStatus: "generated" | "unavailable" | "skipped";
  voiceMessage: string;
};

const DATABASE_NAME = "bgc-creator-agent";
const DATABASE_VERSION = 1;
const PROJECT_STORE = "projects";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("ဒီ Browser မှာ IndexedDB မရရှိနိုင်ပါ။"));
      return;
    }
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(PROJECT_STORE)) {
        database.createObjectStore(PROJECT_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Creator Agent storage ကို ဖွင့်မရပါ။"));
    request.onblocked = () => reject(new Error("Creator Agent storage ကို အခြား Browser tab တစ်ခုက ပိတ်ဆို့ထားပါသည်။"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Project သိမ်းဆည်းမှု မအောင်မြင်ပါ။"));
    transaction.onabort = () => reject(transaction.error ?? new Error("Project သိမ်းဆည်းမှုကို ရပ်ဆိုင်းလိုက်ပါသည်။"));
  });
}

export async function loadCreatorAgentProjects(): Promise<CreatorAgentProject[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(PROJECT_STORE, "readonly");
    const done = transactionDone(transaction);
    const request = transaction.objectStore(PROJECT_STORE).getAll() as IDBRequest<CreatorAgentProject[]>;
    const projects = await new Promise<CreatorAgentProject[]>((resolve, reject) => {
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error ?? new Error("Project history ကို ဖတ်မရပါ။"));
    });
    await done;
    return projects
      .filter((project) => project && typeof project.id === "string" && typeof project.createdAt === "string" && Array.isArray(project.items))
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  } finally {
    database.close();
  }
}

export async function saveCreatorAgentProject(project: CreatorAgentProject): Promise<void> {
  if (!project.id || !Number.isFinite(Date.parse(project.createdAt)) || project.items.length !== 5) {
    throw new Error("သိမ်းဆည်းမည့် Creator Agent Project အချက်အလက် မမှန်ကန်ပါ။");
  }
  const database = await openDatabase();
  try {
    const transaction = database.transaction(PROJECT_STORE, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(PROJECT_STORE).put(project);
    await done;
  } finally {
    database.close();
  }
}

export async function deleteCreatorAgentProject(id: string): Promise<void> {
  if (!id) return;
  const database = await openDatabase();
  try {
    const transaction = database.transaction(PROJECT_STORE, "readwrite");
    const done = transactionDone(transaction);
    transaction.objectStore(PROJECT_STORE).delete(id);
    await done;
  } finally {
    database.close();
  }
}
