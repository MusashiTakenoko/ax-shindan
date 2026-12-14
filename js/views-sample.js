/* サンプル企業の診断結果。
   数値は、サンプルのデータを判定エンジンに通して計算する（設計資料のExcelで再計算した値と一致することをテストで確認している）。
   文章（総評、読み取り、施策の内容など）は、Claudeが作る想定の文面を、設計資料の結果例からそのまま使う。 */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;
  const E = AX.engine;
  const C = AX.charts;
  const TABS = [
    { id: "summary", name: "サマリー" }, { id: "gap", name: "認識のずれ" }, { id: "work", name: "業務診断" }, { id: "people", name: "人材" },
    { id: "roadmap", name: "ロードマップ" }, { id: "dept", name: "部門レポート" }, { id: "personal", name: "個人レポート" },
    { id: "cs", name: "提案（担当者向け）" }, { id: "detail", name: "算出の詳細" },
  ];
  const TYPE_SERIES = [
    { key: "pioneer", name: "先駆者", color: "var(--series-1)" }, { key: "implementer", name: "実装者", color: "var(--series-2)" },
    { key: "challenger", name: "挑戦者", color: "var(--series-3)" }, { key: "cautious", name: "慎重派", color: "var(--series-4)", darkText: true },
  ];

  let cache = null;
  function model() {
    if (cache) return cache;
    const S = g.AX_DATA.sample;
    const D = g.AX_DATA.docs.result;
    const metrics = E.taskMetrics(S.tasks, S.prov, S.params, S.company.respondents);
    const types = { 先駆者: 0, 実装者: 0, 挑戦者: 0, 慎重派: 0 };
    S.depts.forEach((d) => { types.先駆者 += d.pioneer; types.実装者 += d.implementer; types.挑戦者 += d.challenger; types.慎重派 += d.cautious; });
    const facts = E.facts(S.stats, metrics, { employees: S.company.employees, types }, { wantedInTop10: true, recordLoadHigh: false, infoLackShare: 0 });
    cache = { S, D, metrics, types, facts };
    return cache;
  }
  AX.sampleModel = model;

  const frame = (tab, body) => {
    const { S } = model();
    return h("div",
      h("h1", { text: "サンプル企業の診断結果" }),
      h("p.muted", { text: S.company.name + "｜" + S.company.business + "｜従業員" + S.company.employees + "名、回答" + S.company.respondents + "名" }),
      h("p.note", { text: "診断結果のイメージを示すための架空の例です。会社名・回答・数値はすべてサンプルです。" }),
      AX.ui.tabs(TABS, tab, "sample"),
      body);
  };

  /* ---------- サマリー */
  function summary() {
    const { S, D, metrics: m, facts: f } = model();
    const doc = D["サマリー"];
    const axisTable = AX.ui.findTable(doc, (x) => x[0] === "軸");
    const note = {};
    if (axisTable) axisTable.rows.forEach((r) => { note[AX.ui.cellText(r.c[0])] = { cause: AX.ui.cellText(r.c[3]), action: AX.ui.cellText(r.c[4]) }; });
    const overall = Math.round(f.scores.reduce((t, s) => t + s.score, 0) / f.scores.length);
    const st = f.stage;
    const next90 = AX.ui.findTable(doc, (x) => x[0] === "合意事項");
    const u = S.stats.individuals;
    const respRate = S.company.respondents / S.company.employees;

    return h("div",
      h("h2", { text: "総評" }),
      AX.ui.sectionOf(doc, "総評").filter((b) => b.t === "para").map((b) => h("p.measure", { text: b.text })),

      h("h2", { text: "現在地" }),
      h("div.stages", E.STAGES.map((s, i) => h("div.st" + (i < st.index ? ".done" : i === st.index ? ".now" : ""), h("b", { text: s.id + " " + s.name }), i === st.index ? h("span", { text: s.state }) : null))),
      AX.ui.kv([
        ["最優先のボトルネック", f.bottlenecks[0].axis + "（" + f.bottlenecks[0].score + "点）"],
        ["次のボトルネック", f.bottlenecks[1].axis + "（" + f.bottlenecks[1].score + "点）"],
      ]),

      h("h2", { text: "6つの軸のスコア" }),
      h("p.muted.measure", { text: "各軸100点満点。80以上は強み、60〜79は標準、40〜59は要強化、40未満は最優先課題です。" }),
      C.figure(null, C.bars(f.scores.map((s) => ({
        name: s.axis, sub: note[s.axis] ? note[s.axis].cause : "", value: s.score, text: String(s.score), note: s.grade,
        tip: [s.score + "点（" + s.grade + "）", s.axis, note[s.axis] ? "打ち手：" + note[s.axis].action : ""].filter(Boolean),
      })), { max: 100, meter: true })),
      h("p.note", { text: "総合（6軸の平均）は" + overall + "点。参考値で、ステージの判定には使いません。" }),
      h("details", h("summary", { text: "軸ごとの判定と、対応する打ち手を表で見る" }),
        AX.ui.docTable({ headers: ["軸", "スコア", "判定", "主な要因", "対応する打ち手"], rows: f.scores.map((s) => ({ c: [s.axis, { v: s.score, s: String(s.score) }, s.grade, note[s.axis] ? note[s.axis].cause : "", note[s.axis] ? note[s.axis].action : ""], label: true })) })),

      h("h2", { text: "次のステージ（" + st.next.id + " " + st.next.name + "）に進む条件" }),
      AX.ui.docTable({ headers: ["条件", "判定", "基準", "現状", "対応する打ち手"], rows: st.nextConditions.map((c) => ({ c: [c.label, c.met ? "充足" : "未充足", c.basis, c.current, c.part ? partName(c.part) : "—"], label: true })) }),

      h("h2", { text: "主な指標" }),
      h("div.stats",
        AX.ui.stat("回答率", AX.ui.pct0(respRate), null, S.company.employees + "名中" + S.company.respondents + "名が回答"),
        AX.ui.stat("週1回以上の利用率", AX.ui.pct0(st.weekly), null, "経営者・管理職の想定（1〜3割）を上回る"),
        AX.ui.stat("個人アカウントの業務利用率", AX.ui.pct0(f.personalRate), null, (u.tools[1] + u.tools[2]) + "名が個人のアカウントを業務に利用"),
        AX.ui.stat("月間の削減見込み", AX.ui.int(m.grandSaving), "時間", "判定した業務" + AX.ui.int(m.judgedSaving) + "＋仮判定の業務" + AX.ui.int(m.provSaving)),
        AX.ui.stat("金額換算", "約" + AX.ui.int(m.yen / 10000), "万円／月", "人件費単価" + AX.ui.int(S.params.wage) + "円／時（仮置き）"),
        AX.ui.stat("把握した業務時間", AX.ui.pct0(m.allCover), null, "所定労働時間に対する割合。うち、記述をもとに判定した業務は" + AX.ui.pct0(m.judgedCover)),
      ),

      h("h2", { text: "次の90日で合意したいこと" }),
      next90 ? AX.ui.docTable(next90, { rowHead: true }) : null,
    );
  }

  function partName(id) {
    const t = AX.ui.findTable(g.AX_DATA.docs.plan["ロードマップ骨格"], (x) => x[0] === "部品");
    const row = t && t.rows.find((r) => AX.ui.cellText(r.c[0]).startsWith(id));
    return row ? AX.ui.cellText(row.c[0]).replace(/^R\d\d\s*/, "") + "（" + id + "）" : id;
  }
  AX.partName = partName;

  /* ---------- 認識のずれ */
  function gap() {
    const { D } = model();
    const doc = D["ギャップ分析"];
    const t = AX.ui.findTable(doc, (x) => x[0] === "ギャップ項目");
    const n = t ? t.rows.filter((r) => AX.ui.cellText(r.c[5]) === "あり").length : 0;
    return h("div",
      h("h2", { text: "経営者・AI推進担当者・管理職・社員の認識のずれ" }),
      h("p.measure", { text: "同じことを4つの立場に聞き、回答を並べています。10項目のうち" + n + "項目でずれがありました。" }),
      doc.filter((b) => b.t === "para" && !b.text.startsWith("本資料は")).map((b) => h("p.note.measure", { text: b.text })),
      t ? AX.ui.docTable(t, { rowHead: true }) : null);
  }

  /* ---------- 業務診断 */
  function work() {
    const { S, metrics: m } = model();
    const unknown = Math.max(0, m.scheduled - m.grandHours);
    const pri = ["クイックウィン", "重点テーマ", "中長期", "仮判定"];
    const priNote = {
      クイックウィン: "Phase 1で着手", 重点テーマ: "Phase 2〜3で仕組みを作る", 中長期: "前提課題の整備を先に計画", 仮判定: "優先度は付けず、内訳として示す",
    };
    const depts = S.depts.map((d) => d.name);

    // 判定した業務の表（絞り込みつき）
    const tableHost = h("div");
    const state = { dept: "", pri: "" };
    const drawTable = () => {
      const rows = m.judged.filter((t) => (!state.dept || t.dept === state.dept) && (!state.pri || t.priority === state.pri));
      const table = h("table.wide");
      table.appendChild(h("thead", h("tr", ["業務", "該当人数", "月間時間", "適合度", "解決手段", "削減率", "月間の削減見込み", "容易性", "優先度区分", "確信度"].map((x, i) => h("th" + ([1, 2, 5, 6, 7].includes(i) ? ".num" : ""), { scope: "col", text: x })))));
      const body = h("tbody");
      rows.forEach((t) => {
        const more = h("tr", { hidden: true }, h("td", { colspan: "10" }, h("div.detail", AX.ui.kv([
          ["主な工程と判定", t.steps], ["解決策の内容", t.solution], ["判定の根拠になった現場の声", t.voice],
          ["前提課題・追加ヒアリング", t.followup], ["業務タイプ", t.type], ["対応ソリューション", t.product], ["詳細回答の人数", t.detail + "名"],
        ]))));
        const btn = h("button.btn.plain", { type: "button", style: "padding:0;text-align:left", "aria-expanded": "false", text: t.name });
        btn.addEventListener("click", () => { more.hidden = !more.hidden; btn.setAttribute("aria-expanded", String(!more.hidden)); });
        body.appendChild(h("tr",
          h("th", { scope: "row" }, btn, h("div.note", { text: t.dept })),
          h("td.num", { text: String(t.people) }), h("td.num", { text: AX.ui.int(t.monthHours) }), h("td", { text: t.fit }), h("td", { text: t.level }),
          h("td.num", { text: AX.ui.pct0(t.rate) }), h("td.num", { text: AX.ui.int(t.saving) }), h("td.num", { text: t.ease === null ? "—" : String(t.ease) }),
          h("td", AX.ui.markFor(t.priority)), h("td", AX.ui.markFor(t.confidence) || t.confidence)));
        body.appendChild(more);
      });
      table.appendChild(body);
      tableHost.replaceChildren(h("p.note", { text: rows.length + "業務を表示。業務名を選ぶと、工程と判定の根拠を表示します。" }), h("div.table-wrap", table));
    };
    const select = (labelText, values, key) => {
      const sel = h("select", { "aria-label": labelText }, h("option", { value: "", text: labelText + "：すべて" }), values.map((v) => h("option", { value: v, text: v })));
      sel.addEventListener("change", () => { state[key] = sel.value; drawTable(); });
      return sel;
    };
    drawTable();

    const provRows = m.provisional.map((p) => ({ c: [p.name + "\n" + p.dept, { v: p.people, s: String(p.people) }, { v: p.monthHours, s: AX.ui.int(p.monthHours) }, p.type, p.fit,
      { v: p.rate, s: AX.ui.pct0(p.rate) }, { v: p.saving, s: AX.ui.int(p.saving) }, p.hearing ? "追加ヒアリングの候補" : p.fit === "D" ? "人が担う。周辺の作業に個人レポートで案を返す" : "個人レポートで案を返す"], label: true }));

    return h("div",
      h("h2", { text: "月間の削減見込み" }),
      h("div.hero", AX.ui.int(m.grandSaving), h("small", { text: "時間／月" })),
      h("p.measure", { text: "金額に換算すると月に約" + AX.ui.int(m.yen / 10000) + "万円（人件費単価" + AX.ui.int(S.params.wage) + "円／時の仮置き）。1年目の目標は、この30〜40%に当たる" + AX.ui.int(m.year1[0]) + "〜" + AX.ui.int(m.year1[1]) + "時間です。" }),

      h("h2", { text: "どこまでの業務を見ているか" }),
      h("p.measure", { text: "担当している業務は、全員にすべて挙げてもらっています。流れと詰まりどころを詳しく書いてもらった業務は、工程に分けて判定しています。業務名と時間だけの業務は、業務の種類から仮に判定し、削減率は控えめな値（レンジの下限）で試算しています。" }),
      C.figure("回答者の所定労働時間（月" + AX.ui.int(m.scheduled) + "時間）の内訳", C.seg([
        { name: "判定した業務（" + m.judged.length + "業務）", value: m.judgedHours, color: "var(--seq-strong)", text: AX.ui.pct0(m.judgedCover), detail: "月" + AX.ui.int(m.judgedHours) + "時間" },
        { name: "仮判定の業務（" + m.provisional.length + "業務）", value: m.provHours, color: "var(--seq-light)", darkText: true, text: AX.ui.pct0(m.provHours / m.scheduled), detail: "月" + AX.ui.int(m.provHours) + "時間" },
        { name: "回答に挙がらなかった時間", value: unknown, color: "var(--muted-fill)", darkText: true, text: AX.ui.pct0(unknown / m.scheduled), detail: "月" + AX.ui.int(unknown) + "時間" },
      ], { total: m.scheduled })),
      AX.ui.docTable({ headers: ["区分", "業務数", "月間時間", "所定労働時間に占める割合", "月間の削減見込み"], rows: [
        { c: ["判定した業務", { v: m.judged.length, s: String(m.judged.length) }, { v: 1, s: AX.ui.int(m.judgedHours) }, { v: 1, s: AX.ui.pct0(m.judgedCover) }, { v: 1, s: AX.ui.int(m.judgedSaving) }], label: true },
        { c: ["仮判定の業務", { v: 1, s: String(m.provisional.length) }, { v: 1, s: AX.ui.int(m.provHours) }, { v: 1, s: AX.ui.pct0(m.provHours / m.scheduled) }, { v: 1, s: AX.ui.int(m.provSaving) }], label: true },
        { c: ["合計", { v: 1, s: String(m.judged.length + m.provisional.length) }, { v: 1, s: AX.ui.int(m.grandHours) }, { v: 1, s: AX.ui.pct0(m.allCover) }, { v: 1, s: AX.ui.int(m.grandSaving) }], label: true, total: true },
      ] }),

      h("h2", { text: "優先度区分ごとの削減見込み" }),
      C.figure(null, C.bars(pri.map((p) => {
        const x = m.byPriority[p] || { count: 0, saving: 0 };
        return { name: p, sub: x.count + "業務｜" + priNote[p], value: x.saving, text: AX.ui.int(x.saving) + "時間", note: AX.ui.pct0(x.saving / m.grandSaving) };
      }))),
      h("p.note.measure", { text: "ほかに、人が担う業務（対象外）が" + ((m.byPriority["対象外"] || {}).count || 0) + "業務あります。重点テーマの閾値は月" + AX.ui.one(m.threshold) + "時間（判定した業務の削減見込みの3%）。" }),

      h("h2", { text: "削減見込みの大きい業務" }),
      C.figure("上位10業務", C.bars(m.ranked.slice(0, 10).map((t) => ({ name: t.name, sub: t.dept + "｜" + t.priority + "｜" + t.level, value: t.saving, text: AX.ui.int(t.saving) + "時間", note: "削減率" + AX.ui.pct0(t.rate) })))),

      h("h2", { text: "部門ごとの削減見込み" }),
      C.figure(null, C.bars(depts.map((d) => {
        const x = m.byDept[d] || { saving: 0, count: 0, hours: 0, provisionalSaving: 0 };
        return { name: d, sub: "最大：" + (x.top || "—"), value: x.saving, text: AX.ui.int(x.saving) + "時間", note: "うち仮判定" + AX.ui.int(x.provisionalSaving) };
      }))),

      h("h2", { text: "判定した業務の一覧" }),
      h("div.actions", select("部門", depts, "dept"), select("優先度区分", ["クイックウィン", "重点テーマ", "中長期", "対象外"], "pri")),
      tableHost,

      h("h2", { text: "仮判定の業務の一覧" }),
      h("p.muted.measure", { text: "詳しい記述がなかった業務です。誤りの影響や前提課題が分からないため、優先度区分は付けていません。削減見込みが重点テーマの閾値以上のものは、追加ヒアリングの候補にします。" }),
      AX.ui.docTable({ headers: ["業務", "該当人数", "月間時間", "仮の業務タイプ", "仮の適合度", "削減率", "月間の削減見込み", "扱い"], rows: provRows }),

      h("h2", { text: "記述が判定に変わる過程" }),
      h("p.measure", { text: "本人が書いた業務の流れと詰まりどころを、Claudeが工程に分け、工程ごとに判定します。見積書の作成と受注入力の2例を載せています。" }),
      h("p", h("a", { href: "#/sample/detail/read", text: "業務の読み解き例を見る" })),
    );
  }

  /* ---------- 人材 */
  function people() {
    const { S, D, types } = model();
    const n = S.company.respondents;
    const ind = S.stats.individuals;
    const freqQ = AX.store.question("S01");
    const lvNames = ["Lv0 使ったことがない", "Lv1 質問を入力して回答を得られる", "Lv2 業務で使える回答を引き出せる", "Lv3 ひな形やカスタムチャットを作って使っている", "Lv4 他の人が使える仕組みを展開している"];
    const cand = AX.ui.findTable(D["人材マップ"], (x) => x[0] === "候補");
    const candNote = AX.ui.sectionOf(D["人材マップ"], "推進者候補").filter((b) => b.t === "para");
    const cell = (name, color) => h("div.cell", h("div.name", h("i", { style: "background:" + color }), name), h("div.value", String(types[name]), h("small", { text: "名（" + AX.ui.pct0(types[name] / n) + "）" })), h("div.note", { text: E.TYPE_NOTE[name].split("。")[0] + "。" }));
    return h("div",
      h("h2", { text: "人材タイプの分布" }),
      h("p.measure", { text: "AIスキル（活用レベルがLv2以上＝高）と、変化への姿勢（6問の平均が3.5以上＝積極）の2つで、4つのタイプに分けています。" }),
      h("div.quad",
        h("div.corner"), h("div.axis.col", { text: "変化への姿勢：積極" }), h("div.axis.col", { text: "変化への姿勢：慎重" }),
        h("div.axis.row", { text: "AIスキル：高" }), cell("先駆者", "var(--series-1)"), cell("実装者", "var(--series-2)"),
        h("div.axis.row", { text: "AIスキル：低" }), cell("挑戦者", "var(--series-3)"), cell("慎重派", "var(--series-4)")),

      h("h2", { text: "部門ごとの人材タイプ" }),
      C.figure("帯の数字は人数", C.stackRows(S.depts.map((d) => ({ name: d.name, values: TYPE_SERIES.map((s) => d[s.key]) })), TYPE_SERIES)),
      h("details", h("summary", { text: "表で見る（部門ごとの読み取りつき）" }),
        AX.ui.docTable({ headers: ["部門", "回答", "先駆者", "実装者", "挑戦者", "慎重派", "読み取り"], rows: S.depts.map((d) => ({ c: [d.name, { v: 1, s: String(d.respondents) }, { v: 1, s: String(d.pioneer) }, { v: 1, s: String(d.implementer) }, { v: 1, s: String(d.challenger) }, { v: 1, s: String(d.cautious) }, d.note], label: true })) })),

      h("h2", { text: "生成AIの利用頻度" }),
      C.figure(null, C.bars(ind.S01.map((v, i) => ({ name: freqQ.options[i], value: v, text: v + "名", note: AX.ui.pct0(v / n) })))),

      h("h2", { text: "活用レベル" }),
      C.figure("自己評価を、実際に使った指示文の例で補正した結果", C.bars(ind.level.map((v, i) => ({ name: lvNames[i], value: v, text: v + "名", note: AX.ui.pct0(v / n) })))),

      h("h2", { text: "AI活用が進まない理由" }),
      C.figure("最大3つまで選択", C.bars(S.reasons.map(([name, v]) => ({ name, value: v, text: v + "名", note: AX.ui.pct0(v / n) })))),

      h("h2", { text: "推進者候補" }),
      candNote.map((b) => h("p.muted.measure", { text: b.text })),
      cand ? AX.ui.docTable(cand, { rowHead: true }) : null,
    );
  }

  /* ---------- ロードマップ */
  function roadmap() {
    const { D } = model();
    const doc = D["ロードマップ"];
    const t = AX.ui.findTable(doc, (x) => x[1] && x[1].startsWith("施策"));
    const kpi = AX.ui.findTable(doc, (x) => x[0] === "区分");
    const off = AX.ui.findTable(doc, (x) => x[0] === "判定");
    const phases = [];
    if (t) t.rows.forEach((r) => {
      const [name, months] = AX.ui.cellText(r.c[0]).split("\n");
      let p = phases.find((x) => x.name === name);
      if (!p) { p = { name, months, rows: [] }; phases.push(p); }
      p.rows.push(r.c.map(AX.ui.cellText));
    });
    return h("div",
      AX.ui.kv([["目指す姿", AX.ui.kvOf(doc, "目指す姿")], ["到達目標", AX.ui.kvOf(doc, "到達目標")], ["進め方の考え方", AX.ui.kvOf(doc, "進め方の考え方")]]),
      h("p.note.measure", { text: "どの施策を入れるかと順番は、ルールで決めています。対象・担当・目標値・文面は、診断結果に合わせて個社向けにしています。" }),
      phases.map((p) => h("section",
        h("h2", { text: p.name + "（" + p.months + "）" }),
        p.rows.map((c) => h("div.idea",
          h("h3", { text: c[1].replace(/^R\d\d\s*/, "") }),
          h("p.measure", { text: c[2] }),
          h("dl", h("dt", { text: "対象" }), h("dd", { text: c[3] }), h("dt", { text: "担当" }), h("dd", { text: c[4] }),
            h("dt", { text: "目標（現状 → 目標）" }), h("dd", { text: c[5] }), h("dt", { text: "対応ソリューション" }), h("dd", { text: c[6] }),
            h("dt", { text: "この施策を選んだ根拠" }), h("dd", { text: c[7] + "（部品 " + c[1].slice(0, 3) + "）" })))))),
      h("h2", { text: "目標の推移" }),
      kpi ? AX.ui.docTable(kpi) : null,
      h("h2", { text: "今回は入れなかった施策" }),
      h("p.muted.measure", { text: "条件に当たらなかった施策と理由も示し、「なぜ入っていないか」を説明できるようにしています。" }),
      off ? AX.ui.docTable(off) : null,
    );
  }

  /* ---------- 個人レポート（活用案を1件ずつ見せる） */
  function ideaFromRow(c) {
    const [name, time, basis, can, tryit, prompt, saving] = c.map(AX.ui.cellText);
    const dash = (x) => (x && x !== "—" ? x : "");
    return AX.ideaCard({ name, hoursText: dash(time), basis, canHelp: can, tryTomorrow: dash(tryit), prompt: dash(prompt), savingText: dash(saving) });
  }

  AX.ideaCard = function (it) {
    const rows = [];
    const add = (k, v) => { if (v) rows.push(h("dt", { text: k }), h("dd", v instanceof Node ? v : { text: v })); };
    add("AIが手伝える部分", it.canHelp);
    add("明日から試せること", it.tryTomorrow);
    if (it.prompt) add("指示文の例", h("div", h("pre.prompt", { text: it.prompt }), AX.ui.copyButton(it.prompt)));
    add("指示文に入れること", it.hints);
    add("見込める短縮", it.savingText);
    add("気をつけること", it.caution);
    return h("div.idea",
      h("h3", { text: it.name }),
      h("div.meta", { text: [it.hoursText, it.basis ? "この案の根拠：" + it.basis : ""].filter(Boolean).join("｜") }),
      h("dl", rows),
      it.extra || null);
  };

  function personal() {
    const { D } = model();
    const doc = D["個人レポート例"];
    const out = h("div", h("p.muted.measure", { text: "回答した本人だけに表示するレポートです。営業部の一般社員（挑戦者タイプ）の例を載せています。" }));
    let dl = null;
    doc.forEach((b) => {
      if (b.t === "kv") {
        if (!dl) { dl = h("dl.kv"); out.appendChild(dl); }
        dl.append(h("dt", { text: b.label }), h("dd", { text: b.value }));
        return;
      }
      dl = null;
      if (b.t === "section") out.appendChild(h("h2", { text: b.text.replace(/^\d+\.\s*/, "") }));
      else if (b.t === "para" && !b.text.startsWith("本資料は")) out.appendChild(h("p" + (b.muted ? ".note" : "") + ".measure", { text: b.text }));
      else if (b.t === "table") b.rows.forEach((r) => out.appendChild(ideaFromRow(r.c)));
    });
    return out;
  }

  /* ---------- 算出の詳細 */
  function detail(sub) {
    const { D } = model();
    const items = [{ id: "score", name: "スコアの内訳", sheet: "スコア内訳" }, { id: "read", name: "業務の読み解き例", sheet: "業務の読み解き例" }];
    const cur = items.find((x) => x.id === sub) || items[0];
    return h("div",
      h("p", items.map((x, i) => [i ? "　｜　" : "", x.id === cur.id ? h("b", { text: x.name }) : h("a", { href: "#/sample/detail/" + x.id, text: x.name })])),
      AX.ui.renderDoc(D[cur.sheet], { skipTitle: true, skipSampleNote: true }));
  }

  AX.ui.route("sample/:tab/:sub", function (params) {
    const { D } = model();
    const tab = TABS.find((x) => x.id === params.tab) ? params.tab : "summary";
    const masked = (g.AX_DATA.meta || {}).masked;
    let body;
    if (tab === "summary") body = summary();
    else if (tab === "gap") body = gap();
    else if (tab === "work") body = work();
    else if (tab === "people") body = people();
    else if (tab === "roadmap") body = roadmap();
    else if (tab === "dept") body = h("div", h("p.muted.measure", { text: "その部門の管理職に表示するレポートです。営業管理部の例を載せています。" }), AX.ui.renderDoc(D["部門レポート例"], { skipTitle: true, skipSampleNote: true, plainHeadings: true }));
    else if (tab === "personal") body = personal();
    else if (tab === "cs") body = h("div",
      h("p.muted.measure", { text: "診断結果を顧客と一緒に読む担当者（カスタマーサクセス）向けの画面です。顧客には開示しません。提案する順番は、ルールで決めています。" }),
      masked ? h("p.banner", { text: "公開版のため、提供会社の名称とソリューション名は一般名で表示しています。" }) : null,
      AX.ui.renderDoc(D["推奨ソリューション（CS用）"], { skipTitle: true, skipSampleNote: true, plainHeadings: true }));
    else body = detail(params.sub);
    return frame(tab, body);
  });
})(typeof window !== "undefined" ? window : globalThis);
