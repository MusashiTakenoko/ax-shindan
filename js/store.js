/* 回答と設定の保存。すべてこの端末のブラウザ（localStorage）の中だけに置く。サーバーには送らない。
   APIキーは既定でタブを閉じるまで（sessionStorage）。設定で「この端末に保存」を選んだ場合だけ localStorage に置く。 */
(function (g) {
  "use strict";
  const AX = (g.AX = g.AX || {});
  const KEY = "ax-shindan.v1";
  const KEY_API = "ax-shindan.apiKey";
  const store = (AX.store = {});
  let state = null;
  let memory = {}; // 保存領域が使えない環境（プライベートブラウズなど）では、開いている間だけ覚える

  function area(name) {
    try { return g[name] || null; } catch (e) { return null; } // 設定によっては、触れただけで例外になる
  }
  function read(name, key) {
    const a = area(name);
    try { if (a) return a.getItem(key); } catch (e) { /* 下の控えを使う */ }
    const k = name + ":" + key;
    return k in memory ? memory[k] : null;
  }
  function write(name, key, value) {
    const a = area(name);
    try {
      if (a) {
        if (value === null) a.removeItem(key); else a.setItem(key, value);
        return;
      }
    } catch (e) { /* 下の控えを使う */ }
    const k = name + ":" + key;
    if (value === null) delete memory[k]; else memory[k] = value;
  }

  store.load = function () {
    if (state) return state;
    let s = null;
    try { s = JSON.parse(read("localStorage", KEY) || "null"); } catch (e) { s = null; }
    state = s && typeof s === "object" ? s : {};
    state.responses = state.responses || {};
    state.settings = Object.assign({ model: "claude-opus-5-5", effort: "medium", rememberKey: false }, state.settings || {});
    state.analysis = state.analysis || null;
    return state;
  };
  store.save = function () { write("localStorage", KEY, JSON.stringify(state)); };

  store.answers = function (formId) {
    const s = store.load();
    s.responses[formId] = s.responses[formId] || { answers: {}, updatedAt: null };
    return s.responses[formId].answers;
  };
  store.set = function (formId, key, value) {
    const a = store.answers(formId);
    if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) delete a[key];
    else a[key] = value;
    state.responses[formId].updatedAt = new Date().toISOString();
    store.save();
  };
  store.replace = function (formId, answers) {
    store.load().responses[formId] = { answers: JSON.parse(JSON.stringify(answers)), updatedAt: new Date().toISOString() };
    store.save();
  };
  store.clear = function (formId) {
    delete store.load().responses[formId];
    if (formId === "work" || formId === "skill") state.analysis = null;
    store.save();
  };
  store.clearAll = function () {
    state = { responses: {}, settings: store.load().settings, analysis: null };
    store.save();
  };
  store.setAnalysis = function (a) { store.load().analysis = a; store.save(); };
  store.setSetting = function (k, v) { store.load().settings[k] = v; store.save(); };

  store.apiKey = function () { return read("sessionStorage", KEY_API) || read("localStorage", KEY_API) || ""; };
  store.setApiKey = function (key, remember) {
    write("sessionStorage", KEY_API, null);
    write("localStorage", KEY_API, null);
    if (key) write(remember ? "localStorage" : "sessionStorage", KEY_API, key);
    store.setSetting("rememberKey", !!remember);
  };

  /** 回答の書き出し（APIキーは含めない） */
  store.exportJSON = function () {
    const s = store.load();
    return JSON.stringify({ app: "ax-shindan", version: (g.AX_DATA.meta || {}).version, exportedAt: new Date().toISOString(), responses: s.responses, analysis: s.analysis }, null, 2);
  };
  store.importJSON = function (text) {
    const d = JSON.parse(text);
    if (!d || d.app !== "ax-shindan" || typeof d.responses !== "object") throw new Error("この診断ツールで書き出したファイルではありません。");
    store.load().responses = d.responses;
    state.analysis = d.analysis || null;
    store.save();
  };

  /* ---------- 設問と回答の状態 */
  const forms = () => g.AX_DATA.questions.forms;
  store.form = (id) => forms().find((f) => f.id === id);
  store.question = function (qid) {
    for (const f of forms()) { const q = f.questions.find((x) => x.id === qid); if (q) return q; }
    return null;
  };

  store.isAnswered = function (q, v) {
    if (v === null || v === undefined) return false;
    switch (q.type) {
      case "single": return typeof v === "number";
      case "multi": return Array.isArray(v) && v.length > 0;
      case "scale5": return v >= 1 && v <= 5;
      case "tasks": return Array.isArray(v) && v.some((t) => t.name && String(t.name).trim() && Number(t.hours) > 0);
      case "numbers": return typeof v === "object" && Object.values(v).some((x) => x !== "" && x !== null);
      case "depts2": return Array.isArray(v) && v.some((x) => x && String(x).trim());
      default: return String(v).trim().length > 0;
    }
  };
  /** 条件つきの設問（例：W16はW15の回答による）が、いま表示の対象かどうか */
  store.visible = function (q, scope) {
    if (!q.cond) return true;
    const v = scope[q.cond.q];
    return typeof v === "number" && q.cond.in.includes(v);
  };

  /** 業務の一覧（W02）を、週あたりの時間が多い順に並べる */
  store.rankedTasks = function (answers) {
    const E = AX.engine;
    const list = Array.isArray(answers.W02) ? answers.W02 : [];
    return list
      .filter((t) => t.name && String(t.name).trim() && Number(t.hours) > 0)
      .map((t) => Object.assign({}, t, { weekly: E.weeklyHours(t.hours, t.unit, 4.3) }))
      .sort((a, b) => b.weekly - a.weekly);
  };

  /** 必須の設問のうち、いくつ答えたか */
  store.progress = function (formId) {
    const f = store.form(formId);
    const a = store.answers(formId);
    let required = 0, answered = 0;
    const missing = [];
    const count = (q, scope, where) => {
      if (!q.required || !store.visible(q, scope)) return;
      required += 1;
      if (store.isAnswered(q, scope[q.id])) answered += 1;
      else missing.push(where ? q.id + "（" + where + "）" : q.id);
    };
    f.questions.filter((q) => !q.perTask).forEach((q) => count(q, a));
    if (formId === "work") {
      const top = store.rankedTasks(a).slice(0, 2); // 上位2業務は必須、3つ目は任意
      const details = a.details || {};
      top.forEach((t) => f.questions.filter((q) => q.perTask).forEach((q) => count(q, details[t.id] || {}, t.name)));
    }
    const any = Object.keys(a).length > 0;
    return { required, answered, missing, started: any, done: required > 0 && answered === required };
  };
})(typeof window !== "undefined" ? window : globalThis);
