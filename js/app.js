/**
 * app.js - 主应用控制器
 */
const App = {
  currentView: "dashboard",
  transactions: [],
  _initCalled: false,
  _debounceTimer: null,

  async init() {
    if (this._initCalled) return;
    this._initCalled = true;

    await db.open();
    await Categorizer.ensureCategories();

    this._bindNavigation();
    this._bindAddForm();
    this._bindCSVImport();
    this._bindOCR();
    this._bindShortcutURL();
    this._bindSyncButtons();
    this._bindTransactionActions();
    this._bindSettings();

    // 初始化日期选择器
    this._initDatePickers();

    // 加载首页
    await this.navigateTo("dashboard");
  },

  _initDatePickers() {
    const now = new Date().toISOString().substring(0, 7);
    const el = document.getElementById("yearMonth");
    if (el && !el.value) el.value = now;
  },

  // ============ 导航 ============

  _bindNavigation() {
    document.querySelectorAll(".nav-item, [data-nav]").forEach((el) => {
      el.addEventListener("click", (e) => {
        const view = el.dataset.nav || el.closest("[data-nav]")?.dataset.nav;
        if (view) {
          e.preventDefault();
          this.navigateTo(view);
        }
      });
    });
  },

  async navigateTo(view) {
    this.currentView = view;
    document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
    document.querySelectorAll(".nav-item").forEach((n) => n.classList.remove("active"));

    const page = document.getElementById(`page-${view}`);
    if (page) page.classList.add("active");

    const navItem = document.querySelector(`.nav-item[data-nav="${view}"]`);
    if (navItem) navItem.classList.add("active");

    // 加载数据
    Charts.destroy();
    switch (view) {
      case "dashboard":
        Charts.initMonthPicker();
        await Charts.renderDashboard();
        break;
      case "transactions":
        await this._loadTransactions();
        break;
      case "analytics":
        Charts.initMonthPicker();
        await Charts.renderAnalytics();
        break;
      case "categories":
        await this._loadCategories();
        break;
      case "shortcut": await this._loadShortcutHistory(); break;
      case "sync":
        await this._loadSyncPage();
        break;
      case "settings":
        await this._loadSettings();
        break;
    }

    // 滚动到顶部
    window.scrollTo(0, 0);
  },

  // ============ 交易列表 ============

  async _loadTransactions() {
    const all = await db.getAll("transactions");
    this.transactions = all.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

    const list = document.getElementById("txList");
    if (!list) return;

    const filter = document.getElementById("searchInput")?.value?.toLowerCase() || "";
    const catFilter = document.getElementById("catFilter")?.value || "";

    let filtered = this.transactions;
    if (filter) {
      filtered = filtered.filter((t) =>
        (t.merchant + " " + t.description + " " + t.category).toLowerCase().includes(filter)
      );
    }
    if (catFilter) {
      filtered = filtered.filter((t) => t.category === catFilter);
    }

    if (filtered.length === 0) {
      list.innerHTML = `<div class="empty-state"><div class="empty-icon">📭</div><p>暂无交易记录</p><p class="empty-hint">点击底部"记账"按钮添加第一笔</p></div>`;
      return;
    }

    list.innerHTML = filtered.map((t) => `
      <div class="tx-card" data-id="${t.id}">
        <div class="tx-card-left">
          <div class="tx-cat-icon" style="background:${Charts._catColor(t.category)}">${Charts._catIcon(t.category)}</div>
        </div>
        <div class="tx-card-body">
          <div class="tx-merchant">${t.merchant || t.description || "未知交易"}</div>
          <div class="tx-meta">${t.date} · ${t.category}</div>
        </div>
        <div class="tx-card-right">
          <div class="tx-amount ${t.type}">${t.type === "expense" ? "-" : "+"}¥${t.amount.toFixed(2)}</div>
          <div class="tx-platform">${t.platform}</div>
        </div>
      </div>
    `).join("");

    // 点击编辑/查看详情
    list.querySelectorAll(".tx-card").forEach((card) => {
      card.addEventListener("click", () => {
        const id = parseInt(card.dataset.id);
        this._editTransaction(id);
      });
    });
  },

  // ============ 添加/编辑交易 ============

  _bindAddForm() {
    document.getElementById("addForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await this._saveTransaction();
    });

    // 类型切换
    document.querySelectorAll('input[name="txType"]').forEach((el) => {
      el.addEventListener("change", () => {
        document.querySelectorAll(".type-btn").forEach((b) => b.classList.remove("active"));
        el.closest(".type-btn")?.classList.add("active");
      });
    });

    // 金额自动格式化
    document.getElementById("addAmount")?.addEventListener("input", (e) => {
      const val = e.target.value.replace(/[^0-9.]/g, "");
      e.target.value = val;
    });
  },

  async _saveTransaction(id) {
    const data = {
      date: document.getElementById("addDate").value,
      amount: parseFloat(document.getElementById("addAmount").value) || 0,
      type: document.querySelector('input[name="txType"]:checked')?.value || "expense",
      category: document.getElementById("addCategory").value || "其他",
      merchant: document.getElementById("addMerchant").value,
      description: document.getElementById("addDesc").value,
      paymentMethod: document.getElementById("addPayment").value,
      platform: "manual",
      remark: document.getElementById("addRemark").value,
      createdAt: new Date().toISOString(),
    };

    if (!data.date || data.amount <= 0) {
      this._showToast("请填写日期和有效金额", "error");
      return;
    }

    try {
      if (id) {
        data.id = id;
        await db.put("transactions", data);
        this._showToast("已更新", "success");
      } else {
        await db.add("transactions", data);
        this._showToast("添加成功", "success");
      }
      document.getElementById("addForm").reset();
      await this.navigateTo("transactions");
    } catch (err) {
      this._showToast("保存失败：" + err.message, "error");
    }
  },

  _editTransaction(id) {
    const t = this.transactions.find((tx) => tx.id === id);
    if (!t) return;

    document.getElementById("addDate").value = t.date;
    document.getElementById("addAmount").value = t.amount;
    const typeRadio = document.querySelector(`input[name="txType"][value="${t.type}"]`);
    if (typeRadio) {
      typeRadio.checked = true;
      document.querySelectorAll(".type-btn").forEach((b) => b.classList.remove("active"));
      typeRadio.closest(".type-btn")?.classList.add("active");
    }
    document.getElementById("addCategory").value = t.category;
    document.getElementById("addMerchant").value = t.merchant;
    document.getElementById("addDesc").value = t.description;
    document.getElementById("addPayment").value = t.paymentMethod;
    document.getElementById("addRemark").value = t.remark;

    // 保存按钮改为更新
    const submitBtn = document.querySelector("#addForm .submit-btn");
    submitBtn.dataset.editId = id;
    submitBtn.textContent = "💾 更新";

    this.navigateTo("add");
  },

  // ============ CSV 导入 ============

  _bindCSVImport() {
    document.getElementById("csvFileInput")?.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      await this._processCSV(file);
      e.target.value = "";
    });
  },

  async _processCSV(file) {
    const statusEl = document.getElementById("importStatus");
    if (statusEl) statusEl.textContent = "正在解析账单文件...";
    
    try {
      const text = await file.text();
      const platform = Parser.detectPlatform(text);
      const platformName = { wechat: "微信支付", alipay: "支付宝", douyin: "抖音支付", unknown: "未知" }[platform] || "未知";
      
      if (statusEl) statusEl.textContent = `检测到 ${platformName} 账单，正在解析...`;
      
      const parsed = Parser.parseCSV(text);
      if (!parsed || parsed.length === 0) {
        if (statusEl) statusEl.textContent = "⚠️ 未识别到有效交易记录，请确认文件为微信/支付宝导出的标准账单 CSV";
        this._showToast("解析失败", "error");
        return;
      }

      if (statusEl) statusEl.textContent = `解析到 ${parsed.length} 条记录，正在进行智能分类...`;
      
      const categorized = await Categorizer.classifyBatch(parsed);
      const ids = await db.batchAdd("transactions", categorized);
      
      if (statusEl) statusEl.textContent = `✅ 成功导入 ${ids.length} 条账单记录！`;
      this._showToast(`导入 ${ids.length} 条记录`, "success");
      await this.navigateTo("transactions");
    } catch (err) {
      if (statusEl) statusEl.textContent = "⚠️ 导入失败：" + err.message;
      this._showToast("导入失败", "error");
    }
  },

  // ============ OCR 截图识别 ============

  _bindOCR() {
    // 拍照/选择图片
    document.getElementById("ocrCameraBtn")?.addEventListener("click", () => {
      const input = document.getElementById("ocrImageInput");
      input.capture = "environment";
      input.click();
    });

    document.getElementById("ocrGalleryBtn")?.addEventListener("click", () => {
      const input = document.getElementById("ocrImageInput");
      input.removeAttribute("capture");
      input.click();
    });

    document.getElementById("ocrImageInput")?.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      await this._runOCR(file);
      e.target.value = "";
    });

    // 手动粘贴
    document.getElementById("ocrManualText")?.addEventListener("input", (e) => {
      // 实时预览
    });
    document.getElementById("ocrParseBtn")?.addEventListener("click", () => {
      const text = document.getElementById("ocrManualText").value;
      if (!text.trim()) { this._showToast("请粘贴截图文本", "error"); return; }
      this._applyOCRResult(Parser.parseOCRText(text));
    });
  },

  async _runOCR(file) {
    const statusEl = document.getElementById("ocrStatus");
    if (statusEl) statusEl.textContent = "正在识别图片文字...";

    try {
      // 使用 Tesseract.js 进行 OCR
      if (typeof Tesseract === "undefined") {
        // 降级：提示用户手动输入
        if (statusEl) statusEl.textContent = "⚠️ OCR 库加载中，请稍后再试或手动粘贴文字";
        this._showToast("OCR 库未加载，使用手动输入", "warning");
        return;
      }

      const img = new Image();
      img.src = URL.createObjectURL(file);
      await img.decode();

      if (statusEl) statusEl.textContent = "正在分析图片...";

      // 显示预览
      const preview = document.getElementById("ocrPreview");
      if (preview) {
        preview.src = img.src;
        preview.style.display = "block";
      }

      const { data } = await Tesseract.recognize(img, "chi_sim+eng", {
        logger: (m) => {
          if (m.status === "recognizing text") {
            if (statusEl) statusEl.textContent = `识别中... ${Math.round(m.progress * 100)}%`;
          }
        },
      });

      URL.revokeObjectURL(img.src);

      if (statusEl) statusEl.textContent = "✅ 识别完成！";
      
      const result = Parser.parseOCRText(data.text);
      this._applyOCRResult(result, data.text);
      
    } catch (err) {
      if (statusEl) statusEl.textContent = "⚠️ OCR 识别失败：" + err.message;
      this._showToast("OCR 识别失败", "error");
    }
  },

  _applyOCRResult(result, rawText) {
    if (!result.amount && !result.merchant) {
      this._showToast("未能识别到金额和商家信息，请手动填写", "warning");
      if (rawText) document.getElementById("ocrManualText").value = rawText;
      return;
    }

    // 填充到表单
    document.getElementById("addDate").value = result.date;
    document.getElementById("addAmount").value = result.amount || "";
    document.getElementById("addMerchant").value = result.merchant || "";

    const typeRadio = document.querySelector(`input[name="txType"][value="${result.type}"]`);
    if (typeRadio) {
      typeRadio.checked = true;
      document.querySelectorAll(".type-btn").forEach((b) => b.classList.remove("active"));
      typeRadio.closest(".type-btn")?.classList.add("active");
    }

    if (rawText) document.getElementById("ocrManualText").value = rawText;

    this._showToast(`识别到 ¥${result.amount || "?"} - ${result.merchant || "未知商家"}`, "success");

    // 自动切换到记账页面
    this.navigateTo("add");
  },

  // ============ iOS 快捷指令 URL 接收 ============

  _bindShortcutURL() {
    // 检查 URL 参数是否有快捷指令传入数据
    const params = new URLSearchParams(window.location.search);
    const action = params.get("action");
    
    if (action === "add" && params.get("amount")) {
      const data = {
        amount: params.get("amount"),
        merchant: params.get("merchant") || "",
        date: params.get("date") || "",
        type: params.get("type") || "expense",
        description: params.get("desc") || "",
        paymentMethod: params.get("method") || "",
      };

      // 自动填充表单并添加到数据库
      db.addFromShortcut(data).then(() => {
        this._showToast("快捷指令导入成功", "success");
        // 清除 URL 参数
        window.history.replaceState({}, "", window.location.pathname);
      }).catch((err) => {
        this._showToast("导入失败：" + err.message, "error");
      });
    }
  },

  // ============ 同步按钮 ============

  _bindSyncButtons() {
    document.getElementById("syncExport")?.addEventListener("click", async () => {
      const name = await Sync.exportToJSON();
      this._showToast(`已导出 ${name}`, "success");
    });

    document.getElementById("syncExportCSV")?.addEventListener("click", async () => {
      const name = await Sync.exportToCSV();
      if (name) this._showToast(`已导出 ${name}`, "success");
      else this._showToast("暂无数据可导出", "warning");
    });

    document.getElementById("syncImport")?.addEventListener("click", async () => {
      try {
        const result = await Sync.importFromFile();
        if (result) {
          if (result.type === "json") {
            this._showToast(`导入完成：${result.results.transactions} 条交易`, "success");
          } else {
            this._showToast(`导入 ${result.count} 条记录`, "success");
          }
          await Sync.markSynced("import");
          await this.navigateTo("transactions");
        }
      } catch (err) {
        this._showToast(err.message, "error");
      }
    });

    document.getElementById("synciCloud")?.addEventListener("click", async () => {
      this._showToast("正在打开 iCloud Drive...", "info");
      const result = await Sync.saveToiCloud();
      if (result?.success) {
        await Sync.markSynced("icloud");
        this._showToast("已保存到 iCloud Drive", "success");
      }
    });

    document.getElementById("synciCloudImport")?.addEventListener("click", async () => {
      const result = await Sync.openFromiCloud();
      if (result) {
        await Sync.markSynced("icloud");
        this._showToast("从 iCloud 导入完成", "success");
        await this.navigateTo("transactions");
      }
    });
  },

  // ============ 分类管理 ============

  async _loadCategories() {
    const cats = await db.getAll("categories");
    const rules = await db.getAll("rules");
    
    const container = document.getElementById("categoriesList");
    if (container) {
      container.innerHTML = (cats || []).map((c) => `
        <div class="category-item" data-cat="${c.name}">
          <span class="cat-icon-lg" style="background:${c.color}">${c.icon}</span>
          <span class="cat-name">${c.name}</span>
          <span class="cat-tx-count" id="catCount_${c.name}">0 笔</span>
        </div>
      `).join("");
    }

    // 规则列表
    const ruleContainer = document.getElementById("rulesList");
    if (ruleContainer) {
      ruleContainer.innerHTML = (rules || []).map((r) => `
        <div class="rule-item" data-id="${r.id}">
          <div class="rule-cat">${r.category}</div>
          <div class="rule-words">${r.keywords.slice(0, 6).join("、")}${r.keywords.length > 6 ? `…(+${r.keywords.length - 6})` : ""}</div>
          <button class="rule-del" data-id="${r.id}">🗑</button>
        </div>
      `).join("");

      ruleContainer.querySelectorAll(".rule-del").forEach((btn) => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const id = parseInt(btn.dataset.id);
          await db.delete("rules", id);
          await this._loadCategories();
          this._showToast("规则已删除", "success");
        });
      });
    }

    // 添加规则
    const addRuleBtn = document.getElementById("addRuleBtn");
    if (addRuleBtn) {
      addRuleBtn.onclick = async () => {
        const keywords = document.getElementById("ruleKeywords").value.split(/[,，、\s]+/).filter(Boolean);
        const category = document.getElementById("ruleCategory").value;
        if (keywords.length === 0 || !category) {
          this._showToast("请填写关键词并选择分类", "error");
          return;
        }
        await Categorizer.addRule(keywords, category);
        document.getElementById("ruleKeywords").value = "";
        await this._loadCategories();
        this._showToast("规则已添加", "success");
      };
    }

    // 更新分类对应交易数
    const allTx = await db.getAll("transactions");
    cats.forEach((c) => {
      const count = allTx.filter((t) => t.category === c.name).length;
      const el = document.getElementById(`catCount_${c.name}`);
      if (el) el.textContent = `${count} 笔`;
    });
  },

  // ============ 设置 ============

  _bindSettings() {
    document.getElementById("clearAllData")?.addEventListener("click", async () => {
      if (!confirm("确定要清除所有数据吗？此操作不可恢复！")) return;
      if (!confirm("再次确认：真的删除全部记账数据？")) return;
      
      await db.clear("transactions");
      await db.clear("rules");
      await this._showToast("数据已清除", "success");
      await this.navigateTo("dashboard");
    });

    // 存储用量
    if (navigator.storage?.estimate) {
      navigator.storage.estimate().then((est) => {
        const used = (est.usage / 1024 / 1024).toFixed(1);
        const quota = (est.quota / 1024 / 1024).toFixed(0);
        document.getElementById("storageInfo").textContent = `已使用 ${used} MB / 可用 ${quota} MB`;
      });
    }
  },

  async _loadSettings() {
    const allTx = await db.getAll("transactions");
    document.getElementById("totalTxCount").textContent = `${allTx.length} 条`;
  },

  async _loadSyncPage() {
    const info = await Sync.getLastSyncInfo();
    const el = document.getElementById("lastSyncInfo");
    if (el) {
      if (info) {
        el.textContent = `上次同步：${new Date(info.lastSync).toLocaleString("zh-CN")} (${info.method})`;
      } else {
        el.textContent = "尚未同步过";
      }
    }
  },

  // ============ 交易操作（长按删除等） ============

  _bindTransactionActions() {
    document.addEventListener("click", (e) => {
      const txRow = e.target.closest(".tx-card");
      if (txRow && this.currentView === "transactions") {
        // 已经通过 _loadTransactions 绑定了点击事件
      }
    });
  },


  // ============ 快捷指令相关 ============

  async testShortcut() {
    // 模拟快捷指令导入
    const data = {
      amount: (Math.random() * 100 + 5).toFixed(2),
      merchant: ["星巴克", "滴滴出行", "美团外卖", "7-11便利店", "瑞幸咖啡"][Math.floor(Math.random() * 5)],
      date: new Date().toISOString().substring(0, 10),
      type: "expense",
    };
    await db.addFromShortcut(data);
    this._showToast(`🧪 模拟导入 ¥${data.amount} - ${data.merchant}`, "success");
    await this._loadShortcutHistory();
  },

  async _loadShortcutHistory() {
    const all = await db.getAll("transactions");
    const shortcutTx = all.filter(t => t.platform === "shortcut").sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id).slice(0, 20);
    
    const container = document.getElementById("shortcutHistory");
    if (!container) return;

    if (shortcutTx.length === 0) {
      container.innerHTML = `<div class="empty-state" style="padding:24px"><p style="font-size:13px">暂无快捷指令导入记录</p><p class="empty-hint">设置好快捷指令后，截图会自动显示在这里</p></div>`;
      return;
    }

    container.innerHTML = shortcutTx.map(t => `
      <div class="tx-card" style="margin:0 0 6px 0">
        <div class="tx-card-left">
          <div class="tx-cat-icon" style="background:${Charts._catColor(t.category)}">${Charts._catIcon(t.category)}</div>
        </div>
        <div class="tx-card-body">
          <div class="tx-merchant">${t.merchant || "快捷导入"}</div>
          <div class="tx-meta">${t.date} · ${t.category}</div>
        </div>
        <div class="tx-card-right">
          <div class="tx-amount expense">-¥${t.amount.toFixed(2)}</div>
          <div class="tx-platform">⚡快捷指令</div>
        </div>
      </div>
    `).join("");
  },
  // ============ Toast 提示 ============

  _showToast(message, type = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    // 自动移除
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transform = "translateX(100%)";
      setTimeout(() => toast.remove(), 300);
    }, 2500);
  },

  // ============ 清理 ============
  destroy() {
    Charts.destroy();
  },
};

// 页面加载后启动
document.addEventListener("DOMContentLoaded", () => App.init());

