# TikTok API integration preparation

This app currently does not perform TikTok OAuth, read account analytics, or publish videos. The Settings page only checks whether the required environment variables exist; it never returns credential values to the browser.

## Required Cloudflare Worker variables

Add these in Cloudflare Workers > burma-gameplay-creator > Settings > Variables and Secrets:

- `TIKTOK_CLIENT_KEY` — TikTok Developer app client key.
- `TIKTOK_CLIENT_SECRET` — store as a Secret.
- `TIKTOK_REDIRECT_URI` — exact HTTPS callback URI registered in the TikTok Developer app.

Do not commit credentials or paste them into chat. A callback route must be implemented and deployed before configuring a production redirect URI; registering a URL does not create the endpoint.

## Products and scopes

For profile and public video data, the planned integration uses Login Kit and Display API. Request only approved scopes needed by the features, such as `user.info.basic`, `user.info.stats` (if approved), and `video.list`. TikTok requires app-level approval and each account owner must explicitly authorize access.

For publishing, add Content Posting API and request `video.publish` approval separately. Direct Post requires creator consent and compliance with TikTok's posting UX requirements. Unaudited clients are restricted to private-only visibility until TikTok completes the required audit.

## Implementation sequence

1. Register the app and enable Login Kit and the required API products.
2. Register the exact HTTPS redirect URI after the callback endpoint is implemented.
3. Implement OAuth state/CSRF validation and server-side authorization-code exchange.
4. Store access and refresh tokens securely per signed-in app user; never expose tokens to the browser.
5. Implement token refresh, disconnect/revoke, and account ownership checks.
6. Add Display API profile/video reads; add Content Posting only after explicit user consent and approval.
7. Test with an approved developer app before enabling the UI.

## Official references

- Login Kit Web: https://developers.tiktok.com/docs/en/login-kit-web
- Login Kit overview: https://developers.tiktok.com/docs/en/login-kit-overview
- Display API getting started: https://developers.tiktok.com/docs/en/display-api-get-started
- Scope reference: https://developers.tiktok.com/docs/en/tiktok-api-scopes
- Content Posting API: https://developers.tiktok.com/docs/en/content-posting-api-get-started