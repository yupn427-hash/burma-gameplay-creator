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
      ai_learning_memories: {
        Row: {
          confidence: number
          created_at: string
          embedding: string | null
          embedding_model: string | null
          embedding_updated_at: string | null
          evidence_count: number
          id: string
          is_active: boolean
          last_evidence_at: string
          last_used_at: string | null
          lesson: string
          lesson_hash: string | null
          source: string
          tags: string[]
          task: string
          updated_at: string
          usage_count: number
        }
        Insert: {
          confidence?: number
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          embedding_updated_at?: string | null
          evidence_count?: number
          id?: string
          is_active?: boolean
          last_evidence_at?: string
          last_used_at?: string | null
          lesson: string
          lesson_hash?: string | null
          source?: string
          tags?: string[]
          task: string
          updated_at?: string
          usage_count?: number
        }
        Update: {
          confidence?: number
          created_at?: string
          embedding?: string | null
          embedding_model?: string | null
          embedding_updated_at?: string | null
          evidence_count?: number
          id?: string
          is_active?: boolean
          last_evidence_at?: string
          last_used_at?: string | null
          lesson?: string
          lesson_hash?: string | null
          source?: string
          tags?: string[]
          task?: string
          updated_at?: string
          usage_count?: number
        }
        Relationships: []
      }
      ai_maintenance_runs: {
        Row: {
          critic_audited: number
          critic_batches: number
          critic_status: string
          duration_ms: number | null
          finished_at: string | null
          id: number
          optimizer_status: string
          optimizer_task_count: number
          optimizer_tasks: string[]
          scheduled_at: string | null
          started_at: string
          status: string
        }
        Insert: {
          critic_audited?: number
          critic_batches?: number
          critic_status?: string
          duration_ms?: number | null
          finished_at?: string | null
          id: number
          optimizer_status?: string
          optimizer_task_count?: number
          optimizer_tasks?: string[]
          scheduled_at?: string | null
          started_at?: string
          status: string
        }
        Update: {
          critic_audited?: number
          critic_batches?: number
          critic_status?: string
          duration_ms?: number | null
          finished_at?: string | null
          id?: number
          optimizer_status?: string
          optimizer_task_count?: number
          optimizer_tasks?: string[]
          scheduled_at?: string | null
          started_at?: string
          status?: string
        }
        Relationships: []
      }
      ai_prompt_active: {
        Row: {
          failure_count: number
          previous_version_id: string | null
          task: string
          updated_at: string
          version_id: string
        }
        Insert: {
          failure_count?: number
          previous_version_id?: string | null
          task: string
          updated_at?: string
          version_id: string
        }
        Update: {
          failure_count?: number
          previous_version_id?: string | null
          task?: string
          updated_at?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_prompt_active_previous_version_id_fkey"
            columns: ["previous_version_id"]
            isOneToOne: false
            referencedRelation: "ai_prompt_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_prompt_active_version_id_fkey"
            columns: ["version_id"]
            isOneToOne: false
            referencedRelation: "ai_prompt_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_prompt_feedback: {
        Row: {
          created_at: string
          feedback: string | null
          id: number
          rating: number
          task: string
        }
        Insert: {
          created_at?: string
          feedback?: string | null
          id: number
          rating: number
          task: string
        }
        Update: {
          created_at?: string
          feedback?: string | null
          id?: number
          rating?: number
          task?: string
        }
        Relationships: []
      }
      ai_prompt_improvement_runs: {
        Row: {
          created_at: string
          details: Json
          id: number
          new_version: number | null
          old_version: number | null
          quality_score: number | null
          status: string
          task: string
        }
        Insert: {
          created_at?: string
          details?: Json
          id: number
          new_version?: number | null
          old_version?: number | null
          quality_score?: number | null
          status: string
          task: string
        }
        Update: {
          created_at?: string
          details?: Json
          id?: number
          new_version?: number | null
          old_version?: number | null
          quality_score?: number | null
          status?: string
          task?: string
        }
        Relationships: []
      }
      ai_prompt_versions: {
        Row: {
          activated_at: string | null
          created_at: string
          evaluation: Json
          id: string
          instructions: string
          quality_score: number
          status: string
          task: string
          version: number
        }
        Insert: {
          activated_at?: string | null
          created_at?: string
          evaluation?: Json
          id?: string
          instructions: string
          quality_score: number
          status?: string
          task: string
          version: number
        }
        Update: {
          activated_at?: string | null
          created_at?: string
          evaluation?: Json
          id?: string
          instructions?: string
          quality_score?: number
          status?: string
          task?: string
          version?: number
        }
        Relationships: []
      }
      ai_review_queue: {
        Row: {
          audit_result: Json | null
          audited_at: string | null
          created_at: string
          id: number
          review_payload: string | null
          status: string
          task: string
        }
        Insert: {
          audit_result?: Json | null
          audited_at?: string | null
          created_at?: string
          id: number
          review_payload?: string | null
          status?: string
          task: string
        }
        Update: {
          audit_result?: Json | null
          audited_at?: string | null
          created_at?: string
          id?: number
          review_payload?: string | null
          status?: string
          task?: string
        }
        Relationships: []
      }
      ai_usage_admins: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
        }
        Relationships: []
      }
      ai_usage_events: {
        Row: {
          created_at: string
          duration_ms: number
          id: number
          model: string
          output_tokens: number
          prompt_tokens: number
          provider: string
          status: string
          task: string
          thinking_tokens: number
          total_tokens: number
          user_email: string | null
          user_id: string | null
        }
        Insert: {
          created_at?: string
          duration_ms?: number
          id: number
          model: string
          output_tokens?: number
          prompt_tokens?: number
          provider?: string
          status?: string
          task: string
          thinking_tokens?: number
          total_tokens?: number
          user_email?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          duration_ms?: number
          id?: number
          model?: string
          output_tokens?: number
          prompt_tokens?: number
          provider?: string
          status?: string
          task?: string
          thinking_tokens?: number
          total_tokens?: number
          user_email?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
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
        Relationships: [
          {
            foreignKeyName: "profiles_id_fkey"
            columns: ["id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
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
