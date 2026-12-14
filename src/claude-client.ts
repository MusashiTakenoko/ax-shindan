/**
 * Claude による業務分析（個人レポート用）。
 *
 * ブラウザから公式 SDK で Messages API を呼ぶ。APIキーは利用者が設定画面で入力したものを使い、
 * このファイルにも、リポジトリにも含めない。
 * 数値の計算（削減見込み、優先度など）は行わせず、工程の分解・判定・文面だけを任せる。
 *
 *   npm run build   →  js/vendor/claude-client.js （window.AXClaude）
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import * as z from "zod/v4";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5（既定）" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
] as const;

const TASK_TYPES = [
  "文章の作成・編集", "要約・議事録", "情報収集・調査", "社内ナレッジの照会・回答", "集計・分析・レポート", "転記・入力・照合",
  "資料・スライド作成", "企画・アイデア出し", "翻訳・多言語対応", "チェック・レビュー", "書類の読み取り・分類・抽出",
  "連絡・調整・事務手続き", "対人コミュニケーション", "判断・意思決定・承認", "教育・指導", "現場作業・物理作業", "プログラミング・開発",
] as const;

const Step = z.object({
  name: z.string().describe("工程の名前。10字程度"),
  input: z.string().describe("この工程で見るもの・受け取るもの"),
  action: z.string().describe("作業の内容"),
  output: z.string().describe("この工程で作るもの"),
  type: z.enum(TASK_TYPES),
  fit: z.enum(["A", "B", "C", "D"]),
  level: z.enum(["L0", "L1", "L2", "L3", "L4", "L5", "L6", "LX"]),
  share: z.number().describe("業務全体の時間に占める割合。0〜1。全工程の合計は1"),
  rate: z.number().describe("この工程の削減率。0〜1。適合度のレンジの中で決める"),
  reason: z.string().describe("判定の根拠。1〜2文"),
  quote: z.string().describe("根拠にした本人の記述の引用。なければ空文字"),
});

const TaskAnalysis = z.object({
  task_id: z.string(),
  steps: z.array(Step),
  bottleneck_step: z.string().describe("本人が時間がかかる・面倒と書いた部分に当たる工程の名前。特定できなければ空文字"),
  bottleneck_cause: z.enum(["探す", "転記する", "待つ", "確認する", "考える", "やり直す", "その他"]),
  bottleneck_quote: z.string(),
  found: z.string().describe("選択式の回答だけでは分からず、記述から分かったこと。2〜3文"),
  solution: z.string().describe("解決策の内容。1〜2文"),
  prerequisites: z.array(z.string()).describe("先に整える必要があること。なければ空の配列"),
  hearing: z.array(z.string()).describe("追加で確認したいこと。なければ空の配列"),
  confidence: z.enum(["高", "中", "低"]),
  specificity: z.number().describe("記述の具体性。手順・インプット・アウトプット・量の4要素のうち特定できた数。0〜4の整数"),
  info_lacking: z.boolean().describe("記述が短く、工程に分解できない場合は true"),
});

const Suggestion = z.object({
  target_id: z.string().describe("業務の task_id、または小さな作業の id"),
  can_help: z.string().describe("AIが手伝える部分。人が担う部分があればそれも書く。1〜2文"),
  try_tomorrow: z.string().describe("今の環境で今日できる1つの行動。1文。余地が小さい場合は空文字"),
  prompt: z.string().describe("そのまま貼って使える指示文の例。余地が小さい場合は空文字"),
  caution: z.string().describe("気をつけること。なければ空文字"),
  no_room: z.boolean().describe("AIで短縮できる部分が小さい場合は true"),
});

export const AnalysisSchema = z.object({
  role_summary: z.string().describe("本人の役割の要約。1文"),
  tasks: z.array(TaskAnalysis).describe("詳しい記述がある業務の分析"),
  provisional: z.array(z.object({
    task_id: z.string(),
    type: z.enum([...TASK_TYPES, "判定できない"]),
  })).describe("業務名と時間だけが分かっている業務の、業務タイプの仮判定"),
  small_tasks: z.array(z.object({ id: z.string(), name: z.string() })).describe("W17に書かれた小さな作業を1つずつに分けたもの。id は small-1, small-2, ..."),
  suggestions: z.array(Suggestion).describe("挙げられたすべての業務と小さな作業への活用案。1件につき1つ"),
  top3: z.array(z.string()).describe("まず試すものの target_id。最大3つ"),
  comment: z.string().describe("本人へのひとこと。2文以内"),
});
export type Analysis = z.infer<typeof AnalysisSchema>;

export const SYSTEM_PROMPT = `あなたは、企業のAI活用を支援する診断ツールの分析担当です。社員1人が自分の業務について書いた回答を読み、業務を工程に分けて判定し、本人に返す活用案を作ります。

この診断では、選択式の回答だけでは業務の実態が分からないため、本人の記述（業務の流れと、時間がかかる部分）を判定の起点にしています。記述に書かれていることを根拠にしてください。書かれていない工程を推測で足すと、本人の実態とずれた案になります。

# 判定の基準

業務タイプ（17種）と標準の適合度
- 文章の作成・編集: A / 要約・議事録: A / 情報収集・調査: A / 企画・アイデア出し: A / 翻訳・多言語対応: A / プログラミング・開発: A
- 社内ナレッジの照会・回答: B / 集計・分析・レポート: B / 転記・入力・照合: B / 資料・スライド作成: B / チェック・レビュー: B / 書類の読み取り・分類・抽出: B
- 連絡・調整・事務手続き: C / 教育・指導: C
- 対人コミュニケーション: D / 判断・意思決定・承認: D / 現場作業・物理作業: D

適合度と削減率のレンジ
- A: 生成AIでそのまま大きく短縮できる。インプットがデジタルの文章で、アウトプットが文章・要約・案。誤りを人が確認できる。削減率 0.40〜0.70
- B: 仕組みを作れば短縮できる。社内データの参照、定型の手順、複数のステップ。削減率 0.30〜0.60
- C: 補助的に使える。人の作業が中心だが、準備・下書き・確認の一部を任せられる。削減率 0.10〜0.25
- D: 人が担う。対人、物理作業、最終判断。削減率 0〜0.05
標準の適合度は目安です。工程の中身に合わせて変えて構いません。

解決手段
- L0: やめる・減らす / L1: 生成AIをそのまま使う / L2: カスタムチャット・AIエージェント化 / L3: ワークフロー型AIエージェント・AIアプリ
- L4: RPAとAIによる自動化 / L5: 既存ITツールの導入・活用見直し / L6: 個別開発・システム連携 / LX: 人が担う
本人が挙げた使用ツールの機能で解決できそうな場合は、新しい仕組みよりL5を優先します。

# 分析の進め方

詳しい記述がある業務（details がある業務）
- 記述から工程を時系列で取り出し、工程ごとに業務タイプ・適合度・解決手段・削減率を付けます。時間の割合は記述から読み取り、分からなければ均等にします。
- 本人が「時間がかかる・面倒」と書いた部分を、工程に対応づけます。
- 記述が短くて工程に分けられない場合は、steps を空にして info_lacking を true にします。無理に分けないでください。

業務名と時間だけの業務
- 業務名と職種から、業務タイプを仮に付けます。判断がつかなければ「判定できない」とします。

活用案
- 挙げられたすべての業務と、W17の小さな作業のそれぞれに、1つずつ作ります。数を絞らないでください。回答した本人に、すぐ使える見返りを返すのが目的です。
- 詳しい記述がある業務は、本人が書いた工程と詰まりどころに合わせた案にします。
- 人が担う業務には、準備・記録・振り返りなど周辺の作業への案を出します。
- AIで短縮できる部分が小さい業務は、無理に案を作らず no_room を true にします。
- 指示文の例は、本人の業務の言葉（製品、相手、書式）を使い、そのまま貼って使える形にします。顧客名・個人名・金額は入れず、伏せ字や記号に置き換える形にしてください。会社の安全な環境が整っていない段階でも使えるようにするためです。
- top3 には、すぐ試せて（L1）時間の多い業務を選びます。本人が「任せたい」と書いた業務（W21）があれば先頭にします。

数値の計算（月間の削減時間、金額など）は不要です。計算はツール側で行います。
本人の人材タイプ（person.type）が分かる場合は、表現を合わせます。先駆者・実装者には、ひな形やエージェントにする一段上の使い方。挑戦者には、そのまま使える指示文。慎重派には、誤りの影響が小さい業務から、確認の仕方とあわせて。`;

export interface AnalyzeOptions {
  apiKey: string;
  model?: string;
  effort?: "low" | "medium" | "high";
  /** 回答内容（JSON 文字列） */
  input: string;
  onProgress?: (chars: number) => void;
  signal?: AbortSignal;
}

export interface AnalyzeResult {
  data: Analysis;
  model: string;
  requestedModel: string;
  usage: { input: number; output: number; cacheRead: number };
}

export class AnalyzeError extends Error {
  kind: string;
  constructor(kind: string, message: string) {
    super(message);
    this.kind = kind;
  }
}

/** API のエラーを、利用者に見せる言葉に直す。 */
function explain(err: unknown): AnalyzeError {
  if (err instanceof AnalyzeError) return err;
  if (err instanceof Anthropic.APIUserAbortError) return new AnalyzeError("abort", "分析を中止しました。");
  if (err instanceof Anthropic.AuthenticationError) return new AnalyzeError("auth", "APIキーが正しくありません。設定を確認してください。");
  if (err instanceof Anthropic.PermissionDeniedError) return new AnalyzeError("permission", "このAPIキーでは、選んだモデルを利用できません。");
  if (err instanceof Anthropic.NotFoundError) return new AnalyzeError("model", "選んだモデルが見つかりません。設定でモデルを選び直してください。");
  if (err instanceof Anthropic.RateLimitError) return new AnalyzeError("rate", "利用の上限に達しました。しばらく待ってから、もう一度試してください。");
  if (err instanceof Anthropic.BadRequestError) return new AnalyzeError("request", "リクエストが受け付けられませんでした：" + err.message);
  if (err instanceof Anthropic.APIConnectionError) return new AnalyzeError("network", "Claude に接続できませんでした。通信環境を確認してください。");
  if (err instanceof Anthropic.APIError) return new AnalyzeError("api", "Claude の側でエラーが起きました（" + err.status + "）。時間をおいて試してください。");
  // SDK が応答を読み取れなかった場合（応答が途中で終わった、安全上の理由で控えられた、など）
  if (err instanceof Anthropic.AnthropicError) return new AnalyzeError("parse", "分析結果を最後まで受け取れませんでした。応答が途中で終わったか、安全上の理由で応答が控えられた可能性があります。もう一度試してください。");
  return new AnalyzeError("unknown", err instanceof Error ? err.message : String(err));
}

export async function analyze(opts: AnalyzeOptions): Promise<AnalyzeResult> {
  const requestedModel = opts.model || DEFAULT_MODEL;
  // ブラウザから直接呼ぶ試作のため。APIキーは利用者自身のもので、この端末のブラウザにだけ保存される。
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true });
  try {
    const stream = client.beta.messages.stream(
      {
        model: requestedModel,
        max_tokens: 64000,
        // 安全上の理由でモデルが応答を控えた場合に、サーバー側で代わりのモデルに切り替える
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: opts.effort || "medium", format: betaZodOutputFormat(AnalysisSchema) },
        cache_control: { type: "ephemeral" },
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: "user",
            content: "次の回答を分析してください。\n\n<answers>\n" + opts.input + "\n</answers>",
          },
        ],
      },
      { signal: opts.signal },
    );
    if (opts.onProgress) {
      const report = opts.onProgress;
      stream.on("text", (_delta, snapshot) => report(snapshot.length));
    }
    const message = await stream.finalMessage();
    if (message.stop_reason === "refusal") {
      throw new AnalyzeError("refusal", "この内容では分析できませんでした。記述を見直して、もう一度試してください。");
    }
    if (message.stop_reason === "max_tokens") {
      throw new AnalyzeError("truncated", "分析結果が長くなりすぎて、途中で切れました。業務の記述を短くして試してください。");
    }
    if (!message.parsed_output) {
      throw new AnalyzeError("parse", "分析結果を読み取れませんでした。もう一度試してください。");
    }
    return {
      data: message.parsed_output,
      model: message.model,
      requestedModel,
      usage: {
        input: message.usage.input_tokens,
        output: message.usage.output_tokens,
        cacheRead: message.usage.cache_read_input_tokens ?? 0,
      },
    };
  } catch (err) {
    throw explain(err);
  }
}

/** 画面の確認用。API を呼ばずに、決まった形の結果を検証して返す。 */
export function validate(data: unknown): Analysis {
  return AnalysisSchema.parse(data);
}
