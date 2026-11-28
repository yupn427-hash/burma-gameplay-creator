# TikTok API integration

The app now includes a server-side TikTok Login Kit OAuth flow and Content Posting API inbox-draft upload endpoint. These endpoints are not ready to use until the Cloudflare bindings and secrets below are configured and the exact callback URI is registered in TikTok Developer Portal.

## TikTok Developer Portal

Add these products and scopes:
- Login Kit (Web)
- Content Posting API with Upload to TikTok enabled
- `user.info.basic`
- `video.upload`

Keep Direct Post disabled. This app uses the inbox upload flow: users receive a draft in TikTok and must review/edit/publish it themselves.

Register this exact Web Redirect URI in Login Kit:
`https://burma-gameplay-creator.yupn427.workers.dev/api/tiktok/callback`

The Website URL property should remain the verified app URL. The redirect URI is a separate setting.

## Cloudflare Worker configuration

In Cloudflare Dashboard > Workers & Pages > burma-gameplay-creator:

1. Create a KV namespace (for example, `burma-gameplay-creator-tiktok-sessions`).
2. Open Settings > Bindings > Add > KV namespace.
3. Set the binding variable name to `TIKTOK_SESSIONS` and select the namespace.
4. Under Settings > Variables and Secrets, add:
   - `TIKTOK_CLIENT_KEY` — TikTok app Client Key.
   - `TIKTOK_CLIENT_SECRET` — add as an encrypted Secret, never as a plain variable.
   - `TIKTOK_REDIRECT_URI` — exact callback URI shown above.
   - `TIKTOK_SANDBOX_CLIENT_KEY` — Sandbox Client Key.
   - `TIKTOK_SANDBOX_CLIENT_SECRET` — Sandbox Client Secret; add as an encrypted Secret.
   - `TIKTOK_SANDBOX_REDIRECT_URI` — optional. If omitted, Sandbox uses `TIKTOK_REDIRECT_URI`; ensure that exact URI is also registered in the Sandbox Login Kit Web settings.
5. Redeploy the Worker after saving the binding and variables.

Do not commit credentials or paste secrets/tokens into chat. Keep Production and Sandbox keys/secrets separate; never put Sandbox credentials into the Production variables. The KV namespace stores OAuth state and per-browser session records; its contents are accessed only by Worker server routes.

## App endpoints

- `GET /api/tiktok/oauth` — starts Login Kit authorization with a one-time state token.
- `GET /api/tiktok/callback` — validates state, exchanges the authorization code server-side, fetches the basic profile, and stores tokens in KV.
- `GET /api/tiktok/status` — returns connection status and non-sensitive profile details only.
- `DELETE /api/tiktok/status` — revokes the token and clears the local session.
- `POST /api/tiktok/upload` — accepts MP4, MOV, or WebM up to 50 MB and sends it to TikTok as an inbox draft.

Access and refresh tokens remain in Cloudflare KV and are never returned to browser JavaScript. Access tokens are refreshed server-side and rotated refresh tokens replace the previous value.

## Test checklist

1. Confirm the Worker deployment includes the new routes and KV binding.
2. In Settings, choose Sandbox to test, or Production only after app approval.
3. Approve `user.info.basic` and `video.upload` using an account added as a Sandbox target user.
4. Confirm the connected TikTok display name appears in Settings.
5. Select a permitted test video and send it as a draft.
6. Open TikTok Inbox, review the draft, and complete posting manually.

A successful OAuth redirect or build does not prove that TikTok has approved the app or that posting is available in production. Sandbox is restricted and does not support public-video posting; use it for permitted integration tests until the Production app is approved.

## Official references

- Login Kit Web: https://developers.tiktok.com/docs/en/login-kit-web
- User access tokens: https://developers.tiktok.com/docs/en/oauth-user-access-token-management
- Content Posting API upload: https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video
- Media transfer guide: https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide
