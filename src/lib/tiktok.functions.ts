import { createServerFn } from "@tanstack/react-start";

/** Reports configuration presence only; never returns credential values to the browser. */
export const getTikTokSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const env = process.env;
  return {
    clientKey: Boolean(env.TIKTOK_CLIENT_KEY),
    clientSecret: Boolean(env.TIKTOK_CLIENT_SECRET),
    redirectUri: Boolean(env.TIKTOK_REDIRECT_URI),
  };
});
