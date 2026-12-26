# ネットワーク使用とシステムアクセス

[← READMEに戻る](../README.ja.md)

[English](privacy-en.md) | [한국어](privacy-kr.md) | [日本語](privacy-ja.md)

プラグインが何を送信し、読み取り、実行するかを**1.1.1**を対象にまとめました。

## ネットワーク使用

このプラグインは以下の外部サービスにネットワークリクエストを送信します:

- **AWS Bedrock API** — Bedrockバックエンド使用時、チャット、埋め込み、モデルリスト取得のためにAWS Bedrockエンドポイントにリクエストを送信。具体的なリージョンエンドポイントは設定したAWSリージョンに依存(例: `bedrock-runtime.us-east-1.amazonaws.com`)。SSOプロファイルを使うと、AWS SDKが一時的な認証情報を得るためにIAM Identity Centerにもリクエストを送信
- **Google Gemini API** — Geminiバックエンド使用時、チャット、埋め込み、モデルリスト取得のために`generativelanguage.googleapis.com`にリクエストを送信
- **OpenAI API** — OpenAIバックエンド使用時、チャット、埋め込み、モデルリスト取得のために`https://api.openai.com/v1`または設定したOpenAI互換base URLにリクエストを送信
- **Ollama** — Ollamaバックエンド使用時、Ollamaサーバー(既定`http://localhost:11434`)にリクエストを送信。別の場所を指定しない限りローカル
- **Webクリッパー** — Webクリッパー機能使用時、要約のためにターゲットURLをfetch
- **MCPサーバー（PC専用）** — MCPサーバーが設定されている場合、stdioを介してローカルで生成されたMCPサーバープロセスと通信
- **支援バナー** — 設定画面、またはアップデート後に一度だけ表示されるお知らせを開くと`cdn.buymeacoffee.com`から支援ボタンの画像を読み込みます

サードパーティの分析や追跡サービスにデータは送信されません。

## システムアクセス

プロセス実行・ボルト外のファイルアクセス・MCP環境変数はPC専用です。APIキーはすべての端末でObsidianのキーチェーンに保管し、ボルト・クリップボードへのアクセスは共通です。MCPサーバー自体の権限は別途適用されます。

- **プロセス実行**(`child_process.spawn`) — 保存したMCP設定の起動・再接続時に、指定コマンドを`shell: false`で実行します。シェルは自動挿入しませんが、コマンドや引数のスクリプトを隔離するサンドボックスではありません。設定がなければ起動しません。停止から3秒経っても終了しない直接の子プロセスには強制終了シグナルを送ります。
- **ボルト外のファイルアクセス**(Node `fs`) — BedrockでAWSプロファイルを入力すると、AWS SDKが`~/.aws`からそのプロファイル(SSOキャッシュを含む)を読み取り、`credential_process`があればそのコマンドを実行します。以前のバージョンはAIバックエンドのキーをElectronの`userData`内の`agent-llms-credentials.json`に暗号化して保存していました。プラグインはこのファイルをボルトごとに一度だけ読み、キーをObsidianのキーチェーンへ移します。ファイルの変更や削除は行いません。旧プラグインIDの資格情報ファイルは、その前に同じディレクトリ内でコピーします。MCP実行ファイルの検索はNodeの`spawn`と`PATH`処理に任せます。
- **環境変数** — 既定では`PATH`、`HOME`、`USERPROFILE`、`APPDATA`、`LOCALAPPDATA`、`SYSTEMROOT`、`SYSTEMDRIVE`、`COMSPEC`、`PATHEXT`、`TMPDIR`、`TMP`、`TEMP`、`LANG`、`LC_ALL`、`LC_CTYPE`のみ継承し、サーバーごとの`env`で上書きします。他のトークンやランタイム設定は自動転送しません。明示的に渡した値の使用・送信はサーバーに依存します。
- **ボルト全体の列挙** — 検索、Graph RAG、Second Brain、ファイル選択にObsidianのファイル一覧APIを使います。索引作成ではノートと対応テキスト添付を分割し、**設定した埋め込みAPIへ送信**します。添付したファイル・ノートやツールで読んだ内容もモデルへのリクエストに含まれる場合があります。ローカルOllama以外の外部エンドポイントでは内容が端末外へ送られます。
- **クリップボード** — コピーボタンで書き込み、チャットへの貼り付け時に読み取ります。書き込み完了後に成功表示を出し、失敗時は通知します。

モバイルの動作と検証範囲は[モバイル対応ガイド（韓国語）](mobile-support.md)、以前の変更は[変更履歴](../CHANGELOG.md)を参照してください。

## リリースの検証

`0.7.6`以降のリリース資産にはGitHub artifact attestationが付きます。次のコマンドでこのリポジトリのソースからビルドされたことを確認できます。

```bash
gh attestation verify main.js --repo TeiNam/obsidian-agent-llms
```
