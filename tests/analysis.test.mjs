// 回答から個人レポートと組織診断の試算を作る部分の検証（画面なしで動かす）。
//   node tests/analysis.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import "../js/data/meta.js";
import "../js/data/questions.js";
import "../js/data/sample.js";
import "../js/data/docs.js";
import "../js/data/sample-answers.js";
import "../js/data/sample-analysis.js";
import "../js/engine.js";
import "../js/ui.js";
import "../js/store.js";
import "../js/analysis.js";
import "../js/views-misc.js";

const AX = globalThis.AX;
const E = AX.engine;
const A = AX.analysis;
const store = AX.store;
const D = globalThis.AX_DATA;
let failed = 0;
let passed = 0;

function check(name, got, want, tol = 1e-9) {
  const ok = typeof want === "number" && typeof got === "number" ? Math.abs(got - want) <= tol : JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed += 1;
  else {
    failed += 1;
    console.log("NG  " + name + "\n      got : " + JSON.stringify(got) + "\n      want: " + JSON.stringify(want));
  }
}

// ---- サンプルの回答は、すべての必須の設問を満たす
const sample = D.buildSampleAnswers();
for (const id of Object.keys(sample)) {
  store.replace(id, sample[id]);
  const p = store.progress(id);
  check("サンプルの回答は必須を満たす " + id, [p.done, p.missing], [true, []]);
}
const responses = store.load().responses;

// 空の回答では、必須が未回答として数えられる
store.replace("skill", {});
check("未回答の検出", store.progress("skill").done, false);
store.replace("skill", sample.skill);

// ---- 本人の属性
const p = A.person(responses);
check("人材タイプ", p.type, "挑戦者");
check("活用レベル", p.level, 1);
check("変化への姿勢", p.attitude, 25 / 6);
check("リスク設問", [p.riskAnswered, p.riskCorrect, p.riskMissed], [3, 2, ["S07"]]);
check("推進者候補ではない", p.candidate, false);

// ---- 業務の一覧
const tasks = A.tasks(responses);
check("業務の数", tasks.length, 10);
check("時間の多い順", tasks.map((t) => t.id), ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "t8", "t9", "t10"]);
check("詳しい記述がある業務", tasks.filter((t) => t.detailed).map((t) => t.id), ["t1", "t2", "t3"]);
check("月あたりの回答を週に換算", tasks.find((t) => t.id === "t9").weekly, 4 / 4.3);
check("小さな作業", A.smallTasks(responses).map((t) => t.name), ["お客様との日程調整", "過去の資料探し"]);

// ---- Claude に渡す内容
const input = JSON.parse(A.buildInput(responses));
check("送る業務の数", input.tasks.length, 10);
check("詳細つきの業務", input.tasks.filter((t) => t.details).length, 3);
check("送る内容に選択肢の言葉が入る", input.tasks[1].details["W13_誤りの影響"].startsWith("中程度"), true);
check("人材タイプを渡す", input.person.type, "挑戦者");

// ---- Claude を使わない簡易版
const rule = A.ruleBased(responses);
check("簡易版：すべての業務に返す", [rule.items.length, rule.small.length], [10, 2]);
check("簡易版：業務の種類", rule.items.map((i) => i.type), [
  "対人コミュニケーション", "転記・入力・照合", "要約・議事録", "文章の作成・編集", "資料・スライド作成",
  "社内ナレッジの照会・回答", "対人コミュニケーション", "対人コミュニケーション", "集計・分析・レポート", "転記・入力・照合"]);
check("簡易版：小さな作業の種類", rule.small.map((i) => i.type), ["連絡・調整・事務手続き", "社内ナレッジの照会・回答"]);
check("簡易版：使い方の文面がある", rule.items.every((i) => i.canHelp.length > 0), true);
check("簡易版：まず試すもの", rule.top3.length, 3);
check("簡易版：削減見込みは出さない", rule.items.every((i) => i.saving === null), true);
check("使い方の型は17種", Object.keys(A.patterns()).sort(), E.TYPES.map((t) => t[0]).sort());

// ---- 用意した分析結果の例（Claude が返す形式と同じ）を、ルールで数値にする
vm.runInThisContext(readFileSync(new URL("../js/vendor/claude-client.js", import.meta.url), "utf8"));
const C = globalThis.AXClaude;
const raw = D.buildSampleAnalysis();
let valid = true;
try { C.validate(raw); } catch (e) { valid = false; console.log(String(e).slice(0, 600)); }
check("分析結果の例は、Claudeに求める形式を満たす", valid, true);
check("モデルの一覧が画面と一致", AX.MODELS, C.MODELS.map((m) => ({ id: m.id, label: m.label })));
check("既定のモデル", [C.DEFAULT_MODEL, store.load().settings.model], ["claude-opus-5-5", "claude-opus-5-5"]);

const an = A.fromClaude({ data: raw }, responses, "example");
const byId = Object.fromEntries(an.items.map((i) => [i.id, i]));
check("例：すべての業務と小さな作業に返す", [an.items.length, an.small.length], [10, 2]);
check("例：全件に文面がある", an.items.concat(an.small).every((i) => i.canHelp.length > 0 || i.noRoom), true);
check("例：工程の割合は合計1", an.items.filter((i) => i.analysis).map((i) => Math.round(E.sum(i.analysis.steps.map((s) => s.share)) * 1e6) / 1e6), [1, 1, 1]);
check("例：見積書の削減率", byId.t2.analysis.rate, 0.4);
check("例：見積書の月間の削減見込み", byId.t2.analysis.saving, 6 * 4.3 * 0.4);
check("例：見積書の代表工程", [byId.t2.analysis.fit, byId.t2.analysis.level, byId.t2.analysis.prereq, byId.t2.analysis.ease], ["B", "L3", "あり", 2]);
check("例：商談の削減率", byId.t1.analysis.rate, 0.08);
check("例：商談記録の削減率と容易性", [Math.round(byId.t3.analysis.rate * 100), byId.t3.analysis.ease], [51, 4]);
check("例：業務名だけの業務は種類から", [byId.t4.type, byId.t4.fit, byId.t4.analysis], ["文章の作成・編集", "A", null]);
check("例：まず試すもの", an.top3, ["t2", "t3", "t4"]);
check("例：記述の具体性", an.specificity, 11 / 3);

// 適合度のレンジを外れた削減率は、レンジの中に収める
const odd = JSON.parse(JSON.stringify(raw));
odd.tasks[1].steps.forEach((s) => { s.rate = 0.99; });
const clamped = A.fromClaude({ data: odd }, responses, "example").items.find((i) => i.id === "t2").analysis;
check("削減率はレンジの上限まで", clamped.steps.map((s) => s.rate), [0.25, 0.6, 0.6, 0.6, 0.05, 0.7, 0.6]);
// 誤りの影響が重大な業務は ×0.7
const grave = JSON.parse(JSON.stringify(responses));
grave.work.answers.details.t2.W13 = 0;
check("誤りの影響が重大な場合の補正", A.fromClaude({ data: raw }, grave, "example").items.find((i) => i.id === "t2").analysis.rate, 0.4 * 0.7);
// 工程に分けられなかった業務は、判定を付けない
const lacking = JSON.parse(JSON.stringify(raw));
lacking.tasks[2].steps = [];
lacking.tasks[2].info_lacking = true;
lacking.tasks[2].specificity = 1;
const la = A.fromClaude({ data: lacking }, responses, "example");
check("情報不足の業務", [la.items.find((i) => i.id === "t3").analysis, la.specificity], [null, 8 / 3]);

// ---- この端末の回答から、組織診断の試算
const stats = A.statsFromResponses(responses, an);
const td = A.taskData(responses, an);
check("試算：判定した業務と仮判定の業務", [td.judged.length, td.prov.length], [3, 7]);
const m = E.taskMetrics(td.judged, td.prov, D.sample.params, stats.individuals.n);
check("試算：判定した業務の削減見込み", m.judgedSaving, 12 * 4.3 * 0.08 + 6 * 4.3 * 0.4 + 3 * 4.3 * 0.51, 1e-6);
check("試算：仮判定の削減見込み", m.provSaving, 4.3 * (3 * 0.4 + 3 * 0.3 + 2.5 * 0.3 + 2 * 0.4 + 2 * 0 + (4 / 4.3) * 0.3 + (2 / 4.3) * 0.1), 1e-6);
check("試算：優先度区分", m.ranked.map((t) => t.priority), ["重点テーマ", "クイックウィン", "クイックウィン"]);
const f = E.facts(stats, m, { employees: null, types: { 先駆者: 0, 実装者: 0, 挑戦者: 1, 慎重派: 0 } }, {});
check("試算：6軸すべて計算できる", f.scores.every((s) => s.score !== null && s.score >= 0 && s.score <= 100), true);
check("試算：経営者・推進担当者の回答による軸は、サンプル企業と近い値", [f.axis["経営コミット"] > 30 && f.axis["経営コミット"] < 65, f.axis["環境・ガバナンス"] < 40], [true, true]);
check("試算：ステージ", f.stage.stage.id, "S2");
check("試算：ギャップは判定できる項目だけ", f.gaps.filter((x) => x.gap === null).map((x) => x.id), [9]);
const parts = E.roadmapParts(f).filter((x) => x.on).map((x) => x.id);
check("試算：環境・ルール・体制の施策が入る", ["R03", "R04", "R05", "R07", "R20"].every((id) => parts.includes(id)), true);
const sol = E.solutions(f);
check("試算：提案は最大3つ", sol.now.length <= 3 && sol.now.length > 0, true);
check("試算：最優先は環境の整備", sol.now[0].no, 1);

// 回答が何もない場合も落ちない
const empty = A.statsFromResponses({}, null);
check("回答なし：スコアは出さない", E.scores(empty).map((s) => s.score), [null, null, null, null, null, null]);
check("回答なし：業務なし", [A.tasks({}).length, A.ruleBased({}).items.length], [0, 0]);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
