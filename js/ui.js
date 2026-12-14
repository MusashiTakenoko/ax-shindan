/* 画面の共通部品：要素づくり、数値の表記、状態の印、資料（ブックの内容）の表示、ページの切り替え。
   回答や業務名など、人が入力した文字は必ず textContent で入れる（HTMLとして解釈させない）。 */
(function (g) {
  "use strict";
  const AX = (g.AX = g.AX || {});
  const ui = (AX.ui = {});
  const SVG = "http://www.w3.org/2000/svg";

  /** h("div.cls", {attr}, ...children) */
  ui.h = function (spec, attrs) {
    const parts = String(spec).split(".");
    const el = document.createElement(parts[0] || "div");
    if (parts.length > 1) el.className = parts.slice(1).join(" ");
    let start = 1;
    if (attrs && typeof attrs === "object" && !(attrs instanceof Node) && !Array.isArray(attrs)) {
      start = 2;
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "on") for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]);
        else if (k === "class") el.className = (el.className ? el.className + " " : "") + v;
        else if (k === "text") el.textContent = v;
        else if (k === "value") el.value = v;
        else if (k === "checked") el.checked = !!v;
        else if (k === "style") el.setAttribute("style", v);
        else if (v === true) el.setAttribute(k, "");
        else el.setAttribute(k, v);
      }
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    for (let i = start; i < arguments.length; i++) add(arguments[i]);
    return el;
  };
  const h = ui.h;

  /* ---------- 数値の表記 */
  ui.int = (x) => Math.round(Number(x) + 1e-9).toLocaleString("ja-JP");
  ui.pct = (x, digits) => (x === null || x === undefined ? "—" : (Number(x) * 100).toFixed(digits || 0).replace(/\.0+$/, "") + "%");
  ui.pct0 = (x) => (x === null || x === undefined ? "—" : Math.round(Number(x) * 100 + 1e-9) + "%");
  ui.one = (x) => (Math.round(Number(x) * 10 + 1e-9) / 10).toLocaleString("ja-JP", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  ui.hoursText = (weekly) => "週" + ui.one(weekly).replace(/\.0$/, "") + "時間";

  /* ---------- 状態の印（形と言葉。色だけに頼らない） */
  const SHAPES = {
    good: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm3.2 4.9-3.7 4.3a.7.7 0 0 1-1 .1L4.7 9.1l.9-1 1.2 1.1 3.3-3.8 1.1 1Z",
    warn: "M8 1.6 15 14H1L8 1.6Zm-.7 4.6v4h1.4v-4H7.3Zm0 5v1.4h1.4v-1.4H7.3Z",
    bad: "M2.5 2.5h11v11h-11v-11Zm3 2.4-.9.9L6.9 8l-2.3 2.2.9.9L7.8 8.9l2.3 2.2.9-.9L8.7 8 11 5.8l-.9-.9-2.3 2.2-2.3-2.2Z",
    info: "M8 3.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z",
    none: "M3 7.3h10v1.4H3V7.3Z",
  };
  ui.icon = function (kind) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", SHAPES[kind] || SHAPES.none);
    p.setAttribute("fill", "currentColor");
    svg.appendChild(p);
    return svg;
  };
  ui.mark = (kind, label) => h("span.mark." + kind, ui.icon(kind), label);
  const MARKS = {
    あり: "warn", なし: "good", 充足: "good", 未充足: "warn",
    強み: "good", 標準: "good", 要強化: "warn", 最優先課題: "bad",
    クイックウィン: "good", 重点テーマ: "info", 中長期: "none", 対象外: "none", 仮判定: "none",
    発動: "good", 発動せず: "none", 候補: "good", 育成候補: "info", 見送り: "none", 再診断で判定: "info",
    高: "good", 中: "info", 低: "warn",
  };
  ui.markFor = (value) => (MARKS[value] ? ui.mark(MARKS[value], value) : null);

  /* ---------- 浮き出る説明（マウスでもキーボードでも同じ内容） */
  const tip = () => document.getElementById("tip");
  ui.tip = function (el, lines) {
    const show = (x, y) => {
      const t = tip();
      const content = typeof lines === "function" ? lines() : lines;
      t.replaceChildren();
      content.forEach((line, i) => t.appendChild(h(i === 0 ? "b" : "div", { text: line })));
      t.hidden = false;
      const r = t.getBoundingClientRect();
      const left = Math.min(Math.max(8, x + 12), window.innerWidth - r.width - 8);
      const top = y + 18 + r.height > window.innerHeight ? y - r.height - 10 : y + 18;
      t.style.left = left + "px";
      t.style.top = Math.max(8, top) + "px";
    };
    el.addEventListener("pointermove", (e) => show(e.clientX, e.clientY));
    el.addEventListener("pointerleave", () => (tip().hidden = true));
    el.addEventListener("focus", () => {
      const r = el.getBoundingClientRect();
      show(r.left + r.width / 2, r.bottom - 14);
    });
    el.addEventListener("blur", () => (tip().hidden = true));
    return el;
  };

  /* ---------- 資料（書き出したブックの内容）を扱う */
  ui.cellText = (c) => (c === null || c === undefined ? "" : typeof c === "object" ? c.s : String(c));
  ui.cellNum = (c) => (c && typeof c === "object" ? c.v : null);
  ui.findTable = (blocks, pred) => blocks.find((b) => b.t === "table" && b.headers && pred(b.headers));
  ui.kvOf = (blocks, label) => {
    const b = blocks.find((x) => x.t === "kv" && x.label.startsWith(label));
    return b ? b.value : "";
  };
  /** 指定した見出しから次の見出しの前まで */
  ui.sectionOf = function (blocks, startsWith) {
    const i = blocks.findIndex((b) => b.t === "section" && b.text.replace(/^\d+\.\s*/, "").startsWith(startsWith));
    if (i < 0) return [];
    let j = i + 1;
    while (j < blocks.length && blocks[j].t !== "section") j++;
    return blocks.slice(i + 1, j);
  };

  function cellEl(c, tag, opts) {
    const text = ui.cellText(c);
    const isNum = c !== null && typeof c === "object";
    const el = document.createElement(tag);
    if (isNum) el.className = "num";
    else if (text.includes("\n")) el.className = "pre";
    if (opts && opts.wide && !isNum) {
      if (text.length > 60) el.classList.add("long");
      else if (text.length > 22) el.classList.add("mid");
    }
    const m = !isNum ? ui.markFor(text) : null;
    if (m) el.appendChild(m);
    else el.textContent = text;
    return el;
  }

  ui.docTable = function (b, opts) {
    const o = opts || {};
    const cols = b.headers ? b.headers.length : Math.max.apply(null, b.rows.map((r) => r.c.length));
    const wide = cols > 6;
    const table = h("table" + (wide ? ".wide" : ""));
    const numCol = [];
    b.rows.forEach((r) => r.c.forEach((c, i) => { if (c && typeof c === "object") numCol[i] = true; }));
    if (b.headers) {
      table.appendChild(h("thead", h("tr", b.headers.map((x, i) => h("th" + (numCol[i] ? ".num" : ""), { scope: "col", text: x })))));
    }
    const body = h("tbody");
    b.rows.forEach((r) => {
      const tr = h("tr" + (r.total ? ".total" : ""));
      for (let i = 0; i < cols; i++) {
        const c = i < r.c.length ? r.c[i] : null;
        tr.appendChild(cellEl(c, i === 0 && (r.label || o.rowHead) ? "th" : "td", { wide }));
      }
      if (i0(tr)) tr.firstChild.setAttribute("scope", "row");
      body.appendChild(tr);
    });
    table.appendChild(body);
    return h("div.table-wrap", { tabindex: wide ? "0" : null, role: wide ? "region" : null, "aria-label": wide ? "横にスクロールできる表" : null }, table);
  };
  function i0(tr) { return tr.firstChild && tr.firstChild.tagName === "TH"; }

  /** ブック1シート分を、見出し・文章・項目・表として表示する */
  ui.renderDoc = function (blocks, opts) {
    const o = opts || {};
    const out = document.createDocumentFragment();
    let dl = null;
    const flush = () => { dl = null; };
    blocks.forEach((b) => {
      if (b.t === "kv" || b.t === "prow") {
        if (!dl) { dl = h("dl.kv"); out.appendChild(dl); }
        dl.appendChild(h("dt", { text: b.label }));
        if (b.t === "kv") dl.appendChild(h("dd", { text: b.value }));
        else dl.appendChild(h("dd", ui.cellText(b.value), b.note ? h("span.side-note", { text: b.note }) : null));
        return;
      }
      flush();
      if (b.t === "title") {
        if (!o.skipTitle) { out.appendChild(h("h1", { text: b.text })); if (b.sub) out.appendChild(h("p.muted", { text: b.sub })); }
      } else if (b.t === "section") {
        out.appendChild(h("h2", { text: o.plainHeadings ? b.text.replace(/^\d+\.\s*/, "") : b.text }));
      } else if (b.t === "para") {
        if (o.skipSampleNote && b.text.startsWith("本資料は、診断結果のイメージ")) return;
        out.appendChild(b.bold ? h("h3", { text: b.text }) : h("p" + (b.muted ? ".note" : ".measure"), { text: b.text }));
      } else if (b.t === "table") {
        out.appendChild(ui.docTable(b));
      }
    });
    return out;
  };

  /* ---------- よく使う部品 */
  ui.stat = (label, value, unit, sub) =>
    h("div.stat", h("div.label", { text: label }), h("div.value", value, unit ? h("small", { text: unit }) : null), sub ? h("div.sub", { text: sub }) : null);

  ui.tabs = (items, current, base) =>
    h("nav.tabs", { "aria-label": "ページ内の切り替え" }, items.map((it) => h("a", { href: "#/" + base + "/" + it.id, "aria-current": it.id === current ? "page" : null, text: it.name })));

  ui.kv = (pairs) => h("dl.kv", pairs.filter(Boolean).map(([k, v]) => [h("dt", { text: k }), h("dd", v instanceof Node ? v : { text: v })]));

  ui.copyButton = function (text) {
    const b = h("button.btn.plain.copy", { type: "button", text: "指示文をコピー" });
    b.addEventListener("click", () => {
      const done = () => { b.textContent = "コピーしました"; setTimeout(() => (b.textContent = "指示文をコピー"), 1800); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => (b.textContent = "コピーできませんでした"));
      else b.textContent = "この環境ではコピーできません";
    });
    return b;
  };

  /* ---------- ページの切り替え（#/…） */
  const routes = [];
  ui.route = (pattern, view) => routes.push({ parts: pattern.split("/").filter(Boolean), view });
  ui.go = (path) => { location.hash = "#/" + path; };
  ui.render = function () {
    const segs = decodeURIComponent(location.hash.replace(/^#\/?/, "")).split("/").filter(Boolean);
    let match = null;
    for (const r of routes) {
      if (segs.length > r.parts.length) continue;
      const params = {};
      let ok = true;
      r.parts.forEach((p, i) => {
        if (p.startsWith(":")) params[p.slice(1)] = segs[i];
        else if (p !== segs[i]) ok = false;
      });
      const requiredCount = r.parts.filter((p) => !p.startsWith(":")).length;
      if (ok && segs.length >= requiredCount) { match = { r, params }; break; }
    }
    const main = document.getElementById("main");
    document.getElementById("tip").hidden = true;
    let content;
    try {
      content = match ? match.r.view(match.params) : h("div", h("h1", { text: "ページが見つかりません" }), h("p", h("a", { href: "#/", text: "はじめに戻る" })));
    } catch (err) {
      console.error(err);
      content = h("div", h("h1", { text: "表示できませんでした" }), h("p", { text: "画面の作成中にエラーが起きました：" + (err && err.message ? err.message : String(err)) }));
    }
    main.replaceChildren(content);
    const top = segs[0] || "";
    document.querySelectorAll("#nav a").forEach((a) => {
      const key = a.getAttribute("href").replace(/^#\/?/, "").split("/")[0];
      if (key === top) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    const h1 = main.querySelector("h1");
    const app = "AX推進診断（組織版）プロトタイプ";
    document.title = h1 && h1.textContent !== app ? h1.textContent + "｜" + app : app;
    window.scrollTo(0, 0);
  };
})(typeof window !== "undefined" ? window : globalThis);
