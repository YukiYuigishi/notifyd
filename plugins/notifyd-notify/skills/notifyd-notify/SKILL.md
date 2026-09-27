---
name: notifyd-notify
description: Send completion, failure, or action-needed notifications through a deployed notifyd endpoint, including multiline text, optional attachments and feedback buttons. Requires NOTIFYD_URL and NOTIFYD_API_TOKEN.
---

# notifyd 通知

ユーザーから依頼された完了・失敗・要対応の通知を、デプロイ済みのnotifydへ送る。送信の依頼がある場合に使い、単なる質問への回答や調査だけでは通知しない。デプロイ、Cloudflare設定、Secret登録はこのスキルの対象外。

## 設定と通知文

- 環境変数`NOTIFYD_URL`（ベースURL）と`NOTIFYD_API_TOKEN`（Bearerトークン）を使う。値は表示しない。未設定なら、設定済み環境ファイルの場所を尋ね、秘密値をチャットに貼らせない。
- 通知元はnotifydのトークンだけを使う。汎用の`API_KEY`やDiscordのBot Token・Webhook URLに置き換えない。既存のURL・Bearer認証・JSON形式をそのまま利用できる。
- 通知文はユーザーの言語に合わせる。日本語の依頼には日本語で、`title`は短い1行、`summary`は結果・検証・必要な操作を読みやすく改行する。例文の結果は実際に確認した内容へ置き換える。
- 必須項目は`status`、`project`、`title`。`status`は`success`（完了）、`needs_action`（要対応）、`failure`（失敗）、`info`（情報）のいずれか。省略可能な項目は必要なときだけ付ける。

## 日本語・改行付きの通知

`summary`のJSON文字列では`\n`が改行、`\n\n`が空行になる。`\\n`は文字としての「\n」であり、改行にはならない。引用符付きheredocでJSONを渡し、シェルの変数展開・コマンド置換を防ぐ。

```sh
: "${NOTIFYD_URL:?NOTIFYD_URL が未設定です}"
: "${NOTIFYD_API_TOKEN:?NOTIFYD_API_TOKEN が未設定です}"
curl -sS --fail --max-time 30 -o /dev/null -w '%{http_code}\n' \
  -X POST "${NOTIFYD_URL%/}/v1/notify" \
  -H "Authorization: Bearer ${NOTIFYD_API_TOKEN}" \
  -H 'Content-Type: application/json' \
  --data-binary @- <<'JSON'
{
  "status": "success",
  "project": "notifyd",
  "title": "デプロイと動作確認が完了しました",
  "summary": "本番への反映が完了しました。\n\n確認結果:\n- 通知送信: 成功\n- 添付送信: 成功\n\n追加の作業はありません。",
  "source": "codex"
}
JSON
```

動的な本文やファイル内容からJSONを作る場合は、`JSON.stringify`や`jq --arg`などのJSONシリアライザーを使う。実際の改行・引用符・バックスラッシュを手作業で置換したり、JSON文字列中へ生の改行を埋め込んだりしない。`summary`は最大4,000文字、`title`は240文字、JSON全体は16 KiBまで。

## 確認ボタン・メタデータ

- ユーザーの確認やコメントが必要な通知だけ、JSONへ`"feedback": true`を追加する。Bot送信とInteractionの設定済み環境に限り「確認」「フィードバック」ボタンが付く。Webhook環境では`422`。通常の完了通知では省略する。
- ボタンやフォームはDiscord上の表示を更新するだけ。ジョブの実行、エージェントへの返信転送、永続的な承認記録ではない。
- 関連リンクは`url`へHTTP(S) URLを指定する。任意の`metadata`には`environment`、`workflow`、`run_id`、`commit`のみ指定でき、各値は100文字以内の文字列。秘密情報は含めない。

## 添付が必要な場合

ユーザーが指定した、または依頼された成果物として送信が認められたファイルだけを添付する。以下の`./report.txt`は実際の対象に置き換える。通知JSONは`payload`、ファイルは繰り返し可能な`files`として送る。

```sh
curl -sS --fail --max-time 30 -o /dev/null -w '%{http_code}\n' \
  -X POST "${NOTIFYD_URL%/}/v1/notify" \
  -H "Authorization: Bearer ${NOTIFYD_API_TOKEN}" \
  --form-string 'payload={"status":"success","project":"notifyd","title":"検証レポートを添付しました","summary":"検証が完了しました。\n詳しい結果は添付をご確認ください。","source":"codex"}' \
  -F 'files=@./report.txt;type=text/plain'
```

multipartの`Content-Type`はcurlに任せる。添付は最大3個、1個5 MiB、合計10 MiB、リクエスト全体11 MiBまで。ファイル名は1–100文字で、パス区切り・制御文字は不可。

## 結果の扱い

成功はHTTP `204`。通知IDが必要ならレスポンスの`X-Notification-ID`を取得する。`401`は認証、`403`はproject権限、`413`はサイズ、`422`は入力や送信方式を確認する。`429`や`502`、通信失敗を成功扱いせず、無条件に再送しない。サーバー側の再試行があり、再送で通知が重複する可能性がある。

報告には送信結果と必要な対応だけを書く。環境変数の値、認証ヘッダー、秘密情報を含むコマンドはログや最終回答に出さない。
