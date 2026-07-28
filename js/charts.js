/**
 * charts.js - 图表看板与分析
 * 依赖 Chart.js (CDN)
 */

const Charts = {
  _charts: {},

  initMonthPicker() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    document.getElementById("chartYear").value = year;
    document.getElementById("chartMonth").value = month;
    document.getElementById("yearMonth").value = `${year}-${String(month).padStart(2, "0")}`;
  },

  async renderDashboard() {
    const year = parseInt(document.getElementById("chartYear")?.value) || new Date().getFullYear();
    const month = parseInt(document.getElementById("chartMonth")?.value) || new Date().getMonth() + 1;
    const yearMonth = document.getElementById("yearMonth")?.value;
    let useYearMonth = false;

    let stats, allTx;
    if (yearMonth) {
      const [y, m] = yearMonth.split("-").map(Number);
      if (y && m) {
        stats = await db.getMonthlyStats(y, m);
        useYearMonth = true;
      }
    }
    if (!stats) {
      stats = await db.getMonthlyStats(year, month);
    }

    allTx = await db.getAll("transactions");

    // 汇总卡片
    document.getElementById("totalExpense").textContent = `¥${stats.expense.toFixed(2)}`;
    document.getElementById("totalIncome").textContent = `¥${stats.income.toFixed(2)}`;
    document.getElementById("txCount").textContent = stats.count;

    const balance = stats.income - stats.expense;
    document.getElementById("balance").textContent = `¥${balance.toFixed(2)}`;
    document.getElementById("balance").className = `stat-value ${balance >= 0 ? "positive" : "negative"}`;

    this._renderPieChart(stats.byCategory);
    this._renderBarChart(stats.byDay);
    this._renderRecentTransactions(allTx);
  },

  _renderPieChart(byCategory) {
    const canvas = document.getElementById("pieChart");
    if (!canvas) return;

    if (this._charts.pie) this._charts.pie.destroy();

    const entries = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
    const labels = entries.map(([k]) => k);
    const data = entries.map(([, v]) => v);

    const colors = ["#FF6B35", "#4ECDC4", "#FF1493", "#9B59B6", "#2ECC71", "#E74C3C", "#3498DB", "#F39C12", "#95A5A6"];

    this._charts.pie = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels,
        datasets: [{ data, backgroundColor: colors.slice(0, labels.length) }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: "right", labels: { boxWidth: 12, padding: 8, font: { size: 11 } } },
        },
      },
    });
  },

  _renderBarChart(byDay) {
    const canvas = document.getElementById("barChart");
    if (!canvas) return;

    if (this._charts.bar) this._charts.bar.destroy();

    const days = Object.keys(byDay).sort();
    const data = days.map((d) => byDay[d]);

    this._charts.bar = new Chart(canvas, {
      type: "bar",
      data: {
        labels: days.map((d) => d.substring(5)),
        datasets: [{
          label: "每日支出",
          data,
          backgroundColor: "#4ECDC4",
          borderRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10 } } },
          y: { beginAtZero: true, ticks: { callback: (v) => "¥" + v } },
        },
      },
    });
  },

  _renderRecentTransactions(allTx) {
    const container = document.getElementById("recentTx");
    if (!container) return;

    const recent = allTx.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
    container.innerHTML = recent.map((t) => `
      <div class="tx-row" data-id="${t.id}">
        <div class="tx-cat-icon" style="background:${this._catColor(t.category)}">${this._catIcon(t.category)}</div>
        <div class="tx-info">
          <div class="tx-merchant">${t.merchant || t.description || "未知"}</div>
          <div class="tx-date">${t.date} · ${t.category}</div>
        </div>
        <div class="tx-amount ${t.type}">${t.type === "expense" ? "-" : "+"}¥${t.amount.toFixed(2)}</div>
      </div>
    `).join("");
  },

  _catIcon(cat) {
    const icons = {
      "餐饮美食": "🍜", "交通出行": "🚇", "购物消费": "🛒", "娱乐休闲": "🎮",
      "居住通讯": "🏠", "医疗健康": "💊", "教育学习": "📚", "转账红包": "💼",
    };
    return icons[cat] || "📦";
  },

  _catColor(cat) {
    const colors = {
      "餐饮美食": "#FF6B35", "交通出行": "#4ECDC4", "购物消费": "#FF1493",
      "娱乐休闲": "#9B59B6", "居住通讯": "#2ECC71", "医疗健康": "#E74C3C",
      "教育学习": "#3498DB", "转账红包": "#F39C12",
    };
    return colors[cat] || "#95A5A6";
  },

  async renderAnalytics() {
    const allTx = await db.getAll("transactions");
    const expenses = allTx.filter((t) => t.type === "expense");

    // 月度趋势
    const monthly = {};
    expenses.forEach((t) => {
      const ym = t.date.substring(0, 7);
      monthly[ym] = (monthly[ym] || 0) + t.amount;
    });

    const months = Object.keys(monthly).sort();
    const monthData = months.map((m) => monthly[m]);

    const canvas = document.getElementById("trendChart");
    if (!canvas) return;
    if (this._charts.trend) this._charts.trend.destroy();

    this._charts.trend = new Chart(canvas, {
      type: "line",
      data: {
        labels: months,
        datasets: [{
          label: "月度支出",
          data: monthData,
          borderColor: "#FF6B35",
          backgroundColor: "rgba(255,107,53,0.1)",
          fill: true,
          tension: 0.3,
          pointRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false } },
          y: { beginAtZero: true, ticks: { callback: (v) => "¥" + v } },
        },
      },
    });

    // 分类排名
    const catTotal = {};
    expenses.forEach((t) => { catTotal[t.category] = (catTotal[t.category] || 0) + t.amount; });
    const sorted = Object.entries(catTotal).sort((a, b) => b[1] - a[1]);
    
    const rankContainer = document.getElementById("categoryRank");
    if (rankContainer) {
      const maxVal = sorted[0]?.[1] || 1;
      rankContainer.innerHTML = sorted.map(([cat, amount], i) => `
        <div class="rank-item">
          <div class="rank-num">${i + 1}</div>
          <div class="rank-icon">${this._catIcon(cat)}</div>
          <div class="rank-name">${cat}</div>
          <div class="rank-bar-wrapper"><div class="rank-bar" style="width:${(amount / maxVal) * 100}%;background:${this._catColor(cat)}"></div></div>
          <div class="rank-amount">¥${amount.toFixed(2)}</div>
        </div>
      `).join("");
    }
  },

  destroy() {
    Object.values(this._charts).forEach((c) => { try { c.destroy(); } catch (e) {} });
    this._charts = {};
  },
};
