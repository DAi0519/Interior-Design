/**
 * [INPUT]: 依赖浏览器 IndexedDB、本次提交的任务 ID 和可回填素材
 * [OUTPUT]: 保存和读取最近的任务快照，按任务保留时间及数量清理
 * [POS]: public 的结果原图和复用参数本机缓存，由生成草稿控制器消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const RETENTION_MS = 2 * 60 * 60 * 1000;
const MAX_DRAFTS = 24;

export function createGenerationDraftStore(database = globalThis.indexedDB, now = Date.now) {
  let connection;
  function open() {
    connection ??= new Promise((resolve, reject) => {
      const request = database.open("canvas-lab-generation-drafts", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("drafts", { keyPath: "jobId" })
        .createIndex("savedAt", "savedAt");
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); connection = null; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("生成草稿缓存暂时不可用"));
    }).catch(error => { connection = null; throw error; });
    return connection;
  }
  return {
    async get(jobId) {
      if (!database) return null;
      const db = await open();
      return new Promise((resolve, reject) => {
        const request = db.transaction("drafts").objectStore("drafts").get(jobId);
        request.onsuccess = () => {
          const entry = request.result;
          resolve(entry && now() - entry.savedAt <= RETENTION_MS ? entry.draft : null);
        };
        request.onerror = () => reject(request.error);
      });
    },
    async put(jobId, draft) {
      if (!database) return;
      const db = await open();
      await new Promise((resolve, reject) => {
        const savedAt = now();
        const transaction = db.transaction("drafts", "readwrite");
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        const store = transaction.objectStore("drafts");
        store.put({ jobId, draft, savedAt });
        const cursor = store.index("savedAt").openKeyCursor(null, "prev");
        let count = 0;
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          if (++count > MAX_DRAFTS || entry.key < savedAt - RETENTION_MS) store.delete(entry.primaryKey);
          entry.continue();
        };
      });
    },
  };
}
