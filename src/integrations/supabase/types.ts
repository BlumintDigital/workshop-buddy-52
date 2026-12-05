export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      account_provisioning: {
        Row: {
          created_at: string;
          email: string;
          expires_at: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        Insert: {
          created_at?: string;
          email: string;
          expires_at?: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        Update: {
          created_at?: string;
          email?: string;
          expires_at?: string;
          role?: Database["public"]["Enums"]["app_role"];
        };
        Relationships: [];
      };
      accounting_connections: {
        Row: {
          active: boolean;
          connected_at: string | null;
          connected_by: string | null;
          last_error: string | null;
          last_sync_at: string | null;
          org_id: string | null;
          org_name: string | null;
          provider: string;
          settings: NonNullable<Json>;
          status: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          connected_at?: string | null;
          connected_by?: string | null;
          last_error?: string | null;
          last_sync_at?: string | null;
          org_id?: string | null;
          org_name?: string | null;
          provider: string;
          settings?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          connected_at?: string | null;
          connected_by?: string | null;
          last_error?: string | null;
          last_sync_at?: string | null;
          org_id?: string | null;
          org_name?: string | null;
          provider?: string;
          settings?: NonNullable<Json>;
          status?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      accounting_links: {
        Row: {
          entity_type: string;
          external_id: string;
          external_number: string | null;
          external_url: string | null;
          id: string;
          local_id: string;
          provider: string;
          synced_at: string;
        };
        Insert: {
          entity_type: string;
          external_id: string;
          external_number?: string | null;
          external_url?: string | null;
          id?: string;
          local_id: string;
          provider: string;
          synced_at?: string;
        };
        Update: {
          entity_type?: string;
          external_id?: string;
          external_number?: string | null;
          external_url?: string | null;
          id?: string;
          local_id?: string;
          provider?: string;
          synced_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "accounting_links_provider_fkey";
            columns: ["provider"];
            isOneToOne: false;
            referencedRelation: "accounting_connections";
            referencedColumns: ["provider"];
          },
        ];
      };
      accounting_queue: {
        Row: {
          action: string;
          attempts: number;
          created_at: string;
          entity_type: string;
          external_id: string | null;
          finished_at: string | null;
          id: number;
          last_error: string | null;
          local_id: string | null;
          next_attempt_at: string;
          provider: string;
          result: Json | null;
          status: string;
        };
        Insert: {
          action: string;
          attempts?: number;
          created_at?: string;
          entity_type: string;
          external_id?: string | null;
          finished_at?: string | null;
          id?: never;
          last_error?: string | null;
          local_id?: string | null;
          next_attempt_at?: string;
          provider: string;
          result?: Json | null;
          status?: string;
        };
        Update: {
          action?: string;
          attempts?: number;
          created_at?: string;
          entity_type?: string;
          external_id?: string | null;
          finished_at?: string | null;
          id?: never;
          last_error?: string | null;
          local_id?: string | null;
          next_attempt_at?: string;
          provider?: string;
          result?: Json | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "accounting_queue_provider_fkey";
            columns: ["provider"];
            isOneToOne: false;
            referencedRelation: "accounting_connections";
            referencedColumns: ["provider"];
          },
        ];
      };
      accounting_secrets: {
        Row: {
          access_token: string | null;
          extra: NonNullable<Json>;
          provider: string;
          refresh_token: string | null;
          token_expires_at: string | null;
          updated_at: string;
          webhook_secret: string | null;
        };
        Insert: {
          access_token?: string | null;
          extra?: NonNullable<Json>;
          provider: string;
          refresh_token?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
          webhook_secret?: string | null;
        };
        Update: {
          access_token?: string | null;
          extra?: NonNullable<Json>;
          provider?: string;
          refresh_token?: string | null;
          token_expires_at?: string | null;
          updated_at?: string;
          webhook_secret?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "accounting_secrets_provider_fkey";
            columns: ["provider"];
            isOneToOne: true;
            referencedRelation: "accounting_connections";
            referencedColumns: ["provider"];
          },
        ];
      };
      activity_logs: {
        Row: {
          action: string;
          created_at: string;
          details: Json | null;
          id: string;
          record_id: string | null;
          summary: string | null;
          table_name: string;
          user_id: string | null;
        };
        Insert: {
          action: string;
          created_at?: string;
          details?: Json | null;
          id?: string;
          record_id?: string | null;
          summary?: string | null;
          table_name: string;
          user_id?: string | null;
        };
        Update: {
          action?: string;
          created_at?: string;
          details?: Json | null;
          id?: string;
          record_id?: string | null;
          summary?: string | null;
          table_name?: string;
          user_id?: string | null;
        };
        Relationships: [];
      };
      admin_onboarding_progress: {
        Row: {
          created_at: string;
          dismissed_at: string | null;
          skipped_steps: string[];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          dismissed_at?: string | null;
          skipped_steps?: string[];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          dismissed_at?: string | null;
          skipped_steps?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      appointments: {
        Row: {
          appointment_date: string;
          appointment_time: string;
          asset_id: string | null;
          client_id: string;
          created_at: string;
          description: string | null;
          duration_minutes: number;
          id: string;
          job_id: string | null;
          notes: string | null;
          request_id: string | null;
          status: string;
          title: string;
          type: string;
          updated_at: string;
        };
        Insert: {
          appointment_date: string;
          appointment_time: string;
          asset_id?: string | null;
          client_id: string;
          created_at?: string;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          job_id?: string | null;
          notes?: string | null;
          request_id?: string | null;
          status?: string;
          title: string;
          type?: string;
          updated_at?: string;
        };
        Update: {
          appointment_date?: string;
          appointment_time?: string;
          asset_id?: string | null;
          client_id?: string;
          created_at?: string;
          description?: string | null;
          duration_minutes?: number;
          id?: string;
          job_id?: string | null;
          notes?: string | null;
          request_id?: string | null;
          status?: string;
          title?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "appointments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      asset_reminders: {
        Row: {
          active: boolean;
          asset_id: string;
          created_at: string;
          due_date: string | null;
          due_meter: number | null;
          id: string;
          interval_meter: number | null;
          interval_months: number | null;
          last_done_job_id: string | null;
          last_done_meter: number | null;
          last_done_on: string | null;
          notes: string | null;
          notified_at: string | null;
          title: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          asset_id: string;
          created_at?: string;
          due_date?: string | null;
          due_meter?: number | null;
          id?: string;
          interval_meter?: number | null;
          interval_months?: number | null;
          last_done_job_id?: string | null;
          last_done_meter?: number | null;
          last_done_on?: string | null;
          notes?: string | null;
          notified_at?: string | null;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          asset_id?: string;
          created_at?: string;
          due_date?: string | null;
          due_meter?: number | null;
          id?: string;
          interval_meter?: number | null;
          interval_months?: number | null;
          last_done_job_id?: string | null;
          last_done_meter?: number | null;
          last_done_on?: string | null;
          notes?: string | null;
          notified_at?: string | null;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "asset_reminders_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "asset_reminders_last_done_job_id_fkey";
            columns: ["last_done_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      assets: {
        Row: {
          archived_at: string | null;
          client_id: string | null;
          colour: string | null;
          created_at: string;
          created_by: string | null;
          fleet_number: string | null;
          fuel_type: string | null;
          id: string;
          kind: string;
          make_model: string | null;
          meter_read_at: string | null;
          meter_reading: number | null;
          meter_unit: string | null;
          name: string;
          notes: string | null;
          owner_email: string | null;
          owner_name: string | null;
          owner_phone: string | null;
          registration: string | null;
          serial_number: string | null;
          updated_at: string;
          vin: string | null;
          year_of_manufacture: number | null;
        };
        Insert: {
          archived_at?: string | null;
          client_id?: string | null;
          colour?: string | null;
          created_at?: string;
          created_by?: string | null;
          fleet_number?: string | null;
          fuel_type?: string | null;
          id?: string;
          kind?: string;
          make_model?: string | null;
          meter_read_at?: string | null;
          meter_reading?: number | null;
          meter_unit?: string | null;
          name: string;
          notes?: string | null;
          owner_email?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          registration?: string | null;
          serial_number?: string | null;
          updated_at?: string;
          vin?: string | null;
          year_of_manufacture?: number | null;
        };
        Update: {
          archived_at?: string | null;
          client_id?: string | null;
          colour?: string | null;
          created_at?: string;
          created_by?: string | null;
          fleet_number?: string | null;
          fuel_type?: string | null;
          id?: string;
          kind?: string;
          make_model?: string | null;
          meter_read_at?: string | null;
          meter_reading?: number | null;
          meter_unit?: string | null;
          name?: string;
          notes?: string | null;
          owner_email?: string | null;
          owner_name?: string | null;
          owner_phone?: string | null;
          registration?: string | null;
          serial_number?: string | null;
          updated_at?: string;
          vin?: string | null;
          year_of_manufacture?: number | null;
        };
        Relationships: [];
      };
      assistant_settings: {
        Row: {
          daily_question_limit_per_person: number;
          id: number;
          model: string | null;
          monthly_question_limit: number;
          provider: string;
          updated_at: string;
        };
        Insert: {
          daily_question_limit_per_person?: number;
          id?: number;
          model?: string | null;
          monthly_question_limit?: number;
          provider?: string;
          updated_at?: string;
        };
        Update: {
          daily_question_limit_per_person?: number;
          id?: number;
          model?: string | null;
          monthly_question_limit?: number;
          provider?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      assistant_usage: {
        Row: {
          handed_over: number;
          input_tokens: number;
          output_tokens: number;
          questions: number;
          role: string | null;
          used_on: string;
          user_id: string;
        };
        Insert: {
          handed_over?: number;
          input_tokens?: number;
          output_tokens?: number;
          questions?: number;
          role?: string | null;
          used_on?: string;
          user_id: string;
        };
        Update: {
          handed_over?: number;
          input_tokens?: number;
          output_tokens?: number;
          questions?: number;
          role?: string | null;
          used_on?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      broadcasts: {
        Row: {
          active: boolean;
          created_at: string;
          expires_at: string | null;
          id: string;
          link_label: string | null;
          link_url: string | null;
          message: string | null;
          severity: Database["public"]["Enums"]["broadcast_severity"];
          starts_at: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          active?: boolean;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          link_label?: string | null;
          link_url?: string | null;
          message?: string | null;
          severity?: Database["public"]["Enums"]["broadcast_severity"];
          starts_at?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          link_label?: string | null;
          link_url?: string | null;
          message?: string | null;
          severity?: Database["public"]["Enums"]["broadcast_severity"];
          starts_at?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      bug_reports: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          page_url: string | null;
          severity: string;
          status: string;
          title: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          description: string;
          id?: string;
          page_url?: string | null;
          severity?: string;
          status?: string;
          title: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          page_url?: string | null;
          severity?: string;
          status?: string;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      client_requests: {
        Row: {
          asset_id: string | null;
          client_decision_at: string | null;
          client_id: string;
          converted_job_id: string | null;
          created_at: string;
          decline_reason: string | null;
          description: string | null;
          id: string;
          preferred_date: string | null;
          priority: string;
          quote_expires_at: string | null;
          quoted_currency: string | null;
          quoted_invoice_id: string | null;
          quoted_notes: string | null;
          quoted_total: number | null;
          request_type: Database["public"]["Enums"]["client_request_type"];
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["client_request_status"];
          title: string;
          updated_at: string;
        };
        Insert: {
          asset_id?: string | null;
          client_decision_at?: string | null;
          client_id: string;
          converted_job_id?: string | null;
          created_at?: string;
          decline_reason?: string | null;
          description?: string | null;
          id?: string;
          preferred_date?: string | null;
          priority?: string;
          quote_expires_at?: string | null;
          quoted_currency?: string | null;
          quoted_invoice_id?: string | null;
          quoted_notes?: string | null;
          quoted_total?: number | null;
          request_type: Database["public"]["Enums"]["client_request_type"];
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["client_request_status"];
          title: string;
          updated_at?: string;
        };
        Update: {
          asset_id?: string | null;
          client_decision_at?: string | null;
          client_id?: string;
          converted_job_id?: string | null;
          created_at?: string;
          decline_reason?: string | null;
          description?: string | null;
          id?: string;
          preferred_date?: string | null;
          priority?: string;
          quote_expires_at?: string | null;
          quoted_currency?: string | null;
          quoted_invoice_id?: string | null;
          quoted_notes?: string | null;
          quoted_total?: number | null;
          request_type?: Database["public"]["Enums"]["client_request_type"];
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["client_request_status"];
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "client_requests_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_client_id_fkey";
            columns: ["client_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_converted_job_id_fkey";
            columns: ["converted_job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_quoted_invoice_id_fkey";
            columns: ["quoted_invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "client_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      dashboard_prefs: {
        Row: {
          card_order: string[];
          hidden: string[];
          updated_at: string;
          user_id: string;
        };
        Insert: {
          card_order?: string[];
          hidden?: string[];
          updated_at?: string;
          user_id: string;
        };
        Update: {
          card_order?: string[];
          hidden?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      department_members: {
        Row: {
          created_at: string;
          department_id: string;
          is_lead: boolean;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          department_id: string;
          is_lead?: boolean;
          user_id: string;
        };
        Update: {
          created_at?: string;
          department_id?: string;
          is_lead?: boolean;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_members_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      department_permissions: {
        Row: {
          department_id: string;
          permission: string;
        };
        Insert: {
          department_id: string;
          permission: string;
        };
        Update: {
          department_id?: string;
          permission?: string;
        };
        Relationships: [
          {
            foreignKeyName: "department_permissions_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
        ];
      };
      departments: {
        Row: {
          created_at: string;
          description: string | null;
          id: string;
          name: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      dismissed_broadcasts: {
        Row: {
          broadcast_id: string;
          dismissed_at: string | null;
          user_id: string;
        };
        Insert: {
          broadcast_id: string;
          dismissed_at?: string | null;
          user_id: string;
        };
        Update: {
          broadcast_id?: string;
          dismissed_at?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dismissed_broadcasts_broadcast_id_fkey";
            columns: ["broadcast_id"];
            isOneToOne: false;
            referencedRelation: "broadcasts";
            referencedColumns: ["id"];
          },
        ];
      };
      dismissed_notices: {
        Row: {
          dismissed_at: string | null;
          notice_id: string;
          user_id: string;
        };
        Insert: {
          dismissed_at?: string | null;
          notice_id: string;
          user_id: string;
        };
        Update: {
          dismissed_at?: string | null;
          notice_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "dismissed_notices_notice_id_fkey";
            columns: ["notice_id"];
            isOneToOne: false;
            referencedRelation: "system_notices";
            referencedColumns: ["id"];
          },
        ];
      };
      feature_flags: {
        Row: {
          enabled: boolean;
          key: string;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          enabled?: boolean;
          key: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          enabled?: boolean;
          key?: string;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      help_views: {
        Row: {
          opens: number;
          page_key: string;
          role: string | null;
          user_id: string;
          viewed_on: string;
        };
        Insert: {
          opens?: number;
          page_key: string;
          role?: string | null;
          user_id: string;
          viewed_on?: string;
        };
        Update: {
          opens?: number;
          page_key?: string;
          role?: string | null;
          user_id?: string;
          viewed_on?: string;
        };
        Relationships: [];
      };
      inventory_items: {
        Row: {
          category: string | null;
          created_at: string;
          description: string | null;
          id: string;
          location: string | null;
          min_stock: number;
          name: string;
          quantity: number;
          reorder_quantity: number | null;
          sku: string | null;
          supplier_id: string | null;
          unit: string;
          unit_cost: number;
          updated_at: string;
        };
        Insert: {
          category?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          location?: string | null;
          min_stock?: number;
          name: string;
          quantity?: number;
          reorder_quantity?: number | null;
          sku?: string | null;
          supplier_id?: string | null;
          unit?: string;
          unit_cost?: number;
          updated_at?: string;
        };
        Update: {
          category?: string | null;
          created_at?: string;
          description?: string | null;
          id?: string;
          location?: string | null;
          min_stock?: number;
          name?: string;
          quantity?: number;
          reorder_quantity?: number | null;
          sku?: string | null;
          supplier_id?: string | null;
          unit?: string;
          unit_cost?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_items_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_transactions: {
        Row: {
          created_at: string;
          id: string;
          item_id: string;
          job_id: string | null;
          notes: string | null;
          quantity: number;
          type: string;
          unit_cost: number | null;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          item_id: string;
          job_id?: string | null;
          notes?: string | null;
          quantity: number;
          type: string;
          unit_cost?: number | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          item_id?: string;
          job_id?: string | null;
          notes?: string | null;
          quantity?: number;
          type?: string;
          unit_cost?: number | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_transactions_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_items: {
        Row: {
          description: string;
          id: string;
          invoice_id: string;
          quantity: number;
          total: number;
          unit_price: number;
        };
        Insert: {
          description: string;
          id?: string;
          invoice_id: string;
          quantity?: number;
          total?: number;
          unit_price?: number;
        };
        Update: {
          description?: string;
          id?: string;
          invoice_id?: string;
          quantity?: number;
          total?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_payments: {
        Row: {
          amount: number;
          auto: boolean;
          created_at: string;
          id: string;
          invoice_id: string;
          method: string;
          paid_on: string;
          recorded_by: string | null;
          reference: string | null;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        Insert: {
          amount: number;
          auto?: boolean;
          created_at?: string;
          id?: string;
          invoice_id: string;
          method: string;
          paid_on: string;
          recorded_by?: string | null;
          reference?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          amount?: number;
          auto?: boolean;
          created_at?: string;
          id?: string;
          invoice_id?: string;
          method?: string;
          paid_on?: string;
          recorded_by?: string | null;
          reference?: string | null;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_payments_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_pdf_versions: {
        Row: {
          file_path: string;
          file_size: number | null;
          generated_at: string;
          generated_by: string | null;
          id: string;
          invoice_id: string;
          status_at_generation: string | null;
          version: number;
        };
        Insert: {
          file_path: string;
          file_size?: number | null;
          generated_at?: string;
          generated_by?: string | null;
          id?: string;
          invoice_id: string;
          status_at_generation?: string | null;
          version: number;
        };
        Update: {
          file_path?: string;
          file_size?: number | null;
          generated_at?: string;
          generated_by?: string | null;
          id?: string;
          invoice_id?: string;
          status_at_generation?: string | null;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_pdf_versions_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      invoice_events: {
        Row: {
          actor_id: string | null;
          created_at: string;
          from_status: string | null;
          id: number;
          invoice_id: string;
          kind: string;
          reason: string | null;
          source: string | null;
          to_status: string | null;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          from_status?: string | null;
          id?: never;
          invoice_id: string;
          kind?: string;
          reason?: string | null;
          source?: string | null;
          to_status?: string | null;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          from_status?: string | null;
          id?: never;
          invoice_id?: string;
          kind?: string;
          reason?: string | null;
          source?: string | null;
          to_status?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "invoice_events_invoice_id_fkey";
            columns: ["invoice_id"];
            isOneToOne: false;
            referencedRelation: "invoices";
            referencedColumns: ["id"];
          },
        ];
      };
      invoices: {
        Row: {
          amount_paid: number;
          auto_drafted: boolean;
          base_total: number | null;
          bill_to_email: string | null;
          bill_to_name: string | null;
          client_id: string | null;
          client_marked_paid_at: string | null;
          created_at: string;
          currency: string;
          discount_amount: number;
          discount_reason: string | null;
          discount_type: string | null;
          discount_value: number;
          due_date: string | null;
          fx_rate: number;
          id: string;
          invoice_number: string;
          is_demo: boolean;
          job_id: string | null;
          notes: string | null;
          paid_at: string | null;
          payment_instructions: string | null;
          status: string;
          stripe_payment_url: string | null;
          subtotal: number;
          tax_amount: number;
          tax_rate: number;
          total: number;
          updated_at: string;
        };
        Insert: {
          amount_paid?: number;
          auto_drafted?: boolean;
          base_total?: never;
          bill_to_email?: string | null;
          bill_to_name?: string | null;
          client_id?: string | null;
          client_marked_paid_at?: string | null;
          created_at?: string;
          currency?: string;
          discount_amount?: number;
          discount_reason?: string | null;
          discount_type?: string | null;
          discount_value?: number;
          due_date?: string | null;
          fx_rate?: number;
          id?: string;
          invoice_number: string;
          is_demo?: boolean;
          job_id?: string | null;
          notes?: string | null;
          paid_at?: string | null;
          payment_instructions?: string | null;
          status?: string;
          stripe_payment_url?: string | null;
          subtotal?: number;
          tax_amount?: number;
          tax_rate?: number;
          total?: number;
          updated_at?: string;
        };
        Update: {
          amount_paid?: number;
          auto_drafted?: boolean;
          base_total?: never;
          bill_to_email?: string | null;
          bill_to_name?: string | null;
          client_id?: string | null;
          client_marked_paid_at?: string | null;
          created_at?: string;
          currency?: string;
          discount_amount?: number;
          discount_reason?: string | null;
          discount_type?: string | null;
          discount_value?: number;
          due_date?: string | null;
          fx_rate?: number;
          id?: string;
          invoice_number?: string;
          is_demo?: boolean;
          job_id?: string | null;
          notes?: string | null;
          paid_at?: string | null;
          payment_instructions?: string | null;
          status?: string;
          stripe_payment_url?: string | null;
          subtotal?: number;
          tax_amount?: number;
          tax_rate?: number;
          total?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "invoices_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      job_attachments: {
        Row: {
          created_at: string;
          file_name: string;
          file_path: string;
          file_size: number;
          file_type: string;
          id: string;
          job_id: string;
          kind: string;
          task_id: string | null;
          uploaded_by: string;
        };
        Insert: {
          created_at?: string;
          file_name: string;
          file_path: string;
          file_size?: number;
          file_type?: string;
          id?: string;
          job_id: string;
          kind?: string;
          task_id?: string | null;
          uploaded_by: string;
        };
        Update: {
          created_at?: string;
          file_name?: string;
          file_path?: string;
          file_size?: number;
          file_type?: string;
          id?: string;
          job_id?: string;
          kind?: string;
          task_id?: string | null;
          uploaded_by?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_attachments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_attachments_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      job_comments: {
        Row: {
          body: string;
          created_at: string;
          id: number;
          is_internal: boolean;
          job_id: string;
          legacy_update_id: string | null;
          source: string;
          user_id: string;
        };
        Insert: {
          body: string;
          created_at?: string;
          id?: never;
          is_internal?: boolean;
          job_id: string;
          legacy_update_id?: string | null;
          source?: string;
          user_id: string;
        };
        Update: {
          body?: string;
          created_at?: string;
          id?: never;
          is_internal?: boolean;
          job_id?: string;
          legacy_update_id?: string | null;
          source?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_comments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      job_ratings: {
        Row: {
          client_id: string;
          comment: string | null;
          created_at: string;
          id: string;
          job_id: string;
          rating: number;
        };
        Insert: {
          client_id: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          job_id: string;
          rating: number;
        };
        Update: {
          client_id?: string;
          comment?: string | null;
          created_at?: string;
          id?: string;
          job_id?: string;
          rating?: number;
        };
        Relationships: [
          {
            foreignKeyName: "job_ratings_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      job_task_notes: {
        Row: {
          created_at: string;
          id: string;
          note: string;
          task_id: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          note: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          note?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "job_task_notes_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      job_tasks: {
        Row: {
          assigned_to: string | null;
          completed_at: string | null;
          completed_by: string | null;
          created_at: string;
          department_id: string | null;
          description: string | null;
          due_date: string | null;
          estimated_hours: number | null;
          id: string;
          job_id: string;
          order_index: number | null;
          quote_item_id: string | null;
          rework_of: string | null;
          status: string;
          title: string;
          updated_at: string;
          value: number | null;
        };
        Insert: {
          assigned_to?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          department_id?: string | null;
          description?: string | null;
          due_date?: string | null;
          estimated_hours?: number | null;
          id?: string;
          job_id: string;
          order_index?: number | null;
          quote_item_id?: string | null;
          rework_of?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
          value?: number | null;
        };
        Update: {
          assigned_to?: string | null;
          completed_at?: string | null;
          completed_by?: string | null;
          created_at?: string;
          department_id?: string | null;
          description?: string | null;
          due_date?: string | null;
          estimated_hours?: number | null;
          id?: string;
          job_id?: string;
          order_index?: number | null;
          quote_item_id?: string | null;
          rework_of?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
          value?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "job_tasks_assigned_to_fkey";
            columns: ["assigned_to"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_tasks_department_id_fkey";
            columns: ["department_id"];
            isOneToOne: false;
            referencedRelation: "departments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_tasks_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_tasks_quote_item_id_fkey";
            columns: ["quote_item_id"];
            isOneToOne: false;
            referencedRelation: "project_quote_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "job_tasks_rework_of_fkey";
            columns: ["rework_of"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      jobs: {
        Row: {
          accessories: string | null;
          actual_hours: number | null;
          asset_id: string | null;
          assigned_staff_id: string | null;
          authorised_at: string | null;
          authorised_by: string | null;
          authorised_limit: number | null;
          authorised_via: string | null;
          client_id: string | null;
          condition_notes: string | null;
          contact_email: string | null;
          contact_name: string | null;
          contact_phone: string | null;
          created_at: string;
          description: string | null;
          due_date: string | null;
          estimated_hours: number | null;
          id: string;
          intake_type: string;
          is_callout: boolean;
          site_address: string | null;
          visit_date: string | null;
          visit_from: string | null;
          visit_to: string | null;
          callout_crew: string[];
          make_model: string | null;
          meter_reading: number | null;
          priority: string;
          received_at: string | null;
          received_by: string | null;
          ref: string;
          registration: string | null;
          serial_number: string | null;
          source_request_id: string | null;
          status: string;
          title: string;
          updated_at: string;
        };
        Insert: {
          accessories?: string | null;
          actual_hours?: number | null;
          asset_id?: string | null;
          assigned_staff_id?: string | null;
          authorised_at?: string | null;
          authorised_by?: string | null;
          authorised_limit?: number | null;
          authorised_via?: string | null;
          client_id?: string | null;
          condition_notes?: string | null;
          contact_email?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          description?: string | null;
          due_date?: string | null;
          estimated_hours?: number | null;
          id?: string;
          intake_type?: string;
          is_callout?: boolean;
          site_address?: string | null;
          visit_date?: string | null;
          visit_from?: string | null;
          visit_to?: string | null;
          callout_crew?: string[];
          make_model?: string | null;
          meter_reading?: number | null;
          priority?: string;
          received_at?: string | null;
          received_by?: string | null;
          ref?: string;
          registration?: string | null;
          serial_number?: string | null;
          source_request_id?: string | null;
          status?: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          accessories?: string | null;
          actual_hours?: number | null;
          asset_id?: string | null;
          assigned_staff_id?: string | null;
          authorised_at?: string | null;
          authorised_by?: string | null;
          authorised_limit?: number | null;
          authorised_via?: string | null;
          client_id?: string | null;
          condition_notes?: string | null;
          contact_email?: string | null;
          contact_name?: string | null;
          contact_phone?: string | null;
          created_at?: string;
          description?: string | null;
          due_date?: string | null;
          estimated_hours?: number | null;
          id?: string;
          intake_type?: string;
          is_callout?: boolean;
          site_address?: string | null;
          visit_date?: string | null;
          visit_from?: string | null;
          visit_to?: string | null;
          callout_crew?: string[];
          make_model?: string | null;
          meter_reading?: number | null;
          priority?: string;
          received_at?: string | null;
          received_by?: string | null;
          ref?: string;
          registration?: string | null;
          serial_number?: string | null;
          source_request_id?: string | null;
          status?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "jobs_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "jobs_source_request_id_fkey";
            columns: ["source_request_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      labour_rates: {
        Row: {
          hourly_cost: number;
          updated_at: string;
          updated_by: string | null;
          user_id: string;
        };
        Insert: {
          hourly_cost: number;
          updated_at?: string;
          updated_by?: string | null;
          user_id: string;
        };
        Update: {
          hourly_cost?: number;
          updated_at?: string;
          updated_by?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      lookup_cache: {
        Row: {
          fetched_at: string;
          key: string;
          kind: string;
          result: Json | null;
        };
        Insert: {
          fetched_at?: string;
          key: string;
          kind: string;
          result?: Json | null;
        };
        Update: {
          fetched_at?: string;
          key?: string;
          kind?: string;
          result?: Json | null;
        };
        Relationships: [];
      };
      mfa_backup_codes: {
        Row: {
          code_hash: string;
          created_at: string;
          id: string;
          used_at: string | null;
          user_id: string;
        };
        Insert: {
          code_hash: string;
          created_at?: string;
          id?: string;
          used_at?: string | null;
          user_id: string;
        };
        Update: {
          code_hash?: string;
          created_at?: string;
          id?: string;
          used_at?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      mfa_rate_limits: {
        Row: {
          action: string;
          attempt_count: number;
          locked_until: string | null;
          updated_at: string;
          user_id: string;
          window_started_at: string;
        };
        Insert: {
          action: string;
          attempt_count?: number;
          locked_until?: string | null;
          updated_at?: string;
          user_id: string;
          window_started_at?: string;
        };
        Update: {
          action?: string;
          attempt_count?: number;
          locked_until?: string | null;
          updated_at?: string;
          user_id?: string;
          window_started_at?: string;
        };
        Relationships: [];
      };
      mfa_trusted_devices: {
        Row: {
          created_at: string;
          device_label: string | null;
          expires_at: string;
          id: string;
          last_used_at: string;
          token_hash: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          device_label?: string | null;
          expires_at: string;
          id?: string;
          last_used_at?: string;
          token_hash: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          device_label?: string | null;
          expires_at?: string;
          id?: string;
          last_used_at?: string;
          token_hash?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      mfa_trusted_sessions: {
        Row: {
          created_at: string;
          device_id: string | null;
          expires_at: string;
          session_id: string;
          user_id: string;
          via: string;
        };
        Insert: {
          created_at?: string;
          device_id?: string | null;
          expires_at: string;
          session_id: string;
          user_id: string;
          via?: string;
        };
        Update: {
          created_at?: string;
          device_id?: string | null;
          expires_at?: string;
          session_id?: string;
          user_id?: string;
          via?: string;
        };
        Relationships: [
          {
            foreignKeyName: "mfa_trusted_sessions_device_id_fkey";
            columns: ["device_id"];
            isOneToOne: false;
            referencedRelation: "mfa_trusted_devices";
            referencedColumns: ["id"];
          },
        ];
      };
      monthly_revenue_goals: {
        Row: {
          created_at: string;
          goal_amount: number;
          id: number;
          month: number;
          set_by: string | null;
          year: number;
        };
        Insert: {
          created_at?: string;
          goal_amount: number;
          id?: never;
          month: number;
          set_by?: string | null;
          year: number;
        };
        Update: {
          created_at?: string;
          goal_amount?: number;
          id?: never;
          month?: number;
          set_by?: string | null;
          year?: number;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          link: string | null;
          message: string | null;
          read: boolean;
          title: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          link?: string | null;
          message?: string | null;
          read?: boolean;
          title: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          link?: string | null;
          message?: string | null;
          read?: boolean;
          title?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          address: string | null;
          avatar_url: string | null;
          company_name: string | null;
          contact_person: string | null;
          created_at: string;
          full_name: string | null;
          id: string;
          invite_accepted_at: string | null;
          invited_at: string | null;
          is_active: boolean;
          is_super_admin: boolean;
          last_sign_in_at: string | null;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          address?: string | null;
          avatar_url?: string | null;
          company_name?: string | null;
          contact_person?: string | null;
          created_at?: string;
          full_name?: string | null;
          id: string;
          invite_accepted_at?: string | null;
          invited_at?: string | null;
          is_active?: boolean;
          is_super_admin?: boolean;
          last_sign_in_at?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          avatar_url?: string | null;
          company_name?: string | null;
          contact_person?: string | null;
          created_at?: string;
          full_name?: string | null;
          id?: string;
          invite_accepted_at?: string | null;
          invited_at?: string | null;
          is_active?: boolean;
          is_super_admin?: boolean;
          last_sign_in_at?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      project_events: {
        Row: {
          actor_id: string | null;
          client_visible: boolean;
          created_at: string;
          data: NonNullable<Json>;
          id: number;
          job_id: string;
          kind: string;
        };
        Insert: {
          actor_id?: string | null;
          client_visible?: boolean;
          created_at?: string;
          data?: NonNullable<Json>;
          id?: never;
          job_id: string;
          kind: string;
        };
        Update: {
          actor_id?: string | null;
          client_visible?: boolean;
          created_at?: string;
          data?: NonNullable<Json>;
          id?: never;
          job_id?: string;
          kind?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_events_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      project_quote_items: {
        Row: {
          description: string;
          id: string;
          position: number;
          quantity: number;
          quote_id: string;
          unit_price: number;
        };
        Insert: {
          description: string;
          id?: string;
          position?: number;
          quantity?: number;
          quote_id: string;
          unit_price?: number;
        };
        Update: {
          description?: string;
          id?: string;
          position?: number;
          quantity?: number;
          quote_id?: string;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "project_quote_items_quote_id_fkey";
            columns: ["quote_id"];
            isOneToOne: false;
            referencedRelation: "project_quotes";
            referencedColumns: ["id"];
          },
        ];
      };
      project_quotes: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string | null;
          decided_at: string | null;
          decided_by: string | null;
          decision_note: string | null;
          id: string;
          job_id: string;
          kind: string;
          notes: string | null;
          number: number;
          reason: string | null;
          schedule_impact_days: number | null;
          sent_at: string | null;
          status: string;
          subtotal: number;
          tax_rate: number | null;
          title: string;
          updated_at: string;
          valid_until: string | null;
        };
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          job_id: string;
          kind: string;
          notes?: string | null;
          number?: number;
          reason?: string | null;
          schedule_impact_days?: number | null;
          sent_at?: string | null;
          status?: string;
          subtotal?: number;
          tax_rate?: number | null;
          title?: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          decided_at?: string | null;
          decided_by?: string | null;
          decision_note?: string | null;
          id?: string;
          job_id?: string;
          kind?: string;
          notes?: string | null;
          number?: number;
          reason?: string | null;
          schedule_impact_days?: number | null;
          sent_at?: string | null;
          status?: string;
          subtotal?: number;
          tax_rate?: number | null;
          title?: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "project_quotes_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      project_ref_counters: {
        Row: {
          last_value: number;
          period: string;
        };
        Insert: {
          last_value?: number;
          period: string;
        };
        Update: {
          last_value?: number;
          period?: string;
        };
        Relationships: [];
      };
      purchase_order_items: {
        Row: {
          description: string;
          id: string;
          item_id: string | null;
          po_id: string;
          position: number;
          quantity: number;
          quantity_received: number;
          request_item_id: string | null;
          unit_cost: number;
        };
        Insert: {
          description: string;
          id?: string;
          item_id?: string | null;
          po_id: string;
          position?: number;
          quantity: number;
          quantity_received?: number;
          request_item_id?: string | null;
          unit_cost?: number;
        };
        Update: {
          description?: string;
          id?: string;
          item_id?: string | null;
          po_id?: string;
          position?: number;
          quantity?: number;
          quantity_received?: number;
          request_item_id?: string | null;
          unit_cost?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_po_id_fkey";
            columns: ["po_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_items_request_item_id_fkey";
            columns: ["request_item_id"];
            isOneToOne: false;
            referencedRelation: "stock_request_items";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_orders: {
        Row: {
          approved_at: string | null;
          approved_by: string | null;
          cancel_note: string | null;
          cancelled_at: string | null;
          cancelled_by: string | null;
          created_at: string;
          created_by: string | null;
          currency: string | null;
          decision_note: string | null;
          expected_at: string | null;
          id: string;
          job_id: string | null;
          notes: string | null;
          ordered_at: string | null;
          po_number: string;
          quote_file_name: string | null;
          quote_file_path: string | null;
          received_at: string | null;
          status: string;
          submitted_by: string | null;
          subtotal: number;
          supplier_id: string | null;
          updated_at: string;
        };
        Insert: {
          approved_at?: string | null;
          approved_by?: string | null;
          cancel_note?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          decision_note?: string | null;
          expected_at?: string | null;
          id?: string;
          job_id?: string | null;
          notes?: string | null;
          ordered_at?: string | null;
          po_number?: string;
          quote_file_name?: string | null;
          quote_file_path?: string | null;
          received_at?: string | null;
          status?: string;
          submitted_by?: string | null;
          subtotal?: number;
          supplier_id?: string | null;
          updated_at?: string;
        };
        Update: {
          approved_at?: string | null;
          approved_by?: string | null;
          cancel_note?: string | null;
          cancelled_at?: string | null;
          cancelled_by?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: string | null;
          decision_note?: string | null;
          expected_at?: string | null;
          id?: string;
          job_id?: string | null;
          notes?: string | null;
          ordered_at?: string | null;
          po_number?: string;
          quote_file_name?: string | null;
          quote_file_path?: string | null;
          received_at?: string | null;
          status?: string;
          submitted_by?: string | null;
          subtotal?: number;
          supplier_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_orders_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      push_subscriptions: {
        Row: {
          auth: string;
          created_at: string;
          endpoint: string;
          id: string;
          p256dh: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          auth: string;
          created_at?: string;
          endpoint: string;
          id?: string;
          p256dh: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          auth?: string;
          created_at?: string;
          endpoint?: string;
          id?: string;
          p256dh?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      quote_links: {
        Row: {
          created_at: string;
          created_by: string | null;
          expires_at: string;
          first_viewed_at: string | null;
          id: string;
          quote_id: string;
          revoked_at: string | null;
          sent_to: string | null;
          token_hash: string;
          used_at: string | null;
          view_count: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          expires_at: string;
          first_viewed_at?: string | null;
          id?: string;
          quote_id: string;
          revoked_at?: string | null;
          sent_to?: string | null;
          token_hash: string;
          used_at?: string | null;
          view_count?: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          first_viewed_at?: string | null;
          id?: string;
          quote_id?: string;
          revoked_at?: string | null;
          sent_to?: string | null;
          token_hash?: string;
          used_at?: string | null;
          view_count?: number;
        };
        Relationships: [
          {
            foreignKeyName: "quote_links_quote_id_fkey";
            columns: ["quote_id"];
            isOneToOne: false;
            referencedRelation: "project_quotes";
            referencedColumns: ["id"];
          },
        ];
      };
      request_quote_items: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          quantity: number;
          request_id: string;
          unit_price: number;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          description: string;
          id?: string;
          quantity?: number;
          request_id: string;
          unit_price?: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          quantity?: number;
          request_id?: string;
          unit_price?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "request_quote_items_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "client_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      saved_reports: {
        Row: {
          config: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          updated_at: string;
        };
        Insert: {
          config?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          config?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      shipments: {
        Row: {
          carrier: string | null;
          choice_made_at: string | null;
          client_notes: string | null;
          collector_id_number: string | null;
          collector_name: string | null;
          collector_phone: string | null;
          created_at: string;
          currency: string | null;
          delivery_address: string | null;
          id: string;
          job_id: string;
          method: string | null;
          notified_at: string | null;
          preferred_date: string | null;
          shipped_at: string | null;
          shipped_by: string | null;
          shipping_cost: number | null;
          status: string;
          tracking_number: string | null;
          tracking_url: string | null;
          updated_at: string;
          vehicle_make: string | null;
          vehicle_registration: string | null;
        };
        Insert: {
          carrier?: string | null;
          choice_made_at?: string | null;
          client_notes?: string | null;
          collector_id_number?: string | null;
          collector_name?: string | null;
          collector_phone?: string | null;
          created_at?: string;
          currency?: string | null;
          delivery_address?: string | null;
          id?: string;
          job_id: string;
          method?: string | null;
          notified_at?: string | null;
          preferred_date?: string | null;
          shipped_at?: string | null;
          shipped_by?: string | null;
          shipping_cost?: number | null;
          status?: string;
          tracking_number?: string | null;
          tracking_url?: string | null;
          updated_at?: string;
          vehicle_make?: string | null;
          vehicle_registration?: string | null;
        };
        Update: {
          carrier?: string | null;
          choice_made_at?: string | null;
          client_notes?: string | null;
          collector_id_number?: string | null;
          collector_name?: string | null;
          collector_phone?: string | null;
          created_at?: string;
          currency?: string | null;
          delivery_address?: string | null;
          id?: string;
          job_id?: string;
          method?: string | null;
          notified_at?: string | null;
          preferred_date?: string | null;
          shipped_at?: string | null;
          shipped_by?: string | null;
          shipping_cost?: number | null;
          status?: string;
          tracking_number?: string | null;
          tracking_url?: string | null;
          updated_at?: string;
          vehicle_make?: string | null;
          vehicle_registration?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "shipments_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: true;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
        ];
      };
      signup_codes: {
        Row: {
          active: boolean;
          code: string;
          created_at: string;
          created_by: string | null;
          expires_at: string | null;
          id: string;
          label: string | null;
          max_uses: number | null;
          role: Database["public"]["Enums"]["app_role"];
          updated_at: string;
          uses_count: number;
        };
        Insert: {
          active?: boolean;
          code: string;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          id?: string;
          label?: string | null;
          max_uses?: number | null;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
          uses_count?: number;
        };
        Update: {
          active?: boolean;
          code?: string;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string | null;
          id?: string;
          label?: string | null;
          max_uses?: number | null;
          role?: Database["public"]["Enums"]["app_role"];
          updated_at?: string;
          uses_count?: number;
        };
        Relationships: [];
      };
      stock_request_items: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          item_id: string | null;
          quantity: number;
          quantity_issued: number;
          quote_item_id: string | null;
          request_id: string;
          status: string;
        };
        Insert: {
          created_at?: string;
          description: string;
          id?: string;
          item_id?: string | null;
          quantity: number;
          quantity_issued?: number;
          quote_item_id?: string | null;
          request_id: string;
          status?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          item_id?: string | null;
          quantity?: number;
          quantity_issued?: number;
          quote_item_id?: string | null;
          request_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_request_items_item_id_fkey";
            columns: ["item_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_request_items_quote_item_id_fkey";
            columns: ["quote_item_id"];
            isOneToOne: false;
            referencedRelation: "project_quote_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_request_items_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "stock_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_requests: {
        Row: {
          created_at: string;
          id: string;
          job_id: string;
          needed_by: string | null;
          notes: string | null;
          requested_by: string | null;
          status: string;
          task_id: string | null;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          job_id: string;
          needed_by?: string | null;
          notes?: string | null;
          requested_by?: string | null;
          status?: string;
          task_id?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          job_id?: string;
          needed_by?: string | null;
          notes?: string | null;
          requested_by?: string | null;
          status?: string;
          task_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stock_requests_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      suppliers: {
        Row: {
          address: string | null;
          contact_name: string | null;
          created_at: string;
          email: string | null;
          id: string;
          name: string;
          notes: string | null;
          phone: string | null;
          updated_at: string;
        };
        Insert: {
          address?: string | null;
          contact_name?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          name: string;
          notes?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          contact_name?: string | null;
          created_at?: string;
          email?: string | null;
          id?: string;
          name?: string;
          notes?: string | null;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      system_notices: {
        Row: {
          created_at: string;
          expires_at: string | null;
          id: string;
          message: string | null;
          title: string;
          url: string | null;
          user_id: string | null;
        };
        Insert: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          message?: string | null;
          title: string;
          url?: string | null;
          user_id?: string | null;
        };
        Update: {
          created_at?: string;
          expires_at?: string | null;
          id?: string;
          message?: string | null;
          title?: string;
          url?: string | null;
          user_id?: string | null;
        };
        Relationships: [];
      };
      task_handoffs: {
        Row: {
          created_at: string;
          from_user: string;
          hours: number | null;
          id: string;
          job_id: string;
          next_task_id: string | null;
          note: string;
          task_id: string;
        };
        Insert: {
          created_at?: string;
          from_user: string;
          hours?: number | null;
          id?: string;
          job_id: string;
          next_task_id?: string | null;
          note: string;
          task_id: string;
        };
        Update: {
          created_at?: string;
          from_user?: string;
          hours?: number | null;
          id?: string;
          job_id?: string;
          next_task_id?: string | null;
          note?: string;
          task_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_handoffs_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_handoffs_next_task_id_fkey";
            columns: ["next_task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_handoffs_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      task_timers: {
        Row: {
          job_id: string;
          started_at: string;
          task_id: string;
          user_id: string;
        };
        Insert: {
          job_id: string;
          started_at?: string;
          task_id: string;
          user_id: string;
        };
        Update: {
          job_id?: string;
          started_at?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_timers_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "task_timers_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      time_entries: {
        Row: {
          created_at: string;
          edited_at: string | null;
          edited_by: string | null;
          hours: number;
          id: string;
          job_id: string;
          note: string | null;
          task_id: string | null;
          user_id: string;
          work_date: string;
        };
        Insert: {
          created_at?: string;
          edited_at?: string | null;
          edited_by?: string | null;
          hours: number;
          id?: string;
          job_id: string;
          note?: string | null;
          task_id?: string | null;
          user_id: string;
          work_date?: string;
        };
        Update: {
          created_at?: string;
          edited_at?: string | null;
          edited_by?: string | null;
          hours?: number;
          id?: string;
          job_id?: string;
          note?: string | null;
          task_id?: string | null;
          user_id?: string;
          work_date?: string;
        };
        Relationships: [
          {
            foreignKeyName: "time_entries_job_id_fkey";
            columns: ["job_id"];
            isOneToOne: false;
            referencedRelation: "jobs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "time_entries_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "job_tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      user_permissions: {
        Row: {
          created_at: string;
          granted_by: string | null;
          permission: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          granted_by?: string | null;
          permission: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          granted_by?: string | null;
          permission?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      workshop_admin_contacts: {
        Row: {
          id: number;
          super_admin_email: string | null;
          updated_at: string;
          vapid_public_key: string | null;
        };
        Insert: {
          id?: number;
          super_admin_email?: string | null;
          updated_at?: string;
          vapid_public_key?: string | null;
        };
        Update: {
          id?: number;
          super_admin_email?: string | null;
          updated_at?: string;
          vapid_public_key?: string | null;
        };
        Relationships: [];
      };
      workshop_settings: {
        Row: {
          address: string | null;
          brand_accent_hsl: string | null;
          brand_primary_hsl: string | null;
          contact_email: string | null;
          currency: string | null;
          default_payment_instructions: string | null;
          default_tax_rate: number | null;
          email_notifications_enabled: boolean | null;
          payment_terms_days: number;
          vat_number: string | null;
          enabled_currencies: string[];
          enabled_industries: string[];
          feature_flags: Json | null;
          from_email: string | null;
          handover_payment: string;
          timer_closing_time: string | null;
          id: number;
          industry: string;
          instance_version: string | null;
          login_image_url: string | null;
          logo_url: string | null;
          monthly_goal: number | null;
          notify_job_status: boolean | null;
          notify_low_inventory: boolean | null;
          notify_new_appointment: boolean | null;
          overhead_percent: number;
          phone: string | null;
          project_ref_prefix: string;
          purchase_manager_limit: number;
          qc_block_self_pass: boolean;
          qc_checklist: string[];
          vapid_public_key: string | null;
          workshop_name: string | null;
        };
        Insert: {
          address?: string | null;
          brand_accent_hsl?: string | null;
          brand_primary_hsl?: string | null;
          contact_email?: string | null;
          currency?: string | null;
          default_payment_instructions?: string | null;
          default_tax_rate?: number | null;
          email_notifications_enabled?: boolean | null;
          payment_terms_days?: number;
          vat_number?: string | null;
          enabled_currencies?: string[];
          enabled_industries?: string[];
          feature_flags?: Json | null;
          from_email?: string | null;
          handover_payment?: string;
          timer_closing_time?: string | null;
          id?: number;
          industry?: string;
          instance_version?: string | null;
          login_image_url?: string | null;
          logo_url?: string | null;
          monthly_goal?: number | null;
          notify_job_status?: boolean | null;
          notify_low_inventory?: boolean | null;
          notify_new_appointment?: boolean | null;
          overhead_percent?: number;
          phone?: string | null;
          project_ref_prefix?: string;
          purchase_manager_limit?: number;
          qc_block_self_pass?: boolean;
          qc_checklist?: string[];
          vapid_public_key?: string | null;
          workshop_name?: string | null;
        };
        Update: {
          address?: string | null;
          brand_accent_hsl?: string | null;
          brand_primary_hsl?: string | null;
          contact_email?: string | null;
          currency?: string | null;
          default_payment_instructions?: string | null;
          default_tax_rate?: number | null;
          email_notifications_enabled?: boolean | null;
          payment_terms_days?: number;
          vat_number?: string | null;
          enabled_currencies?: string[];
          enabled_industries?: string[];
          feature_flags?: Json | null;
          from_email?: string | null;
          handover_payment?: string;
          timer_closing_time?: string | null;
          id?: number;
          industry?: string;
          instance_version?: string | null;
          login_image_url?: string | null;
          logo_url?: string | null;
          monthly_goal?: number | null;
          notify_job_status?: boolean | null;
          notify_low_inventory?: boolean | null;
          notify_new_appointment?: boolean | null;
          overhead_percent?: number;
          phone?: string | null;
          project_ref_prefix?: string;
          purchase_manager_limit?: number;
          qc_block_self_pass?: boolean;
          qc_checklist?: string[];
          vapid_public_key?: string | null;
          workshop_name?: string | null;
        };
        Relationships: [];
      };
    };
    Views: {
      workshop_settings_public: {
        Row: {
          address: string | null;
          brand_accent_hsl: string | null;
          brand_primary_hsl: string | null;
          contact_email: string | null;
          currency: string | null;
          default_tax_rate: number | null;
          enabled_currencies: string[] | null;
          id: number | null;
          industry: string | null;
          login_image_url: string | null;
          logo_url: string | null;
          phone: string | null;
          vapid_public_key: string | null;
          vat_number: string | null;
          workshop_name: string | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      _assert_references_intact: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      _insertable_columns: { Args: { _table: string }; Returns: string };
      _sync_identity: { Args: { _table: string }; Returns: undefined };
      accept_client_request: {
        Args: { _assigned_staff_id?: string; _request_id: string };
        Returns: string;
      };
      accounting_active_provider: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      accounting_claim_jobs: {
        Args: { _limit: number };
        Returns: {
          action: string;
          attempts: number;
          created_at: string;
          entity_type: string;
          external_id: string | null;
          finished_at: string | null;
          id: number;
          last_error: string | null;
          local_id: string | null;
          next_attempt_at: string;
          provider: string;
          result: Json | null;
          status: string;
        }[];
        SetofOptions: {
          from: "*";
          to: "accounting_queue";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      accounting_enqueue: {
        Args: {
          _action: string;
          _entity: string;
          _external: string;
          _local: string;
          _provider: string;
        };
        Returns: undefined;
      };
      accounting_invoice_status: {
        Args: { _invoice_id: string };
        Returns: {
          external_number: string;
          external_url: string;
          job_attempts: number;
          job_error: string;
          job_status: string;
          org_name: string;
          provider: string;
          send_from: string;
          synced_at: string;
        }[];
      };
      accounting_mark_paid: {
        Args: { _invoice_id: string; _paid_at: string; _provider: string };
        Returns: boolean;
      };
      accounting_sync_invoice: {
        Args: { _invoice_id: string };
        Returns: undefined;
      };
      add_project_event: {
        Args: {
          _client_visible?: boolean;
          _data?: Json;
          _job_id: string;
          _kind: string;
        };
        Returns: undefined;
      };
      adjust_stock: {
        Args: { _item_id: string; _note?: string; _quantity: number; _type: string };
        Returns: number;
      };
      admin_set_user_role: {
        Args: {
          _caller_user_id: string;
          _role: Database["public"]["Enums"]["app_role"];
          _target_user_id: string;
        };
        Returns: Database["public"]["Enums"]["app_role"];
      };
      book_appointment: {
        Args: { _asset_id?: string; _date: string; _description?: string; _time: string; _title: string; _type: string };
        Returns: string;
      };
      book_request_dropoff: {
        Args: { _date: string; _request_id: string; _time: string };
        Returns: string;
      };
      approve_project_without_quote: { Args: { _job_id: string }; Returns: string };
      assert_verified_session: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      assistant_record_usage: {
        Args: {
          p_handed_over?: boolean;
          p_input: number;
          p_output: number;
          p_role: string;
          p_user: string;
        };
        Returns: undefined;
      };
      cancel_purchase_order: {
        Args: { _po_id: string; _reason: string };
        Returns: undefined;
      };
      cancel_request_line: { Args: { _line_id: string }; Returns: undefined };
      can_approve_purchase: {
        Args: { _amount: number; _user_id: string };
        Returns: boolean;
      };
      can_bill: { Args: { _uid: string }; Returns: boolean };
      can_fix_time: { Args: { _owner: string; _uid: string }; Returns: boolean };
      clear_demo_invoices: { Args: Record<PropertyKey, never>; Returns: number };
      can_manage_assets: { Args: { _uid: string }; Returns: boolean };
      can_quote: { Args: { _user_id: string }; Returns: boolean };
      can_run_job: { Args: { _user_id: string }; Returns: boolean };
      can_view_job: {
        Args: { _job_id: string; _user_id: string };
        Returns: boolean;
      };
      can_view_job_path: {
        Args: { _folder: string; _user_id: string };
        Returns: boolean;
      };
      choose_handover: {
        Args: {
          _address?: string;
          _job_id: string;
          _method: string;
          _notes?: string;
          _preferred_date?: string;
        };
        Returns: undefined;
      };
      client_decide_quote: {
        Args: { _approve: boolean; _reason?: string; _request_id: string };
        Returns: string;
      };
      close_project: { Args: { _job_id: string; _reason?: string }; Returns: string };
      client_id_by_email: { Args: { _email: string }; Returns: string };
      client_mark_invoice_paid: {
        Args: { _invoice_id: string };
        Returns: string;
      };
      complete_asset_reminder: {
        Args: {
          _done_on?: string;
          _job?: string;
          _meter?: number;
          _reminder: string;
        };
        Returns: {
          active: boolean;
          asset_id: string;
          created_at: string;
          due_date: string | null;
          due_meter: number | null;
          id: string;
          interval_meter: number | null;
          interval_months: number | null;
          last_done_job_id: string | null;
          last_done_meter: number | null;
          last_done_on: string | null;
          notes: string | null;
          notified_at: string | null;
          title: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "asset_reminders";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_project: { Args: { _p: Json }; Returns: string };
      create_callout: { Args: { _p: Json }; Returns: string };
      callout_on_my_way: { Args: { _job_id: string }; Returns: undefined };
      reschedule_callout: { Args: { _job_id: string; _p: Json }; Returns: undefined };
      sign_off_callout: {
        Args: { _job_id: string; _name: string; _signature_path: string; _note?: string; _reason?: string };
        Returns: string;
      };
      callout_billing_status: {
        Args: { _job_id: string };
        Returns: {
          client_marked_paid: boolean;
          currency: string;
          invoice_count: number;
          invoice_id: string;
          invoice_number: string;
          job_id: string;
          open_count: number;
          outstanding: number;
          status: string;
          total: number;
        }[];
      };
      callout_sent_invoice: {
        Args: { _job_id: string };
        Returns: { client_id: string; currency: string; id: string; invoice_number: string; send_from: string | null; total: number }[];
      };
      stock_picker: {
        Args: Record<PropertyKey, never>;
        Returns: { id: string; name: string; quantity: number; unit: string }[];
      };
      field_workers: { Args: Record<PropertyKey, never>; Returns: { full_name: string; id: string }[] };
      is_field_worker: { Args: { _uid: string }; Returns: boolean };
      is_callout_crew: { Args: { _job_id: string; _uid: string }; Returns: boolean };
      create_quote_link: {
        Args: { _quote_id: string; _sent_to?: string };
        Returns: string;
      };
      dashboard_today: {
        Args: {
          p_include_appointments?: boolean;
          p_include_invites?: boolean;
          p_paid_since: string;
          p_stale_quote_before: string;
          p_today: string;
        };
        Returns: Json;
      };
      dashboard_todo_projects: {
        Args: { p_kind: string };
        Returns: Database["public"]["Tables"]["jobs"]["Row"][];
        SetofOptions: {
          from: "*";
          to: "jobs";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      decide_project_quote: {
        Args: { _accept: boolean; _note?: string; _quote_id: string };
        Returns: string;
      };
      decide_purchase_order: {
        Args: { _approve: boolean; _note?: string; _po_id: string };
        Returns: string;
      };
      decide_quote_by_link: {
        Args: {
          _accept: boolean;
          _ip?: string;
          _name: string;
          _note?: string;
          _token: string;
        };
        Returns: string;
      };
      decline_client_request: {
        Args: { _reason: string; _request_id: string };
        Returns: undefined;
      };
      export_workshop_data: { Args: Record<PropertyKey, never>; Returns: Json };
      get_job_completion_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          count: number;
          status: string;
        }[];
      };
      get_monthly_bookings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          count: number;
          month: string;
        }[];
      };
      get_monthly_revenue: {
        Args: Record<PropertyKey, never>;
        Returns: {
          month: string;
          revenue: number;
        }[];
      };
      get_my_basic_profile: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          avatar_url: string;
          company_name: string;
          full_name: string;
          invite_accepted_at: string;
          phone: string;
        }[];
      };
      get_public_workshop_settings: {
        Args: Record<PropertyKey, never>;
        Returns: {
          address: string;
          brand_accent_hsl: string;
          brand_primary_hsl: string;
          contact_email: string;
          currency: string;
          default_tax_rate: number;
          enabled_currencies: string[];
          id: number;
          industry: string;
          login_image_url: string;
          logo_url: string;
          phone: string;
          vapid_public_key: string;
          vat_number: string;
          workshop_name: string;
        }[];
      };
      get_user_role: {
        Args: { _user_id: string };
        Returns: Database["public"]["Enums"]["app_role"];
      };
      goal_summary: {
        Args: { _from: string; _to: string };
        Returns: {
          delivered_value: number;
          handoffs: number;
          hours_logged: number;
          projects_finished: number;
          projects_shipped: number;
        }[];
      };
      handoff_task: {
        Args: {
          _hours?: number;
          _next_task_id?: string;
          _note: string;
          _task_id: string;
        };
        Returns: string;
      };
      handover_balance: {
        Args: { _job_id: string };
        Returns: { can_take: boolean; currency: string | null; invoices: number; owed: number }[];
      };
      handover_payment_policy: {
        Args: Record<PropertyKey, never>;
        Returns: string;
      };
      has_permission: {
        Args: { _permission: string; _user_id: string };
        Returns: boolean;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      invoice_status_move_allowed: { Args: { _from: string; _to: string }; Returns: boolean };
      is_feature_enabled: { Args: { feature_key: string }; Returns: boolean };
      is_reserved_task_title: { Args: { _title: string }; Returns: boolean };
      is_storekeeper: { Args: { _user_id: string }; Returns: boolean };
      issue_parts: {
        Args: {
          _item_id?: string;
          _quantity: number;
          _request_item_id: string;
        };
        Returns: undefined;
      };
      link_appointment_to_project: {
        Args: { _appointment_id: string; _job_id: string };
        Returns: undefined;
      };
      log_help_view: { Args: { p_page_key: string }; Returns: undefined };
      log_task_time: {
        Args: {
          _hours: number;
          _note?: string;
          _task_id: string;
          _user_id?: string;
          _work_date?: string;
        };
        Returns: string;
      };
      mark_purchase_ordered: {
        Args: { _expected?: string; _po_id: string };
        Returns: undefined;
      };
      mark_shipped: {
        Args: { _d: Json; _job_id: string; _reason?: string };
        Returns: boolean;
      };
      mfa_satisfied: { Args: Record<PropertyKey, never>; Returns: boolean };
      move_project_back: {
        Args: { _job_id: string; _reason: string; _to: string };
        Returns: string;
      };
      my_permissions: { Args: Record<PropertyKey, never>; Returns: string[] };
      next_project_ref: { Args: { _at?: string }; Returns: string };
      notify_ready_to_ship: {
        Args: { _job_id: string; _message?: string };
        Returns: undefined;
      };
      notify_users: {
        Args: {
          _link: string;
          _message: string;
          _title: string;
          _users: string[];
        };
        Returns: undefined;
      };
      peek_signup_code: {
        Args: { _code: string };
        Returns: {
          role: Database["public"]["Enums"]["app_role"];
          valid: boolean;
        }[];
      };
      permission_holders: { Args: { _permission: string }; Returns: string[] };
      permission_keys: { Args: Record<PropertyKey, never>; Returns: string[] };
      profile_flags_unchanged: {
        Args: { _active: boolean; _id: string; _super: boolean };
        Returns: boolean;
      };
      project_billing_status: {
        Args: { _job_ids: string[] };
        Returns: {
          client_marked_paid: boolean;
          currency: string;
          invoice_count: number;
          invoice_id: string;
          invoice_number: string;
          job_id: string;
          open_count: number;
          outstanding: number;
          status: string;
          total: number;
        }[];
      };
      project_financials: {
        Args: { _from?: string; _to?: string };
        Returns: {
          assignees: string[];
          charged: number;
          client_name: string;
          due_date: string;
          estimated_hours: number;
          finished_at: string;
          forecast_cost: number;
          forecast_profit: number;
          id: string;
          intake_type: string;
          invoiced: number;
          labour_cost: number;
          labour_hours: number;
          margin_pct: number;
          materials_needed_qty: number;
          materials_needed_value: number;
          materials_used_cost: number;
          outcome: string;
          overhead: number;
          paid: number;
          profit: number;
          quoted_pending: number;
          received_at: string;
          ref: string;
          shipping_cost: number;
          status: string;
          title: string;
          total_cost: number;
        }[];
      };
      project_people: {
        Args: { _job_id: string };
        Returns: {
          company_name: string | null;
          email: string | null;
          full_name: string | null;
          id: string;
          person: string;
          phone: string | null;
          portal: boolean | null;
        }[];
      };
      project_quote_label: {
        Args: { _job_id: string; _kind: string; _number: number };
        Returns: string;
      };
      provision_account: {
        Args: {
          _email: string;
          _role: Database["public"]["Enums"]["app_role"];
        };
        Returns: undefined;
      };
      quality_check: {
        Args: {
          _checklist?: string[];
          _close_open_tasks?: boolean;
          _job_id: string;
          _note?: string;
          _pass: boolean;
          _rework_task_ids?: string[];
        };
        Returns: string;
      };
      quality_check_settings: {
        Args: Record<PropertyKey, never>;
        Returns: { block_self_pass: boolean; checklist: string[] }[];
      };
      quote_link_view: { Args: { _token: string }; Returns: Json };
      receive_purchase_order: {
        Args: {
          _allow_over?: boolean;
          _issue?: boolean;
          _lines: Json;
          _po_id: string;
        };
        Returns: string;
      };
      reception_recent_contacts: {
        Args: Record<PropertyKey, never>;
        Returns: { email: string | null; last_seen: string; name: string | null; phone: string | null }[];
      };
      record_project_authorisation: {
        Args: { _agreed_by: string; _job_id: string; _limit?: number | null; _via: string };
        Returns: undefined;
      };
      reception_clients: {
        Args: Record<PropertyKey, never>;
        Returns: {
          company_name: string;
          email: string;
          full_name: string;
          id: string;
          phone: string;
          portal: boolean;
        }[];
      };
      record_handover_payment: {
        Args: { _amount: number; _job_id: string; _method: string; _reference?: string };
        Returns: number;
      };
      record_invoice_payment: {
        Args: { _amount: number; _invoice_id: string; _method: string; _paid_on: string; _reference?: string };
        Returns: Json;
      };
      appointment_client_name: { Args: { _appointment_id: string }; Returns: string };
      taken_appointment_slots: { Args: { _date: string }; Returns: string[] };
      update_project_intake: {
        Args: { _job_id: string; _p: Json; _update_asset?: boolean };
        Returns: undefined;
      };
      redeem_signup_code: {
        Args: { _code: string };
        Returns: {
          role: Database["public"]["Enums"]["app_role"];
          valid: boolean;
        }[];
      };
      plan_work_from_quote: {
        Args: { _parts?: Json; _quote_id: string; _tasks?: Json };
        Returns: Json;
      };
      reassign_task: { Args: { _task_id: string; _to?: string | null }; Returns: undefined };
      refresh_stock_request: {
        Args: { _request_id: string };
        Returns: undefined;
      };
      request_parts: {
        Args: {
          _items: Json;
          _job_id: string;
          _needed_by?: string;
          _notes?: string;
          _task_id?: string;
        };
        Returns: string;
      };
      reset_workshop_data: {
        Args: { _full: boolean; _keep_user: string };
        Returns: Json;
      };
      restore_workshop_data: {
        Args: { _caller: string; _data: Json };
        Returns: Json;
      };
      return_parts: {
        Args: {
          _item_id: string;
          _job_id: string;
          _note?: string;
          _quantity: number;
        };
        Returns: undefined;
      };
      review_change_request: {
        Args: { _approve: boolean; _note?: string; _quote_id: string };
        Returns: string;
      };
      save_purchase_order_draft: {
        Args: { _fields: Json; _lines: Json; _po_id: string | null };
        Returns: string;
      };
      send_asset_reminders: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      seed_demo_projects: {
        Args: { _rows: Json };
        Returns: {
          assigned_staff_id: string | null;
          client_id: string | null;
          id: string;
          status: string;
        }[];
      };
      save_invoice: { Args: { _invoice_id: string; _header: Json; _items?: Json | null }; Returns: undefined };
      save_project_quote: {
        Args: { _fields: Json; _job_id: string; _kind: string; _lines: Json; _quote_id: string | null };
        Returns: string;
      };
      send_project_quote: { Args: { _quote_id: string }; Returns: string };
      session_verified: { Args: Record<PropertyKey, never>; Returns: boolean };
      set_invoice_status: { Args: { _invoice_id: string; _status: string; _reason?: string | null }; Returns: undefined };
      set_person_permissions: { Args: { _user_id: string; _permissions: string[] }; Returns: string[] };
      set_feature_flag: {
        Args: { feature_enabled: boolean; feature_key: string };
        Returns: {
          enabled: boolean;
          key: string;
          updated_at: string;
          updated_by: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "feature_flags";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      shop_board: { Args: Record<PropertyKey, never>; Returns: Json };
      start_quality_check: { Args: { _job_id: string }; Returns: string };
      start_task_timer: { Args: { _task_id: string }; Returns: string };
      stop_task_timer: { Args: Record<PropertyKey, never>; Returns: number };
      task_timer_started: { Args: { _task_id: string }; Returns: string | null };
      submit_purchase_order: { Args: { _po_id: string }; Returns: string };
      submit_quote: {
        Args: {
          _currency: string;
          _expires_at: string;
          _items: Json;
          _notes: string;
          _request_id: string;
        };
        Returns: number;
      };
      task_share_value: { Args: { _task_id: string }; Returns: number };
      team_performance: {
        Args: { _from: string; _to: string };
        Returns: {
          full_name: string;
          handoffs: number;
          hours: number;
          labour_cost: number;
          projects: number;
          role: string;
          task_value: number;
          user_id: string;
        }[];
      };
      touch_profile_login: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      update_time_entry: {
        Args: { _hours: number; _id: string; _note?: string; _work_date: string };
        Returns: undefined;
      };
      void_invoice_payment: {
        Args: { _payment_id: string; _reason: string };
        Returns: Json;
      };
      withdraw_project_quote: {
        Args: { _quote_id: string };
        Returns: undefined;
      };
      workshop_data_tables: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      workshop_setup_tables: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
    };
    Enums: {
      app_role: "admin" | "manager" | "staff" | "client";
      broadcast_severity: "info" | "warning" | "critical";
      client_request_status:
        | "pending"
        | "quoted"
        | "accepted"
        | "declined"
        | "cancelled"
        | "converted"
        | "approved"
        | "declined_by_client";
      client_request_type: "quote" | "job";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "staff", "client"],
      broadcast_severity: ["info", "warning", "critical"],
      client_request_status: [
        "pending",
        "quoted",
        "accepted",
        "declined",
        "cancelled",
        "converted",
        "approved",
        "declined_by_client",
      ],
      client_request_type: ["quote", "job"],
    },
  },
} as const;
