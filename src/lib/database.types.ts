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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      admin_communication_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          scanned_at: string | null
          sender_id: string | null
          sender_side: string
          thread_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          scanned_at?: string | null
          sender_id?: string | null
          sender_side: string
          thread_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          scanned_at?: string | null
          sender_id?: string | null
          sender_side?: string
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "admin_communication_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_communication_messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "admin_communication_threads"
            referencedColumns: ["id"]
          },
        ]
      }
      form_contacts: {
        Row: {
          answers: Json
          created_at: string
          email: string
          form_name: string | null
          full_name: string | null
          id: string
          last_emailed_at: string | null
          source: string
          submitted_at: string | null
          unsubscribe_token: string
          unsubscribed_at: string | null
          updated_at: string
        }
        Insert: {
          answers?: Json
          created_at?: string
          email: string
          form_name?: string | null
          full_name?: string | null
          id?: string
          last_emailed_at?: string | null
          source?: string
          submitted_at?: string | null
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Update: {
          answers?: Json
          created_at?: string
          email?: string
          form_name?: string | null
          full_name?: string | null
          id?: string
          last_emailed_at?: string | null
          source?: string
          submitted_at?: string | null
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      outreach_campaigns: {
        Row: {
          audience: string
          body: string
          created_at: string
          created_by: string | null
          form_name: string | null
          id: string
          recipients: number
          subject: string
        }
        Insert: {
          audience: string
          body: string
          created_at?: string
          created_by?: string | null
          form_name?: string | null
          id?: string
          recipients?: number
          subject: string
        }
        Update: {
          audience?: string
          body?: string
          created_at?: string
          created_by?: string | null
          form_name?: string | null
          id?: string
          recipients?: number
          subject?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      admin_communication_threads: {
        Row: {
          admin_read_at: string | null
          created_at: string
          family_id: string
          family_read_at: string | null
          id: string
          student_id: string | null
          to_guardian: boolean
        }
        Insert: {
          admin_read_at?: string | null
          created_at?: string
          family_id: string
          family_read_at?: string | null
          id?: string
          student_id?: string | null
          to_guardian?: boolean
        }
        Update: {
          admin_read_at?: string | null
          created_at?: string
          family_id?: string
          family_read_at?: string | null
          id?: string
          student_id?: string | null
          to_guardian?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "admin_communication_threads_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admin_communication_threads_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      app_settings: {
        Row: {
          auto_verify_hours: boolean
          admin_emails: string[]
          consent_version: string
          id: boolean
          messaging_terms_version: string
          require_tutor_approval: boolean
          self_matching: boolean
          terms_version: string
          tutor_agreement_version: string
          tutor_requests: boolean
          updated_at: string
        }
        Insert: {
          auto_verify_hours?: boolean
          admin_emails?: string[]
          consent_version?: string
          id?: boolean
          messaging_terms_version?: string
          require_tutor_approval?: boolean
          self_matching?: boolean
          terms_version?: string
          tutor_agreement_version?: string
          tutor_requests?: boolean
          updated_at?: string
        }
        Update: {
          auto_verify_hours?: boolean
          admin_emails?: string[]
          consent_version?: string
          id?: boolean
          messaging_terms_version?: string
          require_tutor_approval?: boolean
          self_matching?: boolean
          terms_version?: string
          tutor_agreement_version?: string
          tutor_requests?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      assignments: {
        Row: {
          body: string
          created_at: string
          done_at: string | null
          due_on: string | null
          family_id: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          kind: string
          position: number
          removed_at: string | null
          repeat: string
          session_id: string | null
          student_id: string
          subject_id: string | null
          tutor_id: string
          updated_at: string
        }
        Insert: {
          body: string
          created_at?: string
          done_at?: string | null
          due_on?: string | null
          family_id: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind: string
          position?: number
          removed_at?: string | null
          repeat?: string
          session_id?: string | null
          student_id: string
          subject_id?: string | null
          tutor_id: string
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          done_at?: string | null
          due_on?: string | null
          family_id?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind?: string
          position?: number
          removed_at?: string | null
          repeat?: string
          session_id?: string | null
          student_id?: string
          subject_id?: string | null
          tutor_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          data: Json
          id: number
          target_id: string | null
          target_type: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          data?: Json
          id?: never
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          data?: Json
          id?: never
          target_id?: string | null
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_messages: {
        Row: {
          created_at: string
          email: string
          handled_at: string | null
          handled_by: string | null
          id: string
          ip_hash: string | null
          message: string
          name: string
          role: string | null
          status: string
          topic: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          ip_hash?: string | null
          message: string
          name: string
          role?: string | null
          status?: string
          topic: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          ip_hash?: string | null
          message?: string
          name?: string
          role?: string | null
          status?: string
          topic?: string
          user_id?: string | null
        }
        Relationships: []
      }
      consents: {
        Row: {
          ack_free_no_payment: boolean
          ack_incident_process: boolean
          ack_messaging_monitoring: boolean
          ack_no_recording: boolean
          ack_online_only: boolean
          ack_reachable: boolean
          family_id: string
          guardian_name: string
          guardian_phone: string | null
          guardian_relationship: string
          id: string
          method: string
          revoked_at: string | null
          signature: string
          signed_at: string
          student_id: string
          user_agent: string | null
          verification_note: string | null
          verification_status: string
          verified_at: string | null
          verified_by: string | null
          version: string
        }
        Insert: {
          ack_free_no_payment: boolean
          ack_incident_process: boolean
          ack_messaging_monitoring: boolean
          ack_no_recording: boolean
          ack_online_only: boolean
          ack_reachable: boolean
          family_id: string
          guardian_name: string
          guardian_phone?: string | null
          guardian_relationship: string
          id?: string
          method?: string
          revoked_at?: string | null
          signature: string
          signed_at?: string
          student_id: string
          user_agent?: string | null
          verification_note?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          version: string
        }
        Update: {
          ack_free_no_payment?: boolean
          ack_incident_process?: boolean
          ack_messaging_monitoring?: boolean
          ack_no_recording?: boolean
          ack_online_only?: boolean
          ack_reachable?: boolean
          family_id?: string
          guardian_name?: string
          guardian_phone?: string | null
          guardian_relationship?: string
          id?: string
          method?: string
          revoked_at?: string | null
          signature?: string
          signed_at?: string
          student_id?: string
          user_agent?: string | null
          verification_note?: string | null
          verification_status?: string
          verified_at?: string | null
          verified_by?: string | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "consents_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consents_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "consents_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      email_code_sends: {
        Row: {
          created_at: string
          email: string
          id: number
          ip: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: never
          ip?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: never
          ip?: string | null
        }
        Relationships: []
      }
      email_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          purpose: string
        }
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at: string
          purpose: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          purpose?: string
        }
        Relationships: []
      }
      email_outbox: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: number
          last_error: string | null
          locked_at: string | null
          payload: Json
          send_after: string
          sent_at: string | null
          status: Database["public"]["Enums"]["outbox_status"]
          template: string
          to_email: string
          to_name: string | null
        }
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: never
          last_error?: string | null
          locked_at?: string | null
          payload?: Json
          send_after?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["outbox_status"]
          template: string
          to_email: string
          to_name?: string | null
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: never
          last_error?: string | null
          locked_at?: string | null
          payload?: Json
          send_after?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["outbox_status"]
          template?: string
          to_email?: string
          to_name?: string | null
        }
        Relationships: []
      }
      guardians: {
        Row: {
          account_id: string
          created_at: string
          email: string
          id: string
          invite_count: number
          last_invited_at: string
          last_viewed_at: string | null
          name: string
          student_id: string
          token_expires_at: string
          token_hash: string
          updated_at: string
        }
        Insert: {
          account_id: string
          created_at?: string
          email: string
          id?: string
          invite_count?: number
          last_invited_at?: string
          last_viewed_at?: string | null
          name: string
          student_id: string
          token_expires_at: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          account_id?: string
          created_at?: string
          email?: string
          id?: string
          invite_count?: number
          last_invited_at?: string
          last_viewed_at?: string | null
          name?: string
          student_id?: string
          token_expires_at?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "guardians_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "guardians_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: true
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          admin_notes: string | null
          category: string
          created_at: string
          description: string
          id: string
          message_id: string | null
          reporter_id: string | null
          reporter_label: string | null
          reporter_role: Database["public"]["Enums"]["user_role"] | null
          resolved_at: string | null
          resolved_by: string | null
          session_id: string | null
          status: Database["public"]["Enums"]["incident_status"]
          student_id: string | null
          tutor_auto_paused: boolean
          tutor_id: string | null
          updated_at: string
        }
        Insert: {
          admin_notes?: string | null
          category: string
          created_at?: string
          description: string
          id?: string
          message_id?: string | null
          reporter_id?: string | null
          reporter_label?: string | null
          reporter_role?: Database["public"]["Enums"]["user_role"] | null
          resolved_at?: string | null
          resolved_by?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["incident_status"]
          student_id?: string | null
          tutor_auto_paused?: boolean
          tutor_id?: string | null
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          message_id?: string | null
          reporter_id?: string | null
          reporter_label?: string | null
          reporter_role?: Database["public"]["Enums"]["user_role"] | null
          resolved_at?: string | null
          resolved_by?: string | null
          session_id?: string | null
          status?: Database["public"]["Enums"]["incident_status"]
          student_id?: string | null
          tutor_auto_paused?: boolean
          tutor_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "incidents_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      interest_signups: {
        Row: {
          created_at: string
          email: string
          grade: number | null
          id: string
          ip_hash: string | null
          leave_token: string
          notified_at: string | null
          reason: string
          region: string | null
          subject_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          grade?: number | null
          id?: string
          ip_hash?: string | null
          leave_token?: string
          notified_at?: string | null
          reason: string
          region?: string | null
          subject_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          grade?: number | null
          id?: string
          ip_hash?: string | null
          leave_token?: string
          notified_at?: string | null
          reason?: string
          region?: string | null
          subject_id?: string | null
        }
        Relationships: []
      }
      instrument_waitlist: {
        Row: {
          created_at: string
          notified_at: string | null
          student_id: string
          subject_id: string
        }
        Insert: {
          created_at?: string
          notified_at?: string | null
          student_id: string
          subject_id: string
        }
        Update: {
          created_at?: string
          notified_at?: string | null
          student_id?: string
          subject_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "instrument_waitlist_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "instrument_waitlist_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      known_devices: {
        Row: {
          device_hash: string
          first_seen: string
          label: string
          last_seen: string
          user_id: string
        }
        Insert: {
          device_hash: string
          first_seen?: string
          label?: string
          last_seen?: string
          user_id: string
        }
        Update: {
          device_hash?: string
          first_seen?: string
          label?: string
          last_seen?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "known_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_series: {
        Row: {
          created_at: string
          family_id: string
          id: string
          student_id: string
          subject_id: string
          tutor_id: string
          weeks: number
        }
        Insert: {
          created_at?: string
          family_id: string
          id?: string
          student_id: string
          subject_id: string
          tutor_id: string
          weeks: number
        }
        Update: {
          created_at?: string
          family_id?: string
          id?: string
          student_id?: string
          subject_id?: string
          tutor_id?: string
          weeks?: number
        }
        Relationships: [
          {
            foreignKeyName: "lesson_series_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_series_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_series_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lesson_series_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      message_blocks: {
        Row: {
          body: string
          category: string
          created_at: string
          id: number
          reason: string
          rule: string
          sender_id: string | null
          side: string
          thread_id: string
        }
        Insert: {
          body: string
          category: string
          created_at?: string
          id?: never
          reason: string
          rule: string
          sender_id?: string | null
          side: string
          thread_id: string
        }
        Update: {
          body?: string
          category?: string
          created_at?: string
          id?: never
          reason?: string
          rule?: string
          sender_id?: string | null
          side?: string
          thread_id?: string
        }
        Relationships: []
      }
      message_templates: {
        Row: {
          audience: string
          body: string
          is_active: boolean
          key: string
          label: string
          sort_order: number
        }
        Insert: {
          audience: string
          body: string
          is_active?: boolean
          key: string
          label: string
          sort_order?: number
        }
        Update: {
          audience?: string
          body?: string
          is_active?: boolean
          key?: string
          label?: string
          sort_order?: number
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          created_at: string
          hidden_at: string | null
          hidden_by: string | null
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          scanned_at: string | null
          sender_id: string | null
          session_id: string | null
          template_key: string | null
          thread_id: string
        }
        Insert: {
          body: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind: Database["public"]["Enums"]["message_kind"]
          scanned_at?: string | null
          sender_id?: string | null
          session_id?: string | null
          template_key?: string | null
          thread_id: string
        }
        Update: {
          body?: string
          created_at?: string
          hidden_at?: string | null
          hidden_by?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["message_kind"]
          scanned_at?: string | null
          sender_id?: string | null
          session_id?: string | null
          template_key?: string | null
          thread_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_hidden_by_fkey"
            columns: ["hidden_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_template_key_fkey"
            columns: ["template_key"]
            isOneToOne: false
            referencedRelation: "message_templates"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "messages_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_flags: {
        Row: {
          author_id: string | null
          auto_actions: string[]
          category: string
          created_at: string
          evidence: Json
          excerpt: string | null
          id: number
          message_id: string | null
          review_note: string | null
          reviewed_at: string | null
          run_id: number | null
          score: number
          severity: string
          source_id: string
          source_type: string
          status: string
          thread_id: string | null
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          auto_actions?: string[]
          category: string
          created_at?: string
          evidence?: Json
          excerpt?: string | null
          id?: never
          message_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          run_id?: number | null
          score?: number
          severity: string
          source_id: string
          source_type: string
          status?: string
          thread_id?: string | null
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          auto_actions?: string[]
          category?: string
          created_at?: string
          evidence?: Json
          excerpt?: string | null
          id?: never
          message_id?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          run_id?: number | null
          score?: number
          severity?: string
          source_id?: string
          source_type?: string
          status?: string
          thread_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_flags_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_flags_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_flags_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "moderation_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_flags_thread_id_fkey"
            columns: ["thread_id"]
            isOneToOne: false
            referencedRelation: "threads"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_runs: {
        Row: {
          error: string | null
          finished_at: string | null
          flagged: number
          id: number
          scanned: number
          source: string
          started_at: string
        }
        Insert: {
          error?: string | null
          finished_at?: string | null
          flagged?: number
          id?: never
          scanned?: number
          source: string
          started_at?: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          flagged?: number
          id?: never
          scanned?: number
          source?: string
          started_at?: string
        }
        Relationships: []
      }
      parent_invites: {
        Row: {
          child_first_name: string
          created_at: string
          id: string
          ip_hash: string | null
          last_sent_at: string
          note: string | null
          parent_email: string | null
          send_count: number
          token_hash: string | null
        }
        Insert: {
          child_first_name: string
          created_at?: string
          id?: string
          ip_hash?: string | null
          last_sent_at?: string
          note?: string | null
          parent_email?: string | null
          send_count?: number
          token_hash?: string | null
        }
        Update: {
          child_first_name?: string
          created_at?: string
          id?: string
          ip_hash?: string | null
          last_sent_at?: string
          note?: string | null
          parent_email?: string | null
          send_count?: number
          token_hash?: string | null
        }
        Relationships: []
      }
      partners: {
        Row: {
          cause_description: string
          cause_title: string
          created_at: string
          donation_url: string | null
          id: string
          is_current: boolean
          name: string
          partnership_confirmed: boolean
          short_name: string | null
          updated_at: string
          website_url: string | null
        }
        Insert: {
          cause_description?: string
          cause_title: string
          created_at?: string
          donation_url?: string | null
          id?: string
          is_current?: boolean
          name: string
          partnership_confirmed?: boolean
          short_name?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          cause_description?: string
          cause_title?: string
          created_at?: string
          donation_url?: string | null
          id?: string
          is_current?: boolean
          name?: string
          partnership_confirmed?: boolean
          short_name?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      practice_checks: {
        Row: {
          assignment_id: string
          checked_at: string
          day: string
          family_id: string
          student_id: string
          tutor_id: string
        }
        Insert: {
          assignment_id: string
          checked_at?: string
          day: string
          family_id: string
          student_id: string
          tutor_id: string
        }
        Update: {
          assignment_id?: string
          checked_at?: string
          day?: string
          family_id?: string
          student_id?: string
          tutor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_checks_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_checks_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_checks_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_checks_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_kind: string | null
          adult_attested_at: string | null
          avatar_path: string | null
          created_at: string
          email: string
          email_notifications: boolean
          full_name: string
          id: string
          messaging_terms_accepted_at: string | null
          messaging_terms_version: string | null
          onboarded_at: string | null
          partner_id: string | null
          phone: string | null
          role: Database["public"]["Enums"]["user_role"]
          terms_accepted_at: string | null
          terms_version: string | null
          updated_at: string
          weekly_digest: boolean
        }
        Insert: {
          account_kind?: string | null
          adult_attested_at?: string | null
          avatar_path?: string | null
          created_at?: string
          email: string
          email_notifications?: boolean
          full_name?: string
          id: string
          messaging_terms_accepted_at?: string | null
          messaging_terms_version?: string | null
          onboarded_at?: string | null
          partner_id?: string | null
          phone?: string | null
          role: Database["public"]["Enums"]["user_role"]
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
          weekly_digest?: boolean
        }
        Update: {
          account_kind?: string | null
          adult_attested_at?: string | null
          avatar_path?: string | null
          created_at?: string
          email?: string
          email_notifications?: boolean
          full_name?: string
          id?: string
          messaging_terms_accepted_at?: string | null
          messaging_terms_version?: string | null
          onboarded_at?: string | null
          partner_id?: string | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          terms_accepted_at?: string | null
          terms_version?: string | null
          updated_at?: string
          weekly_digest?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "profiles_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          label: string | null
          last_sent_at: string | null
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          label?: string | null
          last_sent_at?: string | null
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          label?: string | null
          last_sent_at?: string | null
          p256dh?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      session_events: {
        Row: {
          actor_id: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["session_status"] | null
          id: number
          note: string | null
          session_id: string
          start_at: string | null
          to_status: Database["public"]["Enums"]["session_status"]
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["session_status"] | null
          id?: never
          note?: string | null
          session_id: string
          start_at?: string | null
          to_status: Database["public"]["Enums"]["session_status"]
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["session_status"] | null
          id?: never
          note?: string | null
          session_id?: string
          start_at?: string | null
          to_status?: Database["public"]["Enums"]["session_status"]
        }
        Relationships: [
          {
            foreignKeyName: "session_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "session_events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          verified_auto: boolean
          asked_at: string | null
          booked_instantly: boolean
          cancel_reason: string | null
          cancelled_by: string | null
          created_at: string
          decline_reason: string | null
          duration_minutes: number
          end_at: string
          family_attendance: string | null
          family_attendance_at: string | null
          family_attested_at: string | null
          family_id: string
          family_join_ack_at: string | null
          family_responded_at: string | null
          family_response_note: string | null
          id: string
          move_asked_at: string | null
          move_minutes: number | null
          move_note: string | null
          move_nudged_at: string | null
          move_proposed_by: string | null
          move_respond_by: string | null
          move_round: number
          move_start_at: string | null
          nudged_at: string | null
          practice_plan: string | null
          proposal_round: number
          proposed_by: string
          proposer_attested_at: string | null
          request_note: string | null
          respond_by: string | null
          review_note: string | null
          series_id: string | null
          series_index: number | null
          start_at: string
          status: Database["public"]["Enums"]["session_status"]
          student_id: string
          subject_id: string
          tutor_attested_at: string | null
          tutor_id: string
          tutor_join_ack_at: string | null
          tutor_log_note: string | null
          tutor_logged_at: string | null
          tutor_verdict_seen_at: string | null
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        Insert: {
          verified_auto?: boolean
          asked_at?: string | null
          booked_instantly?: boolean
          cancel_reason?: string | null
          cancelled_by?: string | null
          created_at?: string
          decline_reason?: string | null
          duration_minutes: number
          end_at: string
          family_attendance?: string | null
          family_attendance_at?: string | null
          family_attested_at?: string | null
          family_id: string
          family_join_ack_at?: string | null
          family_responded_at?: string | null
          family_response_note?: string | null
          id?: string
          move_asked_at?: string | null
          move_minutes?: number | null
          move_note?: string | null
          move_nudged_at?: string | null
          move_proposed_by?: string | null
          move_respond_by?: string | null
          move_round?: number
          move_start_at?: string | null
          nudged_at?: string | null
          practice_plan?: string | null
          proposal_round?: number
          proposed_by: string
          proposer_attested_at?: string | null
          request_note?: string | null
          respond_by?: string | null
          review_note?: string | null
          series_id?: string | null
          series_index?: number | null
          start_at: string
          status?: Database["public"]["Enums"]["session_status"]
          student_id: string
          subject_id: string
          tutor_attested_at?: string | null
          tutor_id: string
          tutor_join_ack_at?: string | null
          tutor_log_note?: string | null
          tutor_logged_at?: string | null
          tutor_verdict_seen_at?: string | null
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          verified_auto?: boolean
          asked_at?: string | null
          booked_instantly?: boolean
          cancel_reason?: string | null
          cancelled_by?: string | null
          created_at?: string
          decline_reason?: string | null
          duration_minutes?: number
          end_at?: string
          family_attendance?: string | null
          family_attendance_at?: string | null
          family_attested_at?: string | null
          family_id?: string
          family_join_ack_at?: string | null
          family_responded_at?: string | null
          family_response_note?: string | null
          id?: string
          move_asked_at?: string | null
          move_minutes?: number | null
          move_note?: string | null
          move_nudged_at?: string | null
          move_proposed_by?: string | null
          move_respond_by?: string | null
          move_round?: number
          move_start_at?: string | null
          nudged_at?: string | null
          practice_plan?: string | null
          proposal_round?: number
          proposed_by?: string
          proposer_attested_at?: string | null
          request_note?: string | null
          respond_by?: string | null
          review_note?: string | null
          series_id?: string | null
          series_index?: number | null
          start_at?: string
          status?: Database["public"]["Enums"]["session_status"]
          student_id?: string
          subject_id?: string
          tutor_attested_at?: string | null
          tutor_id?: string
          tutor_join_ack_at?: string | null
          tutor_log_note?: string | null
          tutor_logged_at?: string | null
          tutor_verdict_seen_at?: string | null
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sessions_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_series_id_fkey"
            columns: ["series_id"]
            isOneToOne: false
            referencedRelation: "lesson_series"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "sessions_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_subjects: {
        Row: {
          created_at: string
          has_instrument: boolean
          in_school_program: boolean
          level: Database["public"]["Enums"]["skill_level"]
          student_id: string
          subject_id: string
          years_playing: number | null
        }
        Insert: {
          created_at?: string
          has_instrument: boolean
          in_school_program?: boolean
          level: Database["public"]["Enums"]["skill_level"]
          student_id: string
          subject_id: string
          years_playing?: number | null
        }
        Update: {
          created_at?: string
          has_instrument?: boolean
          in_school_program?: boolean
          level?: Database["public"]["Enums"]["skill_level"]
          student_id?: string
          subject_id?: string
          years_playing?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "student_subjects_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_subjects_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
        ]
      }
      students: {
        Row: {
          availability: string[]
          county: string | null
          created_at: string
          explain_style: string | null
          family_id: string
          first_name: string
          goals: string[]
          grade: number | null
          id: string
          interests: string[]
          is_active: boolean
          learning_style: string | null
          notes: string | null
          preferred_minutes: number
          school: string | null
          updated_at: string
        }
        Insert: {
          availability?: string[]
          county?: string | null
          created_at?: string
          explain_style?: string | null
          family_id: string
          first_name: string
          goals?: string[]
          grade?: number | null
          id?: string
          interests?: string[]
          is_active?: boolean
          learning_style?: string | null
          notes?: string | null
          preferred_minutes?: number
          school?: string | null
          updated_at?: string
        }
        Update: {
          availability?: string[]
          county?: string | null
          created_at?: string
          explain_style?: string | null
          family_id?: string
          first_name?: string
          goals?: string[]
          grade?: number | null
          id?: string
          interests?: string[]
          is_active?: boolean
          learning_style?: string | null
          notes?: string | null
          preferred_minutes?: number
          school?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "students_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      subjects: {
        Row: {
          aliases: string[]
          created_at: string
          created_by: string | null
          family: string
          id: string
          is_active: boolean
          is_custom: boolean
          kind: string
          name: string
          related_group: string | null
          slug: string
        }
        Insert: {
          aliases?: string[]
          created_at?: string
          created_by?: string | null
          family: string
          id?: string
          is_active?: boolean
          is_custom?: boolean
          kind?: string
          name: string
          related_group?: string | null
          slug: string
        }
        Update: {
          aliases?: string[]
          created_at?: string
          created_by?: string | null
          family?: string
          id?: string
          is_active?: boolean
          is_custom?: boolean
          kind?: string
          name?: string
          related_group?: string | null
          slug?: string
        }
        Relationships: [
          {
            foreignKeyName: "subjects_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      threads: {
        Row: {
          created_at: string
          family_id: string
          family_last_read_at: string | null
          id: string
          last_message_at: string | null
          student_id: string
          tutor_id: string
          tutor_last_read_at: string | null
        }
        Insert: {
          created_at?: string
          family_id: string
          family_last_read_at?: string | null
          id?: string
          last_message_at?: string | null
          student_id: string
          tutor_id: string
          tutor_last_read_at?: string | null
        }
        Update: {
          created_at?: string
          family_id?: string
          family_last_read_at?: string | null
          id?: string
          last_message_at?: string | null
          student_id?: string
          tutor_id?: string
          tutor_last_read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "threads_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "threads_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      tutor_guardian_links: {
        Row: {
          created_at: string
          expires_at: string
          token_hash: string
          tutor_id: string
        }
        Insert: {
          created_at?: string
          expires_at: string
          token_hash: string
          tutor_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          token_hash?: string
          tutor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tutor_guardian_links_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: true
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      tutor_offers: {
        Row: {
          answered_at: string | null
          created_at: string
          id: string
          note: string | null
          status: string
          student_id: string
          subject_id: string
          tutor_id: string
        }
        Insert: {
          answered_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          status?: string
          student_id: string
          subject_id: string
          tutor_id: string
        }
        Update: {
          answered_at?: string | null
          created_at?: string
          id?: string
          note?: string | null
          status?: string
          student_id?: string
          subject_id?: string
          tutor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tutor_offers_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tutor_offers_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tutor_offers_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      teacherships: {
        Row: {
          created_at: string
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          family_id: string
          id: string
          instant_book: boolean
          started_at: string
          status: Database["public"]["Enums"]["teachership_status"]
          student_id: string
          subject_id: string
          tutor_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          family_id: string
          id?: string
          instant_book?: boolean
          started_at?: string
          status?: Database["public"]["Enums"]["teachership_status"]
          student_id: string
          subject_id: string
          tutor_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          family_id?: string
          id?: string
          instant_book?: boolean
          started_at?: string
          status?: Database["public"]["Enums"]["teachership_status"]
          student_id?: string
          subject_id?: string
          tutor_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "teacherships_ended_by_fkey"
            columns: ["ended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacherships_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacherships_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacherships_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "teacherships_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      tutor_profiles: {
        Row: {
          accepting_students: boolean
          agreement_signature: string | null
          agreement_signed_at: string | null
          agreement_version: string | null
          approved_at: string | null
          availability: string[]
          bio: string | null
          county: string | null
          created_at: string
          explain_style: string | null
          grade: number | null
          guardian_approved_at: string | null
          guardian_approved_name: string | null
          guardian_approved_relationship: string | null
          guardian_email: string | null
          guardian_invite_count: number
          guardian_last_invited_at: string | null
          guardian_name: string | null
          guardian_phone: string | null
          guardian_reminder_count: number
          instant_book: boolean
          interests: string[]
          max_students: number
          meet_url: string | null
          min_notice_hours: number
          school: string | null
          session_minutes: number[]
          status: Database["public"]["Enums"]["tutor_status"]
          status_changed_at: string | null
          status_changed_by: string | null
          status_reason: string | null
          teaching_strengths: string[]
          teaching_style: string | null
          updated_at: string
          user_id: string
          verification_checked_at: string | null
          verification_cleared_fp: string | null
          verification_hints: string[]
          verification_status: string
          verify_code: string | null
        }
        Insert: {
          accepting_students?: boolean
          agreement_signature?: string | null
          agreement_signed_at?: string | null
          agreement_version?: string | null
          approved_at?: string | null
          availability?: string[]
          bio?: string | null
          county?: string | null
          created_at?: string
          explain_style?: string | null
          grade?: number | null
          guardian_approved_at?: string | null
          guardian_approved_name?: string | null
          guardian_approved_relationship?: string | null
          guardian_email?: string | null
          guardian_invite_count?: number
          guardian_last_invited_at?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          guardian_reminder_count?: number
          instant_book?: boolean
          interests?: string[]
          max_students?: number
          meet_url?: string | null
          min_notice_hours?: number
          school?: string | null
          session_minutes?: number[]
          status?: Database["public"]["Enums"]["tutor_status"]
          status_changed_at?: string | null
          status_changed_by?: string | null
          status_reason?: string | null
          teaching_strengths?: string[]
          teaching_style?: string | null
          updated_at?: string
          user_id: string
          verification_checked_at?: string | null
          verification_cleared_fp?: string | null
          verification_hints?: string[]
          verification_status?: string
          verify_code?: string | null
        }
        Update: {
          accepting_students?: boolean
          agreement_signature?: string | null
          agreement_signed_at?: string | null
          agreement_version?: string | null
          approved_at?: string | null
          availability?: string[]
          bio?: string | null
          county?: string | null
          created_at?: string
          explain_style?: string | null
          grade?: number | null
          guardian_approved_at?: string | null
          guardian_approved_name?: string | null
          guardian_approved_relationship?: string | null
          guardian_email?: string | null
          guardian_invite_count?: number
          guardian_last_invited_at?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          guardian_reminder_count?: number
          instant_book?: boolean
          interests?: string[]
          max_students?: number
          meet_url?: string | null
          min_notice_hours?: number
          school?: string | null
          session_minutes?: number[]
          status?: Database["public"]["Enums"]["tutor_status"]
          status_changed_at?: string | null
          status_changed_by?: string | null
          status_reason?: string | null
          teaching_strengths?: string[]
          teaching_style?: string | null
          updated_at?: string
          user_id?: string
          verification_checked_at?: string | null
          verification_cleared_fp?: string | null
          verification_hints?: string[]
          verification_status?: string
          verify_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tutor_profiles_status_changed_by_fkey"
            columns: ["status_changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tutor_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tutor_subjects: {
        Row: {
          created_at: string
          own_level: Database["public"]["Enums"]["skill_level"]
          subject_id: string
          teach_levels: Database["public"]["Enums"]["skill_level"][]
          top_ensemble: string
          tutor_id: string
          years_playing: number
        }
        Insert: {
          created_at?: string
          own_level: Database["public"]["Enums"]["skill_level"]
          subject_id: string
          teach_levels: Database["public"]["Enums"]["skill_level"][]
          top_ensemble?: string
          tutor_id: string
          years_playing: number
        }
        Update: {
          created_at?: string
          own_level?: Database["public"]["Enums"]["skill_level"]
          subject_id?: string
          teach_levels?: Database["public"]["Enums"]["skill_level"][]
          top_ensemble?: string
          tutor_id?: string
          years_playing?: number
        }
        Relationships: [
          {
            foreignKeyName: "tutor_subjects_subject_id_fkey"
            columns: ["subject_id"]
            isOneToOne: false
            referencedRelation: "subjects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tutor_subjects_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      tutor_verifications: {
        Row: {
          action: string | null
          checks: Json
          created_at: string
          decision: string
          effective_decision: string
          fingerprint: string
          id: number
          pipeline_version: string
          risk: number
          source: string
          summary: string
          tutor_id: string
        }
        Insert: {
          action?: string | null
          checks?: Json
          created_at?: string
          decision: string
          effective_decision: string
          fingerprint: string
          id?: never
          pipeline_version: string
          risk: number
          source: string
          summary: string
          tutor_id: string
        }
        Update: {
          action?: string | null
          checks?: Json
          created_at?: string
          decision?: string
          effective_decision?: string
          fingerprint?: string
          id?: never
          pipeline_version?: string
          risk?: number
          source?: string
          summary?: string
          tutor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tutor_verifications_tutor_id_fkey"
            columns: ["tutor_id"]
            isOneToOne: false
            referencedRelation: "tutor_profiles"
            referencedColumns: ["user_id"]
          },
        ]
      }
      update_email_log: {
        Row: {
          conversations: number
          id: number
          messages: number
          reason: string
          sent_at: string
          user_id: string
        }
        Insert: {
          conversations: number
          id?: never
          messages: number
          reason: string
          sent_at?: string
          user_id: string
        }
        Update: {
          conversations?: number
          id?: never
          messages?: number
          reason?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "update_email_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      updates: {
        Row: {
          area: string
          count: number
          created_at: string
          email_state: string
          emailed_at: string | null
          emailed_count: number
          group_key: string | null
          id: number
          kind: string
          payload: Json
          pending_since: string | null
          read_at: string | null
          updated_at: string
          urgent: boolean
          user_id: string
        }
        Insert: {
          area: string
          count?: number
          created_at?: string
          email_state?: string
          emailed_at?: string | null
          emailed_count?: number
          group_key?: string | null
          id?: never
          kind: string
          payload?: Json
          pending_since?: string | null
          read_at?: string | null
          updated_at?: string
          urgent?: boolean
          user_id: string
        }
        Update: {
          area?: string
          count?: number
          created_at?: string
          email_state?: string
          emailed_at?: string | null
          emailed_count?: number
          group_key?: string | null
          id?: never
          kind?: string
          payload?: Json
          pending_since?: string | null
          read_at?: string | null
          updated_at?: string
          urgent?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "updates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_comms_students: {
        Args: { p_search?: string; p_limit?: number; p_offset?: number }
        Returns: { student_id: string; student_name: string; family_id: string; family_name: string; family_email: string; grade: number; school: string | null; is_active: boolean; consent_ok: boolean; total_count: number }[]
      }
      admin_match: { Args: { p_student: string; p_tutor: string; p_subject: string }; Returns: string }
      admin_match_board: { Args: never; Returns: Json }
      admin_message_send: { Args: { p_audience: string; p_id: string | null; p_body: string }; Returns: number }
      admin_remind_tutor_parent: { Args: { p_tutor: string }; Returns: undefined }
      admin_unmatch: { Args: { p_id: string; p_reason: string }; Returns: number }
      admin_comms_threads: {
        Args: { p_limit?: number; p_offset?: number }
        Returns: { thread_id: string; student_id: string | null; student_name: string | null; family_name: string; last_message_at: string; last_body: string; unread_admin: boolean; total_count: number; audience: string }[]
      }
      admin_comms_people: {
        Args: never
        Returns: { grp: string; audience: string; id: string; name: string; about: string | null; email: string; can_message: boolean }[]
      }
      admin_comms_student_threads: {
        Args: { p_students: string[] }
        Returns: { thread_id: string; student_id: string; family_name: string }[]
      }
      admin_comms_thread: {
        Args: { p_thread: string }
        Returns: { thread_id: string; student_id: string | null; student_name: string | null; family_name: string; last_message_at: string; last_body: string; unread_admin: boolean; can_reply: boolean; audience: string; contact: string | null }[]
      }
      guardian_comms: {
        Args: { p_token: string }
        Returns: { id: string; sender_side: string; body: string; created_at: string }[]
      }
      admin_comms_messages: {
        Args: { p_thread: string }
        Returns: { id: string; sender_name: string; sender_side: string; body: string; created_at: string }[]
      }
      admin_signin_role: { Args: { p_email: string }; Returns: string | null }
      admin_signin_promote: { Args: { p_user: string }; Returns: undefined }
      admin_gate_allowed: { Args: { p_key: string }; Returns: boolean }
      admin_gate_result: { Args: { p_key: string; p_ok: boolean }; Returns: undefined }
      admin_form_contacts_import: { Args: { p_rows: Json }; Returns: Json }
      admin_form_contact_delete: { Args: { p_id: string }; Returns: undefined }
      admin_outreach_count: { Args: { p_audience: string; p_form?: string | null; p_contact?: string | null }; Returns: number }
      admin_outreach_send: { Args: { p_subject: string; p_body: string; p_audience: string; p_expected: number; p_form?: string | null; p_contact?: string | null }; Returns: number }
      form_contact_unsubscribe: { Args: { p_token: string }; Returns: boolean }
      admin_outreach_test: { Args: { p_subject: string; p_body: string }; Returns: string }
      admin_form_contact_add: { Args: { p_email: string; p_name?: string | null; p_form?: string | null }; Returns: string }
      form_contact_intake: { Args: { p_email: string; p_name: string | null; p_form: string | null; p_submitted: string | null; p_answers: Json }; Returns: string }
      admin_comms_send: { Args: { p_student: string | null; p_all: boolean; p_body: string }; Returns: number }
      admin_comms_reply: { Args: { p_thread: string; p_body: string }; Returns: number }
      admin_comms_mark_read: { Args: { p_thread: string }; Returns: undefined }
      family_comms_threads: {
        Args: Record<PropertyKey, never>
        Returns: { thread_id: string; student_name: string | null; last_message_at: string; last_body: string; unread: boolean }[]
      }
      family_comms_messages: {
        Args: { p_thread: string }
        Returns: { id: string; sender_name: string; sender_side: string; body: string; created_at: string }[]
      }
      family_comms_send: { Args: { p_thread: string; p_body: string }; Returns: string | null }
      family_comms_mark_read: { Args: { p_thread: string }; Returns: undefined }
      answer_move: {
        Args: {
          p_accept: boolean
          p_minutes?: number
          p_session: string
          p_start?: string
        }
        Returns: string
      }
      answer_tutor_request: {
        Args: { p_accept: boolean; p_request: string }
        Returns: undefined
      }
      book_lesson: {
        Args: {
          p_minutes: number
          p_note?: string
          p_start: string
          p_student: string
          p_subject: string
          p_tutor: string
          p_weeks?: number
        }
        Returns: Json
      }
      health_check: { Args: Record<PropertyKey, never>; Returns: Json }
      move_lesson: {
        Args: {
          p_minutes?: number
          p_note?: string
          p_session: string
          p_start: string
        }
        Returns: string
      }
      my_teacherships: {
        Args: Record<PropertyKey, never>
        Returns: {
          availability: string[]
          blocked: string
          instant: boolean
          last_minutes: number
          last_start_at: string
          min_notice_hours: number
          next_lesson_at: string
          session_minutes: number[]
          started_at: string
          student_id: string
          student_name: string
          subject_id: string
          subject_name: string
          teachership_id: string
          thread_id: string
          tutor_avatar: string
          tutor_id: string
          tutor_name: string
        }[]
      }
      set_teachership: {
        Args: { p_action: string; p_id: string; p_reason?: string }
        Returns: number
      }
      accept_terms: { Args: { p_kind: string }; Returns: undefined }
      ack_attendance_verdicts: {
        Args: { p_sessions: string[] }
        Returns: number
      }
      admin_account_checks: {
        Args: { p_decision?: string; p_limit?: number }
        Returns: {
          action: string
          checks: Json
          created_at: string
          decision: string
          effective_decision: string
          risk: number
          source: string
          summary: string
          tutor_id: string
          tutor_name: string
          tutor_status: Database["public"]["Enums"]["tutor_status"]
        }[]
      }
      admin_activity: {
        Args: { p_action?: string; p_before?: number; p_limit?: number }
        Returns: {
          action: string
          actor_id: string
          actor_kind: string
          actor_name: string
          created_at: string
          data: Json
          id: number
          target_id: string
          target_type: string
        }[]
      }
      admin_cron_http: { Args: never; Returns: Json }
      admin_erase_account: {
        Args: { p_reason: string; p_user: string }
        Returns: string
      }
      admin_find_user: {
        Args: { p_email: string }
        Returns: {
          created_at: string
          email: string
          full_name: string
          id: string
          partner_id: string
          role: Database["public"]["Enums"]["user_role"]
        }[]
      }
      admin_health: { Args: never; Returns: Json }
      admin_hide_message: {
        Args: { p_hide: boolean; p_message: string }
        Returns: undefined
      }
      admin_list_families: {
        Args: { p_search?: string }
        Returns: {
          adult_attested_at: string
          created_at: string
          email: string
          full_name: string
          lessons: number
          onboarded_at: string
          phone: string
          students: Json
          user_id: string
        }[]
      }
      admin_list_flags: {
        Args: { p_limit?: number; p_status?: string }
        Returns: {
          author_id: string
          author_kind: string
          author_name: string
          auto_actions: string[]
          category: string
          created_at: string
          evidence: Json
          excerpt: string
          id: number
          message_hidden: boolean
          message_id: string
          review_note: string
          reviewed_at: string
          score: number
          severity: string
          source_id: string
          source_type: string
          status: string
          thread_id: string
        }[]
      }
      admin_list_incidents: {
        Args: { p_status?: string }
        Returns: {
          admin_notes: string
          category: string
          created_at: string
          description: string
          id: string
          message_body: string
          message_id: string
          reporter_email: string
          reporter_id: string
          reporter_label: string
          reporter_name: string
          reporter_role: Database["public"]["Enums"]["user_role"]
          resolved_at: string
          session_id: string
          session_start: string
          status: Database["public"]["Enums"]["incident_status"]
          student_family_id: string
          student_id: string
          student_name: string
          thread_id: string
          tutor_auto_paused: boolean
          tutor_id: string
          tutor_name: string
          tutor_status: Database["public"]["Enums"]["tutor_status"]
        }[]
      }
      admin_list_sessions: {
        Args: { p_limit?: number; p_status?: string }
        Returns: {
          cancel_reason: string
          created_at: string
          duration_minutes: number
          family_email: string
          family_joined_at: string
          family_name: string
          family_response_note: string
          id: string
          review_note: string
          start_at: string
          status: Database["public"]["Enums"]["session_status"]
          student_name: string
          subject_name: string
          tutor_id: string
          tutor_joined_at: string
          tutor_name: string
        }[]
      }
      admin_list_threads: {
        Args: { p_limit?: number; p_search?: string }
        Returns: {
          family_id: string
          family_kind: string
          family_name: string
          hidden: number
          id: string
          last_message_at: string
          messages: number
          open_flags: number
          student_name: string
          tutor_id: string
          tutor_name: string
        }[]
      }
      admin_list_tutors: {
        Args: { p_search?: string; p_status?: string }
        Returns: {
          active_students: number
          agreement_signed_at: string
          approved_at: string
          avatar_path: string
          county: string
          created_at: string
          email: string
          full_name: string
          grade: number
          guardian_email: string
          guardian_name: string
          guardian_phone: string
          lessons_verified: number
          max_students: number
          meet_url: string
          onboarded_at: string
          open_incidents: number
          school: string
          status: Database["public"]["Enums"]["tutor_status"]
          status_reason: string
          subjects: string
          user_id: string
        }[]
      }
      admin_data_checks: { Args: never; Returns: Json }
      admin_overview: { Args: never; Returns: Json }
      admin_program_board: { Args: never; Returns: Json }
      admin_people: {
        Args: {
          p_kind?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: {
          created_at: string
          detail: string
          email: string
          full_name: string
          id: string
          kind: string
          last_sign_in_at: string
          lessons: number
          onboarded: boolean
          open_flags: number
          open_reports: number
          status: string
          total_count: number
        }[]
      }
      admin_person: { Args: { p_id: string }; Returns: Json }
      admin_retry_email: { Args: { p_id: number }; Returns: undefined }
      admin_set_contact_status: { Args: { p_id: string; p_status: string }; Returns: undefined }
      admin_set_current_partner: {
        Args: { p_partner: string }
        Returns: undefined
      }
      admin_set_practice_hidden: {
        Args: { p_hidden: boolean; p_id: string }
        Returns: undefined
      }
      admin_set_role: {
        Args: {
          p_partner?: string
          p_role: Database["public"]["Enums"]["user_role"]
          p_user: string
        }
        Returns: undefined
      }
      admin_set_tutor_status: {
        Args: {
          p_reason?: string
          p_status: Database["public"]["Enums"]["tutor_status"]
          p_tutor: string
        }
        Returns: undefined
      }
      admin_thread: { Args: { p_thread: string }; Returns: Json }
      admin_thread_messages: {
        Args: { p_thread: string }
        Returns: {
          body: string
          created_at: string
          hidden_at: string
          id: string
          kind: Database["public"]["Enums"]["message_kind"]
          sender_id: string
          sender_name: string
        }[]
      }
      admin_update_flag: {
        Args: { p_id: number; p_note?: string; p_status: string }
        Returns: undefined
      }
      admin_update_incident: {
        Args: {
          p_incident: string
          p_notes?: string
          p_status: Database["public"]["Enums"]["incident_status"]
        }
        Returns: undefined
      }
      admin_update_settings: {
        Args: {
          p_admin_emails: string[]
          p_require_tutor_approval: boolean
        }
        Returns: undefined
      }
      answer_attendance: {
        Args: {
          p_attest: boolean
          p_note?: string
          p_present: boolean
          p_session: string
        }
        Returns: Database["public"]["Enums"]["session_status"]
      }
      attest_guardian: { Args: never; Returns: undefined }
      assign_practice: {
        Args: { p_daily?: boolean[]; p_due?: string; p_note?: string; p_session: string | null; p_student: string; p_tasks: string[] }
        Returns: Json
      }
      auth_user_by_email: {
        Args: { p_email: string }
        Returns: {
          confirmed: boolean
          id: string
        }[]
      }
      cancel_session: {
        Args: { p_reason?: string; p_scope?: string; p_session: string }
        Returns: number
      }
      check_email_code: {
        Args: { p_code_hash: string; p_email: string; p_purpose: string }
        Returns: string
      }
      claim_outbox: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: number
          last_error: string | null
          locked_at: string | null
          payload: Json
          send_after: string
          sent_at: string | null
          status: Database["public"]["Enums"]["outbox_status"]
          template: string
          to_email: string
          to_name: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "email_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      clear_email_code: {
        Args: { p_email: string; p_purpose: string; p_send_id?: number }
        Returns: undefined
      }
      complete_onboarding: { Args: never; Returns: Json }
      confirm_session: {
        Args: { p_happened: boolean; p_note?: string; p_session: string }
        Returns: Database["public"]["Enums"]["session_status"]
      }
      answer_lesson_by_link: {
        Args: { p_accept: boolean; p_minutes: number; p_question: string; p_session: string; p_side: string; p_start: string }
        Returns: string
      }
      confirm_session_by_link: {
        Args: { p_happened: boolean; p_note?: string; p_session: string }
        Returns: Database["public"]["Enums"]["session_status"]
      }
      connected_student_kinds: {
        Args: never
        Returns: {
          family_id: string
          kind: string
          student_id: string
        }[]
      }
      create_parent_invite_link: {
        Args: { p_child_first: string; p_ip_hash?: string; p_note?: string }
        Returns: string
      }
      finish_outbox: {
        Args: { p_error?: string; p_id: number; p_ok: boolean }
        Returns: undefined
      }
      forget_push_devices: { Args: never; Returns: undefined }
      get_public_config: { Args: never; Returns: Json }
      guardian_delete_account: {
        Args: { p_confirm: string; p_token: string }
        Returns: string
      }
      guardian_approve: {
        Args: { p_name: string; p_token: string; p_user_agent?: string }
        Returns: string
      }
      guardian_report: {
        Args: {
          p_category: string
          p_description: string
          p_token: string
          p_tutor?: string
        }
        Returns: string
      }
      guardian_request_link: { Args: { p_email: string }; Returns: undefined }
      guardian_revoke: { Args: { p_token: string }; Returns: number }
      guardian_set_phone: {
        Args: { p_phone: string; p_token: string }
        Returns: undefined
      }
      guardian_sign_consent: {
        Args: {
          p_adult_guardian: boolean
          p_free_no_payment: boolean
          p_guardian_name: string
          p_incident_process: boolean
          p_messaging_monitoring: boolean
          p_no_recording: boolean
          p_online_only: boolean
          p_phone: string
          p_reachable: boolean
          p_relationship: string
          p_signature: string
          p_token: string
          p_user_agent?: string
        }
        Returns: string
      }
      guardian_view: { Args: { p_token: string }; Returns: Json }
      hours_certificate: { Args: { p_code: string }; Returns: Json }
      issue_email_code: {
        Args: {
          p_code_hash: string
          p_email: string
          p_ip?: string
          p_purpose: string
          p_ttl_minutes?: number
        }
        Returns: number
      }
      join_interest_list: {
        Args: {
          p_email: string
          p_grade?: number
          p_ip_hash?: string
          p_reason: string
          p_region?: string
          p_subject_slug?: string
        }
        Returns: string
      }
      join_lesson: { Args: { p_session: string }; Returns: string }
      leave_interest_list: { Args: { p_token: string }; Returns: boolean }
      lesson_for_link: { Args: { p_session: string }; Returns: Json }
      lesson_question: { Args: { p_session: string; p_side: string }; Returns: Json }
      lesson_attendance: {
        Args: { p_session: string }
        Returns: {
          family_joined_at: string
          tutor_joined_at: string
        }[]
      }
      lesson_timeline: {
        Args: { p_session: string }
        Returns: {
          at: string
          by_side: string
          from_status: Database["public"]["Enums"]["session_status"] | null
          note: string | null
          to_status: Database["public"]["Enums"]["session_status"]
        }[]
      }
      list_students_for_tutor: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_student?: string
          p_subject_ids?: string[]
        }
        Returns: {
          availability: string[]
          connected: boolean
          county: string
          explain_style: string
          first_name: string
          goals: string[]
          grade: number
          interests: string[]
          learning_style: string
          offered_at: string
          preferred_minutes: number
          student_id: string
          subjects: Json
          total_count: number
          tutor_count: number
        }[]
      }
      list_tutors: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_subject_ids?: string[]
          p_tutor?: string
        }
        Returns: {
          accepting_students: boolean
          active_students: number
          availability: string[]
          avatar_path: string
          bio: string
          county: string
          display_name: string
          explain_style: string
          grade: number
          interests: string[]
          late_cancels_90d: number
          lessons_completed: number
          max_students: number
          school: string
          session_minutes: number[]
          subjects: Json
          teaching_strengths: string[]
          teaching_style: string
          total_count: number
          tutor_id: string
          verified_minutes: number
        }[]
      }
      log_app_event: {
        Args: {
          p_action: string
          p_actor: string
          p_data?: Json
          p_target_id: string
          p_target_type: string
        }
        Returns: undefined
      }
      log_session: {
        Args: {
          p_attest?: boolean
          p_happened: boolean
          p_note?: string
          p_practice?: string
          p_session: string
        }
        Returns: Database["public"]["Enums"]["session_status"]
      }
      mark_thread_read: { Args: { p_thread: string }; Returns: undefined }
      mark_updates_read: {
        Args: { p_area?: string; p_ids?: number[] }
        Returns: number
      }
      admin_staff_flag_threads: {
        Args: { p_flag_ids: number[] }
        Returns: { flag_id: number; staff_thread_id: string }[]
      }
      moderation_staff_batch: {
        Args: { p_limit?: number }
        Returns: { id: string; thread_id: string; sender_id: string | null; sender_side: string; body: string; created_at: string }[]
      }
      moderation_staff_apply: {
        Args: { p_run: number; p_flags: Json; p_scanned: string[] }
        Returns: number
      }
      moderation_apply: {
        Args: { p_flags: Json; p_run: number; p_scanned: string[] }
        Returns: number
      }
      moderation_batch: {
        Args: { p_limit?: number }
        Returns: {
          body: string
          created_at: string
          id: string
          sender_id: string
          sender_kind: string
          sender_side: string
          student_id: string
          thread_id: string
          tutor_id: string
        }[]
      }
      moderation_finish: {
        Args: { p_error?: string; p_run: number }
        Returns: undefined
      }
      moderation_other_texts: {
        Args: { p_since: string }
        Returns: {
          author_id: string
          body: string
          source_id: string
          source_type: string
        }[]
      }
      moderation_start: { Args: { p_source: string }; Returns: number }
      moderation_thread_context: {
        Args: { p_days?: number; p_thread_ids: string[] }
        Returns: {
          body: string
          created_at: string
          id: string
          sender_id: string
          sender_side: string
          thread_id: string
        }[]
      }
      my_account_check: { Args: never; Returns: Json }
      my_attendance_prompts: {
        Args: never
        Returns: {
          duration_minutes: number
          end_at: string
          session_id: string
          start_at: string
          student_name: string
          subject_name: string
          tutor_avatar: string
          tutor_logged: boolean
          tutor_name: string
        }[]
      }
      my_attendance_verdicts: {
        Args: never
        Returns: {
          answered_at: string
          attendance: string
          duration_minutes: number
          session_id: string
          start_at: string
          status: Database["public"]["Enums"]["session_status"]
          student_name: string
          subject_name: string
          tutor_joined: boolean
        }[]
      }
      my_booking_room: {
        Args: Record<PropertyKey, never>
        Returns: {
          room: number
          student_id: string
          tutor_id: string
          upcoming: number
        }[]
      }
      my_offers: {
        Args: never
        Returns: {
          created_at: string
          id: string
          note: string
          student_id: string
          student_name: string
          subject_id: string
          subject_name: string
          thread_id: string
          tutor_avatar: string
          tutor_id: string
          tutor_name: string
        }[]
      }
      my_practice: {
        Args: { p_limit?: number; p_session?: string; p_student?: string }
        Returns: {
          body: string
          checks: string[] | null
          created_at: string
          created_on: string
          done_at: string | null
          due_on: string | null
          id: string
          kind: string
          my_side: string
          repeat: string
          session_id: string | null
          session_start: string | null
          student_id: string
          student_name: string
          subject_name: string | null
          thread_id: string | null
          tutor_avatar: string | null
          tutor_id: string
          tutor_name: string
          updated_at: string
        }[]
      }
      my_sessions: {
        Args: { p_limit?: number; p_offset?: number; p_scope?: string }
        Returns: {
          awaiting_me: boolean
          booked_instantly: boolean
          cancel_reason: string
          created_at: string
          decline_reason: string
          duration_minutes: number
          end_at: string
          family_attendance: string
          family_name: string
          family_responded_at: string
          family_response_note: string
          id: string
          join_closes_at: string
          join_opens_at: string
          move_minutes: number
          move_note: string
          move_proposed_by: string
          move_respond_by: string
          move_start_at: string
          my_side: string
          offered_minutes: number[]
          practice_plan: string
          proposal_round: number
          proposed_by: string
          request_note: string
          respond_by: string
          review_note: string
          series_id: string
          series_index: number
          series_size: number
          start_at: string
          status: Database["public"]["Enums"]["session_status"]
          student_grade: number
          student_id: string
          student_name: string
          subject_id: string
          subject_name: string
          thread_id: string
          tutor_avatar: string
          tutor_id: string
          tutor_joined: boolean
          tutor_log_note: string
          tutor_logged_at: string
          tutor_name: string
          verified_at: string
          verifier_org: string
        }[]
      }
      my_students: {
        Args: Record<PropertyKey, never>
        Returns: {
          availability: string[]
          done_tasks: number
          ended_at: string
          first_name: string
          grade: number
          instant_book: boolean
          last_lesson_at: string
          last_lesson_id: string
          last_lesson_status: Database["public"]["Enums"]["session_status"]
          last_practice_at: string
          lessons_done: number
          move_waiting: number
          subject_id: string
          needs_log: number
          next_lesson_at: string
          next_lesson_id: string
          open_tasks: number
          preferred_minutes: number
          self_managed: boolean
          started_at: string
          student_id: string
          subjects: string[]
          teachership_id: string
          teachership_status: Database["public"]["Enums"]["teachership_status"]
          thread_id: string
          unread: boolean
        }[]
      }
      my_threads: {
        Args: never
        Returns: {
          family_name: string
          id: string
          last_body: string
          last_kind: Database["public"]["Enums"]["message_kind"]
          last_message_at: string
          my_side: string
          student_id: string
          student_name: string
          tutor_avatar: string
          tutor_id: string
          tutor_name: string
          tutor_status: Database["public"]["Enums"]["tutor_status"]
          unread: boolean
        }[]
      }
      my_updates: {
        Args: { p_limit?: number }
        Returns: {
          area: string
          count: number
          created_at: string
          id: number
          kind: string
          payload: Json
          preview: string
          read_at: string
          updated_at: string
        }[]
      }
      my_verify_code: { Args: { p_action?: string }; Returns: string }
      note_sign_in: {
        Args: { p_device_hash: string; p_label: string; p_user: string }
        Returns: boolean
      }
      parent_invite_view: { Args: { p_token: string }; Returns: Json }
      public_instrument_supply: { Args: never; Returns: Json }
      remove_practice: {
        Args: { p_id: string }
        Returns: undefined
      }
      push_devices_for_email: {
        Args: { p_email: string }
        Returns: {
          auth: string
          endpoint: string
          id: string
          p256dh: string
        }[]
      }
      report_incident: {
        Args: {
          p_category: string
          p_description: string
          p_message?: string
          p_session?: string
          p_student?: string
          p_tutor?: string
        }
        Returns: string
      }
      request_parent_invite: {
        Args: {
          p_child_first: string
          p_ip_hash?: string
          p_note?: string
          p_parent_email: string
        }
        Returns: string
      }
      request_session: {
        Args: {
          p_minutes: number
          p_note?: string
          p_start: string
          p_student: string
          p_subject: string
          p_tutor: string
          p_weeks?: number
        }
        Returns: string
      }
      resend_tutor_guardian_request: { Args: never; Returns: undefined }
      resolve_dispute: {
        Args: { p_happened: boolean; p_note: string; p_session: string }
        Returns: undefined
      }
      resolve_subject: {
        Args: { p_family?: string; p_name: string }
        Returns: {
          aliases: string[]
          created_at: string
          created_by: string | null
          family: string
          id: string
          is_active: boolean
          is_custom: boolean
          kind: string
          name: string
          related_group: string | null
          slug: string
        }
        SetofOptions: {
          from: "*"
          to: "subjects"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      respond_session: {
        Args: {
          p_action: string
          p_minutes?: number
          p_note?: string
          p_session: string
          p_start?: string
        }
        Returns: Database["public"]["Enums"]["session_status"]
      }
      review_queue: {
        Args: { p_week_start: string }
        Returns: {
          duration_minutes: number
          family_joined_at: string
          family_responded_at: string
          family_response_note: string
          review_note: string
          session_id: string
          start_at: string
          status: Database["public"]["Enums"]["session_status"]
          student_name: string
          subject_name: string
          tutor_grade: number
          tutor_id: string
          tutor_joined_at: string
          tutor_log_note: string
          tutor_logged_at: string
          tutor_name: string
          tutor_school: string
          verified_at: string
          verifier_name: string
        }[]
      }
      review_sessions: {
        Args: { p_approve: boolean; p_note?: string; p_session_ids: string[] }
        Returns: number
      }
      review_weeks: {
        Args: { p_limit?: number }
        Returns: {
          awaiting_family: number
          confirmed: number
          disputed: number
          minutes_verified: number
          rejected: number
          verified: number
          week_start: string
        }[]
      }
      revoke_consent: { Args: { p_student: string }; Returns: number }
      revoke_user_sessions: { Args: { p_user: string }; Returns: undefined }
      save_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_label?: string
          p_p256dh: string
        }
        Returns: string
      }
      send_message: {
        Args: { p_body?: string; p_template?: string; p_thread: string }
        Returns: string
      }
      set_practice_done: {
        Args: { p_done: boolean; p_id: string }
        Returns: undefined
      }
      set_waitlist: {
        Args: { p_on: boolean; p_student: string; p_subject: string }
        Returns: undefined
      }
      sign_consent_tap: {
        Args: { p_student: string; p_user_agent?: string }
        Returns: string
      }
      sign_consent: {
        Args: {
          p_free_no_payment: boolean
          p_guardian_name: string
          p_incident_process: boolean
          p_messaging_monitoring: boolean
          p_no_recording: boolean
          p_online_only: boolean
          p_phone: string
          p_reachable: boolean
          p_relationship: string
          p_signature: string
          p_student: string
          p_user_agent?: string
        }
        Returns: string
      }
      sign_tutor_agreement: {
        Args: {
          p_guardian_email: string
          p_guardian_name: string
          p_guardian_phone: string
          p_signature: string
        }
        Returns: undefined
      }
      start_thread: {
        Args: { p_student: string; p_tutor: string }
        Returns: string
      }
      student_profile_for_tutor: { Args: { p_student: string }; Returns: Json }
      student_set_guardian: {
        Args: { p_email: string; p_name: string }
        Returns: undefined
      }
      student_start: {
        Args: {
          p_first_name: string
          p_guardian_email: string
          p_guardian_name: string
        }
        Returns: undefined
      }
      submit_contact_message: {
        Args: {
          p_email: string
          p_ip_hash?: string
          p_message: string
          p_name: string
          p_role: string | null
          p_topic: string
          p_user?: string
        }
        Returns: string
      }
      tutor_busy_times: {
        Args: { p_from: string; p_to: string; p_tutor: string }
        Returns: {
          end_at: string
          start_at: string
        }[]
      }
      sync_terms_version: { Args: { p_version: string }; Returns: string }
      tutor_guardian_approve_tap: {
        Args: { p_name: string; p_token: string; p_user_agent?: string }
        Returns: Database["public"]["Enums"]["tutor_status"]
      }
      tutor_guardian_approve: {
        Args: {
          p_adult_guardian: boolean
          p_name: string
          p_read_agreement: boolean
          p_relationship: string
          p_signature: string
          p_token: string
          p_understands_format: boolean
        }
        Returns: Database["public"]["Enums"]["tutor_status"]
      }
      tutor_guardian_view: { Args: { p_token: string }; Returns: Json }
      tutor_guardian_withdraw: { Args: { p_token: string }; Returns: undefined }
      tutor_offer: {
        Args: { p_note?: string; p_student: string; p_subject: string }
        Returns: string
      }
      tutor_request: {
        Args: { p_note?: string; p_student: string; p_subject: string }
        Returns: string
      }
      tutor_request_for_link: { Args: { p_request: string }; Returns: Json }
      tutor_propose_session: {
        Args: {
          p_attest?: boolean
          p_minutes: number
          p_note?: string
          p_start: string
          p_student: string
          p_subject: string
          p_weeks?: number
        }
        Returns: string
      }
      tutor_update_guardian: {
        Args: { p_email: string; p_name: string; p_phone?: string }
        Returns: undefined
      }
      update_practice: {
        Args: { p_body: string; p_due?: string; p_id: string }
        Returns: Json
      }
      verification_apply: {
        Args: { p_results: Json; p_source: string }
        Returns: Json
      }
      verification_inputs: {
        Args: {
          p_after?: string
          p_limit?: number
          p_scope?: string
          p_tutor?: string
        }
        Returns: Json
      }
    }
    Enums: {
      incident_status: "open" | "reviewing" | "resolved"
      message_kind: "template" | "custom" | "system"
      outbox_status: "queued" | "sending" | "sent" | "failed"
      session_status:
        | "pending"
        | "scheduled"
        | "declined"
        | "cancelled"
        | "expired"
        | "completed"
        | "confirmed"
        | "disputed"
        | "verified"
        | "rejected"
      skill_level: "beginner" | "developing" | "intermediate" | "advanced"
      teachership_status: "active" | "ended"
      tutor_status: "pending" | "active" | "paused" | "removed"
      user_role: "tutor" | "family" | "admin" | "reviewer"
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
    Enums: {
      incident_status: ["open", "reviewing", "resolved"],
      message_kind: ["template", "custom", "system"],
      outbox_status: ["queued", "sending", "sent", "failed"],
      session_status: [
        "pending",
        "scheduled",
        "declined",
        "cancelled",
        "expired",
        "completed",
        "confirmed",
        "disputed",
        "verified",
        "rejected",
      ],
      skill_level: ["beginner", "developing", "intermediate", "advanced"],
      teachership_status: ["active", "ended"],
      tutor_status: ["pending", "active", "paused", "removed"],
      user_role: ["tutor", "family", "admin", "reviewer"],
    },
  },
} as const
