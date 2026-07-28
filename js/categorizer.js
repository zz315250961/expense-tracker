/**
 * categorizer.js - 自动分类引擎
 * 基于关键词匹配 + 机器学习启发式，支持用户自定义规则
 */

const Categorizer = {
  // 默认分类规则（关键词 → 分类）
  _defaultRules: [
    // 🍜 餐饮美食
    { keywords: ["餐饮", "美食", "外卖", "饿了么", "美团", "餐厅", "咖啡", "奶茶", "茶饮",
        "饭店", "食堂", "早餐", "午餐", "晚餐", "火锅", "烧烤", "肯德基", "麦当劳",
        "星巴克", "瑞幸", "面包", "蛋糕", "甜品", "小吃", "夜宵", "饿了么", "叮咚买菜",
        "盒马", "生鲜", "买菜", "水果", "零食", "超市", "沃尔玛", "便利店",
        "711", "全家", "罗森", "永辉"], category: "餐饮美食" },

    // 🚇 交通出行
    { keywords: ["滴滴", "打车", "出租车", "地铁", "公交", "巴士", "加油", "停车",
        "高铁", "火车", "机票", "飞机", "打车", "网约车", "高德打车", "曹操出行",
        "ETC", "过路费", "共享单车", "哈啰", "美团单车", "车票", "客运",
        "轮渡", "船票"], category: "交通出行" },

    // 🛒 购物消费
    { keywords: ["淘宝", "天猫", "京东", "拼多多", "商场", "百货", "超市", "购物",
        "衣服", "鞋", "包", "化妆品", "数码", "家电", "家具", "日用品",
        "文具", "礼品", "花", "装饰", "家居", "小红书", "得物", "唯品会",
        "1688", "宜家", "无印良品", "优衣库", "ZARA", "H&M"], category: "购物消费" },

    // 🎮 娱乐休闲
    { keywords: ["电影", "视频会员", "音乐", "直播", "打赏", "游戏", "充值",
        "腾讯视频", "爱奇艺", "优酷", "B站", "哔哩哔哩", "网易云", "QQ音乐",
        "王者荣耀", "原神", "Steam", "PSN", "Nintendo", "网咖", "网吧",
        "剧本杀", "密室", "游乐园", "景区", "门票", "KTV", "酒吧"], category: "娱乐休闲" },

    // 🏠 居住通讯
    { keywords: ["房租", "物业", "水电", "燃气", "电费", "水费", "暖气", "话费",
        "流量", "宽带", "手机", "缴费", "固话", "中国移动", "中国联通",
        "中国电信", "数字电视", "维修", "家政", "保洁"], category: "居住通讯" },

    // 💊 医疗健康
    { keywords: ["医院", "诊所", "药店", "药品", "体检", "挂号", "看病",
        "中医", "牙科", "眼科", "疫苗", "医保", "医疗", "中药", "西药",
        "保健品", "健身", "瑜伽", "游泳", "体育馆", "运动"], category: "医疗健康" },

    // 📚 教育学习
    { keywords: ["课程", "培训", "书籍", "文具", "教材", "报名", "学费",
        "网课", "得到", "知乎", "知识付费", "考试", "考证", "驾校",
        "培训", "辅导", "家教", "幼儿园", "文具店", "书店"], category: "教育学习" },

    // 💼 转账红包
    { keywords: ["转账", "红包", "转入", "转出", "零钱", "提现", "充值",
        "信用卡还款", "理财", "基金", "股票", "保险"], category: "转账红包" },

    // 🚬 其他消费
    { keywords: [], category: "其他" },
  ],

  // 默认分类列表
  defaultCategories: [
    { name: "餐饮美食", icon: "🍜", color: "#FF6B35" },
    { name: "交通出行", icon: "🚇", color: "#4ECDC4" },
    { name: "购物消费", icon: "🛒", color: "#FF1493" },
    { name: "娱乐休闲", icon: "🎮", color: "#9B59B6" },
    { name: "居住通讯", icon: "🏠", color: "#2ECC71" },
    { name: "医疗健康", icon: "💊", color: "#E74C3C" },
    { name: "教育学习", icon: "📚", color: "#3498DB" },
    { name: "转账红包", icon: "💼", color: "#F39C12" },
    { name: "其他", icon: "📦", color: "#95A5A6" },
  ],

  // 加载规则（数据库 + 默认）
  async loadRules() {
    let rules = await db.getAll("rules");
    if (!rules || rules.length === 0) {
      // 首次使用，初始化默认规则
      for (const r of this._defaultRules) {
        if (r.keywords.length > 0) {
          await db.add("rules", { keywords: r.keywords, category: r.category, priority: 1 });
        }
      }
      rules = await db.getAll("rules");
    }
    return rules || [];
  },

  // 初始化默认分类
  async ensureCategories() {
    const existing = await db.getAll("categories");
    if (!existing || existing.length === 0) {
      for (const c of this.defaultCategories) {
        await db.put("categories", c);
      }
    }
  },

  // 对一笔交易进行自动分类
  async classify(merchant, description, amount = 0) {
    const rules = await this.loadRules();
    const text = `${merchant} ${description}`.toLowerCase();

    let bestMatch = { category: "其他", score: 0 };

    for (const rule of rules) {
      const score = this._calcScore(text, rule.keywords);
      if (score > bestMatch.score) {
        bestMatch = { category: rule.category, score };
      }
    }

    // 如果金额特别大/小，辅助判断
    if (amount > 10000 && bestMatch.score < 1) {
      // 大额可能是转账或其他
    }

    return bestMatch.category;
  },

  // 对批量交易进行分类
  async classifyBatch(transactions) {
    const categorized = [];
    for (const t of transactions) {
      t.category = await this.classify(t.merchant, t.description, t.amount);
      categorized.push(t);
    }
    return categorized;
  },

  _calcScore(text, keywords) {
    if (!keywords || keywords.length === 0) return 0;
    let score = 0;
    for (const kw of keywords) {
      const kwLower = kw.toLowerCase();
      if (text.includes(kwLower)) {
        // 关键词越长匹配越精确
        score += kwLower.length * 0.5;
        // 完整单词匹配加分
        const regex = new RegExp(`\\b${kwLower}\\b`, "i");
        if (regex.test(text)) score += 1;
      }
    }
    return score;
  },

  // 添加用户自定义规则
  async addRule(keywords, category) {
    return db.add("rules", {
      keywords: Array.isArray(keywords) ? keywords : [keywords],
      category,
      priority: 1,
    });
  },

  // 从商品描述提取摘要（用于显示）
  summary(merchant, description) {
    if (merchant && merchant !== "-" && merchant !== "未知") return merchant;
    if (description && description.length < 20) return description;
    if (description) return description.substring(0, 18) + "…";
    return "未知";
  },
};

// 注册到全局
window.categorizer = Categorizer;
