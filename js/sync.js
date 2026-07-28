/**
 * sync.js - iCloud 多设备同步模块
 * 通过文件导入/导出 + iCloud Drive 实现跨设备同步
 */

const Sync = {
  // ============ 导出 ============

  async exportToJSON() {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filename = `记账备份_${new Date().toISOString().substring(0, 10)}.json`;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return filename;
  },

  async exportToCSV() {
    const txs = await db.getAll("transactions");
    if (txs.length === 0) return null;

    const headers = ["日期", "类型", "分类", "商家", "描述", "金额", "支付方式", "来源平台", "备注"];
    const rows = txs.map((t) => [
      t.date, t.type === "expense" ? "支出" : "收入", t.category,
      t.merchant, t.description, t.amount.toFixed(2),
      t.paymentMethod, t.platform, t.remark,
    ]);

    const bom = "\uFEFF";
    const csv = bom + [headers.join(","), ...rows.map((r) => r.map((c) => `"${(c || "").replace(/"/g, "\"\"")}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const filename = `记账导出_${new Date().toISOString().substring(0, 10)}.csv`;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return filename;
  },

  // ============ 导入 ============

  importFromFile() {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,.csv";
      input.onchange = async (e) => {
        const file = e.target.files[0];
        if (!file) { resolve(null); return; }
        try {
          const text = await file.text();
          if (file.name.endsWith(".json")) {
            const data = JSON.parse(text);
            const mode = confirm("选择「确定」替换全部数据，或「取消」合并新增") ? "replace" : "merge";
            const results = await db.importAll(data, mode);
            resolve({ type: "json", results, filename: file.name });
          } else if (file.name.endsWith(".csv")) {
            const parsed = Parser.parseCSV(text);
            if (!parsed || parsed.length === 0) {
              reject(new Error("无法识别此 CSV 格式，请使用微信/支付宝导出的标准账单"));
              return;
            }
            const categorized = await Categorizer.classifyBatch(parsed);
            const ids = await db.batchAdd("transactions", categorized);
            resolve({ type: "csv", count: parsed.length, filename: file.name });
          }
        } catch (err) {
          reject(err);
        }
      };
      input.click();
    });
  },

  // ============ 从 iCloud Drive 读取 ============
  // 使用 File System Access API (现代浏览器支持，iOS Safari 有限制)
  // 降级方案：通过隐藏 input 选择 iCloud Drive 中的文件

  async openFromiCloud() {
    try {
      if ("showOpenFilePicker" in window) {
        const [handle] = await window.showOpenFilePicker({
          types: [{ description: "记账数据", accept: { "application/json": [".json"] } }],
          startIn: "documents",
        });
        const file = await handle.getFile();
        const text = await file.text();
        const data = JSON.parse(text);
        const mode = confirm("替换全部数据？点「确定」替换，点「取消」合并") ? "replace" : "merge";
        return await db.importAll(data, mode);
      } else {
        // 降级到普通文件选择
        return await this.importFromFile();
      }
    } catch (err) {
      if (err.name !== "AbortError") throw err;
    }
  },

  async saveToiCloud() {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });

    try {
      if ("showSaveFilePicker" in window) {
        const handle = await window.showSaveFilePicker({
          suggestedName: `记账备份_${new Date().toISOString().substring(0, 10)}.json`,
          types: [{ description: "JSON", accept: { "application/json": [".json"] } }],
          startIn: "documents",
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return { success: true, method: "FilePicker" };
      } else {
        // 降级到下载
        return await this.exportToJSON(), { success: true, method: "download" };
      }
    } catch (err) {
      if (err.name !== "AbortError") throw err;
    }
  },

  // ============ 最近同步记录 ============
  async getLastSyncInfo() {
    const info = localStorage.getItem("expense_sync_info");
    return info ? JSON.parse(info) : null;
  },

  async markSynced(method) {
    localStorage.setItem("expense_sync_info", JSON.stringify({
      lastSync: new Date().toISOString(),
      method,
    }));
  },
};
