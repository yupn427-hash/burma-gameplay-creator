import { redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getAiAdminStatus } from "@/lib/ai-admin.functions";

/**
 * Route guard for admin-only pages. The server re-checks admin membership
 * (bootstrap emails + ai_usage_admins) so non-admins never see the page shell;
 * server functions still enforce permissions independently.
 */
export async function requireAdminRoute(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw redirect({ to: "/auth" });
  let isAdmin: boolean;
  try {
    isAdmin = (await getAiAdminStatus({ data: { accessToken: data.session.access_token } })).isAdmin;
  } catch {
    isAdmin = false;
  }
  if (!isAdmin) throw redirect({ to: "/" });
}
