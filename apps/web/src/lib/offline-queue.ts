/**
 * Lightweight IndexedDB offline queue for mobile site-survey items captured in basements
 * or shell-and-core sites with poor connectivity. Each queued item carries an idempotent
 * clientRefId so retrying never creates duplicate rows on the server.
 */
export interface QueuedSurveyItem {
  clientRefId: string;
  projectId: string;
  zoneId: string;
  title: string;
  trade?: string;
  description: string;
  laymanSummary: string;
  quantity: number;
  unit: string;
  conditionFlag: string;
  queuedAt: string;
}

const DB_NAME = 'qiyas_offline_survey';
const STORE_NAME = 'pending_items';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientRefId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueSurveyItem(item: QueuedSurveyItem): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listQueuedSurveyItems(projectId?: string): Promise<QueuedSurveyItem[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const all = (req.result as QueuedSurveyItem[]) ?? [];
        resolve(projectId ? all.filter((i) => i.projectId === projectId) : all);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeQueuedSurveyItem(clientRefId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(clientRefId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
