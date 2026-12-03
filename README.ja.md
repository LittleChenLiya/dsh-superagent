[中文](README.md) | [English](README.en.md) | 日本語 | [한국어](README.ko.md) | [Español](README.es.md)

# teamlead

目標をひとつ渡すと、並行できるタスクラインに分解し、いくつかの子エージェントに実行させ、最後にレポートを1つにまとめます。

ホストなしでも使えます：単体 CLI、Claude Code / Cursor 向けの MCP サーバー、DeepSeek Harness プラグイン。どれも同じエンジンです。

[![npm](https://img.shields.io/npm/v/@xiangyixie/teamlead.svg)](https://www.npmjs.com/package/@xiangyixie/teamlead) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

![空の画面のサンプルを押すと3本が並行し、最後にまとめが出る](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/demo.gif)

## コマンド1つ

```bash
npx -y @xiangyixie/teamlead run "feedback.csv のフィードバックを3つの頻出テーマに分類し、0.8.0 のリリースノートを1ページ書く。どちらも deliverables/ に置く"
```

やることは決まっています。

1. 作業ディレクトリを読み、並行できるサブタスクに分ける。
2. すでにインストールしてログイン済みの agent コマンドで実行する（既定は `claude`、`--backend codex` も可）。
3. 各ラインの進捗を見る。失敗したラインは理由を残し、成功したふりはしない。
4. 1つのレポートにまとめて出力する。

進捗とレポートは `~/.teamlead/state` に残るので、プロセスを止めても消えません。

```bash
teamlead status <runId> --wait 600   # 終わるかタイムアウトまで待つ
teamlead report <runId>              # まとめたレポートだけを出す
teamlead cancel <runId>              # 走っているラインを止める
teamlead list                        # 最近の実行
teamlead doctor                      # 使うコマンドと状態の保存先を確認
```

まず `teamlead doctor` を実行してください。`claude` / `codex` が見つかるか分かります。子エージェントはそのコマンド自身のログイン状態を使い、teamlead は key を保存しません。

別のコマンドも使えます：`--agent-command "gemini -p -"`。stdin から prompt を読み、stdout に答えを書くものであれば何でも構いません。コマンド全体は `TEAMLEAD_AGENT_COMMAND` にも置けます。

## Claude Code / Cursor から使う（MCP）

MCP の設定に1ブロック足すと、自分の会話からそのまま仕事を渡せます。

```json
{
  "mcpServers": {
    "teamlead": { "command": "npx", "args": ["-y", "@xiangyixie/teamlead", "mcp"] }
  }
}
```

公開するツールは5つ：`teamlead_run`、`teamlead_status`、`teamlead_list`、`teamlead_report`、`teamlead_cancel`。`waitSeconds` で結果を待つことも、`runId` だけ受け取って後で確認することもできます。

## DeepSeek Harness で使う

プラグインとして入れると、サイドバーに「スーパーエージェント」の入口が増えます。各タスクラインの進捗、途中で足した要望、承認カード、成果物がひとつの会話に残り、ホストを再起動しても続きから走ります。

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

インストール後に DSH を再起動します。セッションと同じモデルルートで動くため、追加の API key は要りません。

以下は完全なマニュアルです。

---

## なぜ作ったか

一人で同時に追えるセッションは、だいたい3〜5本です。それを超えると、あなたがスケジューラーになります。誰がどの部分を担当し、どこまで進み、どのラインが返事を待ち、成果物がどこにあるのか。ウィンドウを切り替え、背景を説明し直し、エラーを別のセッションに伝え、最後に結果をつなぎ合わせる。

自分は普段、かなりの数のセッションを回しています。論文の実験設計とデータ収集をしているもの、学習通とDingTalkの課題をやっているもの、ゲーム開発を進めているものがいくつか、PRを処理しているものがひとつ。どれも進捗は自分のコンテキストに閉じていて、互いの存在を知りません。だから自分が1本ずつ面倒を見ることになります。次のプロンプトを送り、この作業は前にどのセッションがやったのか探し、仕事を割り振り、セッション自体を作成・アーカイブ・削除する。

dsh-superagent はその層を引き受けます。目標をひとつ渡すと、並行できるタスクラインに分解し、セッションに割り当てます。各ラインの進捗、成果物、途中で足した要望は、ひとつの会話に戻ります。終わるとサマリーが1つ出ます。止まって確認するのは、あなたの判断が必要なときだけです。

仕事を振る前に、リポジトリの本体（モジュール、入口、依存関係、約束事）を読みます。どこを触るかが分かるので、毎回プロジェクトの説明をやり直す必要はありません。

人手で回すと、こうなります。

- タブを並べて、誰が何をしているか、どのラインが自分の返事待ちかを覚えておく
- 切り替えて、背景を説明し直し、スクリーンショットを貼り直す
- 各ラインの進捗を見て、次の一手を催促する
- 何本かの成果物を1か所にコピーして、自分でサマリーを書く

![デスクトップ版サイドバーの「スーパーエージェント」入口](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/sidebar-entry.png)

## 30秒で始める

1. **インストール。** デスクトップ：**プラグイン** → **Add plugin** → `@xiangyixie/teamlead`。CLI：

   ```bash
   dsh plugin --profile web add @xiangyixie/teamlead
   ```

   完了後に **DSH を再起動**。既定ルートは `deepseek-official` / `deepseek-flash`。ホストを起動する環境に key を入れる：`export DEEPSEEK_API_KEY=sk-...`（PowerShell：`$env:DEEPSEEK_API_KEY="sk-..."`）。

2. **開く。** サイドバーの **スーパーエージェント** をクリック（CLI ホストは表示されるローカルコンソールのアドレスを開く）。

3. **ひとこと送る。**

   > 今週の仕事をまとめて：feedback.csv のフィードバックを3つの頻出テーマに分類し、0.8.0 のリリースノートを1ページ書く。どちらも deliverables/ に置く。

4. **分解を見る。** 並行できるかを判断し、目標を複数のタスクラインに分けて同時に進め、各ラインの進捗を同じ会話に残します。

5. **まとめを受け取る。** 全部終わるとサマリーが1つ出ます。成果物は直接開けます。ワークスペース外への書き込みや権限昇格が必要な操作は、一度止まって確認します。

<!-- デモ GIF のプレースホルダー：動画確定後に ![dsh-superagent デモ](docs/images/demo.gif) へ差し替え -->

## 何を代わりに管理するか

- **目標を渡す。** 何が欲しいかを一言で伝えます。あとは並行できるサブタスクに計画し、デフォルトで同時に4本実行します。ステップを自分で分解する必要はありません。
- **1つの会話で追う。** 各タスクラインの進捗と成果物は同じ会話に残ります。すべて完了するとサマリーが出ます。成果物は直接開けます。
- **危険な操作はあなたが承認する。** ワークスペース外へのファイル書き込みや権限昇格が必要な操作では停止します。カードを表示し、出所・ツール・パス・理由を明記します。あなたが承認すれば続行します。承認しなければキャンセルします。勝手に決めることはありません。

### タスクラインカード：複数の作業を同時に走らせる

![コンソール会話のタスクラインカード](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-task-lines.png)

### すべて完了：サマリーと成果物

![すべて完了したサマリーと成果物](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-summary.png)

### あなたの承認が必要なときだけカードが出る

![決定待ちの承認カード](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/approval-card.png)

## クイックスタート

3ステップ。デスクトップ版とコマンドラインは同じプラグインを使います。各ステップで、どこをクリックするかを書きます。

### 1. インストール

デスクトップ版：サイドバーの **プラグイン** → **Add plugin** → `@xiangyixie/teamlead` を入力 → インストール。

コマンドライン：

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

インストール後に**DSH を再起動**します。プラグインはホスト起動時に一度だけ読み込まれます。「発見」ページから[プラグインインデックス](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/plugin-index.json)を追加し、そこからインストールできます。アップグレードは必ず先に `remove` してから `add` します。

### 2. モデルを設定する

デフォルトの profile は `deepseek-official` / `deepseek-flash` を使います。key はホストを起動する環境に入れてください：

```bash
export DEEPSEEK_API_KEY=sk-...      # PowerShell: $env:DEEPSEEK_API_KEY="sk-..."
```

すでに正常に会話できる profile は変更不要です。DashScope や自前ゲートウェイなど他のルートに変えたい場合は、[他のルート](#他のルート)を参照してください。

### 3. 初回実行

再起動後、サイドバーの **スーパーエージェント** をクリックします（コマンドラインホスト：表示されたローカルコンソールアドレスを開く）。入力欄に次のように送信します：

> 今週の作業をまとめて：feedback.csv のフィードバックを3つの頻出問題カテゴリに分類し、0.8.0 のリリースノートを1ページ書いて、両方とも deliverables/ に置いて。

タスクラインはすぐに走り始め、進捗・サマリー・成果物はすべてこの1つの会話にあります。`npm test` のようなコマンドを実行する worker は、先に[worker ごとのコマンド権限設定](#worker-ごとのコマンド権限設定)を有効にしてください。

## よくある質問

**なぜ質問されるのか？**

ワークスペースの境界を越える場合や権限昇格が必要な操作のときだけ質問します。カードには出所（どのタスクライン、どのサブタスク）、ツール名、対象パス、理由が書かれます。10分を超えて回答がない場合はキャンセル扱いとなり、自動承認はされません。

**デスクトップ版なしでも使える？**

はい。プラグインは DeepSeek Harness 上にあり、`dsh --profile web` で起動するローカルホストにもコンソール、タスクライン、承認カードがあります。デスクトップ版はサイドバーの入口が増えて、アドレスを覚えなくて済むだけです。

**コストはどのくらい？**

1回の run には最低1回の計画、各サブタスクにつき数回のモデル呼び出し、そして1回のサマリーが含まれます。ドキュメントにある2サブタスクの例は4回の呼び出し、約4.6k入力 / 0.5k出力 token です。作業が長ければ呼び出しも増えます。デフォルトでは価格を内蔵せず、`pricing` に設定すると各 run で金額が表示されます。さらに `maxModelCallsPerRun`（デフォルト80）というハード上限があり、`maxTokensPerRun` はデフォルト `0`（Token のハード上限なし）で、ユーザーが明示的に設定した場合のみ有効になります。

## 使わないほうがよい場合

1回のモデル呼び出しで答えられる作業、サブ agent にさらに委譲が必要なタスク（深さ上限は1）、サブ agent に個別の資格情報やより強い分離が必要な場面は割に合いません。各 run ごとに計画とサマリーの費用が追加され、遅延に非常に敏感な単一ステップのタスクにも不向きです。

## 環境要件

- Node `>= 24.9.0`。
- DeepSeek Harness `>= 0.2.2-rc.1 < 0.3.0`、かつ base bundle（`tools`、`agents`、`subagents`）を含むこと。
- ツールを呼び出せるモデルルートがあり、key が環境に入っていること。

## 設定

`<profile>/cordis.patch.yml` に行設定を書きます：

```yaml
- id: superagent
  config:
    maxSubtasks: 8
    maxParallel: 4
    maxActiveRuns: 2
```

| 設定項目 | デフォルト値 | 意味 |
| --- | --- | --- |
| `stateDir` | `$DSH_HOME/state/superagent` | run 状態のルートディレクトリ。 |
| `provider` | `spawn` | planner、worker、aggregator が使用するサブ agent のバックエンド。 |
| `childProvider` | 親に追従 | オプションのサブ agent provider ルートの上書き。 |
| `childModel` | 親に追従 | オプションのサブ agent モデルの上書き。 |
| `childPreset` | なし | サブ agent が使用する agent preset。preset はサブ agent のツールセットを決めます。このホストには run ごとにツールを絞り込む機能はありません。 |
| `reviewerEnabled` | `false` | 成功した worker の返信ごとに、独立した reviewer サブ agent 呼び出しを1回追加します。不通過または検証できない場合、サブタスクは `unverified` となり、worker は再実行されません。 |
| `reviewerModel` | 親に追従 | reviewer 専用のモデル上書き。reviewer を有効にした場合のみ有効。 |
| `reviewerPreset` | なし | reviewer を有効にする場合は必須で、明示的に制限された preset を使う必要があります。未設定時は reviewer を spawn せず、サブタスクは `unverified` となります。 |
| `plannerPreset` | なし | planner サブ agent 専用の preset。ツールなしの preset を使ってください。planner は自分の prompt だけを読み JSON を返すため、継承したツールは計画ではなくツール呼び出しの1ラウンドを誘発してしまいます。ホスト側で `agentPresets` レジストリを構成する必要があります。 |
| `plannerProvider` | 親に追従 | オプション。planner サブ agent の provider ルート上書き。 |
| `plannerModel` | 親に追従 | オプション。planner サブ agent のモデル上書き。計画は1回の JSON ターンにすぎないため、ここでより強いモデルに変えるほうが、通常 worker の実行後に計画を修正するより安く済みます。 |
| `plannerTimeoutSeconds` | `120` | 1回の計画試行の実時間上限。タイムアウトするとその試行は停止・記録され、代わりにフォールバック worker を起動することはありません。 |
| `plannerMaxModelCalls` | `20` | 計画フェーズで複数回の試行にわたって消費できるモデル呼び出し数。`0` は無制限。使い切ると「計画不能」として失敗し、run 全体の予算を枯渇させることはありません。 |
| `maxSubagentDepth` | `1` | サブ agent がさらに委譲できる階層数。`1` は孫 agent を禁止し、`provider-managed` はバックエンドに任せます。 |
| `commandWorkerPermission` | `inherit` | 「計画項目でコマンド能力を宣言した」worker（`shell`、`bash`、`pwsh`、…）に使用するサンドボックスモード。`danger-full-access` にすると、これらの worker は `workspace-write` ホスト上でも実際にコマンドを実行できます。他のサブ agent は継承のままです。[worker ごとのコマンド権限設定](#worker-ごとのコマンド権限設定)を参照。 |
| `maxSubtasks` | `8` | 計画内のサブタスク数の上限。ツールパラメータで下げることしかできず、上げることはできません。ハード上限は16。 |
| `maxParallel` | `4` | 同時に実行するサブタスク数。ツールパラメータで下げることしかできません。ハード上限は8。 |
| `maxActiveRuns` | `2` | 状態ディレクトリごとのアクティブ run 数。そのディレクトリを共有する profile とホストをまたいで計算されます。超えた場合、新規起動はデフォルトでキューに入り空きを待ちます。`superagent_resume` はクォータに計上されず、クォータが満杯でも使えます。既存の作業を完了させるだけだからです。 |
| `maxQueuedRuns` | `5` | 同時に空き待ちキューに入れられる run 数。ハード上限は32。`0` でキューを無効にし、`maxActiveRuns` を超える起動は一律拒否されます。 |
| `queueTimeoutMinutes` | `30` | キューの run が開始されないまま失敗するまでの待機時間。その間は一切費用がかかりません。 |
| `queueOnFull` | `true` | `maxActiveRuns` を超えるすべての起動をキューに入れます。明示的に `queue: true` を渡したものだけではありません。 |
| `attempts` | `2` | 各サブタスクの試行回数。使い切ると失敗としてマークされます。一時的と思われる失敗（クォータ、レート制限、タイムアウト、5xx）は 2s、4s、8s と順に待って再試行します。 |
| `deadlineMinutes` | `120` | 実時間の予算。期限切れ後、run は `partial` または `failed` で終了します。 |
| `maxModelCallsPerRun` | `80` | 各 run のサブ agent モデル呼び出し回数のハード上限。`0` で無効。 |
| `maxTokensPerRun` | `0` | 各 run の prompt + completion token のハード上限。デフォルトは無効で、明示的に設定した場合のみ有効。 |
| `pricing` | 空 | 100万 token あたりの価格。キーは使用量ログのモデル名と完全に一致する必要があります（`provider/model`）。モデルルートはさらに各価格に `capabilities`（`planning`、`reasoning`、`coding`、`review`、`summarization` など）を明示的に宣言する必要があり、`available` と `maxContextTokens` を付けられます。初期状態ではどの価格も存在せず、ルートは明確に候補なしを返します。 |
| `resultCapBytes` | `32768` | 各サブタスクのレポートで保持するバイト数。 |
| `notifyOnComplete` | `true` | 自発メッセージの総スイッチ。オフにするとプラグインは決してセッションを起こしません。 |
| `maxNotificationsPerHour` | `3` | 1時間あたりの自発メッセージ数。上限を超えた run は1つのサマリーに折り込まれます。`0` で上限解除。 |
| `notifyRetries` | `2` | ホストが起床を拒否したときの追加配信回数。同じセッションのメッセージは順番に配信されます。 |
| `notifyRetryDelayMs` | `2000` | 上記リトライの初回間隔。毎回倍増し、上限60s。 |
| `autoResumeRounds` | `1` | レポート失敗前に、「一時的と思われる」失敗に対してサブタスクを再試行するラウンド数。`0` で無効。 |
| `childModelFallback` | なし | そのような再試行（クォータ、レート制限、タイムアウト）時に使用するモデル。未設定なら設定済みのルートをそのまま使用。 |
| `injectPollMs` | `250` | リアルタイム割り込み状態のポーリング間隔（ミリ秒）。範囲は 10–1000。 |
| `memory` | `true` | run をまたぐノートブック。[実行間のメモリ](#実行間のメモリ)を参照。 |
| `memoryScope` | `default` | scope ごとにファイルを分け、無関係なプロジェクトを分離します。run のノートはここに書かれ、`rules` と `profile` はすべての run に読み込まれます。 |
| `memoryMaxEntries` | `60` | 圧縮のしきい値。これを超える書き込みがあると、ノートブックはこの件数まで圧縮されます（400行 / 128 KB もハード上限）。 |
| `memoryMaxAgeDays` | `30` | これより古いノートは無視され、圧縮時に削除されます。 |
| `memoryDigestEntries` | `12` | prompt に注入するノート件数。 |
| `memoryDigestChars` | `1600` | その prompt におけるノート部分の文字予算。 |
| `memoryUserProfile` | `true` | タスクをまたぐユーザープロファイル（事実、嗜好、決定）。`<stateDir>/user-memory` にあります。デフォルトで有効で、個別に保存・個別に読み込みます。[ユーザープロファイル](#ユーザープロファイル)を参照。 |
| `repoWiki.enabled` | `true` | ローカルリポジトリの ontology とナレッジカード。[リポジトリ ontology と RepoWiki](#リポジトリ-ontology-と-repowiki)を参照。 |
| `repoWiki.autoContext` | `true` | タスク実行前に現在のワークスペースを自動スキャンし、関連モジュール知識を planner/worker のコンテキストに注入します。 |
| `repoWiki.maxFiles` | `4000` | 1回のスキャンで取り込むファイル数の上限。超過時は切り詰められたとマークされます。 |
| `repoWiki.maxBytes` | `8388608` | 1回のスキャンで取り込む総バイト数の上限。 |
| `repoWiki.maxDepth` | `8` | ディレクトリスキャンの深さ上限。 |
| `repoWiki.contextChars` | `5000` | 実行コンテキストに注入する知識の文字予算。 |
| `keepRuns` | `0` | マウント時に、この日数より古い終端 run を削除します。`0` はすべて保持。 |
| `guard` | オン | worker のパスとコマンドのポリシー。各項目のデフォルト値とその理由は [worker セーフガード](#worker-セーフガード)を参照。 |
| `audit` | `true` | 追記専用の監査トレース。観察のみを行い、オフにするとトレースが消えるだけで run の動作は変わりません。 |
| `policyFile` | 存在する場合は `<stateDir>/policy.json` | 権限ポリシーファイル。未設定かつファイルが存在しない場合はポリシーなし、つまり従来の動作です。 |
| `auditDir` | `<stateDir>/audit` | `audit.jsonl` とそのエクスポートファイルのディレクトリ。 |
| `sources` | オフ | GitHub / Feishu ソース連携。資格情報は環境変数名だけを書きます。[ソース連携](#ソース連携)を参照。 |
| `runtime` | オン | ブラウザとデスクトップのランタイム制御。サブキーとデフォルト値は[ランタイム制御](#ランタイム制御)を参照。 |
| `observability` | 下記参照 | オプションのホスト可観測性アダプタ。サブキーとデフォルト値は以下の通り。 |
| `observability.enabled` | `true` | ホスト OTel、セッション照会、token 計測アダプタを有効化。メタデータのみを扱います。 |
| `observability.serviceName` | `dsh-superagent` | OTel の resource と scope 名。 |
| `observability.endpoint` | 空 | OTel イベントのエクスポート先。空の場合は reporter を作成しません。 |
| `observability.exportSessionLogs` | `false` | 互換用。`true` でも生の Session ログのエクスポートは有効になりません。 |
| `mcpMemory` | 下記参照 | オプションのホスト MCP memory 登録ブリッジ。サブキーとデフォルト値は以下の通り。 |
| `mcpMemory.enabled` | `false` | ホストの `mcpManager` 経由で memory MCP を登録。プラグインは server をインストールしません。 |
| `mcpMemory.serverName` | `superagent-memory` | ホスト登録名。1–32 文字の英字、数字、`_` または `-`。 |
| `mcpMemory.transport` | `stdio` | `stdio` または `streamable-http`。`http` は後者の別名。 |
| `mcpMemory.command` | `npx` | stdio コマンド。ホスト環境に実行ファイルが必要で、プラグインはインストールを行いません。 |
| `mcpMemory.args` | `["-y", "@modelcontextprotocol/server-memory"]` | stdio 引数配列。 |
| `mcpMemory.env` | `{}` | stdio 環境変数。値は `$NAME` または `{ env: "NAME" }` で参照できます。 |
| `mcpMemory.url` | 空 | streamable-http の絶対 HTTP(S) アドレス。資格情報を埋め込んではいけません。 |
| `mcpMemory.headers` | `{}` | streamable-http リクエストヘッダ。資格情報は環境変数参照を推奨。 |
| `controlPort` | オフ | 埋め込みインターフェイスのループバックポート。`0` で空きポートを OS に選ばせます。[docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md) を参照。 |
| `workspaceIsolation` | `false` | 各 worker に専用の git worktree を与え、並行 worker 同士の上書きを防ぎます。[worker ごとのワークスペース分離](#worker-ごとのワークスペース分離)を参照。 |
| `workspaceRoot` | セッションディレクトリ（`workspaceBase` 参照） | `workspaceIsolation` 有効時、worker を分離するリポジトリ。少なくとも1回コミットがある git 作業ツリーである必要があります。 |
| `workspaceBase` | `session` | 分離の基準ディレクトリ。`session` は現在のセッションのディレクトリ（または git がそこから解決したリポジトリルート）を使い、`workspaceRoot` は同じディレクトリを指す場合のみ有効。`config` は従来の動作に戻し、常に `workspaceRoot` を使用。両者が一致しない場合、status は `workspace warning` を表示しログで説明しますが、黙って別のプロジェクトに切り替えることはありません。 |
| `workspaceProvider` | `local` | `local` は内蔵 Git worktree を使用。`host` はホストの worktree 予約サービスを明示的に使い、`workspaceIsolation` の有効化と `maxParallel=1` の強制が必要。 |
| `workbenchPort` | オフ | ローカルワークスペースパネルのループバックポート。`0` で空きポートを OS に選ばせます。パネルはファイルを直接読み書きし、ホスト API を経由しません。 |
| `workbenchRoot` | `process.cwd()` | パネルが閲覧・編集できるディレクトリ。これ以外のパスはすべて拒否されます。 |
| `consolePort` | オフ | 会話コンソールのループバックポート。`0` で空きポートを OS に選ばせます。ホストの `sessionController` サービスが必要です。 |
| `consoleRoot` | まず `workbenchRoot`、次にホスト cwd | コンソールの会話セッションが参加するディレクトリ。 |
| `consolePreset` | ホストのデフォルト | コンソールセッションがマウントする agent preset id。ツールはこの preset に従い、本プラグインには従いません。 |
| `boardPort` | オフ | タスクボードのループバックポート。`0` で空きポートを OS に選ばせます。1ページにサブタスクカード、ToDo 受信箱、内蔵テンプレートを配置します。[タスクボード](#タスクボード)を参照。 |
| `boardRoot` | まず `consoleRoot`、次に `workbenchRoot` | ボード自身の会話セッションが参加するディレクトリで、テンプレートから起動した run の作業ディレクトリでもあります。 |
| `scheduleProvider` | `auto` | `auto` は完全に利用可能なホスト Schedule を優先し、`local` はプラグインのタイマーを強制します。互換性のないホストスケジュールはローカルにフォールバックします。 |
| `schedulerTickSeconds` | `30` | アクティブなスケジュールが時刻に達したかを確認する頻度（秒、1–3600）。スケジュールが存在するまでは何も起動しないため、定期タスクのないインストールには影響しません。 |
| `schedulerHumanPriority` | `true` | スケジュールの `human_priority` のデフォルト値。定期 run は最後の空き並行枠を占有できません。 |
| `schedulerMaxConsecutiveFailures` | `3` | 何回連続で失敗するとスケジュールを自動一時停止し、一度だけ通知するか（1–20）。 |

### 宿主統合

以下はすべてオプションの拡張です。必要な行だけをコピーし、ブロック全体をデフォルトで有効にしないでください。例の中のモデル、preset、URL、環境変数は、ホストに実際に存在する値に置き換える必要があります：

```yaml
- id: superagent
  config:
    reviewerEnabled: true
    reviewerModel: review/model
    reviewerPreset: read-only-review
    observability:
      enabled: true
      endpoint: https://otel.example.test/v1/events
      exportSessionLogs: false
    mcpMemory:
      enabled: true
      transport: streamable-http
      url: https://memory.example.test/mcp
      headers:
        Authorization:
          env: MEMORY_MCP_TOKEN
    scheduleProvider: auto
    workspaceIsolation: true
    workspaceProvider: host
```

- **独立した reviewer：** デフォルトではオフ。有効にすると、成功した worker の返信ごとに独立したサブ agent 呼び出しが1回増え、同じ run の呼び出し予算に計上されます。`reviewerModel` / `reviewerPreset` は reviewer にのみ影響します。`reviewerPreset` は reviewer 有効時には必須で、reviewer のツールセットを明示的に制限しなければなりません。未設定時は reviewer を spawn せず、サブタスクは `unverified` となります。レビュー失敗、無効な JSON の返却、検証不能の場合も `unverified` のままで、worker を自動再実行することはありません。
- **observability：** デフォルトで有効で、識別子、状態、イベント種別、所要時間、token カウントなどのメタデータのみをエクスポートします。goal、prompt、レポート、生の Session ログは OTel に入りません。`exportSessionLogs` が `true` でもこの境界は変わりません。endpoint が空の場合はイベントのエクスポートだけが無効になります。ホストが `sessionQuery` / `tokenMeter` を提供していれば、軽量スナップショットは引き続き生成できます。
- **MCP memory：** デフォルトではオフで、ホストの `mcpManager` への登録のみを行います。`stdio` と `streamable-http`（`http` 別名）をサポートします。stdio はコマンドを事前にインストールする必要があり、HTTP は URL が必要です。接続、プロセス、登録のクリーンアップはホストが担い、プラグインは自動インストールも server の自前起動も行いません。
- **スケジューリング：** `scheduleProvider: auto` は完全に利用可能なホスト Schedule を優先し、`local` はプラグインのタイマーを強制します。ホストが利用できない場合、呼び出しが委譲されたサブ agent からの場合、またはスケジュールが budget、Goal モード budget、`miss_policy: "none"`、`human_priority: false` を含む場合、スケジュールはローカルに残り、その理由が説明されます。
- **ワークスペース：** `workspaceProvider: host` は明示的な opt-in で、`workspaceIsolation: true`、ホストの `worktrees.create/restore`、`workingDirectory.set` が必要で、`maxParallel=1` が強制されます。create/restore は親 cwd を一時的に切り替えてから復元します。`<stateDir>/workspace-host.json` の記録はプロセス間ロック `<stateDir>/workspace-host.json.lock` で保護されます。resume は保持された checkout を再利用し、必要に応じてホスト経由で復元してから親 cwd を復元します。サービスがない場合は分離不可を明確に報告してディレクトリを共有し、黙ってローカル worktree にフォールバックすることはありません。
- **状態と検証の境界：** `superagent_audit(format: "status")` は reviewer、observability、MCP memory、Host Schedule、workspace provider の状態を表示します。Windows の実ホストでは `sessionQuery` が利用可能で、`tokenPressure` は `40` を読み取り、OTel endpoint は未設定で reporting は `inactive` でした。Host Schedule の作成は成功し、ID は `schedule-08a772e7-1618-4b3f-8515-0480659c8ca0` ですが、その後のスケジュール実行が検証済みという意味ではありません。`workspace-write` は ACL で失敗したことがあり、一時的な `danger-full-access` ホストではその後、予約 worktree の作成と親 cwd の復元に成功しました。reviewer にはまだ実ホストでの成功証拠がなく、MCP memory は fake/unit 検証のみで、サードパーティ server は起動していません。現在の `check-pack` は 77 ファイル、57 エントリをカバーし、オフラインテストスイートは 747 項目です。5ラウンドの連続性結果は `docs/PROGRESS.md` に記録されています。

### モデルの切り替え

モデル選択は設定であり、コードではありません。デフォルトではサブ agent はセッションのモデル、つまり profile の `agent-default-model` を継承します。サブ agent を特定のルートに固定するには、両方のキーを設定してホストを再起動します：

```yaml
- id: superagent
  config:
    childProvider: dashscope
    childModel: qwen-flash
```

プラグインにはどのモデル id もコンパイルされていません。API key はルートが指定する環境変数からのみ読み込まれ、プラグインが key を保存することはありません。デフォルト profile のルートは `deepseek-official` で、`DEEPSEEK_API_KEY` を読みます。

### 他のルート

上の例は profile に DashScope ルートがすでにインストールされていることを前提としています。これは base bundle には含まれません。デフォルト profile には `dashscope` provider がなく、`DASHSCOPE_API_KEY` があるだけでは作られません。まずそのルートをインストールし（LLM プラグインに関する harness のドキュメントを参照）、`childProvider` にその名前を書きます。

### サブ agent のツールと再帰

`maxSubagentDepth: 1` は `maxDepth` としてホストに渡されるため、worker は自身のサブ agent を作成できません。この制限は prompt による説得ではなくホストによって強制されます。ある provider がこれを実現できない場合、`superagent_start` は黙って無制限に実行するのではなく、エラーで直接失敗します。

`dsh@0.2.2-rc.1` では**強制的なツールホワイトリストはありません**。ホストの subagent 起動リクエストにはツールフィルタのフィールドがなく、ホスト自身の `subagent` ツールも `toolFilter` 設定を拒否し、agent preset を指し示します。したがって `childPreset` がサブ agent のツールセットを狭めるサポートされた方法です。専用 preset がない場合、worker はセッションのツールを継承します。`superagent_*` ツールは依然としてそれらのツールリストにありますが、run を管理するもの（`superagent_start`、`superagent_resume`、`superagent_cancel`、`superagent_followup`、`superagent_inject`、`superagent_answer`）は worker セッションからの実行を拒否します。run を管理できるのはトップレベル agent だけです。

### worker ごとのコマンド権限設定

`workspace-write` のホストサンドボックスは、パイプ stdio で子プロセスを起動することを拒否します（`EPERM`）。そのため `npm test` を実行する必要がある worker は継承ポリシーのままでは実行できず、このプラグインもマシン全体のサンドボックスを無効にすることはしません。`commandWorkerPermission` は、その能力を宣言した worker だけ権限を引き上げます：

```yaml
- id: superagent
  config:
    commandWorkerPermission: danger-full-access
```

この設定により、計画項目の `requires` にコマンド能力（`shell`、`bash`、`sh`、`zsh`、`fish`、`terminal`、`pwsh`、`powershell`、`cmd`、`run_command`、`exec_command`）を含む worker が完全アクセス権を得ます。planner、aggregator、受け入れ判定、およびそうした能力を持たない worker は、引き続き継承モードのままです。

その仕組み、そしてなぜこれがホストの機能ではなく「委譲のテクニック」なのか：

- ホストにはサブ agent ごとの権限を設定するフィールドがありません。あるのは継承メカニズムです。`subagents.startActivation` は**最初の `await` より前に同期的に**親セッションの最後の `sandbox/mode` イベントを捕捉し、そのモードを子セッションに播種します。
- 条件を満たす worker に対して、プラグインはまず親セッションに `sandbox/mode: danger-full-access` を追記し、`startActivation` を呼び、`finally` で以前のモードを追記し戻します。この一連の処理は同じ同期 tick 内で完了し、途中に `await` はありません。したがって並行呼び出しがこの一時的な上書きを見ることはなく、子セッションはそれを捕捉します。
- 2つのステップがそれぞれ `sandbox/mode` イベントを1つ追記します。プラグインは `permissionPresets.set()` を決して使いません。その `custom` 状態を名前で復元できないからです。
- その子セッションの承認ポリシーは `never` に固定されます。これはホスト自身の委譲捕捉動作であり、本プラグインが行っていることではありません。
- 各ステップは `worker.escalate` と `worker.restore` として監査トレースに記録され、`runId`、`subtaskId`、理由（宣言された能力）を伴います。`audit` をオフにすると監査行は書かれませんが、昇格動作自体は変わりません。

制限：これはインプロセスで、子セッションが同じホストプロセスの親セッションによって作成されるタイプの provider（`provider: spawn`）にのみ適用されます。上流が捕捉タイミングや委譲継承そのものを変更した場合、ここは run を失敗させるのではなく、黙って継承モードに戻ります。また、親セッションに明示的な上書きがない場合、この一時イベントは「デプロイのデフォルトモード」を親ログに固定します。それはデプロイのデフォルトを記録しており、そのデフォルトが変わるまでは動作は完全に同じです。

### worker ごとのワークスペース分離

並行 worker は互いに独立した agent ですが、デフォルトでは同じ作業ディレクトリを共有します。2つのサブタスクが同じファイルを変更すると上書きし合い、最後に書いたものが勝ちます。`workspaceIsolation` は各 worker に専用の checkout を与えることでこれを解決します。

```yaml
- id: superagent
  config:
    workspaceIsolation: true
    workspaceRoot: /home/me/projects/api      # or C:\work\api on Windows
```

**なぜディレクトリのコピーではなく git worktree なのか。** 分離の難しい半分は結果をマージし戻すことです。worktree はこれを無料で提供します。真のスリーウェイマージ、競合検出付き、両側を ref として保持、そしてユーザーが手作業で仕上げるためのコマンドも残ります。再帰コピーは diff3 エンジン（本パッケージにはその依存がない）を必要とするか、メイン checkout を直接上書きしてしまいます。それこそがこの機能が防ごうとしているバグです。worktree はオブジェクトストアと無視ルールも共有するため、worker は完全なコピーではなく本物のリポジトリを見ることができます。worktree はホスト起動ディレクトリ下の `.superagent/worktrees/<runId>/w<n>` に置かれます。ホストがリポジトリ内で起動していれば、それはリポジトリそのものです。ホストの `workspace-write` サンドボックスはセッション cwd を書き込み可能境界とするため、状態ディレクトリ下や、ホストが起動していないリポジトリに置くと、checkout への書き込みは毎回拒否されます。この worktree プールは独自の `.gitignore` を持っているため、worker の checkout がユーザーの次のコミットに漏れたり、メイン checkout を dirty に見せたりすることはありません。

**run 中に何が起きるか。** 各 worker はメイン checkout の `HEAD` から作成された `superagent/<runId>-w<n>` ブランチを受け取ります。その prompt には絶対パスが書かれ、他の何にも触れず、ブランチを切り替えず、commit、merge、push しないよう指示されます。worker が終わると、run はその checkout に残したものをコミットします（commit を忘れたモデルも失わないため。git hook はスキップされ、pre-commit フックがマージを妨げないようにします）。そしてすべてのサブタスク終了後、ブランチを**1つずつ**メイン checkout にマージします。

**マージ競合時に何が見えるか。** マージは中止され、メイン checkout は元の状態に正確に復元され、競合マーカーは残りません。結果は run に記録され、`superagent_status` によって表示されます：

```
workspace conflict: [2] src/routes.js, src/index.js — branch superagent/20261115T101500-ab12-w2
kept at <repository>/.superagent/worktrees/20261115T101500-ab12/w2; the main checkout was restored, so nothing
was lost. Resolve with: git -C "/home/me/projects/api" merge superagent/20261115T101500-ab12-w2
```

その run の起床メッセージでも同じことを1行で伝えます。1つでもブランチがメイン checkout にマージされなかった場合（競合、またはマージ時にメイン checkout が dirty）、run は `completed` を報告しません。`partial` に降格し、受信箱に attention を1件書き、ブランチ、worktree の残り場所、マージしなかった理由、手作業で仕上げるコマンドを明記します。何も捨てられません。ブランチとその checkout は、マージまたは削除するまで保持されます。次の2つのケースも同様に報告され、黙って捨てられることはありません：

- マージすべきときにメイン checkout に未コミットの変更がある——すべてのブランチをマージしません。dirty ツリーへのマージはあなたの変更と worker の変更を混ぜてしまい、中止時には誤った状態に復元してしまうからです。
- マージ前に run がキャンセルされた、または deadline に達した——ブランチは保持され、resume は同じ worktree 群を再利用します。

**基準ディレクトリ。** 分離はデフォルトで現在のセッションのディレクトリ（`workspaceBase: "session"`）を基準とします。つまりサンドボックス境界、宣言された成果物、マージ先が指すディレクトリです。`workspaceRoot` は同じディレクトリを指す場合のみ有効で、一致しない場合 `superagent_status` は `workspace warning` を表示し、どのディレクトリを使ったかを説明します。黙って別のプロジェクトで分離することはありません。`workspaceBase: "config"` は従来の動作に戻し、常に `workspaceRoot` を使用します。

**分離できない場合（ローカル provider）。** 基準ディレクトリが git 作業ツリーでない、`PATH` に git がない、またはリポジトリにコミットがまだない場合、run は失敗しません。共有ディレクトリ（従来の動作）にフォールバックし、`superagent_status` と通知の両方でそれを説明します。`workspaceProvider: host` はホストの worktree と workingDirectory サービスを確認し、サービスがない場合も同様にディレクトリを共有して理由を説明しますが、黙ってローカル provider を使うことはありません：

```
workspace: isolation was requested but is unavailable — /tmp/notes is not a git working tree,
so a per-worker worktree cannot be created; workers shared /tmp/notes, so their edits can
overwrite each other
```

**ホスト provider の並行性と状態。** `workspaceProvider: host` は `maxParallel=1` を強制します。create/restore は親 cwd を一時的に切り替えてから復元します。`<stateDir>/workspace-host.json` の予約記録はプロセス間ロック `<stateDir>/workspace-host.json.lock` で保護されます。Windows の実際の `workspace-write` 実行は ACL で失敗したことがあり、一時的な `danger-full-access` ホストではその後 worktree の作成と親 cwd の復元に成功しました。

**制限を率直に。** `dsh@0.2.2-rc.1` はサブ agent に `cwd` フィールドを提供しないため、プラグインは spawn 時に worker へディレクトリを渡せません。分離は prompt の取り決めと実際のブランチです。prompt を無視する worker は依然としてメイン checkout を変更できますが、その変更はマージ前に `git status` に現れ、兄弟ブランチを壊すこともありません。分離をオフにすると、動作はこのオプション以前と完全に同じです。

### worker セーフガード

worker はセッションのファイルシステムと資格情報を継承するため、superagent サブ agent のすべてのツール呼び出しは、ホストの `tools/pre-execute` パスに掛けられたセーフガードを通ります（`ctx.tools.guard` がある場合はそれを通ります）。セーフガードは本プラグインが spawn したサブ agent のみを制約し、親セッションは影響を受けません。

```yaml
- id: superagent
  config:
    guard:
      enabled: true
      allowWriteRoots: []        # extra writable roots, absolute or ~-relative
      denyPaths: []              # extra read+write denials
      denyCommands: []           # [{ id, pattern, reason }] extra regex denials
      allowCommands:             # explicit overrides; every use is recorded
        - id: clean-build
          pattern: '^rm -rf build$'
          reason: clean build output
      maxEvents: 50
```

デフォルト値と、なぜそう設定するか：

| ルール | デフォルト値 | 理由 |
| --- | --- | --- |
| 書き込み可能ルート | 子セッションの作業ディレクトリと OS の一時ディレクトリ | worker は自分のワークスペースと一時作業領域を必要とします。それ以外はタスクと無関係なので拒否します。状態ディレクトリは**意図的に**書き込み不可です。worker が run 記録やレポートを書き換えてはいけないからです。 |
| 常に拒否（読み書き） | `~/.ssh`、`~/.aws`、`~/.gnupg`、`~/.netrc`、`~/.npmrc`、`~/.yarnrc`、`~/.pypirc`、`~/.git-credentials`、`~/.docker/config.json`、`~/.kube/config`、`~/.config/gcloud`、`~/.config/gh/hosts.yml`、`~/.azure`、任意の `.git/config` と `.git/hooks` | これらは資格情報またはコード実行の入口です。ワークスペースがどれだけ広くても開放しません。 |
| システムディレクトリ | 一律書き込み不可（`C:\Windows`、`C:\Program Files`、`C:\ProgramData`、`/etc`、`/usr`、`/bin`、`/boot`、`/dev`、`/System`、`/Library`、…）、OS 一時ディレクトリを除く | 読み取りは正常（`win.ini`、`/etc/hosts`）ですが、書き込みは開発作業ではありません。一時ディレクトリが例外なのは、サービスアカウントの `%TEMP%` が `C:\Windows\TEMP` の下になることがあり、worker はそこに一時ファイルを書けなければならないからです。 |
| `cmd/recursive-force-delete` | 対象が `/`、ドライブのルート、`~`、`.`、`..`、`*`、書き込み可能ルート外、またはそれらを含む場合に拒否 | `rm -rf build` と `rm -rf node_modules` は正常で、`rm -rf /` と `rm -rf .` は正常ではありません。すべての `rm -rf` を一律に封じると日常のクリーンアップができなくなるため、対象で判断します。 |
| `cmd/disk-format` | `mkfs`、`diskpart`、`wipefs`、`format X:`、`dd of=/dev/sd*` | 決して開発操作ではありません。 |
| `cmd/system-scheduler` | `schtasks /create`、`Register-ScheduledTask`、`crontab -r`、`systemctl enable\|disable\|mask`、`launchctl load` | ワークスペース外に永続化を仕掛けます。 |
| `cmd/system-registry` | `HKLM`/`HKCR` に対する `reg add/delete`、およびすべての `\Run` キー | マシン全体または起動時の自動実行の変更。 |
| `cmd/system-write` | システムディレクトリを対象とするリダイレクトや書き込み cmdlet（`%SystemRoot%`/`$env:SystemRoot` を含む） | 変数の裏に隠れた書き込みを捕捉します。 |
| `cmd/permission-nuke` | `chmod -R 777 /`、再帰的な `chown /`、`icacls … /grant Everyone /t` | マシンのアクセスモデルを破壊します。 |
| `cmd/credential-access` | 上記の資格情報の場所、`id_rsa`、`id_ed25519`、… を名指しする shell コマンド | worker が key を読むことは、key を書くのと同じくらい有害です。 |

拒否は実際のツールエラーであり、サイレント失敗ではありません。worker は `[guard] blocked <tool>: rule <id> — <reason>. The call did not run.` を受け取り、イベントは run にも追加されます。`superagent_status` は `guard: N tool call(s) blocked; M explicit allow(s) recorded (rule ×count)` と、最大3件のブロックされたコマンドを表示します。最終レポートには `## Safety guard` セクションが追加され、保持された各イベントを列挙します。`maxEvents` がリストを切り詰めても、カウンタはすべてのイベントを集計します。

`allowCommands` は唯一の越権チャネルです。拒否に優先しますが、ヒットするたびに `decision: allowed` として記録され、どのルールを上書きしたかが明記されるため、上書きが不可視になることは決してありません。資格情報、`.git` 制御項目、システムディレクトリの拒否は上書きできません。ワークスペース外の正当なビルドディレクトリを許可するには、`allowWriteRoots` に追加してください。セーフガードは字句解析と realpath に基づくため、ワークスペース内の拒否パスへのシンボリックリンクも捕捉されます。

セーフガードはツールパラメータに課されるポリシーの層であり、OS サンドボックスではありません。書き込みをプログラムに委譲するコマンド（`node build.js`、コンパイラ）は、そのプログラムが書ける場所ならどこでも書けます。それを防ぐにはホストレベルのサンドボックスが必要で、`dsh@0.2.2-rc.1` はそれを公開していません。セーフガードが妨げるのは、直接の `write`/`edit`/`apply_patch` 対象、shell リダイレクト、上記の破壊的コマンド種別です。これは、暴走した worker が実際に引き起こす「`rm` の誤削除」と「`C:\Windows` への書き込み」をちょうどカバーします。

### コスト上限と価格

2つのハード予算で、病的な目標が静かに出費を始める前に止められます。どちらもサブ agent を spawn するたびに確認されるため、リトライループでも回避できません：

```yaml
- id: superagent
  config:
    maxModelCallsPerRun: 40
    maxTokensPerRun: 500000
    pricing:
      deepseek-official/deepseek-flash:
        input: 0.28          # price per 1M uncached prompt tokens (example)
        output: 0.42         # price per 1M completion tokens (example)
        cacheRead: 0.028     # optional; defaults to the input price
        currency: CNY
```

価格キーは使用量ログのモデル id と一致します。その id は `provider/model` であり、`superagent_status` が `usage:` 行に表示するので、そこからキーをコピーすれば十分です。まず完全一致、次に裸のモデル名で一致するため、完全一致エントリがなくても `qwen-flash` で `dashscope/qwen-flash` の価格を設定できます。プラグインはどのルートにも価格を内蔵していません。古い価格は価格がないより悪いからです。

予算が上限に達すると、新しいサブ agent を起動しなくなり、abort controller で実行中のものを停止します。その結果、費用はキャップで止まり、さらに worker を消費し続けることはありません。すでに完了したレポートは引き続きマージされます。少なくとも1つのサブタスクが完了していれば run は `partial` で終了し、1つも完了していなければ `failed` で終了します（未完了のサブタスクは `pending` のまま残ります）。`superagent_resume` は現在の設定で上限を再構築し、すでに消費した分を保持します。そこから続行します。これが上限を上げる方法でもあります。実ホストでは、`maxModelCallsPerRun` を 2 から 80 に上げて 2/2 で止まった run を resume すると、完了し、以前の消費も失われませんでした。

子セッションのログが読めなくても、1回の spawn は1回のモデル呼び出しとして数えられるため、呼び出し予算はログレイアウトが変わったホストでも有効です。token の記録は依然としてログに依存し、読めない場合は run が `usage note:` の行を表示して、それらの数字が下限にすぎないことを説明します。

コストは上表に基づく推定であり、内蔵の推測から来ることは決してありません。記載のないモデルは `unpriced` として報告され、合計から除外されるため、表示される数字は常に下限です：

```
cost: at least ¥0.0041 (estimate; no price for haoduo/gpt-6.1-sol)
```

金額は通貨ごとに別々に記録され、通貨をまたいで加算されることは決してありません。CNY と USD のルートを同時に使う run は、通貨ごとに小計を表示します：

```
cost: ¥0.0952 + $0.0248 (estimate; all models priced)
```

同じルールが `superagent_list` の会計行、ライブ `watch` のフッター、エクスポートされた `README.md`、HTML レポートにも適用されます。混合ウィンドウでは、単位不明の単一の数字ではなく、通貨ごとの数字が得られます。

## ランタイム制御

プラグインはブラウザを操作でき、Windows ではデスクトップも操作できます。両方とも**デフォルトで有効**です。ブラウザはデフォルトで headless でループバックアドレスのみを許可し、デスクトップはデフォルトでバックグラウンドのクリックと入力を許可しますが、ウィンドウを自動で前面に出すことはありません。すべての操作は STOP スイッチ、ドメイン/プロトコル制限、不可逆操作の確認、監査を経由します。ここでは npm 依存は一切不要です。ブラウザは DevTools プロトコルを介して Node 標準の `WebSocket` で対話し、デスクトップは `powershell.exe` と `user32.dll` を介して到達します。

```json
{
  "@xiangyixie/teamlead": {
    "runtime": {
      "enabled": true,
      "browser": {
        "headless": true,
        "allowedHosts": ["localhost", "127.0.0.1"],
        "executablePath": null,
        "attachPort": null,
        "userDataDir": null
      },
      "desktop": { "enabled": false, "allowActivation": false }
    }
  }
}
```

`enabled` はこの層を有効にします。`browser.enabled` と `desktop.enabled` はどちらの半分を登録するかを決めます。デスクトップはマシン上の任意のアプリに触れられるため、別途ゲートがあります。`allowedHosts` はループバックのデフォルトを置き換え、先頭の `*.` は任意のサブドメインに一致します。`stopFile` と `shotDir` のデフォルトは `<stateDir>/runtime/STOP` と `<stateDir>/runtime/shots` です。

`attachPort` と `userDataDir` は「ログインが必要なページ」に到達する2つの方法で、コストがそれぞれ異なります：

- **`attachPort`**（例：`9222`）は、あなた自身が `--remote-debugging-port` で起動したブラウザを借ります。要素列挙、クリック、入力、スクリーンショットはすべてその接続を経由し、タブは自分のウィンドウサイズを保ち、`browser_close` は切断するだけです。あなたのブラウザを終了させることは決してありません。ポートがリッスンしていない場合、呼び出しはポートと起動コマンドを添えて失敗し、決して裏で新しい profile にフォールバックしません。その profile はすでにあなたの使うものにログインしているため、すべての操作がその権限を継承します。
- **`userDataDir`** は本プラグインが起動するブラウザ用に専用 profile を保持します。一度ログインすれば（QR コード、SMS、サイトが求めるものは何でも）、以降の run は同じ cookie jar を再利用します。このディレクトリはディスク上の実際の資格情報ストアです。パスワードファイルを置いてよい場所に置き、日常のブラウザ profile を指さないでください。`attachPort` を設定すると無視されます。

デフォルトは依然として `%TEMP%/dsh-runtime-profile-*` 下の一時 profile なので、通常の run は日常のブラウザの cookie を見ることはありません。

### 登録されているツール

| ツール | 役割 |
| --- | --- |
| `browser_open(url, headless?, width?, height?)` | 新規または永続化した profile でブラウザを起動するか、`attachPort` を設定している場合はあなたのブラウザに attach します。URL を開き、URL、タイトル、ビューポート、スクリーンショットのパスを返します。ログイン、CAPTCHA、SMS、QR コードのページは `[attention]` として返されます。 |
| `browser_elements(text?, role?, limit?)` | 操作可能な要素を、安定したインデックス、アクセシブル名、ロール、バウンディングボックス、ビューポート内かどうかとともに列挙します。マッチングは可視テキスト、ARIA 名、ロールに基づき、CSS だけに依存しません。 |
| `browser_click(index?, css?, text?, role?, confirm?, screenshot?)` | 要素をビューポートにスクロールし、その中心で実際のマウスダウン/アップを発行してからスクリーンショットを撮ります。 |
| `browser_type(index?, css?, text?, value, submit?, screenshot?)` | 入力欄にフォーカスし、ブラウザの入力パイプラインを通じてテキストを挿入し、必要に応じて Enter を押して、ページの現在の値を報告します（パスワード欄はマスクされます）。 |
| `browser_screenshot(path?, full_page?)` | ページの PNG。パス、ピクセルサイズ、バイトサイズ付き。 |
| `browser_script(expression, await_promise?)` | 式を評価し、その JSON 値を返します。読み取り用で、クリック用ではありません。 |
| `browser_wait(text?, css?, url_contains?, milliseconds?, timeout_ms?)` | 条件または固定時間を待ちます。 |
| `browser_await_human(timeout_ms?, poll_ms?, screenshot?)` | 人間がログイン、CAPTCHA、SMS、二要素、QR コードの確認を完了するのを待ちます。自動化を続行できるときに ok を返し、まだ待機中なら `[attention]` を返します。この確認を自分で解くことは決してありません。 |
| `browser_close()` | 本プラグインが起動したブラウザを閉じます。attach 接続では切断するだけで、あなたのブラウザは動き続けます。 |
| `desktop_screenshot(window?, path?)` | デスクトップ全体、または `PrintWindow` で指定タイトルのウィンドウをキャプチャします（隠れたウィンドウも自身のピクセルを取得できます）。 |
| `desktop_windows(filter?, limit?)` | 可視のトップレベルウィンドウ：ハンドル、タイトル、pid、スクリーン矩形。 |
| `desktop_click(x, y, window?, activate?, right?, confirm?)` | スクリーン座標でクリックします。デフォルトはバックグラウンドで、前面クリックには `activate` が必要です。 |
| `desktop_type(text, window?, activate?)` | ウィンドウにテキストを入力します。デフォルトはバックグラウンドの `WM_CHAR`。 |
| `desktop_keys(keys, window?, activate?)` | 名前付きキー（`enter`、`tab`、`f5`、`a`、`1` …）を順番に押します。 |
| `runtime_status()` | 停止状態、登録済みの部分、許可された host、ブラウザの実行ファイル、attach/起動モード、セッション。 |

ブラウザとデスクトップの呼び出しはそれぞれ、既存の監査トレース（`lib/audit.js`）に1行書き込みます。`source: "runtime"`、操作、対象、判定、結果、所要時間が含まれます。ゲートに拒否された操作は `decision: "deny"` または `"confirm"` と `result: "blocked"` を書き込むため、ログが拒否されたクリックを成功と主張することは決してありません。ブラウザの行にはさらに `meta.session` が付きます。操作があなたの起動したブラウザで実行されるときは `"attach"`（`meta.port` と再利用したタブ付き）、本プラグインが起動したブラウザで実行されるときは `"launch"`（`meta.profile` と `meta.persistentProfile` 付き）です。したがってトレースがあなたのセッションと使い捨ての profile を混同することは決してありません。人間の介入が必要なページは `kind: "attention"`、`decision: "attention"`、`result: "needs-human"` を書き込みます。

### ゲート

- **緊急停止。** 停止ファイルが存在する間、または `DSH_RUNTIME_STOP=1` が設定されている間、すべての操作は拒否され、拒否は監査されます。ファイルを作成すると次の呼び出しでこの層が停止し、削除すると復元します。
- **ナビゲーション。** `http:` と `https:` のみが許可され、host はホワイトリスト内である必要があります。`file://` は拒否されます。ローカルファイルを読めるページはワークスペースセーフガードを迂回するからです。`javascript:`、`data:`、`chrome:` も同様に拒否されます。
- **アップロード。** `browser_click` は `<input type="file">` を拒否します。それに続くネイティブのファイル選択ダイアログは操作できず、ユーザー自身のファイルシステムにまで到達してしまうからです。
- **不可逆操作。** ラベルに submit、delete、pay、publish、transfer、提交、删除、支付 … を含む対象は `confirm: true` を必要とします。これがないとクリックは実行されず、監査行には `decision: "confirm"` が記録されます。
- **人手による確認。** ログイン、CAPTCHA、SMS コード、二要素確認、QR スキャンを要求するページでは、その時点で操作を停止し、`[attention]` を返して、ページが何を求めているか、どう引き継ぐかを説明します。確認内容はページテキストから読まれるため、パスワード欄はあるがログインの文言がない普通の設定ページを誤判定することはありません。ここで確認を解いたり入力したりすることはありません。起動したウィンドウや attach したタブでは、人間がブラウザで完了し、`browser_await_human` がそれが消えるまでポーリングして run が続行します。待機中の確認は失敗した run ではなく引き継ぎです。
- **フォーカス。** バックグラウンドのクリックやキー入力はウィンドウを前面に出しません。前面操作には `activate: true` **かつ** `runtime.desktop.allowActivation: true` が必要で、各アクティベーションは `meta.activated` に記録されます。
- **worker agent。** `browser_*` と `desktop_*` はプラグインをマウントしたセッションに属します。セーフガードはデフォルトでバインドされたサブ agent にこれらのランタイムツールの呼び出しを許可し（`guard.allowRuntimeTools: true`）、ドメイン、プロトコル、不可逆確認、監査の制限は依然として受けます。false にすると親セッションのみに戻ります。

### 意図的にできないこと

- **あなたのログイン状態を勝手に借りる。** 起動したブラウザが使うのは `%TEMP%/dsh-runtime-profile-*` 下の全新規 profile なので、あなたの cookie、保存したパスワード、ログイン済みセッションはそもそもそこにありません。認証が必要なページに到達するのは明示的な選択です。自分で `--remote-debugging-port` で起動したブラウザに attach して `browser.attachPort` を設定するか、`browser.userDataDir` を専用 profile に指して一度そこにログインします。どちらもその権限を以降のすべての操作で利用可能にし、どちらも監査ログの `meta.session` に現れます。attach ポートを間違えると失敗して説明が出て、黙って新しい profile を起動することはありません。
- **あなたの代わりに人間認証を通る。** CAPTCHA、SMS コード、「あなたが人間であることを確認」の中間ページ、QR ログインはすべて操作を停止し人間に返します。コードを入力したり QR を読んだりすることは決してなく、あなたが終えるのを待ってから run が続行できると報告します。
- **bot 検出を回避する。** 起動した Chromium は CDP の特徴で検出可能で、自動化サイトをブロックするサイトはそれも一緒にブロックします。ここでは `navigator.webdriver` のパッチも、指紋の偽装もありません。
- **任意のアプリへの入力。** バックグラウンドの `WM_CHAR` はクラシックな Win32 コントロールに届きますが、Chromium、Electron、Qt、ほとんどのゲームはポストされたメッセージを無視します。それらには `activate: true` を使ってフォーカス変化を受け入れるか、`browser_*` でページを操作してください。
- **座標を推測する。** `desktop_*` は物理スクリーンピクセルを使います。DPI スケーリングが混在する場合、まず `desktop_screenshot` を撮り、それから `desktop_windows` から矩形を読んでください。自分で計算しないでください。
- **macOS や Linux のデスクトップを制御する。** デスクトップの半分は Windows のみ対応です。ブラウザの半分は Chromium 系バイナリがある場所ならどこでも動作します。

リポジトリにはすぐに実行できる検証が2つ含まれています。`node scripts/runtime-demo.mjs` はローカルページを起動し、ボタンをクリックし、DOM からカウンターを読み戻し、入力欄に文字を打ち、不可逆ボタンとファイル入力で拒否され、停止スイッチを切り替え、監査行とスクリーンショットパスを表示します。`node scripts/runtime-desktop-demo.mjs` はアクティブ化しないテストウィンドウを開き、クリックとテキストを送り、対象プロセス自身の状態ファイルで両方を検証し、そのウィンドウをキャプチャします。

## ツール

目標に2つ以上の独立して納品可能な成果物がある場合、または「A をしてから B をする」という前提依存がある場合は、ホスト標準の `subagent` で自分で編成するのではなく `superagent_start` を使ってください。run だけが計画、並行時間順序、マージ済みレポートを残すからです。各セッションの開始時に一度だけ同じ意味の短いヒントが届き（turn ごとに繰り返されず）、子セッションには届きません。単一操作（1回のクエリ、1回の編集、1つのコマンド、短いテキスト）は run を起こす必要はなく、直接行ってください。

デフォルトでは8つの常用ツール（`superagent_start` / `status` / `list` / `cancel` / `resume` / `followup` / `answer` / `help`）のみを宣言するため、毎回のリクエストに固定で付くツール説明は小さく済みます。長期目標、定期タスク、リアルタイム割り込み、run をまたぐノート、リポジトリ ontology、テンプレート、監査の7ツールはオンデマンドで展開します。`superagent_help` を一度呼ぶと、次のステップでツールリストに自動的に現れ、その後このセッションでずっと使えます。

- `superagent_help()` は他の7つのオンデマンドツールとそれぞれの適用場面を列挙し、本セッションでそれらを展開します。定期実行、長期目標、メモリ、リポジトリ知識、テンプレート、監査、リアルタイム割り込みが必要なときは先にこれを呼びます。
- `superagent_start(goal, mode?, queue?, max_subtasks?, max_parallel?, deadline_minutes?, allow_duplicate?, wait_seconds?)` は run を起動し、すぐに run id を返します。`mode: "direct"` は1つの worker が planner も aggregator もなしにこの goal を直接実行し、その worker の返信をそのままレポートとして返します。単発で完結するクエリ、修正、検索、短いライティングに適し、並行分解できる目標には適しません。デフォルトの `mode: "planned"` は完全な planner → worker → マージレポートのフローを通ります。計画内のサブタスクは別のサブタスクを `dependsOn` で宣言でき、依存側は相手を待ち、自分の prompt でそのレポートを受け取ります。互いに独立したサブタスクは並行のままです。依存が循環すると作業開始前に計画全体が却下され、計画で一度も宣言されていないタスクへの依存は理由付きでスキップされます。両モードは同じ run 記録、クォータ、deadline、キャンセル、使用量記録を生みます。`goal_mode: true` は受け入れステップを追加し、失敗したラウンドで再計画します。[Goal モード](#goal-モード)を参照。`queue: true` は `maxActiveRuns` が満杯のときの起動を失敗ではなく空き待ちに変えます。`status: "queued"` と `queue.position` / `queue.of` を返し、いずれかのアクティブ run が終わると自動で開始し、空きが得られなければ `queueTimeoutMinutes` 後に失敗します。最大 `maxQueuedRuns` 個が待機でき、キューの run は待機中 `maxActiveRuns` に計上されず、キャンセルするとクリーンにキューから取り除かれます。同じセッションでアクティブ run がすでにカバーしている goal を起動すると、2つ目の計画に費用を払う代わりにその run id を `deduped: true` 付きで返します。比較前に前後の空白を除去し、連続する空白を折りたたみ、大文字小文字を無視し、goal 名の claim ロック下でチェックし、状態ディレクトリに保存するため、同ディレクトリを共有する2つのプロセスでも run は1つしか起動しません。マッチングはセッション単位です。2つのセッションが同時に同じ汎化 goal を求めるのは妥当だからです。`allow_duplicate: true` でさらに1つ起動できます。終了した run は同じ goal の再起動を決して妨げません。`wait_seconds` は終端状態までブロックし、結果に `deduped` フラグを保持します。
- `superagent_status(run_id, wait_seconds?)` は状態、マイルストーン、各サブタスクの結果、実測 token 使用量、推定コスト、レポートファイルパス、最終レポートを返します。
- `superagent_list(limit?)` は run を新しい順に列挙し、状態ディレクトリのファイル数とサイズを表示します。
- `superagent_cancel(run_id)` は run を停止し、任意のプロセスから呼び出せます。以下を参照。
- `superagent_resume(run_id, wait_seconds?, force?)` は `interrupted`、`failed`、`partial`、`cancelled` の run を続行します。完了済みのサブタスクは保持されます。worker には何が失敗したかが伝えられ、前回の試行がすでに行ったことを確認するよう求められます。その run を起動したセッションだけが resume できます。resume は `maxActiveRuns` に計上されないため、クォータが満杯でも使えます。`force` は引き続き受け付けられますが、もはや不要です。`completed` の run は、どの prompt にも入らなかった回答を保持している場合を除き completed のままです。その場合 resume はそれを再度開きます。さもなければその決定が宙に浮いたままになります。
- `superagent_followup(run_id, message)` は新しい run を起こすのではなく、すでに実行中の run に指示を追加します。このツールは明確に「次の prompt で有効」です。指示は run に並び、次に構築される prompt がそれを伴います。次の worker の spawn か集約のどちらか先に来たほうです。すでに実行中または完了したサブタスクは自分の結果を保持し、それを決して見ません。返信はこの境界を明示し、status も同じことを表示します。最後の境界の後に届いた指示は `never took effect` として記録され、配信済みのように見えることはありません。一時停止中の run（`interrupted`、`failed`、`partial`、`cancelled`）はこの指示を次のラウンドのために保持し、resume 時に開始します。`completed` の run はそれを拒否します。別のプロセスに属する run は拒否されます。その owner の次の保存が上書きしてしまうからです。その run を起動したセッションだけが追加できます。実行中の worker が直ちに指示を読む必要がある場合は `superagent_inject` を使ってください。
- `superagent_inject(run_id, message, subtask_index?, wait_seconds?)` は指示を今この瞬間に実行中の worker へ送ります。ホストのリアルタイム誘導チャネル（`subagents.sendMessage`、つまり agent ループが次の pre-step で空にする同じ受信箱）を使うため、メッセージはサブ agent の次のモデルリクエストの一部になります。すでに飛んでいるモデル呼び出しを中断することはありません。遅延は現在のステップの残り（そのモデル応答とそのツールバッチ）です。終了を決めた生きたサブ agent はそれを読むためにもう1ラウンド実行するので、キャンセルされていないサブ agent はそれを消費します。返信は受け入れからサブ agent の次のリクエストまでの実測遅延を報告し、サブ agent がキャンセル、解放、または別の境界の前に終了した場合はメッセージを `missed` としてマークします（配信済みではありません）。実際の `dsh@0.2.2-rc.1` ホストでの実測最悪ケース：サブ agent のステップが 8 s のとき **6978 ms**、4 s のとき **2986 ms**。つまり上界はプラグインではなくステップに従います。ホストがリアルタイムチャネルを公開していない場合、ツールは followup キューに退化し、そのことを返信で説明します。その状況をリアルタイムと呼ぶことは決してありません。
- `superagent_answer(run_id, attention_id?, answer, wait_seconds?)` は構造化された attention 項目に回答し、その決定を携えて run を続行させます。アクティブな run は次の境界で回答を適用し、終了した run は再度開かれ、集約だけを再実行します。今回の prompt には回答が含まれるため、ユーザーに新しい run を起こさせるのではなく、レポートがその決定を反映します。複数の質問が同時にある場合 `attention_id` は必須です。回答は配列位置ではなく id でマッチングします。一度も質問されていない id、すでに回答済みの質問、後続の resume で退役した質問は拒否され、回答テキストが別の質問の選択肢と一致する場合は、推測せずその id を指摘します。
- `superagent_memory(action, key?, kind?, text?, scope?, query?, tags?, limit?)` はノートブック内のノートを列挙、検索、追加、訂正、忘却します。既存の key への `set` は古いものを置き換え、`forget` はそれを撤回します。`scope` は `rules`（プロジェクトルール）、`profile`（ユーザー嗜好）、または run scope を指します。`search` は `query`（現在の goal でうまく機能する）や正確な `tags` でノートを順位付けするため、最新の数件だけでなく関連する古いノートも見つかります。ノートは設定時に `tags` を持てます。このツールは増分的です。他の14のツールのパラメータと出力は変わりません。
- `superagent_repo_wiki(action, project_path?, path?, query?, source_path?, target_path?, kind?, reason?)` はローカルリポジトリの ontology を生成、閲覧、照会します。`action` は `generate`、`status`、`list`、`read`、`query`、`link`、`unlink` をサポートし、`project_path` を渡さない場合は現在のセッションのワークスペースを使用します。ナレッジカードとモジュール関係には実際のファイル行番号の出所が付きます。詳細は[リポジトリ ontology と RepoWiki](#リポジトリ-ontology-と-repowiki)を参照。
- `superagent_template(action, id?, params?, template?, limit?)` はワークフローテンプレートを列挙、表示、展開、保存、削除します。テンプレートは固定の goal 骨格で、必須パラメータ、適用場面、不適用場面を伴います。`expand` は通常の goal 文字列を返し、`superagent_start` は手入力の goal と同様にそれを計画します。欠落または空のパラメータはデフォルト値ではなく名前で拒否されます。テンプレートは上限、予算、モード、上書き項目を設定できないため、テンプレートを使っても run の権限が広がることは決してありません。組み込み id は読み取り専用で、カスタムテンプレートは状態ディレクトリのテンプレートディレクトリに置かれ、そこの失敗は記録されますが run ツールを無効にすることはありません。
- `superagent_schedule(action, id?, name?, goal?, template_id?, params?, cron?, every_minutes?, timezone?, miss_policy?, goal_mode?, acceptance?, max_rounds?, max_wall_clock_minutes?, no_progress_rounds?, budget?, human_priority?)` は定期スケジュールを作成、列挙、一時停止、再開、削除、即時実行します。スケジュールは goal（または展開済みテンプレート）、クロック、独自の上限を保存し、ホスト再起動をまたいで生き残り、誰も手動で起動していない run を開始します。スケジュールが存在するまでは何も起動しません。[定期実行](#定期実行)を参照。
- `superagent_goal(action, goal_id?, goal?, phases?, cwd?, budget?, phase_budget?, max_parallel_phases?, max_attempts_per_phase?, auto_resume?, decision_id?, answer?, note?, limit?)` は自然言語の目標を依存関係のあるフェーズに分解します。各フェーズは通常の run で、`max_parallel_phases` に従って並行に進み、ホスト再起動をまたいでも失われません。`create` は `phases` が与えられない場合、まず1回の direct run でフェーズを分解します。`status`/`list` はフェーズ状態、run id、使用量、決定待ち項目を返します。`answer` はフェーズ枯渇、受け入れ証拠の衝突、停滞の決定を決済します。`pause`/`resume`/`cancel` は目標全体を管理します。フェーズ予算は目標の残額まで締められ、目標予算はすべてのフェーズ、リトライ、フェーズ分解 run を合計します。run を置き換えるのではなく拡張します。planner、サブタスク依存グラフ、予算、attention、永続化、resume は同じまます。[docs/LONG-GOAL.md](docs/LONG-GOAL.md) を参照。
- `superagent_audit(run_id?, subtask_id?, kind?, decision?, result?, target?, since?, until?, limit?, order?, format?, out_path?)` は監査トレースを読み、一致するイベントを JSONL または CSV にエクスポートします。`format: "status"` はホスト統合状態を返し、`run_id` を渡すとそのセッションの軽量 observability スナップショットを添えます。[権限と監査](#権限と監査)を参照。

## Goal モード

通常の run はサブタスクが終わると終了します。これは「目標が達成された」こととは違います。計画はビルドがすでに壊れているのに成功を報告することも十分ありえます。Goal モードはオプションで有効化でき（`superagent_start` または `superagent_schedule` で `goal_mode: true` を設定）、独立した受け入れステップを追加し、すべての条件が通過するか、人による決定が必要なハードストップに達するまで run を走らせ続けます。

- **受け入れ条件。** `acceptance` は必須で、`{id?, text, check?}` のリストです。`{"type":"command","command":"npm test"}` や `{"type":"file","path":"dist/app.js"}` のような `check` はプラグイン自身が実行するため、その判定はモデルの主張ではなく実際の終了コードや実際に存在するファイルに基づきます。check のない条件は別の受け入れモデルが判定し、`superagent_status` は各判定の出所を明記します。最大12個の条件を受け付けます。それより長いリストは目標自体がうまく枠付けされていないことを示します。それはチェックリストではありません。
- **ラウンド。** 失敗したラウンドは同じ作業を繰り返しません。次のラウンドの計画は何が失敗し、なぜ失敗したかを受け取ります。`max_rounds`（デフォルト5、最大20）、`max_wall_clock_minutes`（デフォルト60）、`no_progress_rounds`（デフォルト2）が境界を設けます。受け入れに機械チェックがある場合、ファイルを一切変更しなかったラウンドは、もう1ラウンド費用を払うのではなく即座に停止します。
- **ハードストップ。** ループは永遠に回り続けるのではなく、理由付きで停止します。ラウンド上限、実時間、run の deadline、予算停止、未決の attention 項目、2ラウンド完全に同一の失敗、またはあるラウンドが進展を得られない場合です。停止レポートは各条件とその最後の結果、そして何を試したかを列挙します。
- **通知。** goal が達成されたかループが停止したときだけ一度通知します。ラウンド間には通知しません。run 記録、状態行、レポートはすべてラウンド数と各条件の判定を伴います。

Goal モードはデフォルトでオフで、独自のツールを追加せず、`goal_mode: true` を持たない run を変えることもありません。

## 定期実行

`superagent_schedule` はスケジュール、つまり goal とクロックを保存し、誰も `superagent_start` を呼ばずにそれを起動します。定期 run は通常の run です。同じ planner、同じクォータ、同じ予算、キャンセル、使用量記録、レポート、状態です。スケジューラはオーケストレータの定時形状の呼び出し元にすぎず、第二の run エンジンではありません。

```text
superagent_schedule(action: "create", name: "nightly audit",
  goal: "Audit yesterday's error logs and list anything new",
  cron: "0 3 * * *", timezone: "Asia/Shanghai",
  budget: { max_total_runs: 30, max_total_tokens: 5000000 })
```

アクションには `create`、`list`、`pause`、`resume`、`delete`、`run-now` があります。`run-now` は即座に1回の実行を開始しますが、次のスケジュールウィンドウは動かしません。スケジュールはリテラルの `goal` の代わりに `template_id` と `params` を使えます。テンプレートは作成時に展開されるため、後でテンプレートを編集しても既存のスケジュールが黙って変わることはありません。

スケジュールはそのクロック（`cron` または `every_minutes`、および `timezone`）、goal、オプションの `mode` / `goal_mode` と acceptance、独自の `budget`、そして `human_priority` を保存します。ローカル provider を使う場合、スケジュールは状態ディレクトリ下の `schedules.json` に永続化され、マウント時に再読み込みされます。少なくとも1つのローカルスケジュールが存在するときだけプラグインのタイマーが起動します。`scheduleProvider: auto` では互換性のあるスケジュールはホスト Schedule のストレージと配信で扱われ、ローカルのスケジュールファイルを書かず、プラグインタイマーも起動しません。以下で説明する逃したウィンドウ、予算、人的優先はローカルスケジュールに適用されます。ホストタスクはホストのポリシーに従います。

### 逃したウィンドウ

ホスト停止中に時刻に達したウィンドウは、すべてが再生される**ことはありません**。デフォルトポリシー `miss_policy: "latest"` は最新の逃したウィンドウだけを実行し、他の各ウィンドウを `missed` として、スケジュール時刻と理由（そのときホストが動いていなかった）付きで記録します。その後スケジュールは通常のグリッドで次のウィンドウへ進みます。その最新ウィンドウを実行する run はキャッチアップであり、スケジュールはそのことを説明します。`totalRuns` はそれを計上し、`catchUpRuns` は何回がキャッチアップかを記録し、`started` 履歴項目はどのウィンドウで、何個の逃したウィンドウを表すかを明記します。`miss_policy: "none"` はホスト停止中のすべての到達ウィンドウをスキップし、数量を記録し、次のスケジュールウィンドウで再開します。キャッチアップ作業には限界があるため、1か月電源を切っていたノート PC が数千の run を並べることはありません。

これらのカウンタは意図的に分けられています。`missedRuns` は一度も実行されなかったウィンドウ数、`catchUpRuns` は遅れて実行された回数、`skippedRuns` は前回の run がまだアクティブだったためにスキップされた回数です。`list` は3つすべてを表示します。

スケジュールは自身と重なることも決してありません。新しいウィンドウの時刻に前回の実行がまだアクティブなら、そのウィンドウは起動せず `skipped: previous run still active` として記録されます。次のウィンドウは通常どおり評価されます。

### 完了には成果物が必須

worker が自分のターンを `completed` で終えることは、それ自体ではサブタスクの完了を意味しません。サブタスクが `deliverables`（ファイルパス、作業ディレクトリからの相対）を宣言した場合、列挙された各ファイルが存在し、ファイルであり、空でない場合にのみサブタスクが成立します。ファイルを宣言していない場合、返信テキストが成果物となるため、空の返信や空白だけの返信は `empty deliverable: ...` で拒否され、サブタスクは他の未完了の試行と同様に再試行または失敗します。レポートが何も残らないまで剥がされた run は `partial` として記録され、決して `completed` にはなりません。したがって定期タスクが空の結果で成功を報告することはできません。

### クォータと人的優先

定期 run は手動 run と `maxActiveRuns` を共有します。`human_priority: true`（デフォルト値、`schedulerHumanPriority` でも設定可能）が設定されている場合、定期 run は最後の空き枠を占有できません。空きが1つしかないとき、`superagent_start` を塞ぐのではなく次の tick を待ちます。定期 run はキューにも決して入らないため、人の `superagent_start(..., queue: true)` がタイマーに後回しにされることは決してありません。クォータが満杯のとき、到達したウィンドウは到達状態のまま次の tick で再試行され、その間は一切費用がかかりません。

### 予算と失敗

`budget.max_model_calls` / `max_tokens` は1回の実行を制限します。`budget.max_total_model_calls` / `max_total_tokens` / `max_total_runs` はスケジュールが複数回の実行にわたって消費する総量を制限します。スケジュールの総量に達するとスケジュールを一時停止し、理由をスケジュールとその run レポートに記録します。単一 run の上限に達した場合は、手動 run と同じ方法でその実行を終了します。

失敗した実行は再試行のたびに通知されません。最初の失敗は一度だけ報告され、`schedulerMaxConsecutiveFailures`（デフォルト3）回連続で失敗するとスケジュールを一時停止し、この一度だけを報告します。成功するとカウントがリセットされます。それ以外の通知は、目標達成、予算到達、またはある run が決定を必要とする場合に限られます。マイルストーンと通常の進捗は `list` / `status` に残り、セッションを起こすことは決してありません。

### Cron サポート

Cron 解析は内蔵で、依存はありません。サポートするもの：標準の5フィールド（分 時 日 月 曜日）、`*`、`*/n`、範囲（`1-5`）、リスト（`1,15,30`）、月と曜日の名前（`JAN`、`MON-FRI`）、日曜日を `0` または `7` と書く形式。日と曜日が同時に現れる場合は、古典的な cron と同様に OR で扱います。

サポートされず、作成時にエラーのフィールド番号付きで拒否されるもの：秒、年フィールド、`@daily` のようなマクロ、そして `L`、`W`、`#`、`?` 拡張。6フィールドの式は「field 1 is not a minute」で拒否され、再解釈されることはありません。タイムゾーンは IANA 名を使い、常に式が書かれたタイムゾーンで評価され、ホストのタイムゾーンで評価されることは決してありません。春の DST ジャンプで存在しない時刻はスキップされ、秋の曖昧な時刻はより早い方のオフセットを使用します。

### スケジュールがホストに求めるもの

各スケジュールは作成したセッション（または明示的な `session_id`）に属し、この owner は**各ウィンドウごとに**解決され、一度だけ捕捉されるのではありません。セッションが生きていればそのまま使います。ホスト再起動後、プラグインはホストに永続化されたセッションの復元を要求します（`agents.resume`、またはそのインターフェイスしかない場合は Host Session API）。セッションが削除されていれば、代替を作成し、スケジュールは新しい id を採用します（`owner-recovered` として記録）。したがってスケジュールは元のプロセスや会話が開いたままであることに依存せず、再起動をまたいで生き残ります。

ホストがセッションの復元または作成の手段をまったく提供しない場合、この制限は事後に一時停止として発見されるのではなく、`create` 時に記録されます。応答には警告が付き、スケジュールは `requires a resident session` とマークされます。ウィンドウが生きている owner を見つけられない場合は `blocked` として記録され、一度だけ通知され、スケジュールは有効なままです。3つのウィンドウの後に黙って一時停止されることはありません。

最初の `create` より前は、何も実行されず、何も書かれません。スケジュールを持たないインストールは、このツールが存在する前と完全に同じように動作します。

## 進捗、決定と成果物

- **計画の誠実さ。** worker が始まる前に、planner は具体的な対象にマッピングできないものを指摘します。曖昧な表現は `ambiguities` に入り、ユーザーしか答えられない質問は `needsInput` に入るため、もっともらしい名前をでっち上げるのではなく run が立ち止まって問います。planner が実際に行った各仮定はそのサブタスクに記録され（`assumptions`）、status とレポートに表示されるため、推測は静かなものではなく可視になります。質問がまとめて届く計画は、連続する細切れのプロンプトではなく1つの決定点です。
- **能力プリチェック。** サブタスクは `requires`（`shell`、`net.http`、`browser`、`gui`、`desktop`、`git`、`gh`）を宣言できます。ホストは worker を1つでも spawn する前に、そのリストを本セッションが実際に持つツールと照合します。能力が欠けたサブタスクは `blocked` となり、どの能力が欠けているか、何がそれを有効にするかを明記します。決して開始されず、成功として数えられることもなく、その下流のすべてがこの理由でスキップされます。ホストが自分のツールを列挙できない場合、プリチェックは `unavailable` を記録し、リストを推測するのではなく何もブロックしません。
- **マイルストーン。** 各 run は `plan_ready`、`running`、`aggregating`、`settled` とタイムスタンプを記録し、`superagent_status` に表示します。これらは自発メッセージを決して生みません。進捗は可視のままですがノイズにはなりません。
- **Attention。** worker または aggregator はフェンス付きの `attention` ブロックを追加し、ユーザーしか答えられない質問を提示できます。それはレポートから剥がされ、`attention.items` として run に存在し、status に `needs your decision:` として表示され、run 終了時に通知の先頭に立ちます。各項目は run 上のカウンタから安定した id（`q1`、`q2`、…）を得るため、同じ質問は複数の保存や resume をまたいでも意味が変わりません。質問、選択肢、理由は1行に折りたたまれ、それぞれ 500 / 200 / 300 文字に制限されるため、このブロックが偽の状態行や通知行を注入することはできません。有効な JSON でない、または質問のないブロックはレポートに残り、status は要求を隠すのではなく `attention: <reason>` を表示します。
- **回答。** `superagent_answer` は決定をその項目に記録し、run を続行させます。アクティブな run はそれを次の prompt に持ち込み、終端 run は回答を携えて集約を再実行するために再度開かれます。resume が質問を退役させるとき、それは削除ではなくアーカイブされます。これにより、遅れて届いた回答を現在の任意の質問に紐付けるのではなく、`expired at <time>` として拒否できます。
- **run 中の指示。** 2つの境界があり、区別を保ちます。`superagent_followup` は会話ログに追記し、run のために構築される次の prompt がそれを携えます。各指示は、ある prompt が初めてそれを携えたときに `appliedAt` / `appliedAtStage` を記録し、run が先に落ち着いた場合は `missedAt` を記録します。`superagent_inject` は生きたサブ agent の受信箱を誘導し、その次の pre-step で取り込まれます。受領記録は受け入れからその取り込みまでの `latencyMs` を記録し、サブ agent が先に離れた場合は `missedReason` を記録します。Status は両方を表示するため、キューの指示とリアルタイムの指示が混同されることは決してありません。
- **レポートファイル。** 終端 run はレポートを `<stateDir>/reports/<runId>.md` に書き込み、原子的なリネームを使うため、結果には開いたり添付したりできるパスがあります。このディレクトリは内容が `*` の `.gitignore` を持ち、パスは `run.artifacts` に記録され status に表示されます。
- **サブタスク間の依存。** planner はサブタスクに id と `dependsOn` リストを与えられます。依存側は開始するのではなく待機（`waiting`）し、その prompt は完了した依存側のレポートを伴います。互いに独立したサブタスクは並行のままです。未知の参照は理由付きで `skipped` となり、失敗は下流のすべてをスキップして完了として報告することはなく、循環はサブタスクが1つでも始まる前に計画を却下します。Status とレポートは待機と実行を分けて表示します。

## 権限と監査

run の周りには2つの独立した層があります。**ポリシー**はある操作が起こり得るかどうかを決め、**監査トレース**は何が決められ、その後何が起きたかを記録します。トレースは観察のみを行うため、デフォルトで有効です。ポリシーは存在するまで何も変えず、プラグイン自身が起こす動作をより厳しく締めることしかできません。

### ポリシー

[docs/policy.example.json](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/policy.example.json) を `<stateDir>/policy.json` にコピーするか、`policyFile` で別のファイルを指定します。ルールはこの順序でマッチングします：

1. `paths.deny` / `commands.deny` パターン -> `deny`（deny は常に優先）；
2. 明示的な `paths.allow` / `commands.allow` エントリ -> `allow`；
3. `confirm.actions` に列挙されたアクション種別 -> `confirm`；
4. run の `runs.<id>.level`、なければ `defaultLevel`。

`confirm` を押しのける allow エントリ、または run ごとの `deny` は `meta.relaxedFrom` の記録を伴うため、人がポリシーがどこで緩められたかを常に見分けられます。相対パスパターンは任意のディレクトリ境界でマッチングします（`src/**` は `/anywhere/repo/src/a.js` をカバー）が、末尾だけ同じ兄弟パス（`xsrc/a.js`）にはマッチしません。`*` を含まないコマンドエントリはトークン全体のプレフィックスです（`git status` は `git status --short` を許可し、`git statusx` は許可しません）。複合行（`git status && curl ...`）は決してプレフィックスによって `confirm` 以上に引き上げられることはありません。

`policy.json` は `//`、`#`、`/* */` コメントを含められます。パターンの問題はファイル、行、列付きで報告されます：

```
policy.json: 1 problem in the permission policy
  policy.json:3:19 [defaultLevel] must be one of allow | confirm | deny
      "defaultLevel": "maybe",
                      ^
```

読み取れない、または無効なポリシーは**フェイルクローズ**します。管理対象の操作は拒否され、`superagent_audit` が問題を表示します。拒否された start または resume は状態が変わる前に拒否されます。`confirm` で止められたものは次の呼び出しで `approve_policy: true` を必要とし、その承認は `approved` イベントとして書き込まれ、止められたイベントを名指しします。承認が `deny` を解除することはできません。

### 監査

`<stateDir>/audit/audit.jsonl`、イベントごとに1つの JSON オブジェクト：

```json
{"v":1,"id":"evt_...","at":"2026-11-15T10:04:11.238Z","runId":"20261115T100400-ab12cd34","subtaskId":"subtask-2","actor":"session:9f3c","kind":"path.write","action":"path.write","target":"C:/work/app/src/db.js","decision":"allow","result":"ok","durationMs":4,"rule":"paths.allow[0]","source":"policy","meta":{"relaxedFrom":"confirm","reason":"..."}}
```

各イベントは run、サブタスク、actor、タイムスタンプ、判定、結果、チェック所要時間を伴います。より高レイヤは `tool.call` と `command.exec` イベントを追加することがあります。プラグイン自身が起こすものは：`run.start`、`run.resume`、`run.cancel`、`run.finish`、`attention`、ポリシー拒否時の `blocked`、人が止められた操作を解放したときの `approved` です。

プロセス内の追記は直列化され、プロセス間は `wx` ロックファイルで守られ、各イベントは1回の追記で完結するため、同時に終了した2つの worker が行を混ぜることはありません。クラッシュで残った末尾の断片は `torn` として報告されスキップされ、破損した行は `invalid` として数えられ、残りを覆い隠すことはありません。

`superagent_audit` は run、サブタスク、kind、decision、result、対象テキスト、時間窓で読み取れます。`format: "jsonl"` または `format: "csv"` を使うと、納品可能なファイル（デフォルトは `<stateDir>/audit/audit-export-<time>.<ext>`）を書き出し、パスを返します。`format: "status"` はホスト統合状態を返し、`run_id` を指定すると対応するセッションのメタデータのみの observability スナップショットも返します。

パス/コマンドセーフガードは、監査層がそのルールを知らなくても接続できます：`createAuditor({ dir, policyFile }).attachGuard(request => ({ decision, reason }))`。セーフガードはポリシーが生み出す判定をより厳しくすることしかできません。例外を投げるセーフガードはブロックとみなされます。`{ blocked, rule, reason }` を返すセーフガード、つまりツール呼び出しセーフガードがもともと生み出す形状も同様に理解されます。

## 実行間のメモリ

run は意図的に分離されています。planner も worker も白紙から始まります。ノートブックがなければ、各 run は前回すでに終わった作業を繰り返し、同じ落とし穴に再びはまります。プラグインは2種類の異なるものを保存しますが、そのうち保存されるのは1種類だけです：

1. **何が起きたか** は計画時に run ストアから導出されます。直近6回の run がそれぞれ1行にレンダリングされます（日付、状態、完了したサブタスク数、goal、run id）。何もコピーされないため、run 記録とずれることはありません。
2. **何を学んだか** は小さく整理されたノートブックです。決定、落とし穴、次のステップ、そしてどの作業が委譲されたか。aggregator はそれをフェンス付きの `memory` ブロックで返し、このブロックはユーザーが見る前にレポートから削除されます。ブロックを生成しない run は何も書きません。プラグインがノートをでっち上げることは決してありません。

**ストレージ。** `<stateDir>/memory/<scope>.jsonl`、1行に1つの JSON オブジェクト。1行の構造は `{v,id,ts,key,kind,text,runId,status}` です。`key` は短い slug（`deploy-target`）、`kind` は `decision`、`pitfall`、`next`、`dispatch`、`note` のいずれかです。このディレクトリは内容が `*` の `.gitignore` を含むため、たとえ `stateDir` がリポジトリ内部を指していてもノートブックはコミットされません。またパッケージの `files` ホワイトリストにも入らないため、npm に公開されることは決してありません。

**いつ書くか。** 各 run につき一度、落ち着いたとき、しかもブロックを含むレポートを持つ終端 run に対してのみです。同じ run を再度落ち着かせる resume は no-op です。ストアが書き込み済みの run id を記録しているからです。書き込み失敗は run に記録され（`memoryWrite.reason`）、run を失敗させることは決してありません。

**いつ読むか。** 計画の前に、`superagent_start` 時に一度読み（`superagent_resume` 時にもう一度読みます。aggregator が再度実行されるからです）、組み立てられたコンテキストは `memory.digest` として run に存在し、planner と aggregator の prompt に注入され、`superagent_status` に要約表示されます。

**階層化。** 3つの scope を順に読みます：`rules`（プロジェクトルール）、`profile`（ユーザー嗜好）、そして `memoryScope`（以前の run が学んだこと）。最初の2つは `superagent_memory` で整理され、run によって書き込まれることは決してないため、ルールがモデルの観察で上書きされることはありません。各層は prompt 内でラベル付けされ、それぞれ境界が設けられ、run 上の `memory.scopes` がどれを読んだかを列挙します。

**サイズ。** 各ノートは脱敏後に最大400文字です。1つの prompt は最大 `memoryDigestEntries` 件のノート、合計 `memoryDigestChars` 文字以内、さらに1行の run サマリー6件を見て、全体のハード上限は2600文字です。ある書き込みがファイルを `memoryMaxEntries` 件、400行、または 128 KB 以上に押し上げる場合、ファイルは圧縮され、圧縮は最新の `memoryMaxEntries` 件を保持します。コンテキストは run の数に応じて増えることはありません。

**並行性。** プロセス内では、同じ scope への書き込みは直列化されます。プロセス間では、各バッチが1回の小さな `write` 追記として行われ（ファイル全体の読み-変更-書きはしません）、圧縮はロックファイルを取り、一時ファイルから置き換え、強制終了されたプロセスが残した切り詰められた最終行はスキップされます。同時に終了した2つの run が互いのノートを上書きすることはありません。行の順序は異なることがありますが、マージはタイムスタンプに基づき、位置に基づくことは決してありません。

**検索。** `superagent_memory` の `action: "search"` は `query` キーワードと正確な `tags` でノートを順位付けし、最新のものだけを返すことはありません。planner の要約も同じ順位付けを run の goal に対して使います。そのため数週間前の関連ノートもマッチすれば prompt に入り、無関係なノートが予算を圧迫することはありません。ノートは設定時に `tags` を持てます。

**訂正。** 同じ key の更新ノートは古いものを置き換えます。明示的な `forget` は墓碑を書き込みます。`memoryMaxAgeDays` より古いノートは注入されなくなり、次の圧縮時に破棄されます。各ノートは年齢を表示し、要約もこれらのノートが古くなっている可能性があり検証が必要であることをモデルに伝えるため、誤った結論は永続的な偏見になるのではなく、後続の run によって覆すことができます。

**プライバシー。** デフォルトではノートはリポジトリの外（`$DSH_HOME/state/superagent/memory`）に書かれます。保存前に、プラグインは API key 形状（`sk-…`、`Bearer …`、`ghp_…`、`AKIA…`）、長い hex/base64 文字列、メールアドレス、絶対ホームディレクトリパスを脱敏します。ノートは1行に押しつぶされ、上限が設けられます。aggregator は鍵、顧客データ、レポート自体を記録しないよう指示されます。`stateDir` がインストール済みパッケージ内にある場合、公開リスクを冒すのではなくメモリを無効にします。`stateDir` をリポジトリに向けても、ネストされた `.gitignore` により、これらのファイルはデフォルトの `git add` から隠れたままです。

### ユーザープロファイル

上記のノートブックは「前回の run がこのタスクについて何を学んだか」に答えます。第二のストアは別の問いに答えます——「この人は誰で、何を望み、以前なぜそう選んだのか」——そしてそれは無関係なタスクより長く生き残る必要があるため、個別に保存され、個別に読み込まれます。デフォルトで有効（`memoryUserProfile: true`）で、`<stateDir>/user-memory` にあります。不要な場合は `memoryUserProfile: false` で無効にできます。run ノートブックの動作は以前と完全に同じです。

- **3つのカテゴリ、3つのファイル。** `fact`（技術スタックや環境などの永続的な技術的背景）、`preference`（ユーザーが仕事をどう進めてほしいか）、そして `decision`（何を選び、何を却下し、なぜか、どう取り消すか）。検索は一度に1つのカテゴリのファイルだけを開くため、ある事実が単に単語が一致しただけで嗜好として返されることはありません。
- **決定には理由が必須。** 理由のない決定は次の run に何も教えないため、理由は記録の一部であり、各要約行の一部でもあります。理由のない「X を選んだ」は拒否されます。
- **読み書き。** `layer: "user"` と `category` を持つ `superagent_memory` はプロファイル記録を列挙、検索、追加、訂正、忘却できます。planner の prompt はマッチした記録の短い要約を、カテゴリでラベル付けして受け取り、文字予算はノートブックと同じです。
- **忘却は削除。** マッチした行はロック下で削除され、ファイルは置き換えられ、墓碑は残りません。そのため後続の検索が値を漏らすことはありえません。忘却は key、run id、または時間範囲を名指しする必要があるため、理由のない「全部忘れて」がプロファイル全体を誤って消すことはありません。
- **プライバシー。** 各記録は書き込み前に脱敏されます：資格情報、メール、電話番号、ホームディレクトリパス内のユーザー名。プロファイルは `<stateDir>/user-memory` にあり、ノートブックと同じネストされた `.gitignore` を持ち、パッケージの `files` ホワイトリストには決して入りません。

## リポジトリ ontology と RepoWiki

プラグインは現在のワークスペースをローカルで照会可能なリポジトリ知識グラフに変えます。有料モデルを呼ばず、ソースも変更しません。タスクを初めて実行するときに自動スキャンし、その後はファイルの指紋に基づいて増分更新します。

- **モジュール ontology。** ソースディレクトリ、エントリファイル、import/require 関係からモジュール境界を識別し、`depends_on` と `related_to` のグラフを形成します。
- **11種類のナレッジカード。** 各モジュールには概要、アーキテクチャ設計、技術スタック、コーディング規約、セットアップとコマンド、設定システム、依存管理、ログシステム、エラーハンドリング、ビルドシステム、フロントエンドスタイルがあります。証拠がない場合は明示的に「未検出」と書きます。
- **6ページのリポジトリドキュメント。** プロジェクト概要、アーキテクチャ概観、モジュール一覧、依存関係、コーディング規約、セットアップとコマンド。Mermaid アーキテクチャ図を含められます。
- **出所を検証可能。** 各カードは実際のファイルと行番号の参照を伴い、検索結果はスニペットと出所を表示し、モデルの自己申告を事実として扱いません。
- **人手による関係。** パネルで `depends_on` / `related_to` を補足でき、再スキャンしても人手の関係は保持されます。

入口は **その他 → リポジトリ知識** です。先に `superagent_help` を呼んでから `superagent_repo_wiki(action=generate|status|list|read|query|link|unlink)` を使うこともできます。デフォルトは `repoWiki.autoContext: true` で、タスク実行前に関連モジュール知識が planner/worker のコンテキストに注入されます。これをオフにしても手動の照会には影響しません。

スキャン結果は `<stateDir>/repo-wiki/` に書かれ、`.git`、`node_modules`、ビルド成果物、`.env`、鍵ファイル、バイナリファイルを無視し、シンボリックリンクを追跡しません。スキャンにはファイル数、バイト数、深さの上限があり、超過時は UI と知識グラフに明確に切り詰めのマークが付きます。

## 観察とレポート

![run レポートのプレビュー](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-preview.jpg?raw=true)

_40回の実際のホスト run からレンダリングされたレポートの冒頭。完全なページ——タイムライン、スイムレーン図、呼び出しとコストの曲線、失敗の注釈、run テーブル——は [docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html) にあります。_

パッケージには運用ツールが5つ含まれ、セッションを必要とせず、ランタイム依存も増やしません。`watch`、`report`、`archive`、`sync` はツールと同じ永続 run ファイルを読み、`doctor` はインストール自体を検査します。

profile にインストールされたコピーから実行します：

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/watch.js"                          # live panel, Ctrl-C to stop
node "$PKG/bin/report.js" --out report.html       # self-contained HTML page
```

profile のリンカが bin リンクを作成した場合（npm は作成します）、同じコマンドは `node_modules/.bin/dsh-superagent-watch`、`node_modules/.bin/dsh-superagent-report`、そして `node_modules/.bin/dsh-superagent-doctor` です。

`watch`、`report`、`archive` はすべて `--state-dir <path>` を受け付け、デフォルトは `$DSH_HOME/state/superagent` です。プラグイン設定でカスタムの `stateDir` を設定している場合はそれを渡してください。

**`watch`** は代替スクリーン上で各 run を1行に描画します。id、状態、使用済み呼び出し数と上限、経過時間、今何をしているか、そして親セッションです。Ctrl-C、SIGTERM、またはパイプのクローズでカーソルを復元します。状態変化は即座に再描画され、アイドルパネルは毎秒小さなファイルを1つ読むだけです。同時に生きている run は番号付きサイドバーを共有するため、並行作業は無関係な行ではなく1つのグループに見えます。待機中の行はまず空き枠を占めている run を表示し、次にキュー位置を表示します。狭いセルは右から切り詰められ、占有者こそが操作可能な情報だからです。`--once` は単一フレームのプレーンテキストを表示し、[docs/e2e/transcripts/watch-panel.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/watch-panel.log) がキャプチャしているのはこれで、40回の実際の run から来ています。

**`report`** は記録された run を1つの HTML ファイルにレンダリングします。インライン CSS、インライン SVG、スクリプト、フォント、画像、ネットワーク接続を含みません。タイムライン（各 run の開始、終了、導出された計画/実行/マージ段階）、スイムレーン図（レーン数はピーク並行数に等しい）、累積モデル呼び出しとコストの曲線、失敗、キャンセル、中断の明確な注釈、そして run テーブルがあります。各 worker のリトライチェーンとそれが run の実時間に占める割合は結果の隣に列挙されるため、高コストで不安定なサブタスクが最終的な失敗だけでなく見えるようになります。[docs/report-sample.html](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/report-sample.html) はホスト e2e の40-run レポートで、直接開けば何も要求しません。そして [docs/e2e/transcripts/report-cli.log](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e/transcripts/report-cli.log) はコマンド自体と、外部参照ゼロの監査を記録しています。

**`doctor`** はホストより前に「インストールはされたのに、なぜ何も動かないのか？」に答えます。読み取り専用で、インストールもマウントも profile の変更も行いません。チェックごとに1ブロックです——インポートされたファイル対 `files` ホワイトリスト、宣言されたファイル対ディスクの実状、インストールされたコピー対同バージョンの公開 tarball、profile の bundle 登録、そして登録された13のツール——各失敗の後にはそれを修正できるコマンドが続きます。

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/doctor.js" --profile web
node "$PKG/bin/doctor.js" --profile web --offline   # skip the registry hash check
```

チェックが失敗しなければ終了コードは `0`、1つ失敗すれば `1` なので、デプロイのゲートに使えます。`npm test` が実行するパッケージングガードは [`scripts/check-pack.mjs`](scripts/check-pack.mjs) と同じです。エントリポイントから到達可能な各ファイルは `npm pack --dry-run` に現れなければならず、これこそが 0.9.x バージョンに欠けていたチェックです。

これらのツールはいずれもインストール経路ではありません。プラグインは `dsh plugin add` でインストールし、`npm i -g` は決して使いません。

**`archive`** は4番目のツールです。終端 run をクリーンアップし、1つの run を自己完結したアーカイブとしてエクスポートまたはインポートします。[保持ポリシー](#保持ポリシー)と[アーカイブ](#アーカイブ)を参照。

## 複数マシン間での同じ状態ディレクトリの同期

サーバーもアカウントもありません。状態ディレクトリは単なるファイルの集まりなので、1つの git remote がそれを運べます。`dsh-superagent-sync` はそのディレクトリをリポジトリに変え、マシンローカルのファイルを除外し、`pull`、`push`、`status` を提供します。唯一の要件は `git` です。このコマンド自体に依存はありません。

```bash
PKG="${DSH_HOME:-$HOME/.dsh}/profiles/web/node_modules/@xiangyixie/teamlead"
node "$PKG/bin/sync.js" init git@github.com:me/superagent-state.git   # once per machine
node "$PKG/bin/sync.js" push                                          # after runs finish
node "$PKG/bin/sync.js" pull                                          # before starting work
node "$PKG/bin/sync.js" status
```

または `node_modules/.bin/dsh-superagent-sync` を使います。4つのサブコマンドはすべて `--state-dir <path>`（デフォルト `$DSH_HOME/state/superagent`）を受け付け、`--json` は生の結果を表示します。

**`init <remote>`** はリポジトリを作成し、`.gitignore` に管理ブロックを書き込み、`origin` を設定し、最初のコミットを行います。繰り返し実行すると、リモート URL とそのブロックを更新し、自分で追加したエントリには触れません。`~/.gitconfig` のないマシンはリポジトリローカルのコミット identity を得るため、最初のコミットがそれだけの理由で失敗することはありません。

**`pull`** は `origin` を取得してからマージします。未コミットのローカル変更はまず stash され（`stash@{0}`、件名 `dsh-sync auto-stash …`）、マージ後に再適用されるため、pull が編集を黙って上書きすることは決してありません。競合はマージを停止させ、両側の内容はファイルに残ります。パスが表示され、どちらかを選ぶことはなく、stash は未適用のまま1行の説明とともに残ります。

**`push`** はすべてをコミットし、現在のブランチをプッシュし、初回プッシュ時に upstream を設定します。拒否された push は報告され、強制も自動マージもされません。先に `pull` し、それが報告する問題を解決してから push します。

**`status`** は ahead/behind カウント、未コミットファイル、stash、決定待ちの競合パスを表示します。

### 何がローカルに残るか

`.owner`、`control.json`（bearer token）、`notifications.json`、`*.lock`、`*.cancel`、`*.corrupt-*`、`*.tmp`、`*.log`、そして `.env` / key 材料。知っておく価値のある唯一の例外はノートブックです。`memory/.gitignore` は通常単なる `*` で、すべてのノートをローカルに残してしまうため、`init` はこのデフォルトを `<scope>.jsonl` を許可するように書き換えます。カスタマイズしたファイルは変更されません。

### 衝突が起きたとき

run 記録は run ごとに1ファイル（`runs/<runId>.json`）なので、2台のマシンでの通常の並行作業——異なる run——が同じパスにぶつかることは決してありません。衝突には次のいずれかが必要です：

- 同じ run id が2台のマシンで書き込まれた：1台目の状態を pull する前に、2台目でそれを resume または cancel した；
- 同じメモリ scope が2台のマシンで追記された（`memory/<scope>.jsonl` は追記専用で、2つの異なる末尾が衝突する）；
- 同じ `reports/<runId>.md` が異なる内容で再生成された；
- `.gitignore` が2台のマシンで手作業で変更された。

run ファイルは競合マーカーが残っている限り有効な JSON ではないため、プラグインはマウント時にそれを `<runId>.json.corrupt-<ts>` として隔離します。ホストを起動する前に解決してください。残したい側を残し、`git add` して `git commit` します。

### なぜ近似と言うのか

- 2台のマシンが同じ瞬間に書き込むと衝突します。マージは停止し、あなたが決めます。あなたの背後でマージされることはありません。
- リアルタイム同期もマシン間ロックもありません。あるマシンは `pull` した後に初めて別のマシンの run を見て、`push` は別のマシンが今何をしているかを知りません。同時に1つのホストだけが1つの状態ディレクトリを使うようにしてください。
- key は配布されません。各マシンは依然として自分のモデル資格情報を必要とします。
- `keepRuns` のクリーンアップはファイルを削除しますが、削除が別のマシンに届くのは次の `pull` のときです。

## ローカル HTTP 経由の埋め込み

ツールはセッションを必要とします。別の UI やスクリプトが本パッケージをインポートせずに run を起動・観察したい場合は、`controlPort` を設定します：

```yaml
- id: superagent
  config:
    controlPort: 0     # off by default; 0 = OS picks a free loopback port
```

プラグインはその後 `<stateDir>/control.json` を書き出します。バインドされた URL とプロセスごとに1つの bearer token（パーミッション `0600`）を含み、`127.0.0.1` 上でのみ `GET /`、`GET /health`、`GET /runs`、`GET /runs/:id`、`POST /runs`、`POST /runs/:id/cancel`、`POST /runs/:id/resume` を提供します。各応答はそのツールが表示するのと同じテキストを伴います（ルートインデックスと `/health` は2つの例外で、それらは run ではなく socket を記述します）。各 run はツールが起動する run と同じクォータ、予算、ロック、復元フローを通ります。`POST /runs` は `session_id` がそのホスト内の生きたセッションであることを要求します。run にはそのサブ agent を導く実際の親 agent が必要だからです。

```bash
STATE="${DSH_HOME:-$HOME/.dsh}/state/superagent"
URL=$(node -e "console.log(require('$STATE/control.json').url)")
TOKEN=$(node -e "console.log(require('$STATE/control.json').token)")
curl -s -H "Authorization: Bearer $TOKEN" "$URL/runs"
```

完全な契約——ルート、エラー id、セキュリティモデル、ライフサイクル、クライアント例——は [docs/embedding.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/embedding.md) にあります。オプションで有効化され、ループバックのみで、リモートモードも認証なしモードもありません。

## 会話コンソール

`consolePort` はローカルページを追加し、偽のチャットや `superagent_start(goal)` フォームの見せかけではなく、**本物の Host Session** と対話できるようにします：

```yaml
- id: superagent
  config:
    consolePort: 0            # 0 = OS picks a free loopback port
    consoleRoot: /path/to/project
```

デスクトップのサイドバーの「スーパーエージェント」が固定の入口です。同じ入力欄で直接タスクを依頼し、進捗を尋ね、要求を補足できます。入力欄の横のワークスペースが新しいタスクの範囲を決めます。同じ入力欄でタスクと段階を説明するか、タスクカードの「段階要求を補足」で、その段階を担当する実行ラインにだけ要求を追加できます。まだ始まっていない段階は派遣時に受け取ります。タスク全体に共通する要求は明示的に説明するか、タスクカード下部の「要求を補足」をクリックします。タスクを展開すると、段階がどの前提結果を待っているか、各補足要求の受信範囲がわかります。

送信前に「最近の会話を引き継ぐ」をクリックすると、現在のワークスペースの直近10件のテキストメッセージのスナップショットだけを今回の新タスクに渡します。送信ごとに個別に選択し、タスクカードには持ち込んだ件数が表示されます。

「バッチリストを挿入」をクリックし、1行目に `/バッチ バッチ名`、以降の各行に1件の独立した作業を入力します。各バッチは最大 5,000 件まで登録でき、リクエストサイズの制限を受けます。各行に ` => 相対パス` を追加すると、プラグインがワークスペース内の非空の成果物を検証します。タスクカードはフィルタ、派遣の一時停止、再開、キャンセル、個別の再試行をサポートします。実行詳細の「受け入れ証拠」は機械検証の受領記録を表示し、モデルが判断した条件を明記します。

会話で「リリース準備をリリースと呼ぶ」や「リリースの公開方案を記録して：まず 10% カナリア」と言えます。後で「リリースはどこまで進んだ？」や「リリースの現在の方案」と尋ねると、スーパーエージェントは作業記録から直接答えます。タスクカードの「作業コンテキスト」は有効な別名と決定を列挙し、以降の派遣時に該当する決定を持ち込みます。正確な使い方には `/別名 タスク | 別名`、`/決定 別名 | トピック | 内容`、`/状態 別名`、`/方案 別名` があります。書き込み時に `| 7日` を追加でき、`/決定取消 別名 | トピック` または `/別名取消 タスク | 別名` で取り消せます。

完全な操作は [デスクトップ作業コンテキスト入門](docs/WORK-CONTEXT.zh.md) を参照してください。

判断が必要なときは「ToDo」を開き、完了した作業は「タスク」で検索して納品を確認できます。

新しい委託はそれぞれ Router によって独立したホスト実行セッションに派遣されます。受領記録、コンテキスト、タスクの帰属はプラグインの状態ディレクトリに保存され、再起動後も進捗を確認し、ToDo を続けて処理できます。「今後このプロジェクトはすべて……」でプロジェクトルールを明示し、「私の好みを覚えて……」で個人の長期嗜好を記録します。ワークスペースのルールはそのワークスペースの新タスクと一緒に派遣されます。

バインドされた URL とプロセスごとに新しく生成された token は `<stateDir>/console.json`（パーミッション `0600`）に書かれます。`http://127.0.0.1:<port>/?token=<token>` を一度開きます。ページは token を `sessionStorage` に保存し、アドレスバーから削除します。それがない場合、すべてのルート（イベントストリームを含む）が `401` を返し、非ループバックの `Host` ヘッダを持つすべてのリクエストが `403` を返します。

初回使用時、ページの「初回使用ウィザード」が順に進みます：環境チェック → API key の検証（実際にエンドポイントへリクエストし、通過して初めて何かを書き込む）→ profile patch のプレビューと保存 → 一時ディレクトリで実際の trial run を1回実行。保存のたびにロールバック可能な patch バックアップが残され（直近10回を保持）、鍵はホストの資格情報ストアにのみ渡され、patch には参照だけが残ります。ウィザードは自分自身の2つのエントリ（`llm-pi-ai`、`agent-default-model`）だけを変更し、他の行とコメントはそのままにします。ホストがウィザードインターフェイスを提供しない場合、ボタンは本ホストでは未対応であることを説明し、入力しても無意味なフォームを出すことはありません。

バックグラウンド派遣にはホストが `sessionController` と利用可能なモデルをマウントしている必要があります。作業ラインの質問とツール承認はコンソールに表示されます。デスクトップのタスクパネルはワークスペースをまたぐ「ToDo」入口を提供します。

### この会話で使えるツール

コンソールセッションは作成時に独自のツールリストを持ちません。マウントされたホスト agent preset がマウントするもの、つまり Web アプリ自身のセッションが受け取るのと同じセットをマウントします。プラグインは会話ツールを登録もフィルタもせず、唯一適用できるフィルタはサブ agent 呼び出し用のオプションの `guard` です。実際のリストを見るには、ページがホストに `ctx.tools.definitions(agent)` を要求し、「このセッションがマウントしたツール」の下に表示します。ホストが列挙できない場合、ページは固定リストを出力するのではなくその旨を説明します。profile のデフォルト以外の preset が欲しい場合、`consolePreset` が `agentPreset` を `sessionController.create()` に渡します。

ブラウザとデスクトップの制御はここでは実装されていません。それらは `feat/runtime-control` に由来し、そのブランチがホストレベルの `browser_*` と `desktop_*` ツールを登録します。これらのツールは他のホストツールと同様にコンソールセッションから見えます。そのブランチのないビルドでは、ページはそれらを「未マウント」として報告します。どちらのブランチも3D ツールを含みません。preset に `bash` または `pwsh` がある場合、ヘッドレス Blender をそれを通じて駆動できます（`blender --background --python`）。これはコンソールがもともと到達できるスクリプト化された経路です。

## ワークスペースパネル

`workbenchPort` はあるディレクトリ上にローカルで IDE 形状のパネルを追加します。独自のファイルツリー、エディタ、diff プレビュー、run 変更ビューを持ち、何もホストプロキシを経由しません。

```bash
npx dsh-superagent-workbench --root /path/to/project --port 8787
```

同じサーバーはホスト内部でも実行でき、Runs ビューがプラグインの状態ディレクトリに接続されます：

```yaml
- id: superagent
  config:
    workbenchPort: 0          # off by default; 0 = OS picks a free loopback port
    workbenchRoot: /path/to/project
```

独立コマンドは同じページを提供し、その run 状態のデフォルトは `<root>/.dsh-workbench` です。`--state-dir <plugin state directory>` を渡すと既存の run を読めます。どちらの形式も、あなたが要求するまで socket を開きません。

バインドされた URL とプロセスごとに新しく生成された token は `<stateDir>/workbench.json`（パーミッション `0600`）に書かれます。`http://127.0.0.1:<port>/?token=<token>` を一度開きます。ページは token を `sessionStorage` に保存し、アドレスバーから削除します。token がない場合、すべてのルートが `401` を返します。

パネルは `workbenchRoot` 下の通常のテキストファイルを列挙、読み取り、編集できます。絶対パス、`..` トラバーサル、ルート外を指すシンボリックリンク、プラグイン状態ディレクトリ、バイナリファイル、512 KB を超えるファイルを拒否します。保存時にエディタが読んだハッシュと mtime を送信します。ディスク上のいずれかが変わっていれば、別プロセスの作業を上書きするのではなく、保存は `external-change` として拒否されます。保存確認の前に、ページは統一 diff を表示します。

`workbenchPort` が有効なとき、プラグインは各 run が変更したファイルをその run の JSON 記録（`run.changes`）に記録し、Runs ビューが後でこれらのファイルと `git HEAD` に対する diff を表示できるようにします。

## タスクボード

`boardPort` は run 記録を読みたくない人向けのページを追加します。各サブタスクは1枚のカードで、人が介入する必要のあるものはすべて1つの受信箱に集まり、4つの内蔵テンプレートはフォームに記入するだけで起動できます。

```yaml
- id: superagent
  config:
    boardPort: 0              # デフォルトはオフ；0 は空きループバックポートを OS に選ばせる
    boardRoot: /path/to/project
```

`<stateDir>/board.json` にある URL（パーミッション `0600`）を開くか、`http://127.0.0.1:<port>/?token=<token>` を使います。ページは token をブラウザに保存し、アドレスバーから削除します。token がない場合、すべてのルートとイベントストリームが `401` を返し、`Host` がループバックでない場合は `403` を返します。イベントストリームの最初のフレームは完全なスナップショットなので、ページを更新したり切断後に再接続したりしても、ディスク上の run 記録からボードが復元され、空白のままになることはありません。

**ボード。** 各サブタスクに1枚のカード：状態、試行回数、所要時間、tokens、コスト、依存関係、そして実行されなかった場合にどの依存で止まったか。各カードは個別にキャンセルまたは再実行できます。`cancelSubtask` はそのサブ agent だけを中止し、run の残りは通常どおり続行し、それに依存するサブタスクは `not started because w2 was cancelled` でスキップされます。`rerunSubtask` はそのサブタスクだけ（およびそれだけを理由にスキップされた下流）をリセットしてから run を再開します。完了済みの兄弟タスクは影響を受けません。残りの作業がすべてキャンセルされた場合、run は `failed` ではなく `cancelled` で終了します。

**受信箱。** planner の `needsInput` の質問、成果物の受け入れ待ち（`unverified`）、能力の欠如、権限確認、人が見る必要のあるブラウザ確認、中断された run がここに集まります。各項目は何が起きたか、なぜあなたが必要か、どんな選択肢があるか、回答後にどうなるかを説明します。回答は `superagent_answer` と同じ `orchestrator.answer` 経路を通り、actor は run の帰属セッションで、監査には誰が何を答えたかが記録されます。ToDo がない場合、ページは空の列を残すのではなく「現在あなたが処理すべきことはありません」と表示します。

**テンプレート。** `bugfix-verify`、`review-fix`、`docs-examples`、`research-report` の4つのテンプレートはフォームです：用途、記入するパラメータ、予想されるサブタスク数。送信するとテンプレートが展開され、ボード自身が永続化した Host Session で run を起動し、そのボードへジャンプします。

**エラーは人の言葉で。** 能力プリチェックで止められた、計画が解析不能、成果物の欠落や型不一致、サンドボックスによる書き込み拒否、`spawn EPERM`、モデルやエンドポイント利用不可、予算やタイムアウトの枯渇、定期スケジュールの owner セッションが存在しない——それぞれが1つの日本語の説明と1つのアクション（再試行、再実行、設定を開く、診断情報をコピー）に対応します。生のスタックは「元のエラー（技術者向け）」の下に折りたたまれます。

ボードは run を決して占有しません。ホストを通じて run の `parentSessionId` を解決し、ツール呼び出しと同じ一連の orchestrator メソッドを呼び出します。`sessionController` がない場合でも、すべての run を列挙し、ボタンが使えない理由を日本語で説明します。偽の会話や agent をでっち上げることはありません。

## 状態と回復

1つの run に1つのファイル：`$DSH_HOME/state/superagent/runs/<runId>.json`。一時ファイルとリネームで書き出されるため、保存中に kill されても半端に書かれた run が残ることはありません。状態には `queued`、`planning`、`running`、`aggregating`、`completed`、`partial`、`failed`、`cancelled`、`interrupted` があります。空きを待っている run の状態も `queued` ですが、`queue.waiting: true` とキュー内の位置を伴います。アクティブではなく、`maxActiveRuns` に計上されません。

マウント時に、プラグインは run に**生きた owner がいない**場合（以下を参照）にのみそれを `interrupted` とマークし、飛行中のサブタスクを `pending` にリセットします。その後 `superagent_resume` は未完了部分だけを再実行します。planner の計画は再利用されるため、resume された run が計画に二度費用を払うことはありません。

1つの状態ディレクトリを2つの profile や2台のマシンが共有できます。そのため復元は本プロセスのメモリだけで判断することは決してありません。owner がまだ生きている run——ハートビートが新しく、ローカル pid が生きており、または生きたプロセスがそのロックを保持している——はそのまま残り、cancel マーカーも同様です。2つのプロセスが同じ run を書き換えると、生きたサブ agent が費用を使い続けているのにファイルは `interrupted` と言い、その後の resume が同じサブタスクを二度実行してしまいます。

resume の排他性も同じ理由です。`superagent_resume` は `superagent_start` と同じ直列ゲートを取り、`<runId>.lock` を占有し（原子的に作成）、生きた owner がいる run を拒否し、`parentSessionId` のセッション以外からの呼び出しも拒否します。`maxActiveRuns` には計上されません。resume は既存の作業を完了させるものなので、クォータが満杯でも決して妨げられません。`force`（ツール）または `force` / `override_quota`（HTTP）は互換性のために引き続き受け付けられますが、何も変えません。

run の隣にはさらに3つの付属ファイルがあります：

| ファイル | 意味 |
| --- | --- |
| `<runId>.cancel` | あるプロセスがキャンセルを要求しました。owner は毎秒ポーリングして自分のサブ agent を停止します。run 終了時に削除されます。 |
| `<runId>.lock` | この run のスケジュールを許可されたプロセス。`wx` で作成されるため、ちょうど1つのプロセスが勝ちます。ローカルの死んだ pid が残したロックは即座に解除され、生きたローカル pid はどれだけ長く保持しても保持され、別のマシンからのロックは pid を検査できないため10分を超えると解除されます。 |
| `<runId>.json.corrupt-<ts>` | 状態ファイルが有効な JSON ではなく、削除ではなく脇に移されました。`superagent_list` はその run をスキップし、id とともにこのパスを報告します。 |
| `<anchor>/.superagent/worktrees/<runId>/w<n>/` | `workspaceIsolation` 有効時の worker の git worktree。サンドボックスが書き込みを許可するよう、ホストのセッションディレクトリ内（ホストがリポジトリ内で起動していればリポジトリ）に固定され、無視されるため `git status` に現れることは決してありません。ブランチのマージが完了したか変更が生じなかった後に削除され、競合はユーザーがマージするために保持されます。 |

run のファイルが破損しても、他のものは壊れません。他の run は通常どおり列挙され、新しい run の起動も通常どおり機能します。`.corrupt-` ファイルを確認してから削除してください。まったく読めないファイル（パーミッション、開いているファイルが多すぎる、ディスク満杯）は、未知の run として表示されるのではなく、ありのままに報告されます。

### 孤児 run とアクティブ run クォータ

run はその状態がアクティブである間 `maxActiveRuns` に計上されます。それを所有するプロセスが再起動なしに消えた場合、その run はそうでなければその枠を永遠に占めてしまいます。クォータチェックのたびに、プラグインはこの種の run を探して回収し、ルールは2つあります：

- **状態ディレクトリが本機に属する**（`.owner` に我々のホスト名がある）：ローカルの死んだ pid だけで十分です。それはプロセスがなくなった直接の証拠なので、ハートビートに関係なく次のマウントで即座に回収されます。生きた pid は、ハートビートが古くても回収を拒否できます。詰まったプロセスでも復帰できるからです。
- **ディレクトリが共有されている、または owner が不明**：pid は別のマシンのものかもしれないため無視し、ハートビートだけで判断します。ハートビートが90秒を超えると run は回収されます。ネットワーク共有や同期フォルダ上の状態ディレクトリがこれに該当します。

どちらの場合も、生きたローカルプロセスが保持するロックも回収を拒否でき、マウント時の復元はまったく同じルールを使います。誰かがまだ作業している可能性がある限り、run が書き換えられることは決してありません。

回収は決して静かに行われません。run は `interrupted` になり、その `reclaimed` フィールドが正確な根拠（`pid 1234 is not running and its heartbeat stopped at ...`、または `the state directory is shared with <host> ...`）を記録し、理由は `superagent_status` によって表示され、さらに1行がホストログに入ります。飛行中のサブタスクは `pending` になるため、`superagent_resume` がこの run を続行できます。

ハートビートは所有プロセスによって30秒ごとに更新されるため、健全な run が孤児と誤認されることは決してありません。

### ユーザーとの対話

ユーザーが何かを知る必要がある場合を除き、プラグインは静かです。これはこのドキュメントだけのルールではなく、コード内のルールです：

- **中断を許可：** run が終了して結果を納品した、run が失敗した、または run が途中で停止した（`partial`、`interrupted`）。ユーザー自身がキャンセルした run は決して通知されません。呼び出し元はすでに知っています。
- **決してプッシュしない：** 進捗、サブタスクの開始/終了、リトライ、メモリ書き込み。それらは run 記録、`superagent_status`、watch パネル、レポートページに残ります。ユーザーは見に行けますが、何かがポップアップすることはありません。
- **まず自己修復：** 各サブタスクには `attempts` 回の試行があり、一時的と思われる失敗（クォータ、レート制限、タイムアウト、5xx）にはさらに `autoResumeRounds` ラウンド、オプションで `childModelFallback` での実行が追加されます。依然として失敗するものだけが報告され、メッセージには何を試したかが説明されます。
- **ノイズに上限：** 1時間あたり最大 `maxNotificationsPerHour` 件の自発メッセージ。上限を超えた run はバッファされ、次のメッセージにサマリーとして折り込まれます。`superagent_list` は何件が待っているかを表示します。折り込みバッチを運ぶメッセージの配信に失敗した場合、バッチは次のメッセージに乗せるためバッファに残ります。3回連続で配信に失敗した後にのみ破棄されます。
- **すでに知っていることを尋ねない：** planner と aggregator はノートブックを受け取り、それを使うよう求められます。すでに保持している事実をユーザーに尋ねるのではなく。

`notifyOnComplete` は総スイッチです。次の2つのケースはもともと通知ではなく報告されます：

- 同じホストプロセス内の呼び出し元が `superagent_status` の中にいて、自分で終端レポートを受け取る場合（メッセージは送られず、重複ノイズを避けます）。*別の*プロセス内のポーラーはメッセージを抑制しません。run 終了の直前にタイムアウトする可能性があり、そうなると唯一の通知が失われてしまうからです；
- その run を所有するセッションがすでにない場合（ヘッドレスユーザーのセッションが閉じられた）：run は `notify.delivered = false` と理由を記録し、`superagent_status` は `notify: not delivered — ...` を表示し、`superagent_list` はその行を `(result not delivered to the session)` とマークします。レポートは常に `superagent_status` で読めます。

セッションの起床には上限（15 s）があり、ハートビートは終端状態が書き込まれるまで動き続けるため、遅い起床によって別のプロセスが生きた run を孤児と誤認することはありません。

### 保持ポリシー

デフォルトでは何も削除しません。`keepRuns` を日数に設定すると、マウント時にその日数より古い終端 run を削除します。アクティブな run は決して動かず、削除された id はログに記録され、対応する `reports/<runId>.md` 成果物は run と一緒に削除されます。`superagent_list` は現在のファイル数とサイズを表示するため、増加が問題になる前に見えます。

オンデマンドでクリーンアップするには、`dsh-superagent-archive prune` がまず計画し、次に削除します：

```bash
node "$PKG/bin/archive.js" prune --older-than 30                  # dry run
node "$PKG/bin/archive.js" prune --older-than 30 --status failed  # dry run, one status
node "$PKG/bin/archive.js" prune --older-than 30 --confirm        # delete
```

計画は各 run の id、状態、終了時刻、占有バイト数を表示し、サマリーは run、ファイル、バイトの合計を示します。`--confirm` がなければ何も削除されません。終端 run（`completed`、`partial`、`failed`、`cancelled`、`interrupted`）だけが候補になり得ます。まだアクティブな run、または `.lock` を別プロセスに保持されている run は、スキップとして列挙されそのまま残ります。ウィンドウ内の run、解析可能なタイムスタンプのない run、隔離された `*.corrupt-*` ファイルも同様に保持されます。

## アーカイブ

`archive export` は1つの run を、他の人がオフラインで開ける証憑に変えます。ホストもプラグインもネットワークも不要です：

```bash
node "$PKG/bin/archive.js" export <run-id> --out ./run-archive              # directory
node "$PKG/bin/archive.js" export <run-id> --out ./run.html --format html   # one page
node "$PKG/bin/archive.js" export <run-id> --out ./run.json --format bundle
```

ディレクトリには `README.md`（サマリー、マージ済みレポート、サブタスク表、ファイル索引）、`report.md`（markdown 形式のレポート）、`run.json`（完全な永続記録）、`subtasks/`（各サブタスクの markdown ページと JSON ファイル）、`guards.json` / `guards.md`（worker または aggregator が停止したすべての決定）、`usage.json`（各サブ agent の token 合計と、運用価格から生じたコスト）、そして `manifest.json`（アーカイブのメタデータ、サイズ、各ファイルの SHA-256）があります。`--format html` は同じ内容を自己完結した1ページとして書き、バンドルをその中に埋め込みます。`--format bundle` はその JSON だけを書きます。

`archive import <path>` は3形式のいずれかをローカルストレージに読み戻して閲覧できるようにし、run 記録とそのレポート成果物を復元します。決して上書きしません。ローカルに同じ id の run がすでにある場合、コマンドは何かを書く前に失敗して説明します。インポートされた run は終端状態なので、列挙も読み取りもできますが、resume されることは決してありません。

## 別プロセスからのキャンセル

run が別のホストプロセスによって起動されていても（web とヘッドレスの併存、または別のターミナル）、`superagent_cancel` は機能します。交差点は `.cancel` マーカーファイルで、共有メモリではありません：

1. 呼び出し元が `<runId>.cancel` を書く；
2. 所有プロセスが1秒以内に察知し、サブ agent の signal を abort し、それらの activation を解放し、`cancelled` を書く；
3. 呼び出し元は最大5秒待ってから、実際に何が起きたかを報告する。

owner が時間内に応答しない場合、返信は `cancelled` ではなく `cancel requested ... not confirmed` です。それは所有プロセスがなくなったか詰まったことを意味します。マーカーはディスクに残り、次のマウントが復元時に run を `cancelled` に変換します。このプロセスには socket、パイプ、Windows 名前付きパイプが一切関与しないため、すべてのプラットフォームで、共有状態ディレクトリをまたいでも同じように動作します。

実ホストでの実測：2つの worker が abort を無視するモデル呼び出しで眠っているとき、`superagent_cancel` は **1.99 s** 以内に `cancelled` を返し、状態ファイルはその瞬間から新しい spawn を受け付けなくなりました。*ホストプロセス*は自分の子セッションを待つため、終了するまでに依然として 22.8 s かかりました。その待機はホストの後片付けであり、プラグインの制御外です。インタラクティブなセッションではまったく気づきませんが、一度きりのヘッドレスターンでは、abort を無視するサブ agent が戻るまで cancel が「固まった」ように見えるのはこのためです。

## トラブルシューティング

| 表示されるもの | 意味 | 対処 |
| --- | --- | --- |
| `superagent_*` ツールが存在しない | bundle 行がマウントされていない、またはホストがプラグインの読み込みを拒否した。 | `--dump-config` を実行して `@xiangyixie/teamlead` ブロックを確認し、`dsh plugin --profile <p> add @xiangyixie/teamlead` で再インストールし、ホストログで `[dsh-superagent]` 行を探す。 |
| `Cannot find module .../lib/control.js`（または `watch.js` / `report.js` / `wizard.js`）、またはホストログの `[dsh-superagent] dsh-superagent failed to load because a file it imports is missing: ...` | その profile のコピーが不完全です。中断された `add` が壊れた展開結果を残します。0.14.3 以降のエントリは欠けているファイルを直接名指しします。公開パッケージが原因ではありません。各バージョンは34個すべての `lib/` ファイルを伴います。 | profile の `node_modules` 下のそのプラグインディレクトリ（スコープ付きの `@xiangyixie/teamlead`、または古い tarball インストールが残したスコープなしの `dsh-superagent`）を削除し、同じ `add` コマンドでバージョン番号を付けて再インストールする。手作業でファイルをコピーしない。 |
| `[error] the model provider rejected the API key` | ホストを起動したプロセスに key 環境変数がない。 | `DEEPSEEK_API_KEY`（デフォルトルート）またはあなたのルートが宣言する変数を export して `dsh` を再起動する。 |
| `MISSING_CREDENTIAL ... no API key for provider route "..."` | profile のルートに環境内の資格情報がない。 | そのルートに対応する環境変数を設定して再起動する。エラー行にルート名が書かれているので、それに従い、本文に従わない。 |
| `[error] the subagent service is unavailable` | profile に `subagents` サービスがなく、プラグインが spawn するものがない。 | base bundle ベースの profile（原版イメージの `web` または `headless`）を使うか、その profile に subagent プラグインを追加する。 |
| `error: subagent provider "..." cannot enforce maxSubagentDepth` | そのルートのサブ agent バックエンドが委譲深さを制限できない。 | `provider: spawn` を維持するか、バックエンド自身の制限を受け入れる場合は `maxSubagentDepth: provider-managed` を設定する。 |
| `error: the Windows file sandbox could not start a child process` | ホストサンドボックスのランチャが失敗した（`windows-acl-run: ...`）。あなたの goal や key の問題ではない。サブタスクは1回再試行される。 | この run を再試行する。繰り返す場合はホストを再起動するか、profile で Windows ACL サンドボックスを無効にしてから `diagnose-windows-sandbox-acl` スキルを実行する。 |
| `error: the run was not started because the active-run limit is already in use` | `maxActiveRuns` が満杯（その状態ディレクトリを共有する他の profile の run を含む）で、この起動がキューを要求していない（またはキュー自体も満杯）。 | `queue: true` で再試行する、待つ、1つキャンセルする、または `maxActiveRuns` / `maxQueuedRuns` を上げる。 |
| `error: the run stopped because it reached its spending cap` | `maxModelCallsPerRun` または `maxTokensPerRun` に達した。 | 既存の部分レポートを読み、設定で上限を上げ、`superagent_resume` で新しい上限のまま続行する。 |
| `usage: not recorded` | run は終了したが、子セッションログを一切読めなかった（`sessions` ディレクトリが移動された、またはこの run が記録機能より前に作成された）。 | 古い run に直せるものはない。新しい run は使用量を記録する。run がまだアクティブな場合、この行は記録がまだ完了していないことを意味する。 |
| `usage note: N child session log(s) could not be read` | 一部の使用量が読めず、token 数字は下限。呼び出し予算にはこれらのサブ agent も依然として計上されている。 | `$DSH_HOME/sessions` が存在し、ホストプロセスが読めることを確認する。 |
| `cost: not computed — no price configured for X` | そのモデルが `pricing` テーブルにない。 | `pricing["provider/model"]` の下に100万 token あたりの価格を追加し、id は `usage:` 行からコピーする。 |
| `cost: at least ... (no price for X)` | 一部のサブ agent が未価格のモデルを使った。 | 同上。その数字は価格設定済みの部分だけをカバーする。 |
| `[error] a saved run file is damaged` | ある状態ファイルが切り詰められているか、無効な JSON。 | バイトは `<runId>.json.corrupt-<ts>` に保存されている。確認して削除する。 |
| `cancel requested ... not confirmed` | 所有プロセスが 5 s 以内に確認しなかった。 | `superagent_status` を確認する。owner がすでにいない場合はホストを再起動して復元で run を `cancelled` にマークし、続行したい場合は `superagent_resume` する。 |
| `[error] ... still owned by a live process` | 別の profile がこの run を実行中で、ここで resume すると作業が二度行われる。 | 完了するまで待つか、先に `superagent_cancel` する。 |
| `missing or wrong bearer token`（HTTP 401） | 埋め込み側が前回のホスト起動時の token を使ったか、間違った状態ディレクトリのディスカバリファイルを読んだ。 | `<stateDir>/control.json` から `token` を読み直す。起動ごとに再生成される。そのファイルを UTF-8 で読む。 |
| `the request did not name a live session`（HTTP 409） | `POST /runs` または `/resume` 呼び出しに `session_id` がない、またはセッションがすでに閉じている。 | そのホストプロセスで開いているセッション id を渡す。所有すべきセッションから発起する。 |
| ホストログの `[dsh-superagent] control plane is not listening` | `controlPort` が使用中、値が不正、または状態ディレクトリが書き込み不可。 | `controlPort: 0` を使う、ポートを解放する、状態ディレクトリを直す、またはこのキーを削除する。どちらの場合もツールは通常どおり機能する。 |

自身が失敗したツール呼び出しは3行を返します：`[error]` の説明、`hint:` の次のステップ、そして `detail:` のホストメッセージそのまま（何も隠しません）。*受け入れられた後*に失敗した run はそのレポートを保持し、run ブロックに `error:`（`failed` の場合はさらに `hint:` の行）を表示します。

## 既知の制限

- サブ agent は本プラグインによって分離されません。ホストの資格情報とファイルシステムで実行され、ホスト自身が適用するサンドボックスポリシーに拘束されます。
- run はホストプロセス内で生きます。プロセスを kill するとそのサブ agent が停止し、run は次のマウントで `interrupted` になります。
- 別プロセスからのキャンセルは協調的です。所有プロセスがまだ動いていることに依存します。詰まったプロセスは次のマウント時、またはハートビートが期限切れになりクォータが回収されるときにしかクリーンアップできません。
- 計画は1回のモデル呼び出しです。返信に解析可能な `{"subtasks":[...]}` オブジェクトがなければ、run は1つのサブタスクに退化し、`plan.mode = "degraded"` とマークされます。
- 成功したサブタスクが1つだけの場合は集約をスキップし（レポートはそのサブタスクのテキストに goal タイトルを加えたもの）、aggregator が失敗したか予算が尽きた場合は決定論的なマージに戻ります。
- 保持ポリシーはオプションで有効化され（`keepRuns`）、デフォルトの状態は蓄積します。各サブタスクは最大 32 KB、さらに run ごとのレポートがあります。`archive prune` は終端 run をオンデマンドで削除し、`--confirm` がなければ演習にすぎません。
- HTTP 埋め込み面はループバックのみ、オプションで有効化、token 認証が必要です。リモートに公開することはできず、MCP server もありません。同じユーザーとして動くローカルプロセスは token を読めます。これは run ファイルを書けることと同じ信頼境界です。
- マシン間同期はサービスではなく git リポジトリです。オフラインファースト、衝突時は停止して無衝突ではなく、リアルタイムチャネルもなく、マシン間で資格情報を運ぶこともありません。2台のマシンが同時に1つの状態ディレクトリに書く場合、依然としてそれらの間で `pull` が必要です。

## 命名

パッケージは `@xiangyixie/teamlead` として公開されています。npm にはすでに `dsh-super-agent` があり、スコープなしの名前と近すぎるため、プロジェクト名を変えるのではなくスコープで名前を確保しています。ツール名は変わりません：`superagent_*`（`superagent_memory` は 0.10 で増分的に追加されました）。初期の作業名は `dsh-longhaul`、ツールプレフィックスは `longhaul_*` でした。一度も公開されていないため、古い名前はどこにも存在せず、エイリアス層もありません。`longhaul_start` を呼ぶ古いスニペットを見つけたら、プレフィックスを置き換えるだけで十分です。パラメータは変わっていません。

## 開発

```bash
npm test        # node:test, fake store and fake child spawner, no network
npm pack        # inspect what would ship
```

「リリース可能」とは何かをチェック可能な行として書いたものが [docs/DONE.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/DONE.md) にあり、その大部分の項目が指す実際のホスト実行記録は [docs/e2e-2026-11-14.md](https://github.com/LittleChenLiya/dsh-superagent/blob/main/docs/e2e-2026-11-14.md) にあります。

コードレイアウト：`lib/index.js`（プラグイン、ツール schema、run フォーマット）、`lib/orchestrator.js`（順序付け、リトライ、予算、キャンセル、resume）、`lib/store.js`（原子的な run ファイル、キャンセルマーカー、隔離）、`lib/errors.js`（読みやすいエラーテキスト）、`lib/usage.js`（セッションログ解析）、`lib/control.js`（オプションのローカル HTTP インターフェイス）。

## ライセンス

MIT。Copyright (c) 2026 Admire (LittleChenLiya)；[LICENSE](LICENSE) を参照。

npm スコープ `@xiangyixie` と GitHub アカウント `LittleChenLiya` は同一の著者です。
