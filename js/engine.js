/* AX推進診断 判定エンジン
 *
 * 診断案（設計資料）の「ルールで決める」部分をそのまま関数にしたもの。
 * 画面からも、Node からのテスト（tests/engine.test.mjs）からも同じコードを使う。
 * 数値はすべてここで計算し、Claude には計算をさせない。
 */
(function (g) {
  "use strict";

  const E = {};
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  // ブックの ROUND(x, 1) と同じ結果になるよう、浮動小数の誤差を吸収してから丸める
  const round1 = (x) => Math.round((x + 1e-9) * 10) / 10;
  const has = (v) => v !== undefined && v !== null && !(typeof v === "number" && Number.isNaN(v));

  /* ------------------------------------------------------------------ 業務診断 */

  // 適合度ごとの削減率レンジ（仮置き）。仮判定の業務は下限を使う。
  E.FIT = {
    A: { name: "生成AIでそのまま大きく短縮できる", lo: 0.4, mid: 0.5, hi: 0.7 },
    B: { name: "仕組みを作れば短縮できる", lo: 0.3, mid: 0.4, hi: 0.6 },
    C: { name: "補助的に使える", lo: 0.1, mid: 0.15, hi: 0.25 },
    D: { name: "人が担う", lo: 0, mid: 0, hi: 0.05 },
  };

  // 解決手段と、容易性の基礎点
  E.LEVELS = {
    L0: { name: "やめる・減らす", base: 4 },
    L1: { name: "生成AIをそのまま使う", base: 5 },
    L2: { name: "カスタムチャット・AIエージェント化", base: 4 },
    L3: { name: "ワークフロー型AIエージェント・AIアプリ", base: 3 },
    L4: { name: "RPAとAIによる自動化", base: 2 },
    L5: { name: "既存ITツールの導入・活用見直し", base: 3 },
    L6: { name: "個別開発・システム連携", base: 1 },
    LX: { name: "人が担う", base: null },
  };

  // 業務タイプ（17種）と標準の適合度
  E.TYPES = [
    ["文章の作成・編集", "A"], ["要約・議事録", "A"], ["情報収集・調査", "A"], ["社内ナレッジの照会・回答", "B"],
    ["集計・分析・レポート", "B"], ["転記・入力・照合", "B"], ["資料・スライド作成", "B"], ["企画・アイデア出し", "A"],
    ["翻訳・多言語対応", "A"], ["チェック・レビュー", "B"], ["書類の読み取り・分類・抽出", "B"], ["連絡・調整・事務手続き", "C"],
    ["対人コミュニケーション", "D"], ["判断・意思決定・承認", "D"], ["教育・指導", "C"], ["現場作業・物理作業", "D"],
    ["プログラミング・開発", "A"],
  ];
  E.TYPE_FIT = Object.fromEntries(E.TYPES);

  E.PRIORITIES = ["クイックウィン", "重点テーマ", "中長期", "対象外", "仮判定"];

  /** 容易性スコア（1〜5）。人が担う業務は null。 */
  E.ease = function (task) {
    if (task.fit === "D") return null;
    const base = E.LEVELS[task.level] ? E.LEVELS[task.level].base : null;
    if (base === null) return null;
    return Math.max(1, base - (task.impact === "重大" ? 1 : 0) - (task.prereq === "あり" ? 1 : 0));
  };

  /**
   * 業務別の試算と優先度区分。
   * tasks: 詳しい記述があり判定した業務 / prov: 記述がなく仮判定とした業務
   */
  E.taskMetrics = function (tasks, prov, params, respondents) {
    const conv = params.conv;
    const judged = tasks.map((t) => {
      const monthHours = t.people * t.hours * conv;
      return Object.assign({}, t, { monthHours, saving: monthHours * t.rate, ease: E.ease(t) });
    });
    const judgedSaving = sum(judged.map((t) => t.saving));
    const threshold = judgedSaving * params.thr; // 重点テーマの閾値は、判定した業務の合計をもとにする
    judged.forEach((t) => {
      t.priority = t.ease === null ? "対象外" : t.ease >= 4 ? "クイックウィン" : t.ease >= 2 && t.saving >= threshold ? "重点テーマ" : "中長期";
    });
    const provisional = (prov || []).map((p) => {
      const fit = E.TYPE_FIT[p.type] || "C";
      const monthHours = p.people * p.hours * conv;
      const rate = E.FIT[fit].lo;
      const saving = monthHours * rate;
      return Object.assign({}, p, { fit, rate, monthHours, saving, priority: "仮判定", hearing: saving >= threshold });
    });
    const judgedHours = sum(judged.map((t) => t.monthHours));
    const provHours = sum(provisional.map((t) => t.monthHours));
    const provSaving = sum(provisional.map((t) => t.saving));
    const scheduled = respondents * params.weekHours * conv;
    const all = judged.concat(provisional);
    const group = (key, list) => {
      const out = {};
      list.forEach((t) => {
        const k = key(t);
        out[k] = out[k] || { count: 0, hours: 0, saving: 0 };
        out[k].count += 1;
        out[k].hours += t.monthHours;
        out[k].saving += t.saving;
      });
      return out;
    };
    const byDept = group((t) => t.dept, all);
    const provByDept = group((t) => t.dept, provisional);
    Object.keys(byDept).forEach((d) => {
      byDept[d].provisionalSaving = provByDept[d] ? provByDept[d].saving : 0;
      const mine = judged.filter((t) => t.dept === d);
      byDept[d].top = mine.length ? mine.reduce((a, b) => (b.saving > a.saving ? b : a)).name : null;
    });
    const grandSaving = judgedSaving + provSaving;
    return {
      judged, provisional, threshold, scheduled,
      judgedHours, judgedSaving, provHours, provSaving,
      grandHours: judgedHours + provHours, grandSaving,
      judgedCover: scheduled ? judgedHours / scheduled : null,
      allCover: scheduled ? (judgedHours + provHours) / scheduled : null,
      yen: grandSaving * params.wage,
      year1: [grandSaving * params.y1lo, grandSaving * params.y1hi],
      byPriority: group((t) => t.priority, all),
      byDept,
      byLevel: group((t) => t.level, judged),
      ranked: judged.slice().sort((a, b) => b.saving - a.saving),
    };
  };

  /** クイックウィンの3業務：削減見込みの大きい順。1件以上は別の部門から選ぶ。 */
  E.quickWins = function (metrics) {
    const qw = metrics.ranked.filter((t) => t.priority === "クイックウィン");
    const pick = qw.slice(0, 3);
    if (pick.length === 3 && pick.every((t) => t.dept === pick[0].dept)) {
      const other = qw.find((t) => t.dept !== pick[0].dept);
      if (other) pick[2] = other;
    }
    return pick;
  };

  /* ------------------------------------------------------------------ 6軸スコア */

  // kind: option=選択肢の配点 / mean5=(平均−1)÷4×配点 / dist=分布から平均点 / ratio=割合×配点 ほか
  E.SCORING = [
    { axis: "経営コミット", items: [
      { id: "1-1", name: "全社方針の明文化・発信", who: "exec", q: "E04", max: 20, kind: "option", pts: [20, 12, 5, 0] },
      { id: "1-2", name: "経営計画への位置づけ", who: "exec", q: "E05", max: 15, kind: "option", pts: [15, 10, 4, 0] },
      { id: "1-3", name: "投資方針", who: "exec", q: "E06", max: 15, kind: "option", pts: [15, 9, 4, 0] },
      { id: "1-4", name: "経営者自身の利用", who: "exec", q: "E11", max: 10, kind: "option", pts: [10, 8, 5, 2, 0] },
      { id: "1-5", name: "社内への発信頻度", who: "exec", q: "E12", max: 10, kind: "option", pts: [10, 7, 3, 0] },
      { id: "1-6", name: "管理職への浸透", who: "managers", q: "M16", max: 15, kind: "mean5" },
      { id: "1-7", name: "社員の方針理解", who: "individuals", q: "A12", max: 15, kind: "mean5" },
    ] },
    { axis: "推進体制", items: [
      { id: "2-1", name: "推進体制", who: "exec", q: "E08", max: 15, kind: "option", pts: [15, 9, 3, 0] },
      { id: "2-2", name: "推進に使える時間", who: "promoter", q: "P20", max: 15, kind: "option", pts: [15, 11, 6, 2, 0] },
      { id: "2-3", name: "推進担当者の権限", who: "promoter", q: "P21", max: 15, kind: "option", pts: [15, 7, 0] },
      { id: "2-4", name: "推進メンバーの広がり", who: "promoter", q: "P22", max: 10, kind: "option", pts: [10, 6, 2, 0] },
      { id: "2-5", name: "推進施策の実施", who: "promoter", q: "P13", max: 15, kind: "count", per: 2, exclude: 10 },
      { id: "2-6", name: "活用状況の把握", who: "promoter", q: "P16", max: 10, kind: "option", pts: [10, 6, 2, 0] },
      { id: "2-7", name: "管理職から見た支援", who: "managers", q: "M17", max: 10, kind: "mean5" },
      { id: "2-8", name: "部門の活用方針", who: "managers", q: "M10", max: 10, kind: "dist", pts: [10, 6, 2, 0], scale: 1 },
    ] },
    { axis: "人材・リテラシー", items: [
      { id: "3-1", name: "利用頻度", who: "individuals", q: "S01", max: 25, kind: "dist", pts: [4, 3, 2, 1, 0], scale: 25 / 4 },
      { id: "3-2", name: "活用レベル", who: "individuals", q: "level", max: 25, kind: "dist", pts: [0, 1, 2, 3, 4], scale: 25 / 4 },
      { id: "3-3", name: "リスクの理解", who: "individuals", q: "riskCorrect", max: 15, kind: "ratio" },
      { id: "3-4", name: "変化への姿勢", who: "individuals", q: "attitude", max: 20, kind: "mean5" },
      { id: "3-5", name: "上司の後押し", who: "individuals", q: "A11", max: 8, kind: "mean5" },
      { id: "3-6", name: "学ぶ余裕", who: "individuals", q: "A13", max: 7, kind: "mean5" },
    ] },
    { axis: "業務の整備度", items: [
      { id: "4-1", name: "手順の文書化", who: "individuals", q: "W10", max: 25, kind: "share", pts: [2, 1, 0], scale: 25 / 2 },
      { id: "4-2", name: "担当できる人の広がり", who: "individuals", q: "W11", max: 20, kind: "share", pts: [2, 1, 0], scale: 20 / 2 },
      { id: "4-3", name: "部門の手順明文化", who: "managers", q: "M04", max: 15, kind: "dist", pts: [15, 9, 5, 0], scale: 1 },
      { id: "4-4", name: "属人業務の少なさ", who: "managers", q: "M05", max: 10, kind: "dist", pts: [10, 5, 0], scale: 1 },
      { id: "4-5", name: "改善の習慣", who: "individuals", q: "A02", max: 10, kind: "mean5" },
      { id: "4-6", name: "業務の言語化度", who: "individuals", q: "W03", max: 20, kind: "mean04" },
    ] },
    { axis: "環境・ガバナンス", items: [
      { id: "5-1", name: "会社提供のAIツール", who: "promoter", q: "P02", max: 25, kind: "option", pts: [25, 12, 8, 0] },
      { id: "5-2", name: "利用ガイドライン", who: "promoter", q: "P07", max: 20, kind: "option", pts: [20, 15, 8, 4, 0, 0] },
      { id: "5-3", name: "ガイドラインの網羅性", who: "promoter", q: "P08", max: 10, kind: "count", per: 10 / 7, exclude: 7 },
      { id: "5-4", name: "未承認ツールへの対応", who: "promoter", q: "P09", max: 10, kind: "option", pts: [10, 6, 3, 0] },
      { id: "5-5", name: "個人アカウント業務利用の少なさ", who: "individuals", q: "personalRate", max: 15, kind: "inverse" },
      { id: "5-6", name: "ルールの認知", who: "individuals", q: "S09", max: 15, kind: "dist", pts: [2, 1, 0, 0], scale: 15 / 2 },
      { id: "5-7", name: "導入の承認手続き", who: "promoter", q: "P12", max: 5, kind: "option", pts: [5, 2, 0] },
    ] },
    { axis: "DX基盤", items: [
      { id: "6-1", name: "社内文書の保管・検索性", who: "promoter", q: "P28", max: 20, kind: "option", pts: [20, 12, 4, 0] },
      { id: "6-2", name: "顧客・案件情報の管理", who: "promoter", q: "P29", max: 15, kind: "option", pts: [15, 8, 3, 0] },
      { id: "6-3", name: "紙・押印・FAXの少なさ", who: "promoter", q: "P30", max: 15, kind: "option", pts: [15, 9, 2] },
      { id: "6-4", name: "システム間の連携", who: "promoter", q: "P31", max: 15, kind: "option", pts: [15, 8, 2, 0] },
      { id: "6-5", name: "開発・自動化の人材", who: "promoter", q: "P32", max: 10, kind: "option", pts: [10, 6, 3, 0] },
      { id: "6-6", name: "基本ツールの導入と活用", who: "promoter", q: "P05", max: 10, kind: "basicTools" },
      { id: "6-7", name: "業務インプットのデジタル率", who: "individuals", q: "W06digital", max: 15, kind: "ratio" },
    ] },
  ];
  E.AXES = E.SCORING.map((a) => a.axis);

  function distMean(counts, pts) {
    const n = sum(counts);
    return n ? sum(counts.map((c, i) => c * (pts[i] || 0))) / n : null;
  }

  function itemScore(item, stats) {
    const src = (stats && stats[item.who]) || {};
    const v = item.q === "personalRate" ? E.personalRate(src) : src[item.q];
    switch (item.kind) {
      case "option":
        return has(v) && has(item.pts[v]) ? item.pts[v] : null;
      case "mean5":
        return has(v) ? ((v - 1) / 4) * item.max : null;
      case "mean04":
        return has(v) ? (v / 4) * item.max : null;
      case "ratio":
        return has(v) ? v * item.max : null;
      case "inverse":
        return has(v) ? (1 - v) * item.max : null;
      case "dist": {
        if (!Array.isArray(v)) return null;
        const m = distMean(v, item.pts);
        return m === null ? null : m * item.scale;
      }
      case "share": // 業務時間ベースの構成比
        return Array.isArray(v) ? sum(v.map((s, i) => s * item.pts[i])) * item.scale : null;
      case "count": // 選んだ項目数 × 点数（上限は配点）
        return Array.isArray(v) ? Math.min(item.max, v.filter((i) => i !== item.exclude).length * item.per) : null;
      case "basicTools": { // 基本5種の導入数×2 −「使われていない」の申告数
        if (!Array.isArray(v)) return null;
        const basic = v.filter((i) => i >= 0 && i <= 4).length;
        return Math.max(0, Math.min(item.max, basic * 2 - (src.P06count || 0)));
      }
      default:
        return null;
    }
  }

  /** 個人アカウントの業務利用率。tools = [会社提供, 個人契約の有料版, 無料版, 業務では使っていない] の人数 */
  E.personalRate = function (ind) {
    if (has(ind.personalRate)) return ind.personalRate;
    if (!Array.isArray(ind.tools)) return null;
    const n = sum(ind.tools);
    return n ? (ind.tools[1] + ind.tools[2]) / n : null;
  };

  E.grade = (score) => (score >= 80 ? "強み" : score >= 60 ? "標準" : score >= 40 ? "要強化" : "最優先課題");

  /** 6軸スコア。回答がない項目は除き、回答済みの配点に対する割合で100点に換算する。 */
  E.scores = function (stats) {
    return E.SCORING.map((a) => {
      const items = a.items.map((it) => {
        const raw = itemScore(it, stats);
        return { id: it.id, name: it.name, q: it.q, who: it.who, max: it.max, score: raw === null ? null : round1(raw) };
      });
      const answered = items.filter((i) => i.score !== null);
      const got = sum(answered.map((i) => i.score));
      const max = sum(answered.map((i) => i.max));
      const value = max ? (got / max) * 100 : null;
      return {
        axis: a.axis, items, raw: round1(got), max,
        value: value === null ? null : round1(value),
        score: value === null ? null : Math.round(value + 1e-9),
        grade: value === null ? null : E.grade(Math.round(value + 1e-9)),
        complete: answered.length === items.length,
      };
    });
  };

  /** 最も低い軸と、次に低い軸。差が3点以内なら、先に解消しないと後が進まない順で選ぶ。 */
  E.bottlenecks = function (scores) {
    const order = ["経営コミット", "環境・ガバナンス", "推進体制", "人材・リテラシー", "業務の整備度", "DX基盤"];
    let rest = scores.filter((s) => s.score !== null);
    const out = [];
    while (rest.length && out.length < 2) {
      const min = Math.min(...rest.map((s) => s.score));
      const near = rest.filter((s) => s.score - min <= 3);
      near.sort((a, b) => order.indexOf(a.axis) - order.indexOf(b.axis));
      out.push(near[0]);
      rest = rest.filter((s) => s !== near[0]);
    }
    return out;
  };

  /* ------------------------------------------------------------------ ステージ */

  E.STAGES = [
    { id: "S1", name: "未着手", state: "業務でのAI利用がほとんどない。" },
    { id: "S2", name: "個人利用", state: "一部の社員が個人の工夫で使っている。組織としての環境・ルール・体制は整っていない。" },
    { id: "S3", name: "推進者主導", state: "環境とルールが整い、推進者を中心に活用が広がり始めている。" },
    { id: "S4", name: "全社展開", state: "日常的な利用が全社に定着し、複数の部門で業務に組み込まれている。" },
    { id: "S5", name: "業務組込・内製", state: "主要業務にAIエージェントや自動化が組み込まれ、社内で作り、改善できる。" },
  ];

  E.usage = function (ind) {
    const s = ind && ind.S01;
    if (!Array.isArray(s) || !sum(s)) return { weekly: null, monthly: null };
    const n = sum(s);
    return { weekly: (s[0] + s[1]) / n, monthly: (s[0] + s[1] + s[2]) / n };
  };

  /** 条件をすべて満たす最も高いステージ。次のステージの条件を、充足・未充足で返す。 */
  E.stage = function (stats) {
    const ex = stats.exec || {}, pr = stats.promoter || {}, ind = stats.individuals || {};
    const u = E.usage(ind);
    const pct = (x) => (x === null ? "回答なし" : Math.round(x * 100) + "%");
    const cond = (label, met, basis, current, part) => ({ label, met: !!met, basis, current, part: part || null });
    const levels = {
      S2: [cond("月に数回以上の利用率", u.monthly !== null && u.monthly >= 0.2, "20%以上", pct(u.monthly))],
      S3: [
        cond("週1回以上の利用率", u.weekly !== null && u.weekly >= 0.3, "30%以上", pct(u.weekly)),
        cond("会社提供のAIツール", pr.P02 === 0, "全社員に行き渡っている", has(pr.P02) ? ["全社員", "一部の部門", "希望者・選抜者のみ", "提供していない"][pr.P02] : "回答なし", "R03"),
        cond("利用ガイドライン", has(pr.P07) && pr.P07 <= 1, "策定し、周知している", has(pr.P07) ? ["定期的に見直している", "周知している", "周知は不十分", "策定中", "ない", "業務利用を禁止"][pr.P07] : "回答なし", "R04"),
        cond("推進担当者の活動", has(ex.E08) && ex.E08 <= 1 && has(pr.P20) && pr.P20 <= 2, "任命され、週3時間以上活動", has(pr.P20) ? ["週20時間以上", "週8〜20時間", "週3〜8時間", "週3時間未満", "ほとんど取れていない"][pr.P20] : "回答なし", "R05"),
      ],
      S4: [
        cond("週1回以上の利用率", u.weekly !== null && u.weekly >= 0.6, "60%以上", pct(u.weekly), "R09"),
        cond("全社員向けの教育", Array.isArray(pr.P13) && pr.P13.includes(0), "実施している", Array.isArray(pr.P13) && pr.P13.includes(0) ? "実施済み" : "未実施", "R09"),
        cond("Lv3以上の人材", (ind.lv3Depts || 0) >= 3, "3部門以上にいる", (ind.lv3Depts || 0) + "部門", "R06"),
        cond("活用状況の把握", pr.P16 === 0, "利用ログで定量的に把握", has(pr.P16) ? ["利用ログで把握", "アンケートで把握", "感覚的に把握", "把握していない"][pr.P16] : "回答なし", "R20"),
      ],
      S5: [
        cond("Lv4の人材", (ind.lv4Depts || 0) >= 2, "複数の部門にいる", (ind.lv4Depts || 0) + "部門"),
        cond("重点業務での稼働と効果測定", Array.isArray(pr.P13) && pr.P13.includes(9), "稼働し、効果を測定している", Array.isArray(pr.P13) && pr.P13.includes(9) ? "測定している" : "未測定"),
        cond("社内で開発・改修できる体制", pr.P32 === 0, "開発できるエンジニアがいる", has(pr.P32) ? ["エンジニアがいる", "ノーコードなら扱える", "外部委託のみ", "いない"][pr.P32] : "回答なし"),
      ],
    };
    let current = 0;
    for (const id of ["S2", "S3", "S4", "S5"]) {
      if (levels[id].every((c) => c.met)) current += 1;
      else break;
    }
    const next = E.STAGES[current + 1] || null;
    return {
      stage: E.STAGES[current], index: current, next,
      nextConditions: next ? levels[next.id] : [],
      weekly: u.weekly, monthly: u.monthly,
    };
  };

  /* ------------------------------------------------------------------ 人材タイプ */

  /** 変化への姿勢：A01〜A06の平均（A05・A06は逆転）。 */
  E.attitude = function (a) {
    const v = ["A01", "A02", "A03", "A04"].map((k) => a[k]).concat(["A05", "A06"].map((k) => (has(a[k]) ? 6 - a[k] : null)));
    const ok = v.filter(has);
    return ok.length === 6 ? sum(ok) / 6 : null;
  };
  E.influence = function (a) {
    const v = ["A07", "A08", "A09"].map((k) => a[k]).filter(has);
    return v.length === 3 ? sum(v) / 3 : null;
  };
  /** AIスキル（Lv2以上＝高）× 変化への姿勢（3.5以上＝積極） */
  E.personType = function (level, attitude) {
    if (!has(level) || !has(attitude)) return null;
    const high = level >= 2, active = attitude >= 3.5;
    return high ? (active ? "先駆者" : "実装者") : active ? "挑戦者" : "慎重派";
  };
  E.TYPE_NOTE = {
    先駆者: "自分から試し、すでに使いこなしています。部門の事例づくりと相談役を担える層です。",
    実装者: "自分の業務では使いこなしていますが、周囲への展開には控えめです。品質やリスクに目が向く層です。",
    挑戦者: "新しいやり方を試す意欲が高い一方、業務での使い方はまだつかめていない段階です。自分の業務にそのまま使える場面から始めると、早く効果を実感できます。",
    慎重派: "必要性や安全性に、まだ納得できていない段階です。誤りの影響が小さい業務から、確認の仕方とあわせて試すのが向いています。",
  };
  /** 推進者候補の条件：先駆者 / Lv3以上 / 影響力4.0以上 / 本人の意向あり */
  E.isCandidate = function (level, attitude, influence, wish) {
    return E.personType(level, attitude) === "先駆者" && level >= 3 && has(influence) && influence >= 4 && has(wish) && wish <= 1;
  };

  /* ------------------------------------------------------------------ ギャップ */

  const bin = (x) => (x === null ? null : x < 0.1 ? 0 : x < 0.3 ? 1 : x < 0.5 ? 2 : x < 0.7 ? 3 : 4);
  const modal = (counts) => (Array.isArray(counts) && sum(counts) ? counts.indexOf(Math.max(...counts)) : null);

  /** 経営者・AI推進担当者・管理職・社員の認識のずれ（10項目）。判定できない項目は gap: null。 */
  E.gaps = function (stats, extra) {
    const ex = stats.exec || {}, pr = stats.promoter || {}, mg = stats.managers || {}, ind = stats.individuals || {};
    const u = E.usage(ind);
    const x = extra || {};
    const off = (guess, actual) => (has(guess) && guess <= 4 && actual !== null ? Math.abs(guess - actual) >= 1 : null);
    const any = (list) => (list.some((v) => v === true) ? true : list.every((v) => v === null) ? null : false);
    const personal = E.personalRate(ind);
    const understand = Array.isArray(ind.S09) && sum(ind.S09) ? ind.S09[0] / sum(ind.S09) : null;
    const m12 = Array.isArray(mg.M12) && sum(mg.M12) ? (mg.M12[0] + mg.M12[1]) / sum(mg.M12) : null;
    const timeLevel = { e: has(ex.E09) && ex.E09 <= 3 ? ex.E09 : null, p: has(pr.P20) ? pr.P20 : null };
    return [
      { id: 1, name: "AI利用率の認識", gap: any([off(ex.E16, bin(u.monthly)), off(pr.P19, bin(u.weekly)), off(modal(mg.M08), bin(u.monthly))]) },
      { id: 2, name: "社員の前向きさ", gap: has(ind.attitude) ? any([has(ex.E17) ? Math.abs(ind.attitude - ex.E17) >= 1 : null, has(mg.M09) ? Math.abs(ind.attitude - mg.M09) >= 1 : null]) : null },
      { id: 3, name: "方針の浸透", gap: has(ex.E04) && has(ind.A12) ? ex.E04 <= 1 && ind.A12 < 3 : null },
      { id: 4, name: "ルールの認知", gap: understand === null ? null : understand < 0.5 },
      { id: 5, name: "推進に使える時間", gap: timeLevel.e !== null && timeLevel.p !== null ? Math.abs(timeLevel.e - timeLevel.p) >= 1 : null },
      { id: 6, name: "学ぶ時間", gap: m12 !== null && has(ind.A13) ? m12 > 0.5 && ind.A13 < 3 : null },
      { id: 7, name: "経営層の支援", gap: has(pr.P24) ? pr.P24 <= 2 : null },
      { id: 8, name: "管理職の協力", gap: has(pr.P25) && has(mg.M18) ? pr.P25 <= 2 && mg.M18 >= 3.5 : null },
      { id: 9, name: "変えたい業務", gap: has(x.wantedInTop10) ? !x.wantedInTop10 : null },
      { id: 10, name: "個人アカウントの利用", gap: personal === null ? null : personal >= 0.2 },
    ];
  };

  /* ------------------------------------------------------------------ ロードマップ部品 */

  /** ルールの判定に使う事実をまとめる。 */
  E.facts = function (stats, metrics, company, extra) {
    const ex = stats.exec || {}, pr = stats.promoter || {}, mg = stats.managers || {}, ind = stats.individuals || {};
    const scores = E.scores(stats);
    const stage = E.stage(stats);
    const gaps = E.gaps(stats, extra);
    const axis = Object.fromEntries(scores.map((s) => [s.axis, s.score]));
    const judged = metrics ? metrics.judged : [];
    const focus = judged.filter((t) => t.priority === "重点テーマ");
    const lv = Array.isArray(ind.level) ? ind.level : null;
    const n = lv ? sum(lv) : ind.n || 0;
    const types = company && company.types; // {先駆者, 実装者, 挑戦者, 慎重派}
    const lowShare = types && n ? (types.挑戦者 + types.慎重派) / n : null;
    const fieldHours = metrics ? sum(metrics.judged.concat(metrics.provisional).filter((t) => (t.type || "").startsWith("現場作業")).map((t) => t.monthHours)) : 0;
    const savingOf = (pred) => sum(judged.filter(pred).map((t) => t.saving));
    return {
      stats, scores, axis, stage, gaps, metrics,
      bottlenecks: E.bottlenecks(scores),
      employees: (company && company.employees) || null,
      personalRate: E.personalRate(ind),
      understand: Array.isArray(ind.S09) && sum(ind.S09) ? ind.S09[0] / sum(ind.S09) : null,
      riskCorrect: has(ind.riskCorrect) ? ind.riskCorrect : null,
      lowShare,
      candidates: ind.candidates || 0,
      candidatesBelowLv4: ind.candidatesBelowLv4 || 0,
      lv3Promoters: ind.lv3Promoters || 0,
      lv4: has(ind.lv4) ? ind.lv4 : lv ? lv[4] : 0,
      focusAgents: focus.filter((t) => t.level === "L2" || t.level === "L3"),
      focusWithPrereq: focus.filter((t) => t.prereq === "あり"),
      appThemes: focus.filter((t) => t.level === "L3" && t.people >= 10),
      l4Saving: savingOf((t) => t.level === "L4"),
      l13Saving: savingOf((t) => ["L1", "L2", "L3"].includes(t.level)),
      l6Tasks: judged.filter((t) => t.level === "L6"),
      fieldShare: metrics && metrics.grandHours ? fieldHours / metrics.grandHours : null,
      recordLoadHigh: !!(extra && extra.recordLoadHigh),
      infoLackShare: (extra && extra.infoLackShare) || 0,
      ex, pr, mg, ind,
    };
  };

  /** 施策の部品（R01〜R20）の発動判定。骨格はルールで決め、文面と対象は別に個社化する。 */
  E.roadmapParts = function (f) {
    const { ex, pr, mg } = f;
    const gap = (id) => (f.gaps.find((x) => x.id === id) || {}).gap === true;
    const half = f.candidates > 0 && f.candidatesBelowLv4 > f.candidates / 2;
    const lt = (v, limit) => has(v) && v < limit;
    const R = (id, on, why) => ({ id, on: !!on, why });
    return [
      R("R01", lt(f.axis["経営コミット"], 50) || (has(ex.E04) && ex.E04 >= 2) || gap(3), "経営コミットが50点未満、方針が検討中・未検討、または方針の浸透にギャップ"),
      R("R02", (has(ex.E11) && ex.E11 >= 3) || lt(mg.M15, 3) || lt(mg.M18, 3), "経営者の利用が「試した程度」以下、または管理職の平均が3.0未満"),
      R("R03", (has(pr.P02) && pr.P02 !== 0) || (f.personalRate !== null && f.personalRate >= 0.2), "会社提供ツールが全社員に行き渡っていない、または個人アカウントの業務利用率が20%以上"),
      R("R04", (has(pr.P07) && pr.P07 >= 2) || (f.understand !== null && f.understand < 0.5), "ガイドラインの周知が不十分以下、または内容を理解している社員が50%未満"),
      R("R05", (has(ex.E08) && ex.E08 >= 1 && has(pr.P20) && pr.P20 >= 3) || (has(pr.P22) && pr.P22 >= 2), "担当が兼務以下で週3時間未満、または推進メンバーが自分ひとり以下"),
      R("R06", half || (Array.isArray(pr.P23) && !pr.P23.includes(1)), "推進者候補の過半がLv4未満、または推進担当者がエージェントを作成できない"),
      R("R07", true, "常に発動"),
      R("R08", f.focusAgents.length > 0 && half, "L2・L3の重点テーマがあり、推進者候補の過半がLv4未満"),
      R("R09", lt(f.axis["人材・リテラシー"], 60) || lt(f.riskCorrect, 0.7) || (f.lowShare !== null && f.lowShare >= 0.5), "人材・リテラシーが60点未満、リスク理解の正答率が70%未満、または挑戦者と慎重派が50%以上"),
      R("R10", true, "ステージがS3以上、またはPhase 2以降"),
      R("R11", f.lv3Promoters >= 2 && (f.employees || 0) >= 100, "Lv3以上の推進者が2名以上、かつ従業員100名以上"),
      R("R12", f.l4Saving >= 100, "L4の業務の削減見込みが合計100時間/月以上"),
      R("R13", lt(f.axis["業務の整備度"], 50) || f.infoLackShare >= 0.3, "業務の整備度が50点未満、または「情報不足」の業務が30%以上"),
      R("R14", lt(f.axis["DX基盤"], 50) || f.focusWithPrereq.length > 0, "DX基盤が50点未満、または前提課題つきの重点テーマがある"),
      R("R15", f.appThemes.length > 0, "L3の重点テーマで、利用者が10名以上"),
      R("R16", f.l6Tasks.length > 0, "解決手段L6の業務がある"),
      R("R17", f.lv4 >= 5 || (!!pr.devDept && pr.P32 === 0), "Lv4の人材が5名以上、または開発部門があり開発できるエンジニアがいる"),
      R("R18", !!mg.salesEducationIssue, "営業・接客部門の管理職が、教育やスキルのばらつきを課題に選択"),
      R("R19", f.fieldShare !== null && f.fieldShare >= 0.3 && f.recordLoadHigh, "現場作業が全業務時間の30%以上、かつ記録・報告の負荷が大きい"),
      R("R20", true, "常に発動"),
    ];
  };

  /* ------------------------------------------------------------------ ソリューションの対応づけ */

  /**
   * 提案条件の判定と、提案の順番。
   * no は設計資料「商材マッピング」の行番号。名称と概要は資料側から引く。
   */
  E.solutions = function (f) {
    const { pr, mg } = f;
    const half = f.candidates > 0 && f.candidatesBelowLv4 > f.candidates / 2;
    const lt = (v, limit) => has(v) && v < limit;
    const secReq = Array.isArray(pr.P11) && pr.P11.some((i) => i !== 5);
    const defs = [
      { no: 1, phase: 1, axes: ["環境・ガバナンス"], related: f.l13Saving,
        hits: [[has(pr.P02) && pr.P02 !== 0, "会社提供ツールが全社員に行き渡っていない"], [f.personalRate !== null && f.personalRate >= 0.2, "個人アカウントの業務利用率が20%以上"],
               [has(pr.P20) && pr.P20 >= 3, "推進担当者の活動が週3時間未満"], [f.metrics && f.l13Saving > f.metrics.judgedSaving / 2, "判定した業務の削減見込みの過半がL1〜L3"]] },
      { no: 2, phase: 1, axes: ["推進体制"], must: [f.candidates >= 1, "推進者候補が1名以上いる"],
        hits: [[half, "候補の過半がLv4未満"], [Array.isArray(pr.P23) && !pr.P23.includes(1), "推進担当者がエージェントを作成できない"]] },
      { no: 3, phase: 2, axes: ["業務の整備度"], related: sum(f.focusAgents.map((t) => t.saving)),
        hits: [[f.focusAgents.length > 0, "L2・L3の重点テーマがある"], [has(pr.P20) && pr.P20 >= 3, "推進者の活動時間が限られる"]] },
      { no: 4, phase: 3, axes: ["人材・リテラシー"],
        hits: [[f.lv3Promoters >= 2, "Lv3以上の推進者が2名以上"], [(f.employees || 0) >= 100, "従業員100名以上"]] },
      { no: 5, phase: 2, axes: ["人材・リテラシー"],
        hits: [[lt(f.axis["人材・リテラシー"], 60), "人材・リテラシーが60点未満"], [lt(f.riskCorrect, 0.7), "リスク理解の正答率が70%未満"],
               [f.lowShare !== null && f.lowShare >= 0.5, "挑戦者と慎重派の合計が50%以上"], [!!mg.salesEducationIssue, "管理職が教育の課題を選択"]] },
      { no: 6, phase: 2, axes: ["DX基盤"], related: f.l4Saving,
        hits: [[f.l4Saving >= 100, "L4の業務の削減見込みが合計100時間/月以上"], [(has(pr.P30) && pr.P30 >= 1) || pr.P31 === 2, "紙・FAX・二重入力が残っている"]] },
      { no: 7, phase: 1, axes: ["環境・ガバナンス"],
        hits: [[f.personalRate !== null && f.personalRate >= 0.2 && secReq, "個人アカウントの業務利用率が20%以上で、セキュリティ要件がある"],
               [pr.P09 === 2, "未承認の利用を禁止しているが、実態を把握できていない"]],
        later: "安全な環境への移行後も、個人アカウントの業務利用率が20%以上残っていれば提案する（再診断で判定）。" },
      { no: 8, phase: 3, axes: [], must: [f.lv4 >= 5 || !!pr.devDept, "Lv4の人材が5名以上いる、または開発部門がある"],
        hits: [[!!pr.aiCodingUsers, "AIコーディングツールの利用者がいる"], [!!mg.projectIssue, "プロジェクト管理に課題がある"]] },
      { no: 9, phase: 3, axes: [],
        hits: [[!!pr.inHouseDevWish, "内製開発の意向がある"], [f.l6Tasks.length > 0 && has(pr.P32) && pr.P32 <= 1, "L6の業務があり、社内に開発またはノーコードの人材がいる"], [!!pr.devDept, "開発部門がある"]] },
      { no: 10, phase: 3, axes: [], must: [f.l6Tasks.length > 0, "解決手段L6の業務がある"],
        hits: [[f.l6Tasks.length > 0, "L6の業務の削減見込みがある"], [pr.P32 === 3, "社内に開発人材がいない"]] },
      { no: 11, phase: 3, axes: [],
        hits: [[f.fieldShare !== null && f.fieldShare >= 0.3, "現場作業が全業務時間の30%以上"], [f.recordLoadHigh, "現場の記録・報告の負荷が大きい"]] },
      { no: 12, phase: 3, axes: [],
        hits: [[!!mg.salesEducationIssue, "営業・接客部門に教育の課題がある"]] },
    ];
    const top = f.bottlenecks[0] ? f.bottlenecks[0].axis : null;
    const rows = defs.map((d) => {
      const met = d.hits.filter((h) => h[0]).map((h) => h[1]);
      const mustOk = !d.must || !!d.must[0];
      const candidate = mustOk && met.length > 0;
      const missing = !mustOk ? "前提（" + d.must[1] + "）に当たらない" : met.length ? null : "条件に当たらない";
      return { no: d.no, phase: d.phase, candidate, met, missing, later: d.later || null, related: d.related || 0, onBottleneck: !!top && d.axes.includes(top) };
    });
    // 順番：①最優先ボトルネックに直接つながる ②Phase 1に当たる、削減見込みの大きい業務に対応する ③同時に提案するのは最大3つ
    const ranked = rows.filter((r) => r.candidate).sort((a, b) =>
      (b.onBottleneck - a.onBottleneck) || ((b.phase === 1) - (a.phase === 1)) || (b.related - a.related) || (a.no - b.no));
    return {
      now: ranked.slice(0, 3),
      later: ranked.slice(3).sort((a, b) => a.phase - b.phase || a.no - b.no),
      notNow: rows.filter((r) => !r.candidate),
      all: rows,
    };
  };

  /* ------------------------------------------------------------------ 業務名からの仮判定（Claude を使わない場合の簡易版） */

  // 上から順に見て、最初に当てはまった業務タイプを仮に付ける
  E.TYPE_KEYWORDS = [
    ["プログラミング・開発", ["プログラ", "マクロ", "スクリプト", "コード", "VBA", "システム開発", "システム改修"]],
    ["翻訳・多言語対応", ["翻訳", "英語", "英文", "多言語", "海外向け"]],
    ["書類の読み取り・分類・抽出", ["読み取", "OCR", "仕分け", "スキャン", "書類整理"]],
    ["要約・議事録", ["議事録", "日報", "記録", "要約", "履歴", "週報"]],
    ["社内ナレッジの照会・回答", ["問い合わせ", "問合せ", "ヘルプデスク", "質問対応", "仕様", "FAQ", "QA", "探し", "探す", "検索"]],
    ["資料・スライド作成", ["資料", "スライド", "提案書", "企画書", "プレゼン"]],
    ["集計・分析・レポート", ["集計", "分析", "レポート", "月次", "見込み", "予算", "実績", "決算", "統計"]],
    ["転記・入力・照合", ["入力", "転記", "照合", "伝票", "受注", "発注", "請求", "見積", "仕訳", "登録", "給与", "勤怠", "精算", "支払", "消込", "年末調整", "引当"]],
    ["情報収集・調査", ["調査", "リサーチ", "情報収集", "競合", "市場", "調べ"]],
    ["チェック・レビュー", ["チェック", "レビュー", "校正", "監査", "審査", "検証", "監視"]],
    ["教育・指導", ["教育", "指導", "研修", "OJT", "育成", "トレーニング"]],
    ["判断・意思決定・承認", ["承認", "決裁", "与信", "意思決定", "資金繰り"]],
    ["現場作業・物理作業", ["ピッキング", "梱包", "製造", "点検", "施工", "運搬", "検品", "棚卸", "清掃", "組立", "出荷作業", "配達"]],
    ["対人コミュニケーション", ["商談", "訪問", "面談", "面接", "会議", "接客", "打ち合わせ", "交渉", "来客", "朝礼", "ミーティング", "クレーム", "ヒアリング", "電話"]],
    ["連絡・調整・事務手続き", ["調整", "日程", "手配", "手続", "申請", "催促", "連絡", "予約", "発送", "契約", "備品", "フォロー"]],
    ["企画・アイデア出し", ["企画", "アイデア", "施策", "立案", "計画", "キャッチコピー"]],
    ["文章の作成・編集", ["メール", "文書", "文章", "返信", "原稿", "記事", "求人", "スカウト", "案内", "報告書", "作成"]],
  ];
  E.guessType = function (name) {
    const s = String(name || "");
    for (const [type, words] of E.TYPE_KEYWORDS) {
      if (words.some((w) => s.includes(w))) return type;
    }
    return null;
  };

  /** 週あたりの時間に換算する（月あたりの回答は ÷4.3、年あたりは ÷12÷4.3）。 */
  E.weeklyHours = function (hours, unit, conv) {
    const h = Number(hours);
    if (!has(h) || h <= 0) return 0;
    const c = conv || 4.3;
    return unit === "月" ? h / c : unit === "年" ? h / 12 / c : h;
  };

  E.round1 = round1;
  E.sum = sum;
  g.AX = g.AX || {};
  g.AX.engine = E;
})(typeof window !== "undefined" ? window : globalThis);
