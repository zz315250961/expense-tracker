/**
 * parser.js - 多平台 CSV 解析 + 截图 OCR 文本解析
 */

const Parser = {
  // ============ 微信支付 CSV 解析 ============
  // 微信导出格式: 交易时间, 交易类型, 交易对方, 商品说明, 收/支, 金额, 支付方式, 交易状态, 交易单号, 商户单号, 备注
  parseWeChatCSV(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    const results = [];
    let started = false;

    for (const line of lines) {
      // 跳过标题行和备注行
      if (line.includes("微信支付账单明细") || line.includes("交易时间")) continue;
      if (line.startsWith("---") || line.startsWith("导出") || line.includes("微信昵称")) continue;

      const cols = this._parseCSVLine(line);
      if (cols.length < 6) continue;

      const date = cols[0]?.trim();
      const type = cols[1]?.trim();        // 交易类型
      const merchant = cols[2]?.trim();     // 交易对方
      const desc = cols[3]?.trim();         // 商品说明
      const io = cols[4]?.trim();           // 收/支
      const amountStr = cols[5]?.trim();    // 金额
      const method = cols[6]?.trim() || ""; // 支付方式

      if (!date || !amountStr) continue;

      const amount = parseFloat(amountStr.replace(/[^0-9.\-]/g, ""));
      if (isNaN(amount)) continue;

      results.push({
        date: this._normalizeDate(date),
        amount: Math.abs(amount),
        type: io === "收入" ? "income" : "expense",
        merchant,
        description: desc,
        paymentMethod: method,
        platform: "wechat",
        category: "未分类",
        remark: "",
        createdAt: new Date().toISOString(),
      });
    }
    return results;
  },

  // ============ 支付宝 CSV 解析 ============
  // 支付宝格式: 交易时间, 交易分类, 交易对方, 商品说明, 收/支, 金额, 交易状态, 交易订单号, 商家订单号, 备注
  parseAlipayCSV(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    const results = [];
    let started = false;

    for (const line of lines) {
      if (line.includes("支付宝账单") || line.includes("交易时间")) continue;
      if (line.startsWith("--") || line.includes("账户") || line.includes("页号")) continue;

      const cols = this._parseCSVLine(line);
      if (cols.length < 6) continue;

      const date = cols[0]?.trim();
      const merchant = cols[2]?.trim();
      const desc = cols[3]?.trim();
      const io = cols[4]?.trim();
      const amountStr = cols[5]?.trim();

      if (!date || !amountStr) continue;

      const amount = parseFloat(amountStr.replace(/[^0-9.\-]/g, ""));
      if (isNaN(amount)) continue;

      results.push({
        date: this._normalizeDate(date),
        amount: Math.abs(amount),
        type: io === "收入" ? "income" : "expense",
        merchant,
        description: desc,
        paymentMethod: cols[6]?.trim() || "",
        platform: "alipay",
        category: "未分类",
        remark: cols[9]?.trim() || "",
        createdAt: new Date().toISOString(),
      });
    }
    return results;
  },

  // ============ 通用 CSV 解析（兜底） ============
  parseGenericCSV(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    const results = [];
    const header = lines[0].toLowerCase();

    const hasDate = header.includes("日期") || header.includes("时间") || header.includes("date");
    const hasAmount = header.includes("金额") || header.includes("amount") || header.includes("money");
    const hasMerchant = header.includes("商家") || header.includes("对方") || header.includes("商户") || header.includes("merchant");
    const hasType = header.includes("收/支") || header.includes("类型") || header.includes("type");

    if (!hasDate || !hasAmount) return results;

    for (let i = 1; i < lines.length; i++) {
      const cols = this._parseCSVLine(lines[i]);
      if (cols.length < 2) continue;

      const date = cols[0]?.trim();
      const amountStr = cols[hasAmount ? 1 : cols.length - 1]?.trim();
      const amount = parseFloat(amountStr.replace(/[^0-9.\-]/g, ""));
      if (!date || isNaN(amount)) continue;

      results.push({
        date: this._normalizeDate(date),
        amount: Math.abs(amount),
        type: amount < 0 ? "expense" : "income",
        merchant: hasMerchant ? cols[1]?.trim() || "" : cols[1]?.trim() || "",
        description: cols[2]?.trim() || "",
        paymentMethod: "",
        platform: "csv",
        category: "未分类",
        remark: "",
        createdAt: new Date().toISOString(),
      });
    }
    return results;
  },

  // ============ OCR 文本解析 ============
  // 从截图 OCR 提取的文本中解析金额和商家
  parseOCRText(text) {
    const result = { amount: null, merchant: "", date: "", type: "expense", confidence: 0 };

    // 匹配金额: ¥12.50, 12.50元, -12.50, +12.50 等
    const amountPatterns = [
      /[¥￥]?\s*(\d+\.\d{2})\s*元?/,
      /[¥￥]?\s*(\d+\.\d{2})/,
      /(\d+\.\d{2})\s*元/,
      /合计[：:]\s*[¥￥]?\s*(\d+\.\d{2})/,
      /金额[：:]\s*[¥￥]?\s*(\d+\.\d{2})/,
      /实付[：:]\s*[¥￥]?\s*(\d+\.\d{2})/,
      /(\d+\.\d{2})\s*元/,
    ];

    for (const p of amountPatterns) {
      const m = text.match(p);
      if (m) {
        result.amount = parseFloat(m[1]);
        result.confidence += 0.2;
        break;
      }
    }

    // 匹配整数金额
    if (!result.amount) {
      const m = text.match(/[¥￥]\s*(\d+)(?:\s|$|\n)/);
      if (m) {
        result.amount = parseFloat(m[1]);
        result.confidence += 0.15;
      }
    }

    // 匹配商家名
    const merchantPatterns = [
      /商家[：:]\s*(.+?)(?:\n|$)/,
      /收款方[：:]\s*(.+?)(?:\n|$)/,
      /向(.+?)付款/,
      /向(.+?)转账/,
      /(.+?)(?:已收款|已支付)/,
      /支付给(.+?)(?:\n|$)/,
    ];

    for (const p of merchantPatterns) {
      const m = text.match(p);
      if (m && m[1].trim().length > 0 && m[1].trim().length < 30) {
        result.merchant = m[1].trim();
        result.confidence += 0.2;
        break;
      }
    }

    // 匹配日期
    const datePatterns = [
      /(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})\s*(\d{1,2}:\d{2})?/,
      /(\d{4}年\d{1,2}月\d{1,2}日)/,
    ];
    for (const p of datePatterns) {
      const m = text.match(p);
      if (m) {
        result.date = this._normalizeDate(m[1]);
        break;
      }
    }

    if (!result.date) {
      result.date = new Date().toISOString().substring(0, 10);
    }

    // 根据关键字判断收入还是支出
    if (/收入|退款|收到|退还/.test(text)) {
      result.type = "income";
    }

    return result;
  },

  // ============ 自动检测 CSV 平台 ============
  detectPlatform(text) {
    const sample = text.substring(0, 2000);
    if (sample.includes("微信支付") || sample.includes("微信账单") || sample.includes("微信昵称")) return "wechat";
    if (sample.includes("支付宝") || sample.includes("支付宝账单")) return "alipay";
    if (sample.includes("抖音") || sample.includes("抖音支付")) return "douyin";
    return "unknown";
  },

  parseCSV(text) {
    const platform = this.detectPlatform(text);
    switch (platform) {
      case "wechat": return this.parseWeChatCSV(text);
      case "alipay": return this.parseAlipayCSV(text);
      default: return this.parseGenericCSV(text);
    }
  },

  // ============ 工具方法 ============
  _normalizeDate(str) {
    if (!str) return new Date().toISOString().substring(0, 10);
    str = str.replace(/年/g, "-").replace(/月/g, "-").replace(/日/g, "");
    str = str.replace(/\./g, "-").replace(/\//g, "-");
    // 补全四位年份
    const parts = str.split("-");
    if (parts[0] && parts[0].length === 2) {
      parts[0] = "20" + parts[0];
    }
    // 只取日期部分
    const d = new Date(parts.join("-"));
    if (isNaN(d.getTime())) return new Date().toISOString().substring(0, 10);
    return d.toISOString().substring(0, 10);
  },

  _parseCSVLine(line) {
    const cols = [];
    let current = "";
    let inQuote = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuote && line[i + 1] === '"') { current += '"'; i++; }
        else inQuote = !inQuote;
      } else if (ch === "," && !inQuote) {
        cols.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    cols.push(current);
    return cols;
  }
};
