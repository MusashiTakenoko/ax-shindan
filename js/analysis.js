/* この端末の回答から、個人レポートと組織診断の試算を作る。
   役割分担は設計資料のとおり：工程の分解・判定・文面は Claude、数値の計算と区分はここ（ルール）。
   APIキーがない場合は、業務名から業務の種類を簡易に仮判定し、種類ごとの使い方の型を返す。 */
(function (g) {
  "use strict";
  const AX = (g.AX = g.AX || {});
  const E = AX.engine;
  const A = (AX.analysis = {});
  const CONV = 4.3;

  const Q = (qid) => AX.store.question(qid);
  const label = (qid, i) => (typeof i === "number" && Q(qid).options[i] !== undefined ? Q(qid).options[i] : i === Q(qid).options.length ? "その他" : null);
  const labels = (qid, arr) => (Array.isArray(arr) ? arr.map((i) => label(qid, i)).filter(Boolean) : []);
  const optIndex = (qid, head) => Q(qid).options.findIndex((o) => o.startsWith(head));

  /* ---------- 本人の属性と人材タイプ */
  A.person = function (responses) {
    const w = (responses.work && responses.work.answers) || {};
    const s = (responses.skill && responses.skill.answers) || {};
    const level = typeof s.S04 === "number" ? s.S04 : null;
    const attitude = E.attitude(s);
    const influence = E.influence(s);
    const correct = { S06: optIndex("S06", "会社が認めた環境"), S07: optIndex("S07", "出典を確認"), S08: optIndex("S08", "既存の著作物") };
    const risk = Object.keys(correct).filter((k) => typeof s[k] === "number");
    return {
      dept: w.F01 || "", role: label("F02", w.F02), job: label("F03", w.F03), years: label("F04", w.F04),
      level, levelLabel: level === null ? null : label("S04", level),
      attitude, influence, type: E.personType(level, attitude),
      candidate: E.isCandidate(level, attitude, influence, s.A10),
      riskAnswered: risk.length, riskCorrect: risk.filter((k) => s[k] === correct[k]).length,
      riskMissed: risk.filter((k) => s[k] !== correct[k]),
      learn: labels("A14", s.A14), more: w.W20 || "", delegate: w.W21 || "",
    };
  };

  /* ---------- 業務の一覧 */
  A.tasks = function (responses) {
    const w = (responses.work && responses.work.answers) || {};
    const ranked = AX.store.rankedTasks(w);
    const details = w.details || {};
    return ranked.map((t, i) => {
      const d = details[t.id] || {};
      const detailed = i < 3 && typeof d.W03 === "string" && d.W03.trim().length > 0;
      return { id: t.id, name: String(t.name).trim(), weekly: t.weekly, hours: Number(t.hours), unit: t.unit || "週", rank: i + 1, detailed, d };
    });
  };
  A.hoursText = (t) => (t.unit === "月" ? "月" : t.unit === "年" ? "年" : "週") + String(t.hours) + "時間";

  A.smallTasks = function (responses) {
    const w = (responses.work && responses.work.answers) || {};
    return String(w.W17 || "").split(/[、,，\n・／/]+/).map((x) => x.trim()).filter((x) => x.length > 1).slice(0, 8)
      .map((name, i) => ({ id: "small-" + (i + 1), name }));
  };

  /* ---------- Claude に渡す内容 */
  A.buildInput = function (responses) {
    const w = (responses.work && responses.work.answers) || {};
    const p = A.person(responses);
    const tasks = A.tasks(responses).map((t) => {
      const o = { task_id: t.id, name: t.name, weekly_hours: Math.round(t.weekly * 10) / 10, answered_as: A.hoursText(t) };
      if (t.detailed) {
        const d = t.d;
        o.details = {
          "W03_業務の流れ": d.W03 || "", "W04_頻度": label("W04", d.W04), "W05_1回あたりの時間（分）": d.W05 || null,
          "W06_元になる情報": labels("W06", d.W06), "W07_作るもの": labels("W07", d.W07),
          "W08_使うツール": labels("W08", d.W08).concat(d.W08__other ? [d.W08__other] : []),
          "W09_判断": label("W09", d.W09), "W10_手順の文書化": label("W10", d.W10), "W11_担当できる人": label("W11", d.W11),
          "W12_扱う情報": labels("W12", d.W12), "W13_誤りの影響": label("W13", d.W13),
          "W14_時間がかかる・面倒な部分": d.W14 || "", "W15_AIの利用": label("W15", d.W15), "W16_使い方や、うまくいかなかった点": d.W16 || "",
        };
      }
      return o;
    });
    return JSON.stringify({
      person: { 部門: p.dept, 役職: p.role, 職種: p.job, 経験年数: p.years, type: p.type, 活用レベル: p.levelLabel },
      "W01_仕事の説明": w.W01 || "",
      tasks,
      "W17_小さいが積み重なる作業": w.W17 || "",
      "W20_もっと時間を使いたい仕事": w.W20 || "",
      "W21_アシスタントに任せたいこと": w.W21 || "",
    }, null, 1);
  };

  /* ---------- 業務タイプ別の使い方の型（設計資料「個人向け活用案」の表） */
  A.patterns = function () {
    const blocks = g.AX_DATA.docs.plan["個人向け活用案"] || [];
    const t = AX.ui.findTable(blocks, (h) => h[0] === "業務タイプ");
    const out = {};
    if (t) t.rows.forEach((r) => {
      const name = AX.ui.cellText(r.c[0]).replace(/^\d+\s*/, "");
      const dash = (x) => (x === "—" ? "" : x);
      out[name] = { use: AX.ui.cellText(r.c[1]), hints: dash(AX.ui.cellText(r.c[2])), caution: dash(AX.ui.cellText(r.c[3])) };
    });
    return out;
  };

  /* ---------- Claude を使わない場合：業務名から簡易に仮判定する */
  A.ruleBased = function (responses) {
    const pat = A.patterns();
    const make = (t, kind) => {
      const type = E.guessType(t.name);
      const p = type ? pat[type] : null;
      const fit = type ? E.TYPE_FIT[type] : null;
      return {
        id: t.id, name: t.name, kind, weekly: t.weekly || 0, hoursText: kind === "small" ? "" : A.hoursText(t),
        basis: type ? "業務の種類からの一般的な案（業務名から簡易に判定：" + type + "）" : "業務の種類を判定できませんでした",
        type, fit,
        canHelp: p ? p.use : "業務名だけでは、業務の種類を判定できませんでした。Claudeで分析すると、内容に合わせた案を作れます。",
        tryTomorrow: "", prompt: "", hints: p ? p.hints : "", caution: p ? p.caution : "",
        noRoom: !!p && /小さい|対象外/.test(p.use) && fit !== "A", saving: null, analysis: null,
      };
    };
    const items = A.tasks(responses).map((t) => make(t, t.detailed ? "detailed" : "listed"));
    const small = A.smallTasks(responses).map((t) => make(t, "small"));
    const order = { A: 0, B: 1, C: 2, D: 3 };
    const top3 = items.filter((i) => i.fit && i.fit !== "D" && !i.noRoom)
      .sort((a, b) => order[a.fit] - order[b.fit] || b.weekly - a.weekly).slice(0, 3).map((i) => i.id);
    return { source: "rule", at: new Date().toISOString(), comment: "", items, small, top3, specificity: null, model: null };
  };

  /* ---------- Claude の結果を、ルールで数値にする */
  function taskNumbers(a, t) {
    const steps = (a.steps || []).map((s) => Object.assign({}, s));
    if (!steps.length) return null;
    let total = E.sum(steps.map((s) => Math.max(0, Number(s.share) || 0)));
    steps.forEach((s) => { s.share = total > 0 ? Math.max(0, Number(s.share) || 0) / total : 1 / steps.length; });
    steps.forEach((s) => {
      const r = E.FIT[s.fit] || E.FIT.C;
      const raw = Number(s.rate) || 0;
      s.rate = Math.min(r.hi, Math.max(r.lo, raw)); // 削減率は、適合度のレンジの中に収める
    });
    const base = E.sum(steps.map((s) => s.share * s.rate));
    const grave = t.d.W13 === optIndex("W13", "重大");
    const already = t.d.W15 === optIndex("W15", "日常的に使っている");
    const rate = base * (grave ? 0.7 : 1) * (already ? 0.5 : 1);
    const rep = steps.reduce((x, y) => (y.share * y.rate > x.share * x.rate ? y : x));
    const prereq = (a.prerequisites || []).length ? "あり" : "なし";
    const ease = E.ease({ fit: rep.fit, level: rep.level, impact: grave ? "重大" : "中", prereq });
    const monthly = t.weekly * CONV;
    return {
      steps, base, rate, fit: rep.fit, level: rep.level, ease, prereq,
      corrections: [grave ? "誤りの影響が重大のため ×0.7" : null, already ? "すでに日常的に利用しているため ×0.5" : null].filter(Boolean),
      monthlyHours: monthly, saving: monthly * rate,
      bottleneck: a.bottleneck_step ? { step: a.bottleneck_step, cause: a.bottleneck_cause, quote: a.bottleneck_quote } : null,
      found: a.found, solution: a.solution, prerequisites: a.prerequisites || [], hearing: a.hearing || [],
      confidence: a.confidence, specificity: Math.max(0, Math.min(4, Math.round(Number(a.specificity) || 0))), infoLacking: !!a.info_lacking,
    };
  }

  /** res.data は Claude が返した分析（src/claude-client.ts の AnalysisSchema の形）。source は "claude" か "example"。 */
  A.fromClaude = function (res, responses, source) {
    const data = res.data;
    const tasks = A.tasks(responses);
    const sug = Object.fromEntries((data.suggestions || []).map((s) => [s.target_id, s]));
    const prov = Object.fromEntries((data.provisional || []).map((p) => [p.task_id, p.type]));
    const analyses = Object.fromEntries((data.tasks || []).map((a) => [a.task_id, a]));
    const item = (id, name, kind, t) => {
      const s = sug[id] || {};
      // 工程の判定を使うのは、本人が詳しく書いた業務だけ
      const a = t && t.detailed && analyses[id] ? taskNumbers(analyses[id], t) : null;
      const type = a ? null : prov[id] && prov[id] !== "判定できない" && E.TYPE_FIT[prov[id]] ? prov[id] : null;
      const general = "業務の種類からの一般的な案" + (type ? "（" + type + "）" : "");
      return {
        id, name, kind, weekly: t ? t.weekly : 0, hoursText: t ? A.hoursText(t) : "",
        basis: a ? "あなたの記述" : t && t.detailed ? "記述が短く、工程に分けられませんでした。" + general : general,
        type, fit: a ? a.fit : type ? E.TYPE_FIT[type] : null,
        canHelp: s.can_help || "", tryTomorrow: s.try_tomorrow || "", prompt: s.prompt || "", hints: "", caution: s.caution || "",
        noRoom: !!s.no_room, saving: a ? { rate: a.rate, monthly: a.saving } : null, analysis: a,
      };
    };
    const items = tasks.map((t) => item(t.id, t.name, t.detailed ? "detailed" : "listed", t));
    const small = (data.small_tasks || []).map((s) => item(s.id, s.name, "small", null));
    const known = new Set(items.concat(small).map((i) => i.id));
    // 記述の具体性（0〜4）は、工程に分けられなかった業務も含めて平均する
    const detailedIds = new Set(tasks.filter((t) => t.detailed).map((t) => t.id));
    const spec = (data.tasks || []).filter((a) => detailedIds.has(a.task_id)).map((a) => Math.max(0, Math.min(4, Math.round(Number(a.specificity) || 0))));
    return {
      source: source || "claude", at: new Date().toISOString(), model: res.model || null, requestedModel: res.requestedModel || null, usage: res.usage || null,
      comment: data.comment || "", roleSummary: data.role_summary || "",
      items, small, top3: (data.top3 || []).filter((id) => known.has(id)).slice(0, 3),
      specificity: spec.length ? E.sum(spec) / spec.length : null,
    };
  };

  /* ---------- この端末の回答から、組織診断の入力を作る（回答者が1人ずつの試算） */
  A.statsFromResponses = function (responses, analysis) {
    const ans = (id) => (responses[id] && responses[id].answers) || {};
    const ex = ans("exec"), pr = ans("promoter"), mg = ans("manager"), sk = ans("skill");
    const oneHot = (qid, v) => (typeof v === "number" ? Q(qid).options.map((_, i) => (i === v ? 1 : 0)) : null);
    const p = A.person(responses);
    const tasks = A.tasks(responses).filter((t) => t.detailed);
    const w = E.sum(tasks.map((t) => t.weekly));
    const share = (qid) => {
      const n = Q(qid).options.length;
      if (!w || !tasks.every((t) => typeof t.d[qid] === "number")) return null;
      return Array.from({ length: n }, (_, i) => E.sum(tasks.filter((t) => t.d[qid] === i).map((t) => t.weekly)) / w);
    };
    const analog = ["紙・手書き", "自分の知識", "上司や同僚"].map((x) => optIndex("W06", x));
    const digital = w && tasks.every((t) => Array.isArray(t.d.W06) && t.d.W06.length)
      ? E.sum(tasks.filter((t) => !t.d.W06.every((i) => analog.includes(i))).map((t) => t.weekly)) / w : null;
    const personal = Array.isArray(sk.S02) ? (sk.S02.includes(1) || sk.S02.includes(2) ? 1 : 0) : null;
    const promoter = Object.assign({}, pr, {
      P06count: pr.P06 ? Math.min(5, String(pr.P06).split(/[。\n]+/).filter((x) => x.trim()).length) : 0,
      inHouseDevWish: /内製|自社で開発|自分たちで開発/.test(String(pr.P27 || "")),
      devDept: false,
    });
    const hasMgr = Object.keys(mg).length > 0;
    const eduIssue = Array.isArray(mg.M03) && (mg.M03.includes(optIndex("M03", "新人・異動者")) || mg.M03.includes(optIndex("M03", "営業・接客")));
    const hasSkill = Object.keys(sk).length > 0;
    return {
      exec: ex,
      promoter,
      managers: hasMgr ? {
        n: 1, M04: oneHot("M04", mg.M04), M05: oneHot("M05", mg.M05), M08: oneHot("M08", mg.M08), M09: mg.M09, M10: oneHot("M10", mg.M10),
        M12: oneHot("M12", mg.M12), M15: mg.M15, M16: mg.M16, M17: mg.M17, M18: mg.M18, salesEducationIssue: !!eduIssue,
      } : {},
      individuals: {
        n: hasSkill || tasks.length ? 1 : 0,
        S01: oneHot("S01", sk.S01), level: oneHot("S04", sk.S04),
        riskCorrect: p.riskAnswered === 3 ? p.riskCorrect / 3 : null,
        attitude: p.attitude, A02: sk.A02, A11: sk.A11, A12: sk.A12, A13: sk.A13,
        W10: share("W10"), W11: share("W11"), W03: analysis && analysis.specificity !== null ? analysis.specificity : null,
        W06digital: digital, personalRate: personal, S09: oneHot("S09", sk.S09),
        lv3Depts: p.level !== null && p.level >= 3 ? 1 : 0, lv4Depts: p.level === 4 ? 1 : 0, lv4: p.level === 4 ? 1 : 0,
        candidates: p.candidate ? 1 : 0, candidatesBelowLv4: p.candidate && p.level < 4 ? 1 : 0, lv3Promoters: p.candidate ? 1 : 0,
      },
    };
  };

  /** 個人の業務を、会社の業務診断と同じ形にする（判定した業務／仮判定の業務） */
  A.taskData = function (responses, analysis) {
    const dept = A.person(responses).dept || "（部門未入力）";
    const items = analysis ? analysis.items : [];
    const judged = items.filter((i) => i.analysis).map((i) => ({
      dept, name: i.name, people: 1, hours: i.weekly, type: i.analysis.steps.length ? i.analysis.steps.reduce((x, y) => (y.share > x.share ? y : x)).type : "",
      fit: i.analysis.fit, level: i.analysis.level, rate: i.analysis.rate, impact: i.analysis.corrections.some((c) => c.includes("重大")) ? "重大" : "中",
      prereq: i.analysis.prereq, confidence: i.analysis.confidence,
    }));
    const prov = items.filter((i) => !i.analysis && i.kind !== "small" && i.type).map((i) => ({ dept, name: i.name, people: 1, hours: i.weekly, type: i.type }));
    return { judged, prov };
  };
})(typeof window !== "undefined" ? window : globalThis);
