/**
 * 数据库层 - IndexedDB 封装 + iCloud 同步支持
 */

const DB_NAME = "ExpenseTrackerDB";
const DB_VERSION = 2;

class Database {
  constructor() {
    this.db = null;
  }

  async open() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("transactions")) {
          const s = db.createObjectStore("transactions", { keyPath: "id", autoIncrement: true });
          s.createIndex("date", "date", { unique: false });
          s.createIndex("platform", "platform", { unique: false });
          s.createIndex("category", "category", { unique: false });
          s.createIndex("type", "type", { unique: false });
          s.createIndex("date_type", ["date", "type"], { unique: false });
        }
        if (!db.objectStoreNames.contains("rules")) {
          const r = db.createObjectStore("rules", { keyPath: "id", autoIncrement: true });
          r.createIndex("category", "category", { unique: false });
        }
        if (!db.objectStoreNames.contains("categories")) {
          db.createObjectStore("categories", { keyPath: "name" });
        }
        if (!db.objectStoreNames.contains("budgets")) {
          db.createObjectStore("budgets", { keyPath: "category" });
        }
      };
      request.onsuccess = (e) => { this.db = e.target.result; resolve(); };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  _tx(store, mode = "readonly") {
    return this.db.transaction(store, mode).objectStore(store);
  }

  async getAll(store) {
    const r = this._tx(store).getAll();
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async get(store, key) {
    const r = this._tx(store).get(key);
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async add(store, data) {
    const r = this._tx(store, "readwrite").add(data);
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async put(store, data) {
    const r = this._tx(store, "readwrite").put(data);
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async delete(store, key) {
    const r = this._tx(store, "readwrite").delete(key);
    return new Promise((res, rej) => { r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
  }

  async clear(store) {
    const r = this._tx(store, "readwrite").clear();
    return new Promise((res, rej) => { r.onsuccess = () => res(); r.onerror = () => rej(r.error); });
  }

  async query(store, index, value) {
    const r = this._tx(store).index(index).getAll(value);
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }

  async getByDateRange(start, end, type = null) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction("transactions", "readonly");
      const store = tx.objectStore("transactions");
      let range, idx;
      if (type) {
        idx = store.index("date_type");
        range = IDBKeyRange.bound([start, type], [end, type]);
      } else {
        idx = store.index("date");
        range = IDBKeyRange.bound(start, end);
      }
      const r = idx.getAll(range);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }

  async batchAdd(store, items) {
    if (!items.length) return [];
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, "readwrite");
      const s = tx.objectStore(store);
      const ids = [];
      let done = 0;
      items.forEach((item, i) => {
        const r = s.add(item);
        r.onsuccess = (e) => { ids[i] = e.target.result; done++; if (done === items.length) res(ids); };
        r.onerror = () => rej(r.error);
      });
    });
  }

  async getAllTransactions() {
    return this.getAll("transactions");
  }

  async getMonthlyStats(year, month) {
    const start = `${year}-${String(month).padStart(2, "0")}-01`;
    const end = `${year}-${String(month).padStart(2, "0")}-31`;
    const all = await this.getByDateRange(start, end);
    const stats = { income: 0, expense: 0, byCategory: {}, byDay: {}, count: all.length };
    all.forEach((t) => {
      if (t.type === "income") stats.income += t.amount;
      else {
        stats.expense += t.amount;
        stats.byCategory[t.category] = (stats.byCategory[t.category] || 0) + t.amount;
      }
      stats.byDay[t.date.substring(0, 10)] = (stats.byDay[t.date.substring(0, 10)] || 0) + (t.type === "expense" ? t.amount : 0);
    });
    return stats;
  }

  async exportAll() {
    const data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      transactions: await this.getAll("transactions"),
      rules: await this.getAll("rules"),
      categories: await this.getAll("categories"),
      budgets: await this.getAll("budgets"),
    };
    return data;
  }

  async importAll(data, mergeMode = "merge") {
    if (!data || !data.transactions) throw new Error("无效的导入文件");
    
    if (mergeMode === "replace") {
      await this.clear("transactions");
      await this.clear("rules");
      await this.clear("categories");
      await this.clear("budgets");
    }

    const results = { transactions: 0, rules: 0, categories: 0, budgets: 0 };

    for (const t of data.transactions || []) {
      delete t.id;
      await this.add("transactions", t);
      results.transactions++;
    }
    for (const r of data.rules || []) {
      delete r.id;
      await this.add("rules", r);
      results.rules++;
    }
    for (const c of data.categories || []) {
      await this.put("categories", c);
      results.categories++;
    }
    for (const b of data.budgets || []) {
      await this.put("budgets", b);
      results.budgets++;
    }
    return results;
  }

  async addFromShortcut(data) {
    // from iOS Shortcut: { amount, merchant, date, type? }
    const cat = await window.categorizer?.classify(data.merchant || "", data.description || "") || "其他";
    const tx = {
      date: data.date || new Date().toISOString().substring(0, 10),
      amount: Math.abs(parseFloat(data.amount) || 0),
      type: data.type || "expense",
      category: cat,
      merchant: data.merchant || "",
      description: data.description || "",
      platform: "shortcut",
      paymentMethod: data.paymentMethod || "",
      remark: "",
      createdAt: new Date().toISOString(),
    };
    return this.add("transactions", tx);
  }
}

const db = new Database();
