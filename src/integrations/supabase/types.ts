export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      content_ideas: {
        Row: {
          created_at: string
          game: string | null
          id: string
          idea: string
          is_used: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          game?: string | null
          id?: string
          idea: string
          is_used?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          game?: string | null
          id?: string
          idea?: string
          is_used?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "content_ideas_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      gameplay_analyses: {
        Row: {
          aspect_ratio: string
          created_at: string
          error: string | null
          game: string | null
          id: string
          kind: string
          result: Json | null
          status: string
          updated_at: string
          user_id: string
          video_name: string | null
          video_path: string | null
        }
        Insert: {
          aspect_ratio?: string
          created_at?: string
          error?: string | null
          game?: string | null
          id?: string
          kind?: string
          result?: Json | null
          status?: string
          updated_at?: string
          user_id: string
          video_name?: string | null
          video_path?: string | null
        }
        Update: {
          aspect_ratio?: string
          created_at?: string
          error?: string | null
          game?: string | null
          id?: string
          kind?: string
          result?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
          video_name?: string | null
          video_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gameplay_analyses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      posting_plans: {
        Row: {
          content_title: string | null; created_at: string | null; details: string;
          game_name: string | null; id: string; planned_date: string;
          planned_time: string; platform: string; reminder_minutes: number;
          status: string | null; user_id: string;
        }
        Insert: {
          content_title?: string | null; created_at?: string | null; details?: string;
          game_name?: string | null; id?: string; planned_date: string;
          planned_time?: string; platform?: string; reminder_minutes?: number;
          status?: string | null; user_id: string;
        }
        Update: {
          content_title?: string | null; created_at?: string | null; details?: string;
          game_name?: string | null; id?: string; planned_date?: string;
          planned_time?: string; platform?: string; reminder_minutes?: number;
          status?: string | null; user_id?: string;
        }
        Relationships: []
      }
      web_push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          timezone: string
          updated_at: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          channel_name: string | null
          created_at: string
          display_name: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          channel_name?: string | null
          created_at?: string
          display_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          channel_name?: string | null
          created_at?: string
          display_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      saved_highlights: {
        Row: {
          analysis_id: string | null
          aspect_ratio: string
          created_at: string
          end_seconds: number
          id: string
          score: number | null
          source: string
          start_seconds: number
          title: string
          updated_at: string
          user_id: string
          video_path: string | null
        }
        Insert: {
          analysis_id?: string | null
          aspect_ratio?: string
          created_at?: string
          end_seconds: number
          id?: string
          score?: number | null
          source?: string
          start_seconds: number
          title?: string
          updated_at?: string
          user_id: string
          video_path?: string | null
        }
        Update: {
          analysis_id?: string | null
          aspect_ratio?: string
          created_at?: string
          end_seconds?: number
          id?: string
          score?: number | null
          source?: string
          start_seconds?: number
          title?: string
          updated_at?: string
          user_id?: string
          video_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "saved_highlights_analysis_id_fkey"
            columns: ["analysis_id"]
            isOneToOne: false
            referencedRelation: "gameplay_analyses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_highlights_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tiktok_accounts: {
        Row: {
          created_at: string | null
          id: string
          profile_url: string | null
          user_id: string
          username: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          profile_url?: string | null
          user_id: string
          username: string
        }
        Update: {
          created_at?: string | null
          id?: string
          profile_url?: string | null
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      tiktok_video_stats: {
        Row: {
          account_id: string | null
          comments: number | null
          id: string
          likes: number | null
          recorded_at: string | null
          shares: number | null
          user_id: string
          video_url: string | null
          views: number | null
        }
        Insert: {
          account_id?: string | null
          comments?: number | null
          id?: string
          likes?: number | null
          recorded_at?: string | null
          shares?: number | null
          user_id: string
          video_url?: string | null
          views?: number | null
        }
        Update: {
          account_id?: string | null
          comments?: number | null
          id?: string
          likes?: number | null
          recorded_at?: string | null
          shares?: number | null
          user_id?: string
          video_url?: string | null
          views?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tiktok_video_stats_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "tiktok_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      video_reviews: {
        Row: {
          created_at: string | null
          id: string
          review_result: Json | null
          review_status: string | null
          user_id: string
          video_path: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          review_result?: Json | null
          review_status?: string | null
          user_id: string
          video_path: string
        }
        Update: {
          created_at?: string | null
          id?: string
          review_result?: Json | null
          review_status?: string | null
          user_id?: string
          video_path?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
