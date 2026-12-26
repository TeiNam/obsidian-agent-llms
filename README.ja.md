<div align="center">

# Agent LLMs

**自分のノートを根拠に答え、書き換える前に確認するObsidianのAIアシスタント**

[![CI](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml/badge.svg)](https://github.com/TeiNam/obsidian-agent-llms/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/TeiNam/obsidian-agent-llms)](https://github.com/TeiNam/obsidian-agent-llms/releases)
[![Obsidian](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FTeiNam%2Fobsidian-agent-llms%2Fmain%2Fmanifest.json&query=%24.minAppVersion&prefix=v&suffix=%2B&label=Obsidian&logo=obsidian&logoColor=white&color=7C3AED)](https://community.obsidian.md/plugins/agent-llms)
[![License](https://img.shields.io/github/license/TeiNam/obsidian-agent-llms)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Amazon Bedrock](https://img.shields.io/badge/Amazon_Bedrock-FF9900)
![Google Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?logo=googlegemini&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991)
![Ollama](https://img.shields.io/badge/Ollama-000000?logo=ollama&logoColor=white)

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/teinam)

[クイックスタート](#クイックスタート) · [使い方ガイド](docs/guide-ja.md) · [プライバシー](#プライバシーとネットワーク使用) · [プラグインページ](https://community.obsidian.md/plugins/agent-llms) · [変更履歴（韓国語）](CHANGELOG.md)

[English](README.md) · [한국어](README.ko.md) · **日本語**

<img src="docs/assets/demo.gif" alt="サイドバーでバックアップの決定内容を尋ねると、アシスタントが保管庫のノートを根拠にリンク付きで答える。タスクの追加を頼むと変更内容を先に示し、Execute を押したあとで開いているノートにタスクが加わる" width="800">

</div>

Agent LLMsは、Obsidianにチャットのサイドバーを追加します。ボルトを検索して読み、根拠にしたノートを示し、頼めばノートも編集します。
答えがすでにボルトのどこかにある人、そのノートの送信先を自分で選びたい人のためのプラグインです。Amazon Bedrock、Google Gemini、OpenAI、自分のパソコンのOllamaサーバーから選べます。

## できること

- **答えを確かめられる。** 意味、正確な語句、ノート間のリンクを組み合わせて検索します。回答にはノートのパスが付き、該当するノートがない引用には印が付きます。
- **チャットが勝手にノートを書き換えない。** 既定では、変更内容を先に見せて承認を待ちます。直近20件のAIの変更は、その後にファイルを自分で編集していなければ取り消せます。
- **モデルを選べる。** 設定で4つのバックエンドを切り替えられます。自分のパソコンのOllamaを使えば、チャットとインデックスのリクエストは外に出ません。
- **ノートがWikiに育つ。** 必要なときに有効にするSecond Brainが、トピックの要約、決定の一覧、知識の抜けのレポートを1つのフォルダに書きます。そこに自分で書き足した文章はそのまま残ります。
- **ボルトが片づく。** P.A.R.Aオーガナイザーがフォルダとノートの置き場所を提案し、チェックしたものだけを移動します。
- **PDF、画像、Webページも扱える。** ボルト内のPDFを読み、添付ファイルを受け取り、Webページを要約ノートとして保存します。
- **PCとモバイルで使える。** チャット、検索、編集はどちらでも動きます。ローカルMCPサーバーはPC専用です。

## クイックスタート

Obsidian **1.13.2以降**とAIバックエンドが1つ必要です。プラグインは無料ですが、バックエンドの利用料がかかる場合があります。

| バックエンド | 必要なもの | 請求元 |
|---|---|---|
| Amazon Bedrock | AWSアカウントと、Bedrock APIキーまたはAWSプロファイル（[セットアップガイド](docs/bedrock-setup-ja.md)） | AWS |
| Google Gemini | [Google AI Studio](https://aistudio.google.com/)のAPIキー | Google |
| OpenAI | APIキー、またはOpenAI互換サーバーのアドレスとキー | OpenAIまたはそのサーバー |
| Ollama | チャットモデルと埋め込みモデルを入れた[Ollama](https://ollama.com/)サーバー | 自分のパソコンで動かすならなし |

1. Obsidianで**設定 → コミュニティプラグイン → 閲覧**を開き、**Agent LLMs**を検索してインストールし、有効化します。
2. **設定 → Agent LLMs**を開きます。最初は英語で表示されるので、**Language**で日本語を選び、Obsidianを再起動します。**AIバックエンド**を選んでキーかサーバーのアドレスを入力し、チャットモデルと埋め込みモデルを選びます。
3. コマンドパレットで**ボルトをインデックス**を実行します。埋め込みモデルに送るノートの数が表示され、確認を待ちます。
4. **アシスタントを開く**を実行し、自分が書いたことを尋ねます。例: `ノートから、バックアップ計画をどう決めたか探して`

右サイドバーに回答がリアルタイムで表示され、根拠にしたノートのパスも一緒に出ます。

<details>
<summary>BRATまたは手動でインストールする</summary>

**BRAT**: [BRAT](https://github.com/TfTHacker/obsidian42-brat)をインストールし、設定に`https://github.com/TeiNam/obsidian-agent-llms`を追加してから、プラグインを有効化します。

**手動**: [最新リリース](https://github.com/TeiNam/obsidian-agent-llms/releases/latest)から`main.js`、`styles.css`、`manifest.json`をダウンロードしてボルトの`.obsidian/plugins/agent-llms/`に置き、**設定 → コミュニティプラグイン**で有効化します。

以前のプラグインID `ai-assistant`（0.4.0より前）を使っていた場合は、先に[以前のバージョンからのアップグレード](docs/guide-ja.md#以前のバージョンからのアップグレード)を読んでください。

</details>

## 依頼が処理される流れ

<div align="center">

<img src="docs/assets/workflow.ja.svg" alt="サイドバーで依頼すると、AIモデルが必要なものを判断します。自分の記録についての質問ならボルトのノートを探して読み、一般的な質問ならすぐに結果を書きます。ノートを変更する結果なら、自分で承認または拒否します。承認すると取り消し用の控えを残してノートを変更し、拒否すると変更しません。最後に、根拠ノートのパスが付いた回答を確認します。" width="800">

</div>

1つの回答で、この流れを最大10回まで繰り返します。MCPツールも同じように承認を求めます。**トピックを統合**のようにコマンドパレットから自分で実行したコマンドは、もう一度確認せずにWikiフォルダへ書き込みます。

## こんなふうに頼む

| 依頼 | 動作 |
|---|---|
| `今月のデイリーノートを要約して` | 日付でノートを探し、丸ごと読みます。1回で50件まで読みます |
| `statusがactiveで2026-12-01以降のノートは？` | フロントマターのプロパティで絞り込みます |
| `このやることを開いているノートに追加して` | 変更内容を見せ、承認すると書き込みます |
| `キャッシュに関する決定をWikiノートにまとめて` | 関連ノートを集めて1ページにします（Second Brainが必要） |

## プライバシーとネットワーク使用

分析や追跡の機能はありません。送信するもの、読み取るものは次のとおりです。

- **選んだAIバックエンドへ**: メッセージ、添付ファイル、アシスタントが読んだノートの内容を送ります。開いているノートは既定で添付され、**アクティブノートを自動添付**でオフにできます。インデックス時には、ノートと`.txt`、`.csv`、`.json`、`.html`ファイルのテキストを同じバックエンドの埋め込みモデルに送ります。
- **そのほかのアドレスへ**: クリップするWebページ、そして設定画面とアップデートのお知らせに出る支援ボタンの画像を配信する`cdn.buymeacoffee.com`に接続します。自分で追加したMCPサーバーは、独自に外部へ接続することがあります。
- **ボルトの外（PCのみ）**: AWSプロファイルを入力すると、AWS SDKが`~/.aws`を読み、そのプロファイルの`credential_process`を実行することがあります。0.8.0より前のバージョンがObsidianのアプリデータフォルダに保存したキーのファイルをボルトごとに1回読み、設定したMCPサーバーのコマンドを起動します。
- **キー**: AIバックエンドのキーはボルトではなく、Obsidianのキーチェーンに保管します。MCPサーバーの`env`に入れた値は、ボルトの`.obsidian/plugins/agent-llms/mcp.json`に平文で保存されます。

クリップボードと環境変数を含む一覧は、[ネットワーク使用とシステムアクセス](docs/privacy-ja.md)にあります。

## ドキュメント

- [使い方ガイド](docs/guide-ja.md): すべての機能、バックエンドごとの設定、推論強度、チャットがボルトを読む仕組み、MCPサーバー
- [Graph RAG & Second Brain](docs/second-brain-ja.md): 検索がノートを順位付けする仕組みとWikiツール
- [Bedrockセットアップ](docs/bedrock-setup-ja.md): キー、モデルアクセス、IAM権限
- [モバイル対応](docs/mobile-support.md)（韓国語のみ）

不具合や提案は[Issue](https://github.com/TeiNam/obsidian-agent-llms/issues)に投稿してください。

## ライセンス

[MIT](LICENSE)
