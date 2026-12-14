/* 起動：メニューを作り、URL（#/…）に合わせてページを表示する。 */
(function (g) {
  "use strict";
  const AX = g.AX;
  const { h } = AX.ui;
  const NAV = [
    ["", "はじめに"],
    ["sample", "サンプル企業の診断結果"],
    ["answer", "回答する"],
    ["mine", "自分の回答から結果を見る"],
    ["design", "設計資料"],
    ["settings", "設定"],
  ];
  let started = false;

  AX.start = function () {
    if (started) return;
    started = true;
    document.getElementById("nav").replaceChildren(...NAV.map(([path, text]) => h("a", { href: "#/" + path, text })));
    window.addEventListener("hashchange", AX.ui.render);
    AX.ui.render();
  };
})(typeof window !== "undefined" ? window : globalThis);
