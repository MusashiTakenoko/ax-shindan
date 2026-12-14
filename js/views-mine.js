/* 自分の回答から結果を見る：個人レポートと、組織診断の試算。 */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;
  const E = AX.engine;
  const A = AX.analysis;
  const C = AX.charts;
  const store = AX.store;
  const TABS = [{ id: "personal", name: "個人レポート" }, { id: "org", name: "組織診断の試算" }];
  const RISK_ADVICE = {
    S06: "顧客名や金額が入った情報は、会社が認めた環境以外のAIに入力しないでください。",
    S07: "AIが示した数字やデータは、出典を確認し、裏付けが取れたものだけを使ってください。",
    S08: "AIが作った文章や画像を社外に出すときは、既存の著作物に似ていないか、事実に誤りがないかを確認してください。",
  };
  // Claude での分析の進み具合。ページを移動しても続くよう、画面の外に持つ。
  const job = { running: false, error: null, errorKind: null, chars: 0, startedAt: 0, controller: null, timer: null, statusEl: null, textEl: null };

  /** Claude との連携部品（公式SDKをまとめたもの）は大きいので、使うときに読み込む */
  AX.loadClaude = function () {
    if (g.AXClaude) return Promise.resolve(g.AXClaude);
    if (!AX.claudeLoading) {
      AX.claudeLoading = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "js/vendor/claude-client.js";
        s.onload = () => (g.AXClaude ? resolve(g.AXClaude) : reject(new Error("Claudeとの連携部品を読み込めませんでした。")));
        s.onerror = () => { AX.claudeLoading = null; reject(new Error("Claudeとの連携部品を読み込めませんでした。通信環境を確認してください。")); };
        document.head.appendChild(s);
      });
    }
    return AX.claudeLoading;
  };

  const onMine = () => /^#\/mine/.test(location.hash);

  function fillSamples() {
    const s = store.load();
    const any = Object.keys(s.responses).some((k) => Object.keys((s.responses[k] || {}).answers || {}).length);
    if (any && !confirm("いまの回答を、サンプルの回答で置き換えます。よろしいですか。")) return;
    const sample = g.AX_DATA.buildSampleAnswers();
    Object.keys(sample).forEach((id) => store.replace(id, sample[id]));
    store.setAnalysis(null);
    AX.ui.render();
  }
  const sampleButton = () => h("button.btn.plain", { type: "button", text: "サンプルの回答を入れて試す", on: { click: fillSamples } });

  /** いまの業務の一覧が、サンプルの回答と同じかどうか（用意した分析結果の例を出せるか） */
  function sameAsSample(responses) {
    const mine = ((responses.work || {}).answers || {}).W02;
    const sample = g.AX_DATA.buildSampleAnswers().work;
    const key = (list) => JSON.stringify((list || []).map((t) => [t.id, t.name, Number(t.hours), t.unit || "週"]));
    const d = ((responses.work || {}).answers || {}).details || {};
    return key(mine) === key(sample.W02) && Object.keys(sample.details).every((id) => d[id] && d[id].W03 === sample.details[id].W03);
  }

  /* ---------- Claude で分析する */
  function paintStatus() {
    const el = job.statusEl;
    if (!el) return;
    if (job.running) {
      job.textEl = h("span");
      el.replaceChildren(h("span.spinner"), job.textEl, " ", h("button.btn.plain", { type: "button", text: "中止する", on: { click: () => job.controller && job.controller.abort() } }));
      tick();
    } else if (job.error) {
      const toSettings = ["nokey", "auth", "permission", "model"].includes(job.errorKind);
      el.replaceChildren(AX.ui.mark("warn", job.error), ...(toSettings ? [" ", h("a", { href: "#/settings", text: "設定を開く" })] : []));
    } else el.replaceChildren();
  }
  function tick() {
    if (!job.textEl) return;
    const sec = Math.round((Date.now() - job.startedAt) / 1000);
    job.textEl.textContent = job.chars
      ? "結果を受け取っています（" + job.chars.toLocaleString("ja-JP") + "文字、" + sec + "秒）"
      : "Claudeが回答を読んでいます（" + sec + "秒）。1〜3分ほどかかることがあります。";
  }

  async function runClaude(buttons) {
    if (job.running) return;
    const key = store.apiKey();
    if (!key) {
      job.error = "Claudeで分析するには、設定でAPIキーを入力してください。";
      job.errorKind = "nokey";
      paintStatus();
      return;
    }
    const s = store.load();
    const input = A.buildInput(s.responses);
    Object.assign(job, { running: true, error: null, errorKind: null, chars: 0, startedAt: Date.now(), controller: new AbortController() });
    buttons.forEach((b) => (b.disabled = true));
    paintStatus();
    job.timer = setInterval(tick, 1000);
    try {
      const client = await AX.loadClaude();
      const res = await client.analyze({
        apiKey: key, model: s.settings.model, effort: s.settings.effort, input, signal: job.controller.signal,
        onProgress: (n) => { job.chars = n; },
      });
      if (A.buildInput(store.load().responses) !== input) {
        job.error = "分析の途中で回答が変更されたため、結果を使いませんでした。もう一度実行してください。";
      } else {
        store.setAnalysis(A.fromClaude(res, store.load().responses, "claude"));
      }
    } catch (err) {
      job.error = err && err.message ? err.message : String(err);
      job.errorKind = (err && err.kind) || "unknown";
    } finally {
      clearInterval(job.timer);
      Object.assign(job, { running: false, controller: null, timer: null, textEl: null });
      if (onMine()) AX.ui.render();
    }
  }

  /* ---------- 活用案の表示 */
  function analysisDetails(a) {
    // 1つの工程を1行に。作業の内容と判定の根拠は、工程名の下に書く（横に長い表にしない）
    const table = h("table.steps");
    table.appendChild(h("thead", h("tr", ["工程と判定の根拠", "業務タイプ", "適合度", "解決手段", "時間の割合", "削減率"].map((x, i) => h("th" + (i >= 4 ? ".num" : ""), { scope: "col", text: x })))));
    const body = h("tbody");
    a.steps.forEach((st) => {
      const isBottleneck = a.bottleneck && a.bottleneck.step === st.name;
      body.appendChild(h("tr",
        h("th", { scope: "row" }, st.name + (isBottleneck ? "（時間がかかっている工程）" : ""), h("div", { text: st.action }), h("div.note", { text: st.reason })),
        h("td", { text: st.type }), h("td", { text: st.fit }), h("td", { text: st.level }),
        h("td.num", { text: AX.ui.pct0(st.share) }), h("td.num", { text: AX.ui.pct0(st.rate) })));
    });
    body.appendChild(h("tr.total",
      h("th", { scope: "row" }, "業務全体", h("div.note", { text: "時間の割合で重みづけした削減率" + (a.corrections.length ? "。補正：" + a.corrections.join("、") + " → " + AX.ui.pct0(a.rate) : "") })),
      h("td"), h("td"), h("td"), h("td.num", { text: "100%" }), h("td.num", { text: AX.ui.pct0(a.base) })));
    table.appendChild(body);
    const level = E.LEVELS[a.level];
    return h("details", h("summary", { text: "工程の分解と判定を見る" }),
      h("div.table-wrap", table),
      AX.ui.kv([
        a.bottleneck ? ["時間がかかっている工程", a.bottleneck.step + "（原因の分類：" + a.bottleneck.cause + "）" + (a.bottleneck.quote ? "\n「" + a.bottleneck.quote + "」" : "")] : null,
        a.found ? ["記述から分かったこと", a.found] : null,
        a.solution ? ["解決策", a.solution + (level ? "\n解決手段：" + a.level + " " + level.name : "")] : null,
        a.prerequisites.length ? ["先に整えること", a.prerequisites.join("\n")] : null,
        a.hearing.length ? ["追加で確認したいこと", a.hearing.join("\n")] : null,
        a.confidence ? ["確信度", a.confidence] : null,
        ["着手のしやすさ", a.ease === null ? "—（人が担う業務）" : a.ease + "（5段階。高いほど着手しやすい）"],
      ]));
  }

  function card(item) {
    const a = item.analysis;
    let savingText = "";
    if (a) {
      savingText = a.rate < 0.005
        ? "ほぼ見込めません（人が担う部分が中心）"
        : "業務全体の約" + AX.ui.pct0(a.rate) + "（月に約" + AX.ui.one(a.saving) + "時間）" + (a.corrections.length ? "\n" + a.corrections.join("、") : "");
    }
    return AX.ideaCard({
      name: item.name, hoursText: item.hoursText, basis: item.basis,
      canHelp: item.canHelp || (item.noRoom ? "AIで短縮できる部分が小さい業務です。" : ""),
      tryTomorrow: item.tryTomorrow, prompt: item.prompt, hints: item.hints, savingText, caution: item.caution,
      extra: a ? analysisDetails(a) : null,
    });
  }

  function sourceLine(analysis) {
    const when = new Date(analysis.at).toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
    if (analysis.source === "claude") {
      const fellBack = analysis.requestedModel && analysis.model && analysis.model !== analysis.requestedModel;
      return "Claudeによる分析（モデル：" + analysis.model + (fellBack ? "。" + analysis.requestedModel + " の代わりに応答" : "") + "、" + when + " 作成）。工程の分解・判定・文面はClaude、削減率の集計と着手のしやすさはルールで計算しています。";
    }
    if (analysis.source === "example") return "あらかじめ用意した分析結果の例です（Claudeは呼び出していません）。削減率の集計と着手のしやすさは、ルールで計算しています。";
    return "業務名からの簡易な判定です（Claudeは使っていません）。業務の種類ごとの、一般的な使い方を表示しています。";
  }

  /* ---------- 個人レポート */
  function personal() {
    const s = store.load();
    const responses = s.responses;
    const tasks = A.tasks(responses);
    const out = h("div");
    if (!tasks.length) {
      out.append(
        h("p.measure", { text: "個人レポートは、「個人① 業務診断」の回答から作ります。まず、担当している業務を入力してください。" }),
        h("div.actions", h("a.btn", { href: "#/answer/work", text: "個人① 業務診断に回答する" }), sampleButton()));
      return out;
    }
    const p = A.person(responses);
    const analysis = s.analysis;
    const weekly = E.sum(tasks.map((t) => t.weekly));
    const nDetailed = tasks.filter((t) => t.detailed).length;

    out.append(h("h2", { text: "あなたのタイプ" }));
    if (p.type) {
      out.append(AX.ui.kv([
        ["タイプ", p.type + "（活用レベル " + String(p.levelLabel).split(" ")[0] + " / 変化への姿勢 " + AX.ui.one(p.attitude) + "）"],
        ["コメント", E.TYPE_NOTE[p.type]],
      ]));
    } else {
      out.append(h("p.muted.measure", "「個人② AI活用・志向」の活用レベル（S04）と、変化への姿勢（A01〜A06）に回答すると、タイプを表示します。 ", h("a", { href: "#/answer/skill", text: "個人②に回答する" })));
    }

    /* 活用案の作り方 */
    out.append(h("h2", { text: "業務ごとの活用案" }));
    out.append(h("p.measure", { text: "あなたは" + tasks.length + "の業務を挙げました（週あたり約" + AX.ui.one(weekly).replace(/\.0$/, "") + "時間）。このうち" + nDetailed + "つに、流れと詰まりどころの記述があります。挙げたすべての業務に、活用案を返します。" }));
    const status = h("div", { "aria-live": "polite" });
    job.statusEl = status;
    const buttons = [];
    const btn = (cls, text, fn) => { const b = h("button" + cls, { type: "button", text, disabled: job.running }); b.addEventListener("click", fn); buttons.push(b); return b; };
    const claudeBtn = btn(".btn", analysis && analysis.source === "claude" ? "Claudeで分析し直す" : "Claudeで分析する", () => runClaude(buttons));
    const ruleBtn = btn(".btn.plain", "業務名から簡易に作る", () => { store.setAnalysis(A.ruleBased(store.load().responses)); job.error = null; AX.ui.render(); });
    const exampleBtn = sameAsSample(responses)
      ? btn(".btn.plain", "分析結果の例を表示する", () => { store.setAnalysis(A.fromClaude({ data: g.AX_DATA.buildSampleAnalysis() }, store.load().responses, "example")); job.error = null; AX.ui.render(); })
      : null;
    if (analysis) out.append(h("p.note.measure", { text: sourceLine(analysis) }));
    else {
      out.append(AX.ui.kv([
        ["Claudeで分析する", "記述を工程に分け、工程ごとに判定して、業務に合わせた活用案と指示文の例を作ります。回答の内容を、AnthropicのAPIに送信します。ご自身のAPIキーが必要です。"],
        ["業務名から簡易に作る", "Claudeを使わず、業務名から業務の種類を判定して、種類ごとの使い方を返します。送信は行いません。"],
        exampleBtn ? ["分析結果の例を表示する", "サンプルの回答に対して、あらかじめ用意した分析結果を表示します。Claudeは呼び出しません。"] : null,
      ]));
    }
    out.append(h("div.actions", claudeBtn, ruleBtn, exampleBtn));
    out.append(status);
    paintStatus();
    const sendPreview = h("pre.prompt");
    const preview = h("details", h("summary", { text: "Claudeに送る内容を確認する" }),
      h("p.note.measure", { text: "「Claudeで分析する」を押すと、下の内容がAnthropicのAPIに送信されます。顧客名や個人名など、送りたくない情報が入っていないか確認してください。" }), sendPreview);
    preview.addEventListener("toggle", () => { if (preview.open) sendPreview.textContent = A.buildInput(store.load().responses); });
    out.append(preview);

    if (analysis) {
      const byId = Object.fromEntries(analysis.items.concat(analysis.small).map((i) => [i.id, i]));
      if (analysis.comment) out.append(h("p.measure", { text: analysis.comment }));

      const top = analysis.top3.map((id) => byId[id]).filter(Boolean);
      if (top.length) {
        out.append(h("h2", { text: "まず試す" + top.length + "つ" }));
        out.append(h("p.muted.measure", { text: "すぐに始められて、時間の多い業務から選んでいます。" }));
        out.append(AX.ui.kv(top.map((i, n) => [(n + 1) + " " + i.name, i.tryTomorrow || i.canHelp])));
      }

      out.append(h("h2", { text: "すべての業務の活用案" }));
      analysis.items.forEach((i) => out.append(card(i)));

      if (analysis.small.length) {
        out.append(h("h2", { text: "小さいが積み重なる作業" }));
        analysis.small.forEach((i) => out.append(card(i)));
      }

      const judged = analysis.items.filter((i) => i.analysis);
      if (judged.length) {
        const total = E.sum(judged.map((i) => i.analysis.saving));
        out.append(h("h2", { text: "詳しく書いた業務の削減見込み" }));
        out.append(h("p.measure", { text: "合計で月に約" + AX.ui.one(total) + "時間です。工程ごとの削減率を時間の割合で重みづけし、週あたりの時間 × 4.3 で月に換算しています。削減率は仮置きの基準によるもので、実際の効果は進め方によって変わります。" }));
        out.append(C.figure(null, C.bars(judged.map((i) => ({ name: i.name, sub: i.hoursText, value: i.analysis.saving, text: AX.ui.one(i.analysis.saving) + "時間", note: "削減率" + AX.ui.pct0(i.analysis.rate) })))));
      }
    }

    out.append(h("h2", { text: "気をつけること" }));
    const risk = [["情報の取り扱い", "顧客名や金額が入った情報は、会社が認めた環境以外のAIに入力しないでください。会社の環境が整うまでは、固有名詞と金額を伏せて使ってください。"]];
    if (p.riskAnswered === 3) {
      risk.push(["リスクの理解（3問）", "3問中" + p.riskCorrect + "問正解。" + (p.riskMissed.length ? "\n" + p.riskMissed.map((k) => RISK_ADVICE[k]).join("\n") : "この調子で、情報の扱いと内容の確認を続けてください。")]);
    }
    out.append(AX.ui.kv(risk));

    const next = [];
    if (p.learn.length) next.push(["学び方", "あなたは「" + p.learn.join("」「") + "」を選びました。この方法に合う学びの機会を、推進担当者に相談してください。"]);
    if (p.more) next.push(["もっと時間を使いたい仕事", "あなたは「" + p.more + "」と回答しました。上の業務で空いた時間を、ここに回すことを目標にしましょう。"]);
    if (next.length) out.append(h("h2", { text: "次の一歩" }), AX.ui.kv(next));

    out.append(h("div.actions", h("a.btn.plain", { href: "#/answer/work", text: "回答を直す" }), h("button.btn.plain", { type: "button", text: "印刷する", on: { click: () => window.print() } })));
    return out;
  }

  /* ---------- 組織診断の試算 */
  function solutionName(no) {
    const t = AX.ui.findTable(g.AX_DATA.docs.plan["商材マッピング"], (x) => x[1] === "ソリューション");
    const r = t && t.rows.find((row) => AX.ui.cellNum(row.c[0]) === no);
    return r ? AX.ui.cellText(r.c[1]) : "No." + no;
  }

  function org() {
    const s = store.load();
    const responses = s.responses;
    const forms = g.AX_DATA.questions.forms;
    const prog = forms.map((f) => ({ f, p: store.progress(f.id) }));
    const out = h("div",
      h("p.measure", { text: "この端末に保存されている回答（回答者ごとに1名分）を、組織診断のルールに通した結果です。実際の診断では、全社員の回答を集計します。ここでの値は、ルールの動きを確かめるための試算として見てください。" }));
    if (!prog.some((x) => x.p.started)) {
      out.append(h("div.actions", h("a.btn", { href: "#/answer", text: "回答する" }), sampleButton()));
      return out;
    }
    const stats = A.statsFromResponses(responses, s.analysis);
    const td = A.taskData(responses, s.analysis);
    const metrics = E.taskMetrics(td.judged, td.prov, g.AX_DATA.sample.params, stats.individuals.n || 0);
    const person = A.person(responses);
    const types = person.type ? Object.assign({ 先駆者: 0, 実装者: 0, 挑戦者: 0, 慎重派: 0 }, { [person.type]: 1 }) : null;
    const f = E.facts(stats, metrics, { employees: null, types }, {});

    out.append(h("h2", { text: "回答の状況" }));
    out.append(AX.ui.docTable({ headers: ["回答者", "状況"], rows: prog.map(({ f: form, p }) => ({ c: [form.name, !p.started ? "未回答" : p.done ? "必須の設問にすべて回答済み" : "必須 " + p.answered + " / " + p.required + " 問に回答"], label: true })) }));

    out.append(h("h2", { text: "6つの軸のスコア" }));
    const scored = f.scores.filter((x) => x.score !== null);
    if (scored.length) {
      out.append(h("p.muted.measure", { text: "各軸100点満点。回答がない項目は除き、回答済みの項目の配点に対する割合で換算しています。" }));
      out.append(C.figure(null, C.bars(scored.map((x) => {
        const n = x.items.filter((i) => i.score !== null).length;
        return { name: x.axis, sub: x.items.length + "項目のうち" + n + "項目で計算", value: x.score, text: String(x.score), note: x.grade };
      }), { max: 100, meter: true })));
      const b = f.bottlenecks;
      if (b.length) out.append(AX.ui.kv([["最優先のボトルネック", b[0].axis + "（" + b[0].score + "点）"], b[1] ? ["次のボトルネック", b[1].axis + "（" + b[1].score + "点）"] : null]));
    }
    const none = f.scores.filter((x) => x.score === null).map((x) => x.axis);
    if (none.length) out.append(h("p.note.measure", { text: "回答がなく計算できない軸：" + none.join("、") }));

    out.append(h("h2", { text: "現在地" }));
    const st = f.stage;
    out.append(h("div.stages", E.STAGES.map((x, i) => h("div.st" + (i < st.index ? ".done" : i === st.index ? ".now" : ""), h("b", { text: x.id + " " + x.name }), i === st.index ? h("span", { text: x.state }) : null))));
    if (st.next) {
      out.append(h("h3", { text: "次のステージ（" + st.next.id + " " + st.next.name + "）に進む条件" }));
      out.append(AX.ui.docTable({ headers: ["条件", "判定", "基準", "現状"], rows: st.nextConditions.map((c) => ({ c: [c.label, c.met ? "充足" : "未充足", c.basis, c.current], label: true })) }));
    }

    out.append(h("h2", { text: "認識のずれ" }));
    out.append(h("p.muted.measure", { text: "経営者・AI推進担当者・管理職・社員の回答を比べます。比べる相手の回答がない項目は、判定できません。" }));
    out.append(AX.ui.docTable({ headers: ["項目", "判定"], rows: f.gaps.map((x) => ({ c: [x.name, x.gap === null ? "判定できない（回答が足りない）" : x.gap ? "あり" : "なし"], label: true })) }));

    if (metrics.judged.length || metrics.provisional.length) {
      out.append(h("h2", { text: "業務の削減見込み（この端末の1名分）" }));
      out.append(AX.ui.docTable({ headers: ["区分", "業務数", "月間時間", "月間の削減見込み"], rows: [
        { c: ["判定した業務", { v: 1, s: String(metrics.judged.length) }, { v: 1, s: AX.ui.one(metrics.judgedHours) }, { v: 1, s: AX.ui.one(metrics.judgedSaving) }], label: true },
        { c: ["仮判定の業務（削減率はレンジの下限）", { v: 1, s: String(metrics.provisional.length) }, { v: 1, s: AX.ui.one(metrics.provHours) }, { v: 1, s: AX.ui.one(metrics.provSaving) }], label: true },
        { c: ["合計", { v: 1, s: String(metrics.judged.length + metrics.provisional.length) }, { v: 1, s: AX.ui.one(metrics.grandHours) }, { v: 1, s: AX.ui.one(metrics.grandSaving) }], label: true, total: true },
      ] }));
      if (metrics.judged.length) {
        out.append(AX.ui.docTable({ headers: ["判定した業務", "適合度", "解決手段", "削減率", "月間の削減見込み", "着手のしやすさ", "優先度区分"], rows: metrics.ranked.map((t) => ({ c: [t.name, t.fit, t.level, { v: 1, s: AX.ui.pct0(t.rate) }, { v: 1, s: AX.ui.one(t.saving) }, { v: 1, s: t.ease === null ? "—" : String(t.ease) }, t.priority], label: true })) }));
      }
    } else {
      out.append(h("h2", { text: "業務の削減見込み" }));
      out.append(h("p.muted.measure", "個人レポートで活用案を作ると、業務ごとの判定をここに反映します。 ", h("a", { href: "#/mine/personal", text: "個人レポートを開く" })));
    }

    const parts = E.roadmapParts(f);
    out.append(h("h2", { text: "ロードマップに入る施策" }));
    out.append(h("p.muted.measure", { text: "どの施策を入れるかは、ルールで決まります。文面と対象は、実際の診断ではClaudeが個社向けに整えます。" }));
    out.append(AX.ui.docTable({ headers: ["施策", "入れる条件"], rows: parts.filter((x) => x.on).map((x) => ({ c: [AX.partName(x.id), x.why], label: true })) }));
    out.append(h("p.note.measure", { text: "条件に当たらなかった施策：" + parts.filter((x) => !x.on).map((x) => AX.partName(x.id)).join("、") }));

    const sol = E.solutions(f);
    out.append(h("h2", { text: "提案の候補" }));
    if (sol.now.length || sol.later.length) {
      const rows = sol.now.map((r) => ({ c: [solutionName(r.no), "今回", r.met.join("\n")], label: true }))
        .concat(sol.later.map((r) => ({ c: [solutionName(r.no), "次の段階（Phase " + r.phase + "）", r.met.join("\n")], label: true })));
      out.append(AX.ui.docTable({ headers: ["ソリューション", "提案の時期", "当たった条件"], rows }));
      out.append(h("p.note.measure", { text: "同時に提案するのは最大3つまで。最優先のボトルネックにつながるものを先にしています。" + ((g.AX_DATA.meta || {}).masked ? "公開版のため、ソリューション名は一般名で表示しています。" : "") }));
    } else out.append(h("p.muted.measure", { text: "いまの回答では、提案の条件に当たるものがありません。" }));

    return out;
  }

  AX.ui.route("mine/:tab", function (params) {
    const tab = params.tab === "org" ? "org" : "personal";
    return h("div",
      h("h1", { text: "自分の回答から結果を見る" }),
      h("p.muted.measure", { text: "この端末に保存されている回答から作ります。" }),
      AX.ui.tabs(TABS, tab, "mine"),
      tab === "org" ? org() : personal());
  });
  // ほかのページへ移ったら、進み具合の表示先を外す
  window.addEventListener("hashchange", () => { if (!onMine()) { job.statusEl = null; job.textEl = null; } });
})(typeof window !== "undefined" ? window : globalThis);
