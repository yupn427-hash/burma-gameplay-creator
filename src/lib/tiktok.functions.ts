import { createServerFn } from "@tanstack/react-start";
import { tiktokEnv } from "./tiktok.server";

/** Reports configuration presence only; never returns credential values to the browser. */
export const getTikTokSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const env = tiktokEnv();
  return {
    clientKey: Boolean(env.TIKTOK_CLIENT_KEY),
    clientSecret: Boolean(env.TIKTOK_CLIENT_SECRET),
    redirectUri: Boolean(env.TIKTOK_REDIRECT_URI),
    sessionStorage: Boolean(env.TIKTOK_SESSIONS),
  };
});
