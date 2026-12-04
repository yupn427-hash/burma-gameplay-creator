// Supabase client configuration is environment-driven for isolated staging builds.
// Production keeps its existing endpoint unless an explicit Vite environment is supplied.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';
import { brokeredPreviewStorage } from './previewAuthStorage';

const isStaging = import.meta.env.MODE === 'staging';
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ||
  (isStaging ? '' : 'https://aalstdbkwwvgqzbtshjd.supabase.co');
const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  (isStaging ? '' : 'sb_publishable_Z2jIJVtqYZaqOe3amB6KkA_CbBzzOa4');

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  throw new Error(
    isStaging
      ? 'Staging build requires VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.'
      : 'Supabase client configuration is missing.',
  );
}

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";

export const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    storage: brokeredPreviewStorage(),
    persistSession: true,
    autoRefreshToken: true,
  },
});
