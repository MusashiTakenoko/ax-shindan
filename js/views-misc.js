/* 設計資料（診断案の内容）と、設定。 */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;
  const store = AX.store;

  // モデルの一覧。src/claude-client.ts の MODELS と同じ内容（テストで一致を確かめている）。
  AX.MODELS = [
    { id: "claude-opus-5-5", label: "Claude Opus 5.5（既定）" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
  ];
  const EFFORTS = [["low", "低（速い）"], ["medium", "中（既定）"], ["high", "高（ていねい）"]];

  /* ---------- 設計資料 */
  const sheetLabel = (name) => name.replace(/^設問_/, "設問：").replace("①", "① ").replace("②", "② ");
  // Excel の体裁についての説明は、この画面では意味がないので外す
  const SKIP = { はじめに: ["シート構成", "凡例"] };

  function withoutSections(blocks, titles) {
    const out = [];
    let skipping = false;
    blocks.forEach((b) => {
      if (b.t === "section") skipping = titles.some((t) => b.text.replace(/^\d+\.\s*/, "").startsWith(t));
      if (!skipping) out.push(b);
    });
    return out;
  }

  AX.ui.route("design/:sheet", function (params) {
    const plan = g.AX_DATA.docs.plan;
    const names = Object.keys(plan);
    const cur = names.includes(params.sheet) ? params.sheet : names[0];
    const meta = g.AX_DATA.meta || {};
    const blocks = SKIP[cur] ? withoutSections(plan[cur], SKIP[cur]) : plan[cur];
    const title = blocks.find((b) => b.t === "title");
    return h("div",
      h("h1", { text: "設計資料" }),
      h("p.muted.measure", { text: "この診断の設問、判定ルール、Claudeに任せる処理などをまとめた資料です（診断案 " + (meta.version || "") + "）。配点・削減率・閾値は検証前の仮の値です。" }),
      meta.masked ? h("p.note.measure", { text: "公開版のため、提供会社の名称とソリューション名は一般名で表示しています。" }) : null,
      AX.ui.tabs(names.map((n) => ({ id: n, name: sheetLabel(n) })), cur, "design"),
      title && title.sub ? h("p.muted.measure", { text: title.sub }) : null,
      AX.ui.renderDoc(blocks, { skipTitle: true }));
  });

  /* ---------- 設定 */
  function download(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = h("a", { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  AX.ui.route("settings", function () {
    const s = store.load();
    const meta = g.AX_DATA.meta || {};
    const hasKey = !!store.apiKey();
    const keyInput = h("input", { type: "password", id: "api-key", autocomplete: "off", spellcheck: "false", placeholder: hasKey ? "設定済み（入れ直す場合だけ入力）" : "sk-ant-..." });
    const remember = h("input", { type: "checkbox", id: "remember", checked: s.settings.rememberKey });
    const keyStatus = h("div", { "aria-live": "polite" }, hasKey ? AX.ui.mark("good", "APIキーは設定済みです。") : h("span.muted", { text: "APIキーは設定されていません。" }));
    const saveKey = h("button.btn", { type: "button", text: "APIキーを保存する" });
    saveKey.addEventListener("click", () => {
      const v = keyInput.value.trim();
      if (!v) {
        if (store.apiKey()) { store.setApiKey(store.apiKey(), remember.checked); keyStatus.replaceChildren(AX.ui.mark("good", "保存先を変更しました。")); }
        else keyStatus.replaceChildren(AX.ui.mark("warn", "APIキーを入力してください。"));
        return;
      }
      store.setApiKey(v, remember.checked);
      keyInput.value = "";
      keyInput.placeholder = "設定済み（入れ直す場合だけ入力）";
      keyStatus.replaceChildren(AX.ui.mark("good", remember.checked ? "APIキーを、この端末に保存しました。" : "APIキーを設定しました。このタブを閉じると消えます。"));
    });
    const clearKey = h("button.btn.plain", { type: "button", text: "APIキーを消す" });
    clearKey.addEventListener("click", () => {
      store.setApiKey("", false);
      remember.checked = false;
      keyInput.placeholder = "sk-ant-...";
      keyStatus.replaceChildren(h("span.muted", { text: "APIキーを消しました。" }));
    });

    const modelSel = h("select", { id: "model" }, AX.MODELS.map((m) => h("option", { value: m.id, text: m.label, selected: s.settings.model === m.id })));
    modelSel.addEventListener("change", () => store.setSetting("model", modelSel.value));
    const effortSel = h("select", { id: "effort" }, EFFORTS.map(([v, text]) => h("option", { value: v, text, selected: s.settings.effort === v })));
    effortSel.addEventListener("change", () => store.setSetting("effort", effortSel.value));

    const dataStatus = h("div", { "aria-live": "polite" });
    const file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (!f) return;
      f.text().then((text) => {
        store.importJSON(text);
        dataStatus.replaceChildren(AX.ui.mark("good", "回答を読み込みました。"));
      }).catch((err) => dataStatus.replaceChildren(AX.ui.mark("warn", "読み込めませんでした：" + (err && err.message ? err.message : String(err)))));
      file.value = "";
    });

    return h("div",
      h("h1", { text: "設定" }),

      h("h2", { text: "Claudeの利用" }),
      h("p.measure", { text: "個人レポートをClaudeで作る場合に使います。入力しなくても、ほかの機能はすべて使えます。" }),
      h("div.field", h("label", { for: "api-key", text: "AnthropicのAPIキー" }), keyInput),
      h("label.check", remember, "この端末に保存する（オフの場合は、このタブを閉じるまで）"),
      h("div.actions", saveKey, clearKey),
      keyStatus,
      h("div.field", { style: "margin-top:24px" }, h("label", { for: "model", text: "使うモデル" }), modelSel),
      h("div.field", h("label", { for: "effort", text: "分析のていねいさ" }), effortSel),
      AX.ui.kv([
        ["APIキーの保存先", "この端末のブラウザの中だけです。このツールのサーバーには送りません（サーバー自体がありません）。Claudeで分析するときに、AnthropicのAPIへ直接送ります。"],
        ["送信する内容", "「個人① 業務診断」の回答（業務名、時間、業務の流れ、詰まりどころなど）と、部門・役職・職種・人材タイプです。個人レポートの画面で、送る内容を事前に確認できます。"],
        ["利用料金", "入力したAPIキーの契約に対して発生します。キーに利用の上限を設定しておくと安心です。"],
        ["共有のPCで使う場合", "「この端末に保存する」はオフのままにし、使い終わったら「APIキーを消す」を押してください。"],
        ["安全のための切り替え", "選んだモデルが安全上の理由で応答を控えた場合に、Anthropic側で別のモデルに切り替えて応答することがあります（サーバー側のフォールバック機能を有効にしています）。切り替わった場合は、個人レポートに実際に応答したモデル名を表示します。"],
      ]),
      h("p.note.measure", { text: "ブラウザから直接APIを呼ぶ形は、試作のためのものです。実際に社内外へ展開するときは、サーバーを経由させて、APIキーを利用者に持たせない形にします。" }),

      h("h2", { text: "回答データ" }),
      h("p.measure", { text: "回答は、この端末のブラウザの中にだけ保存されています。別の端末に移すときや、控えを取るときは、書き出してください（APIキーは含みません）。" }),
      h("div.actions",
        h("button.btn", { type: "button", text: "回答を書き出す", on: { click: () => download("ax-shindan-answers.json", store.exportJSON()) } }),
        h("button.btn.plain", { type: "button", text: "書き出したファイルを読み込む", on: { click: () => file.click() } }),
        h("button.btn.plain", { type: "button", text: "すべての回答を消す", on: { click: () => {
          if (!confirm("この端末に保存されている回答と分析結果を、すべて消します。元に戻せません。よろしいですか。")) return;
          store.clearAll();
          dataStatus.replaceChildren(AX.ui.mark("good", "すべての回答を消しました。"));
        } } }),
        file),
      dataStatus,

      h("h2", { text: "この試作について" }),
      AX.ui.kv([
        ["版", (meta.version || "") + "（" + (meta.generated || "") + " 時点の設計資料から生成）"],
        ["名称の表記", meta.masked ? "公開版のため、提供会社の名称とソリューション名は一般名で表示しています。" : "この端末にある資料から、実際の名称で表示しています（公開版では一般名になります）。"],
        ["数値の扱い", "配点、削減率、閾値、人件費単価は、検証前の仮の値です。"],
      ]),
    );
  });
})(typeof window !== "undefined" ? window : globalThis);
