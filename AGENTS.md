<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

- All feature data goes through `src/lib/services.ts` (currently demo-only); replace bodies with server functions later so pages stay unchanged.
- Video previews are always 16:9 (`aspect-video` + `object-contain`); never crop or convert to 9:16.
- User data lives in Supabase tables (profiles, gameplay_analyses, saved_highlights, content_ideas) with owner-only RLS; videos go to private bucket `gameplay-videos` under `<user_id>/` folders.
- Signed-in-only pages live under `src/routes/_authenticated/` (client-only gate); demo feature pages stay public.
- AI text features call the Lovable AI Gateway via server functions in src/lib/ai.functions.ts (helper ai.server.ts); keys stay server-side.
