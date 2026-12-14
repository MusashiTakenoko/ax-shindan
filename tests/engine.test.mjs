// 判定エンジンの検証。サンプル企業のデータを通し、設計資料（Excel）で再計算した値と一致することを確かめる。
//   node tests/engine.test.mjs
import "../js/data/questions.js";
import "../js/data/sample.js";
import "../js/data/docs.js";
import "../js/engine.js";

const E = globalThis.AX.engine;
const { sample, questions, docs } = globalThis.AX_DATA;
const x = sample.expect;
let failed = 0;
let passed = 0;

function check(name, got, want, tol = 0.011) {
  const ok = typeof want === "number" ? Math.abs(got - want) <= tol : JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.log("NG  " + name + "\n      got : " + JSON.stringify(got) + "\n      want: " + JSON.stringify(want));
  }
}

// ---- 業務診断
const m = E.taskMetrics(sample.tasks, sample.prov, sample.params, sample.company.respondents);
check("判定した業務の数", m.judged.length, x.tasks);
check("仮判定の業務の数", m.provisional.length, x.prov_tasks);
check("判定した業務の時間", m.judgedHours, x.total_hours);
check("判定した業務の削減見込み", m.judgedSaving, x.total_red);
check("仮判定の業務の時間", m.provHours, x.prov_hours);
check("仮判定の業務の削減見込み", m.provSaving, x.prov_red);
check("削減見込みの合計", m.grandSaving, x.grand_red);
check("把握した業務時間の割合", m.allCover, x.all_cover, 1e-6);
check("判定した業務の割合", m.judgedCover, x.judged_cover, 1e-6);
for (const p of Object.keys(x.prio_sum)) {
  const g = m.byPriority[p] || { count: 0, saving: 0 };
  check("優先度区分の件数 " + p, g.count, x.prio_cnt[p]);
  check("優先度区分の削減見込み " + p, g.saving, x.prio_sum[p]);
}
check("仮判定のうち追加ヒアリング候補", m.provisional.filter((p) => p.hearing).map((p) => p.name), ["電話・メールの問い合わせ対応"]);
check("クイックウィンの3業務", E.quickWins(m).map((t) => t.name.slice(0, 4)), ["商談記録", "顧客向け", "対応履歴"]);
check("削減見込みの上位3件", m.ranked.slice(0, 3).map((t) => t.name.slice(0, 4)), ["受注入力", "見積書の", "問い合わ"]);
check("仮判定の業務タイプはすべて定義済み", sample.prov.every((p) => p.type in E.TYPE_FIT), true);
check("判定した業務の業務タイプはすべて定義済み", sample.tasks.every((t) => t.type.split("、").every((y) => y in E.TYPE_FIT)), true);

// ---- 6軸スコア
const scores = E.scores(sample.stats);
for (const s of scores) check("スコア " + s.axis, s.score, x.scores[s.axis], 0);
check("配点の合計は各軸100点", E.SCORING.map((a) => a.items.reduce((t, i) => t + i.max, 0)), [100, 100, 100, 100, 100, 100]);
check("小計（小数1桁）", scores.map((s) => s.raw), [47.2, 32.3, 49, 51.7, 25.8, 63.1], 0);
check("ボトルネック", E.bottlenecks(scores).map((s) => s.axis), ["環境・ガバナンス", "推進体制"]);
check("総合（6軸の平均）", Math.round(scores.reduce((t, s) => t + s.score, 0) / 6), 45, 0);

// 採点の定義が設問と食い違っていないこと（選択肢の数＝配点の数）
const Q = Object.fromEntries(questions.forms.flatMap((f) => f.questions).map((q) => [q.id, q]));
for (const a of E.SCORING) {
  for (const it of a.items) {
    if (it.kind === "option") check("配点の数 " + it.id + " " + it.q, it.pts.length, Q[it.q].options.length);
    if (it.kind === "dist" && Q[it.q]) check("配点の数 " + it.id + " " + it.q, it.pts.length, Q[it.q].options.length);
  }
}

// ---- ステージ
const st = E.stage(sample.stats);
check("ステージ", st.stage.id, "S2");
check("次のステージの条件", st.nextConditions.map((c) => c.met), [true, false, false, false]);
check("週1回以上の利用率", st.weekly, x.weekly, 1e-9);

// ---- ギャップ
const types = { 先駆者: 0, 実装者: 0, 挑戦者: 0, 慎重派: 0 };
for (const d of sample.depts) {
  types.先駆者 += d.pioneer; types.実装者 += d.implementer; types.挑戦者 += d.challenger; types.慎重派 += d.cautious;
}
check("人材タイプの人数", [types.先駆者, types.実装者, types.挑戦者, types.慎重派], x.types);
const extra = { wantedInTop10: true, recordLoadHigh: false, infoLackShare: 0 };
const f = E.facts(sample.stats, m, { employees: sample.company.employees, types }, extra);
check("ギャップの判定", f.gaps.map((g) => g.gap), [true, true, true, true, true, true, false, true, false, true]);
check("個人アカウントの業務利用率", f.personalRate, x.personal, 1e-9);

// ---- ロードマップ部品
const parts = E.roadmapParts(f);
const on = parts.filter((p) => p.on).map((p) => p.id);
check("発動する部品", on, ["R01", "R02", "R03", "R04", "R05", "R06", "R07", "R08", "R09", "R10", "R11", "R12", "R14", "R15", "R18", "R20"]);
check("発動しない部品", parts.filter((p) => !p.on).map((p) => p.id), ["R13", "R16", "R17", "R19"]);

// 結果例のロードマップに載っている部品と一致すること
const roadmapDoc = docs.result["ロードマップ"].find((b) => b.t === "table" && b.headers && b.headers[1] && b.headers[1].startsWith("施策"));
const inDoc = [...new Set(roadmapDoc.rows.map((r) => r.c[1].slice(0, 3)))].sort();
check("結果例のロードマップと一致", on.slice().sort(), inDoc);

// ---- ソリューション
const sol = E.solutions(f);
check("今回提案するもの", sol.now.map((r) => r.no), [1, 2, 6]);
check("次の段階で提案・検討するもの", sol.later.map((r) => r.no), [3, 5, 4, 12]);
check("現時点では提案しないもの", sol.notNow.map((r) => r.no), [7, 8, 9, 10, 11]);
const mapping = docs.plan["商材マッピング"].find((b) => b.t === "table" && b.headers && b.headers[1] === "ソリューション");
check("ソリューションの定義は12件", mapping.rows.length, 12);

// ---- 人材タイプ
check("人材タイプ 先駆者", E.personType(3, 4.2), "先駆者");
check("人材タイプ 実装者", E.personType(2, 3.0), "実装者");
check("人材タイプ 挑戦者", E.personType(1, 4.2), "挑戦者");
check("人材タイプ 慎重派", E.personType(0, 2.5), "慎重派");
check("変化への姿勢（逆転項目）", E.attitude({ A01: 5, A02: 5, A03: 5, A04: 5, A05: 1, A06: 1 }), 5, 1e-9);
check("推進者候補", E.isCandidate(3, 4.3, 4.7, 0), true);
check("推進者候補ではない（Lv2）", E.isCandidate(2, 4.3, 4.7, 0), false);

// ---- 業務名からの仮判定
check("仮判定 議事録", E.guessType("会議議事録の作成"), "要約・議事録");
check("仮判定 会議", E.guessType("社内会議・営業会議"), "対人コミュニケーション");
check("仮判定 提案書", E.guessType("提案書・提案資料の作成"), "資料・スライド作成");
check("仮判定 月次", E.guessType("月次の売上見込み報告"), "集計・分析・レポート");
check("仮判定 不明", E.guessType("その他いろいろ"), null);
check("月あたりの時間の換算", E.weeklyHours(4, "月", 4.3) * 40 * 4.3, 160, 1e-9);

// ---- 回答がない場合も落ちないこと
const empty = E.scores({});
check("回答なしのスコア", empty.map((s) => s.score), [null, null, null, null, null, null]);
check("回答なしのステージ", E.stage({}).stage.id, "S1");
check("回答なしのギャップ", E.gaps({}).map((g) => g.gap), [null, null, null, null, null, null, null, null, null, null]);
const f0 = E.facts({}, E.taskMetrics([], [], sample.params, 0), null, null);
check("回答なしでも部品の判定が動く", E.roadmapParts(f0).filter((p) => p.on).map((p) => p.id), ["R07", "R10", "R20"]);
check("回答なしでも提案の判定が動く", E.solutions(f0).now.length, 0);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
