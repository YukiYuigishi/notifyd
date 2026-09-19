---
name: notifyd-notify
description: Use when sending a concise completion, failure, or action-needed notification through a notifyd HTTP endpoint. Requires NOTIFYD_URL and NOTIFYD_API_TOKEN.
---

# notifyd notification

Use this skill only to call an already deployed notifyd endpoint. Deployment, Cloudflare configuration, and Secret provisioning belong to the repository-specific agent or deployment workflow.

Read these values from the process environment; never print them:

- `NOTIFYD_URL`: notifyd base URL, for example `https://notifyd.example.workers.dev`
- `NOTIFYD_API_TOKEN`: Bearer token accepted by notifyd

Send a concise JSON request with `curl`:

```sh
curl -sS -o /dev/null -w '%{http_code}\n' \
  -X POST "${NOTIFYD_URL}/v1/notify" \
  -H "Authorization: Bearer ${NOTIFYD_API_TOKEN}" \
  -H 'Content-Type: application/json' \
  -d '{
    "status": "success",
    "project": "<project>",
    "title": "<one-line title>",
    "summary": "<short summary>",
    "url": "<optional http(s) URL>",
    "source": "codex"
  }'
```

Required fields are `status`, `project`, and `title`. `status` must be one of `success`, `needs_action`, `failure`, or `info`. Omit optional fields when they do not add useful context. A successful request returns HTTP `204`.

Do not use a generic `API_KEY`: keep the notifyd token distinct from provider credentials and Cloudflare deployment credentials. Do not send `DISCORD_WEBHOOK_URL` to callers; it stays inside notifyd.

Report only the request result. Do not include either environment variable or other credentials in logs, command output, or the final response.
