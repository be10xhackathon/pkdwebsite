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
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      appointments: {
        Row: {
          appointment_date: string
          appointment_time: string
          appointment_type: string
          created_at: string
          department: string
          doctor_name: string
          id: string
          patient_name: string
          status: string
          updated_at: string
        }
        Insert: {
          appointment_date?: string
          appointment_time: string
          appointment_type: string
          created_at?: string
          department: string
          doctor_name: string
          id?: string
          patient_name: string
          status?: string
          updated_at?: string
        }
        Update: {
          appointment_date?: string
          appointment_time?: string
          appointment_type?: string
          created_at?: string
          department?: string
          doctor_name?: string
          id?: string
          patient_name?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      departments: {
        Row: {
          available: number
          beds: number
          created_at: string
          doctors: number
          head: string
          id: string
          name: string
          patients: number
          updated_at: string
        }
        Insert: {
          available?: number
          beds?: number
          created_at?: string
          doctors?: number
          head: string
          id?: string
          name: string
          patients?: number
          updated_at?: string
        }
        Update: {
          available?: number
          beds?: number
          created_at?: string
          doctors?: number
          head?: string
          id?: string
          name?: string
          patients?: number
          updated_at?: string
        }
        Relationships: []
      }
      doctors: {
        Row: {
          created_at: string
          dept: string
          email: string | null
          id: string
          initials: string
          name: string
          patients: number
          phone: string | null
          rating: number
          specialty: string
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          dept: string
          email?: string | null
          id?: string
          initials?: string
          name: string
          patients?: number
          phone?: string | null
          rating?: number
          specialty: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          dept?: string
          email?: string | null
          id?: string
          initials?: string
          name?: string
          patients?: number
          phone?: string | null
          rating?: number
          specialty?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      ipd_admissions: {
        Row: {
          admission_date: string
          age: number
          bed_number: string | null
          contact: string | null
          created_at: string
          department: string
          diagnosis: string | null
          expected_discharge: string | null
          gender: string
          id: string
          notes: string | null
          patient_id: string
          patient_name: string
          status: string
          treating_doctor: string
          updated_at: string
          ward: string
        }
        Insert: {
          admission_date?: string
          age: number
          bed_number?: string | null
          contact?: string | null
          created_at?: string
          department?: string
          diagnosis?: string | null
          expected_discharge?: string | null
          gender?: string
          id?: string
          notes?: string | null
          patient_id?: string
          patient_name: string
          status?: string
          treating_doctor: string
          updated_at?: string
          ward?: string
        }
        Update: {
          admission_date?: string
          age?: number
          bed_number?: string | null
          contact?: string | null
          created_at?: string
          department?: string
          diagnosis?: string | null
          expected_discharge?: string | null
          gender?: string
          id?: string
          notes?: string | null
          patient_id?: string
          patient_name?: string
          status?: string
          treating_doctor?: string
          updated_at?: string
          ward?: string
        }
        Relationships: []
      }
      patients: {
        Row: {
          age: number
          created_at: string
          department: string
          gender: string
          id: string
          initials: string
          name: string
          patient_code: string
          phone: string | null
          registered_date: string
          status: string
          updated_at: string
        }
        Insert: {
          age: number
          created_at?: string
          department: string
          gender?: string
          id?: string
          initials?: string
          name: string
          patient_code: string
          phone?: string | null
          registered_date?: string
          status?: string
          updated_at?: string
        }
        Update: {
          age?: number
          created_at?: string
          department?: string
          gender?: string
          id?: string
          initials?: string
          name?: string
          patient_code?: string
          phone?: string | null
          registered_date?: string
          status?: string
          updated_at?: string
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
