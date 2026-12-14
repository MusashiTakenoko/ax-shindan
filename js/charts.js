/* グラフ。HTMLとCSSだけで描く（外部ライブラリなし）。
   方針：棒は細く、先端だけ丸める。目盛り線は足さず、値は棒の先に1つだけ書く。
   どの値も、表か棒の横の数字で読める（説明の吹き出しがなくても困らない）。 */
(function (g) {
  "use strict";
  const AX = (g.AX = g.AX || {});
  const { h } = AX.ui;
  const charts = (AX.charts = {});

  function focusable(el, label) {
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", label);
    return el;
  }

  /**
   * 横棒の一覧。rows: [{ name, sub, value, text, note, tip }]
   * opts.max を省くと最大値に合わせる。opts.meter は上限に対する割合（スコアなど）。
   */
  charts.bars = function (rows, opts) {
    const o = opts || {};
    const max = o.max || Math.max.apply(null, rows.map((r) => r.value).concat([1]));
    const wrap = h("div.bars" + (o.meter ? ".meter" : ""));
    rows.forEach((r) => {
      const w = Math.max(0, Math.min(100, (r.value / max) * 100));
      const fill = h("span.fill", { style: "width:" + w + "%" + (r.color ? ";background:" + r.color : "") });
      const track = h("div.track", o.meter ? h("span.rail", fill) : fill);
      const label = r.name + " " + r.text + (r.note ? "（" + r.note + "）" : "");
      focusable(track, label);
      AX.ui.tip(track, r.tip || [r.text, r.name].concat(r.note ? [r.note] : []));
      wrap.appendChild(h("div.name", r.name, r.sub ? h("span.sub", r.sub instanceof Node ? r.sub : { text: r.sub }) : null));
      wrap.appendChild(track);
      wrap.appendChild(h("div.val", r.text, r.note ? h("small", { text: r.note }) : null));
    });
    return wrap;
  };

  charts.legend = (series) => h("ul.legend", series.map((s) => h("li", h("i", { style: "background:" + s.color }), s.name)));

  /**
   * 1つの全体を分けて見せる帯。parts: [{ name, value, color, darkText, text }]
   * 割合の小さい部分には数字を書かず、凡例と表に任せる。
   */
  charts.seg = function (parts, opts) {
    const o = opts || {};
    const total = o.total || parts.reduce((t, p) => t + p.value, 0);
    const bar = h("div.seg");
    parts.forEach((p) => {
      if (p.value <= 0) return;
      const share = p.value / total;
      const span = h("span" + (p.darkText ? ".dark-text" : ""), { style: "flex:" + p.value + " 1 0;background:" + p.color }, share >= 0.09 ? p.text : null);
      focusable(span, p.name + " " + p.text);
      AX.ui.tip(span, [p.text, p.name].concat(p.detail ? [p.detail] : []));
      bar.appendChild(span);
    });
    return h("div", charts.legend(parts), bar);
  };

  /**
   * 積み上げ横棒（行ごとに100%）。rows: [{ name, values: [n, ...] }]、series: [{ name, color, darkText }]
   */
  charts.stackRows = function (rows, series) {
    const wrap = h("div.stack-rows");
    rows.forEach((r) => {
      const n = r.values.reduce((a, b) => a + b, 0);
      const bar = h("div.bar");
      r.values.forEach((v, i) => {
        if (v <= 0) return;
        const share = v / n;
        const span = h("span" + (series[i].darkText ? ".dark-text" : ""), { style: "flex:" + v + " 1 0;background:" + series[i].color }, share >= 0.1 ? String(v) : null);
        focusable(span, r.name + " " + series[i].name + " " + v + "名");
        AX.ui.tip(span, [v + "名（" + Math.round(share * 100) + "%）", r.name + "・" + series[i].name]);
        bar.appendChild(span);
      });
      wrap.appendChild(h("div.who", { text: r.name }));
      wrap.appendChild(bar);
      wrap.appendChild(h("div.n", { text: n + "名" }));
    });
    return h("div", charts.legend(series), wrap);
  };

  charts.figure = (caption, body) => h("figure.chart", caption ? h("figcaption", { text: caption }) : null, body);
})(typeof window !== "undefined" ? window : globalThis);
