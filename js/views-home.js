/* はじめに */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;

  AX.ui.route("", function () {
    const doc = g.AX_DATA.docs.plan["はじめに"];
    const meta = g.AX_DATA.meta || {};
    const who = AX.ui.findTable(doc, (x) => x[0] === "回答者");
    const flow = AX.ui.findTable(doc, (x) => x[0] === "ステップ");
    const whoNotes = AX.ui.sectionOf(doc, "回答者と所要時間").filter((b) => b.t === "para");

    const can = [
      ["sample", "サンプル企業の診断結果を見る", "架空の専門商社（142名）を例に、会社・部門・個人・提案担当者向けの出力を確認できます。"],
      ["answer", "設問に回答する", "経営者、AI推進担当者、管理職、個人の4種類の設問に回答できます。サンプルの回答を入れて試すこともできます。"],
      ["mine", "自分の回答から結果を見る", "回答した内容から、個人レポート（業務ごとの活用案）と、組織診断の試算を作ります。"],
    ];

    return h("div",
      h("h1", { text: "AX推進診断（組織版）プロトタイプ" }),
      h("p.lead", { text: AX.ui.kvOf(doc, "目的") }),
      h("p.muted.measure", { text: "設問・判定ルール・数値は検討中のもので、仮置きを含みます。" }),

      h("h2", { text: "できること" }),
      h("ul.plain.stack", can.map(([path, title, text]) => h("li.measure", h("a", { href: "#/" + path, text: title }), h("div", { text })))),

      h("h2", { text: "診断の考え方" }),
      AX.ui.kv([
        ["設計の中心", AX.ui.kvOf(doc, "設計の中心")],
        ["結果の返し方", AX.ui.kvOf(doc, "結果の返し方")],
        ["ルールとClaudeの分担", "点数・ステージ・優先度・施策の選択は、同じ回答なら同じ結果になるようルールで決めます。記述の読み取りと文面づくりをClaudeが担い、数値の計算はさせません。"],
      ]),

      h("h2", { text: "回答者と所要時間" }),
      // 最後の列（Excelのシート名）は、この画面では意味がないので外す
      who ? AX.ui.docTable({ headers: who.headers.slice(0, 4), rows: who.rows.map((r) => Object.assign({}, r, { c: r.c.slice(0, 4) })) }, { rowHead: true }) : null,
      whoNotes.map((b) => h("p.note.measure", { text: b.text })),

      h("h2", { text: "診断の流れ" }),
      flow ? h("ol.measure", flow.rows.map((r) => h("li", h("b", { text: AX.ui.cellText(r.c[0]).replace(/^\d+\s*/, "") }), "：" + AX.ui.cellText(r.c[2]) + "（" + AX.ui.cellText(r.c[3]) + "）"))) : null,

      h("h2", { text: "この試作について" }),
      AX.ui.kv([
        ["回答の保存先", "回答は、この端末のブラウザの中にだけ保存されます。サーバーには送信しません。「設定」から書き出しと消去ができます。"],
        ["Claudeの利用", "個人レポートをClaudeで作る場合だけ、回答の内容をAnthropicのAPIに送信します。利用には、ご自身のAPIキーを「設定」で入力します。入力しなくても、ほかの機能は使えます。"],
        ["できないこと", "複数の人の回答を集めて集計する機能はありません。組織全体の結果は、サンプル企業の例で確認できます。"],
        meta.masked ? ["名称の表記", "公開版のため、提供会社の名称とソリューション名は一般名で表示しています。"] : null,
        ["版", (meta.version || "") + "（" + (meta.generated || "") + " 時点の設計資料から生成）"],
      ]),
    );
  });
})(typeof window !== "undefined" ? window : globalThis);
