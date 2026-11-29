# Project operating rules

## Platform and deployment
- Cloudflare Workers is the production runtime and Cloudflare Builds is the deployment pipeline.
- Do not add Lovable AI Gateway or other Lovable runtime dependencies. AI generation must call the Gemini API directly from server-only code.
- Keep Gemini credentials and all other secrets in Cloudflare Worker Secrets. Never commit secret values or expose them to browser code.
- Keep Cloudflare runtime bindings and environment access server-side. Do not claim a deployment succeeded unless Cloudflare reports it.
- Preserve the existing Cloudflare build configuration unless a replacement has been verified to build and deploy successfully.

## Data and generated files
- Do not edit generated files or files whose headers say they are automatically generated.
- Do not add or edit Supabase migrations without an explicit task to change the database schema.
- User data remains in Supabase with owner-only access controls; videos remain in the private gameplay-videos bucket under user-specific folders.

## Product and code conventions
- Keep feature data access in src/lib/services.ts so pages can remain decoupled from integrations.
- Video previews remain 16:9 (aspect-video + object-contain); never crop or convert them to 9:16.
- AI keys stay server-side. Validate user input and never trust client-supplied user identity for authorization.
