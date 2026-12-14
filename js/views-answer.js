/* 回答する：設問の一覧と、設問フォーム。入力のたびに自動で保存する。 */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;
  const store = AX.store;
  const UNITS = [["週", "週あたり"], ["月", "月あたり"], ["年", "年あたり"]];

  function progressLine(formId) {
    const p = store.progress(formId);
    const text = !p.started ? "未回答" : p.done ? "必須の設問にすべて回答済み" : "必須 " + p.answered + " / " + p.required + " 問に回答";
    return { p, text };
  }

  /* ---------- 設問の一覧 */
  AX.ui.route("answer", function () {
    const forms = g.AX_DATA.questions.forms;
    const list = h("div.forms");
    forms.forEach((f) => {
      const { p, text } = progressLine(f.id);
      list.appendChild(h("section.f",
        h("h2", { text: f.name }),
        h("div.muted", { text: f.who + "｜" + f.questions.length + "問・" + f.time }),
        h("div", p.started ? AX.ui.mark(p.done ? "good" : "info", text) : h("span.muted", { text })),
        h("div.actions",
          h("a.btn", { href: "#/answer/" + f.id, text: p.started ? "続きから回答する" : "回答する" }),
          h("button.btn.plain", { type: "button", text: "サンプルの回答を入れる", on: { click: () => {
            if (p.started && !confirm("いまの回答を、サンプルの回答で置き換えます。よろしいですか。")) return;
            store.replace(f.id, g.AX_DATA.buildSampleAnswers()[f.id]);
            if (f.id === "work" || f.id === "skill") store.setAnalysis(null);
            AX.ui.render();
          } } }),
          p.started ? h("button.btn.plain", { type: "button", text: "回答を消す", on: { click: () => {
            if (confirm(f.name + "の回答を消します。よろしいですか。")) { store.clear(f.id); AX.ui.render(); }
          } } }) : null,
        ),
      ));
    });
    return h("div",
      h("h1", { text: "回答する" }),
      h("p.lead", { text: "回答者ごとに設問が分かれています。試すだけなら、1人ですべてに回答しても構いません。" }),
      h("p.muted.measure", { text: "入力した内容は自動で保存され、この端末のブラウザの中にだけ残ります。途中でやめて、あとから続きを回答できます。" }),
      list,
      h("div.actions", h("a.btn", { href: "#/mine", text: "回答から結果を見る" })),
    );
  });

  /* ---------- 設問1つ分 */
  function questionEl(q, scope, save, nameKey, onChange) {
    const name = nameKey + "-" + q.id;
    const val = scope[q.id];
    const box = h("div.q", { id: "q-" + name });
    box.appendChild(h("p.qtext", h("span.qid", { text: q.id }), q.text, h("span.req", { text: q.required ? "必須" : "任意" })));
    if (q.help) box.appendChild(h("p.help", { text: q.help }));
    const changed = (key, v) => { save(key, v); if (onChange) onChange(q); };

    if (q.type === "single" || q.type === "multi") {
      const multi = q.type === "multi";
      const sel = multi ? new Set(Array.isArray(val) ? val : []) : null;
      const group = h("fieldset.opts", { "aria-label": q.text });
      const labels = q.options.concat(q.other ? ["その他"] : []);
      const otherIndex = q.options.length;
      const otherInput = q.other ? h("input", { type: "text", "aria-label": "その他の内容", placeholder: "その他の内容", value: scope[q.id + "__other"] || "" }) : null;
      const inputs = [];
      const enforceMax = () => {
        if (!multi || !q.max) return;
        inputs.forEach((inp) => { inp.disabled = !inp.checked && sel.size >= q.max; });
      };
      labels.forEach((text, i) => {
        const inp = h("input", { type: multi ? "checkbox" : "radio", name, value: String(i), checked: multi ? sel.has(i) : val === i });
        inp.addEventListener("change", () => {
          if (multi) {
            if (inp.checked) sel.add(i); else sel.delete(i);
            enforceMax();
            changed(q.id, Array.from(sel).sort((a, b) => a - b));
          } else changed(q.id, i);
          if (otherInput) otherInput.hidden = multi ? !sel.has(otherIndex) : !(inputs[otherIndex] && inputs[otherIndex].checked);
        });
        inputs.push(inp);
        group.appendChild(h("label", inp, h("span", { text })));
      });
      enforceMax();
      box.appendChild(group);
      if (q.max) box.appendChild(h("p.note", { text: "最大" + q.max + "つまで選べます。" }));
      if (otherInput) {
        otherInput.hidden = multi ? !sel.has(otherIndex) : val !== otherIndex;
        otherInput.addEventListener("input", () => save(q.id + "__other", otherInput.value));
        box.appendChild(otherInput);
      }
    } else if (q.type === "scale5") {
      const row = h("div.scale", { role: "radiogroup", "aria-label": q.text }, h("span.end", { text: q.lo }));
      for (let i = 1; i <= 5; i++) {
        const inp = h("input", { type: "radio", name, value: String(i), checked: val === i });
        inp.addEventListener("change", () => changed(q.id, i));
        row.appendChild(h("label", inp, h("span", { text: String(i) })));
      }
      row.appendChild(h("span.end", { text: q.hi }));
      box.appendChild(row);
    } else if (q.type === "text") {
      const ta = h("textarea", { "aria-label": q.text, value: val || "" });
      ta.addEventListener("input", () => changed(q.id, ta.value));
      box.appendChild(ta);
    } else if (q.type === "number") {
      const inp = h("input", { type: "number", min: "0", step: "1", "aria-label": q.text, value: val === undefined ? "" : val });
      inp.addEventListener("input", () => changed(q.id, inp.value === "" ? null : Number(inp.value)));
      box.appendChild(h("div", inp, h("span.unit", { text: q.unit })));
    } else if (q.type === "numbers") {
      const cur = val && typeof val === "object" ? Object.assign({}, val) : {};
      q.fields.forEach(([labelText, unit], i) => {
        const inp = h("input", { type: "number", min: "0", "aria-label": labelText, value: cur[i] === undefined ? "" : cur[i] });
        inp.addEventListener("input", () => { if (inp.value === "") delete cur[i]; else cur[i] = Number(inp.value); changed(q.id, Object.keys(cur).length ? Object.assign({}, cur) : null); });
        box.appendChild(h("div", { style: "margin-bottom:8px" }, h("span", { text: labelText + "　" }), inp, h("span.unit", { text: unit })));
      });
    } else if (q.type === "dept") {
      const listId = name + "-list";
      const inp = h("input", { type: "text", list: listId, "aria-label": q.text, value: val || "" });
      inp.addEventListener("input", () => changed(q.id, inp.value));
      box.appendChild(inp);
      box.appendChild(h("datalist", { id: listId }, g.AX_DATA.sample.depts.map((d) => h("option", { value: d.name }))));
    } else if (q.type === "depts2") {
      const cur = Array.isArray(val) ? val.slice() : ["", ""];
      q.fields.forEach((labelText, i) => {
        const inp = h("input", { type: "text", "aria-label": labelText, value: cur[i] || "" });
        inp.addEventListener("input", () => { cur[i] = inp.value; changed(q.id, cur.some((x) => x && x.trim()) ? cur.slice() : null); });
        box.appendChild(h("div", { style: "margin-bottom:8px" }, h("div", { text: labelText }), inp));
      });
    }
    return box;
  }

  /* ---------- W02：担当している業務の一覧 */
  function tasksEditor(q, answers, save, onChange) {
    let list = Array.isArray(answers.W02) ? answers.W02.map((t) => Object.assign({}, t)) : [];
    const box = h("div.q", { id: "q-work-W02", style: "max-width:none" });
    box.appendChild(h("p.qtext", h("span.qid", { text: q.id }), q.text, h("span.req", { text: "必須" })));
    box.appendChild(h("p.help", { text: q.help }));
    const grid = h("div.tasks-edit");
    const total = h("p.note");
    const updateTotal = () => {
      const ranked = store.rankedTasks({ W02: list });
      const w = ranked.reduce((a, t) => a + t.weekly, 0);
      total.textContent = ranked.length ? ranked.length + "件、合計で週あたり約" + AX.ui.one(w) + "時間（月あたり・年あたりの回答は週に換算）" : "";
    };
    const commit = (rerender) => {
      const filled = list.filter((t) => (t.name && String(t.name).trim()) || Number(t.hours) > 0);
      save("W02", filled.length ? filled.map((t) => Object.assign({}, t)) : null);
      updateTotal();
      if (rerender) onChange();
    };
    const addBtn = h("button.btn.plain", { type: "button", text: "業務を追加する" });
    const draw = () => {
      grid.replaceChildren(h("div.head", { text: "業務名" }), h("div.head", { text: "時間" }), h("div.head", { text: "単位" }), h("div.head"));
      list.forEach((t, i) => {
        const nameIn = h("input.tname", { type: "text", "aria-label": "業務名 " + (i + 1), placeholder: "例：見積書の作成", value: t.name || "" });
        const hoursIn = h("input", { type: "number", min: "0", step: "0.5", "aria-label": "時間 " + (i + 1), value: t.hours === undefined || t.hours === null ? "" : t.hours });
        const unitIn = h("select", { "aria-label": "単位 " + (i + 1) }, UNITS.map(([v, text]) => h("option", { value: v, text, selected: (t.unit || "週") === v })));
        nameIn.addEventListener("input", () => { t.name = nameIn.value; commit(false); });
        nameIn.addEventListener("change", () => commit(true));
        hoursIn.addEventListener("input", () => { t.hours = hoursIn.value === "" ? null : Number(hoursIn.value); commit(false); });
        hoursIn.addEventListener("change", () => commit(true));
        unitIn.addEventListener("change", () => { t.unit = unitIn.value; commit(true); });
        const del = h("button.btn.plain", { type: "button", text: "削除", "aria-label": "業務 " + (i + 1) + " を削除" });
        del.addEventListener("click", () => { list.splice(i, 1); draw(); commit(true); });
        grid.append(nameIn, hoursIn, unitIn, del);
      });
      addBtn.disabled = list.length >= 10;
    };
    addBtn.addEventListener("click", () => {
      list.push({ id: "t" + Date.now().toString(36) + Math.floor(Math.random() * 1000), name: "", hours: null, unit: "週" });
      draw();
      const inputs = grid.querySelectorAll("input.tname");
      if (inputs.length) inputs[inputs.length - 1].focus();
    });
    if (!list.length) for (let i = 0; i < 3; i++) list.push({ id: "t" + (i + 1) + Date.now().toString(36), name: "", hours: null, unit: "週" });
    draw();
    updateTotal();
    box.append(grid, h("div.actions", addBtn), total);
    return box;
  }

  /* ---------- フォーム */
  AX.ui.route("answer/:form", function (params) {
    const f = store.form(params.form);
    if (!f) return h("div", h("h1", { text: "設問が見つかりません" }), h("p", h("a", { href: "#/answer", text: "回答の一覧に戻る" })));
    const answers = store.answers(f.id);
    const bar = h("i");
    const status = h("span.muted");
    const updateProgress = () => {
      const { p, text } = progressLine(f.id);
      bar.style.width = (p.required ? (p.answered / p.required) * 100 : 0) + "%";
      status.textContent = text;
    };
    const save = (key, v) => { store.set(f.id, key, v); if (f.id === "work" || f.id === "skill") store.setAnalysis(null); updateProgress(); };

    const root = h("div",
      h("p", h("a", { href: "#/answer", text: "回答の一覧に戻る" })),
      h("h1", { text: f.name }),
      h("p.muted", { text: f.who + "｜" + f.questions.length + "問・" + f.time }),
      h("div.progress", { role: "progressbar", "aria-label": "回答の進み具合" }, bar), status,
    );

    // 条件つきの設問（W16、S05）は、元の設問の回答に合わせて出し入れする
    const conditional = [];
    const refreshConditional = () => conditional.forEach((c) => { c.el.hidden = !store.visible(c.q, c.scope()); });

    const parts = [];
    f.questions.forEach((q) => { if (!parts.includes(q.part)) parts.push(q.part); });
    const detailsHost = h("div");
    const drawDetails = () => {
      detailsHost.replaceChildren();
      const ranked = store.rankedTasks(store.answers("work"));
      const per = f.questions.filter((q) => q.perTask);
      if (!ranked.length) {
        detailsHost.appendChild(h("p.muted.measure", { text: "上の設問（W02）で業務名と時間を入力すると、時間の多い順に3つまで、ここに詳しく書く欄が出ます。" }));
        return;
      }
      ranked.slice(0, 3).forEach((t, i) => {
        const all = store.answers("work");
        all.details = all.details || {};
        const scopeGet = () => (store.answers("work").details || {})[t.id] || {};
        const saveDetail = (key, v) => {
          const a = store.answers("work");
          const d = Object.assign({}, a.details || {});
          const one = Object.assign({}, d[t.id] || {});
          if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) delete one[key]; else one[key] = v;
          d[t.id] = one;
          save("details", d);
        };
        const sec = h("section", h("h3", { text: "業務" + (i + 1) + "：" + t.name + "（" + AX.ui.hoursText(t.weekly) + "）" + (i === 2 ? "　任意" : "") }));
        per.forEach((q) => {
          const el = questionEl(q, scopeGet(), saveDetail, "work-" + t.id, refreshConditional);
          if (q.cond) conditional.push({ q, el, scope: scopeGet });
          sec.appendChild(el);
        });
        detailsHost.appendChild(sec);
      });
      refreshConditional();
    };

    parts.forEach((part) => {
      root.appendChild(h("h2", { text: part.replace(/^\d+\s*/, "").replace(/[（(]上位3業務それぞれ[）)]/, "") }));
      const qs = f.questions.filter((q) => q.part === part);
      if (qs[0].perTask) {
        root.appendChild(h("p.muted.measure", { text: "時間の多い順に、上位3つの業務について詳しく書きます。2つ目までが必須、3つ目は任意です。" }));
        root.appendChild(detailsHost);
        drawDetails();
        return;
      }
      qs.forEach((q) => {
        if (q.type === "tasks") { root.appendChild(tasksEditor(q, answers, save, drawDetails)); return; }
        const el = questionEl(q, answers, save, f.id, refreshConditional);
        if (q.cond) conditional.push({ q, el, scope: () => store.answers(f.id) });
        root.appendChild(el);
      });
    });
    refreshConditional();

    const missingBox = h("div");
    const checkBtn = h("button.btn", { type: "button", text: "未回答の必須項目を確認する" });
    checkBtn.addEventListener("click", () => {
      const p = store.progress(f.id);
      root.querySelectorAll(".q.missing").forEach((x) => x.classList.remove("missing"));
      if (p.done) { missingBox.replaceChildren(AX.ui.mark("good", "必須の設問にすべて回答済みです。")); return; }
      missingBox.replaceChildren(AX.ui.mark("warn", "未回答の必須項目が " + p.missing.length + " 件あります：" + p.missing.join("、")));
      let first = null;
      root.querySelectorAll(".q").forEach((el) => {
        const id = (el.querySelector(".qid") || {}).textContent;
        const req = (el.querySelector(".req") || {}).textContent === "必須";
        if (!req || el.hidden) return;
        const answered = el.querySelector("input:checked") || Array.from(el.querySelectorAll("textarea, input[type=text], input[type=number]")).some((x) => x.value.trim() !== "");
        if (!answered && p.missing.some((m) => m.startsWith(id))) { el.classList.add("missing"); first = first || el; }
      });
      if (first) first.scrollIntoView({ block: "center" });
    });
    const idx = g.AX_DATA.questions.forms.findIndex((x) => x.id === f.id);
    const next = g.AX_DATA.questions.forms[idx + 1];
    root.appendChild(h("div.actions", checkBtn,
      next ? h("a.btn.plain", { href: "#/answer/" + next.id, text: "次の設問（" + next.name + "）へ" }) : h("a.btn.plain", { href: "#/mine", text: "回答から結果を見る" }),
      h("a.btn.plain", { href: "#/answer", text: "回答の一覧に戻る" })));
    root.appendChild(missingBox);
    updateProgress();
    return root;
  });
})(typeof window !== "undefined" ? window : globalThis);
