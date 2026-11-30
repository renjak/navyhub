-- =====================================================================================
-- ALNAV DMS — SKEMA DATABASE DEMO (web demo KABUZEN)
-- Target: HANYA proyek Supabase demo "ALNAV DMS" (rjuldxmnfljslehxzsom).
-- JANGAN PERNAH dijalankan di produksi (unrczmuesfcelqeesrnp). Blok penjaga di bawah berhenti
-- bila menemukan objek khas produksi.
-- Urutan: schema.sql → functions.sql → seed.sql (lihat README.md).
-- Dasar: skema produksi yang direkonstruksi read-only (tabel, CHECK, UNIQUE, FK antartabel,
-- indeks) dengan perbedaan khusus demo:
--   * FK ke auth.users dihapus (demo tanpa akun login; profiles.id memakai gen_random_uuid()).
--   * Tabel vessel_gps_positions TIDAK dibuat: posisi kapal demo diambil read-only dari
--     /api/demo-position dan simulasi tidak pernah disimpan sebagai telemetri.
--   * Tabel P1 phst_commander_reviews (Komandan Randu) ditambahkan sesuai kontrak SPEC.
--   * Tabel penanda public.demo_meta (sentinel untuk proxy) dan templat private.demo_*.
--   * RLS aktif di SEMUA tabel public TANPA policy; hak anon/authenticated dicabut.
--     Hanya service_role (proxy server /api/demo) yang dapat membaca/menulis.
-- Fungsi, trigger dan RPC ada di functions.sql.
-- =====================================================================================

do $guard$
declare v_other boolean;
begin
  if to_regclass('private.vessel_gps_ingest_config') is not null
     or to_regproc('public.ingest_vessel_gps') is not null
     or to_regproc('public.admin_set_profile_role') is not null then
    raise exception 'STOP: database ini tampak seperti PRODUKSI ALNAV DMS. Skema demo tidak boleh dijalankan di sini.';
  end if;
  if to_regclass('public.units') is not null then
    execute 'select exists (select 1 from public.units where id <> $1)' into v_other using '6440d3a0-0000-4000-8000-000000000644'::uuid;
    if v_other then
      raise exception 'STOP: tabel public.units berisi unit selain unit demo. Hentikan.';
    end if;
  end if;
end
$guard$;

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;
set search_path = public, extensions;

-- ===================== tipe, tabel, constraint, indeks (sama dengan produksi) =====================

CREATE TYPE public.check_result AS ENUM ('pass', 'fail', 'not_applicable');
CREATE TYPE public.log_status AS ENUM ('draft', 'submitted', 'verified');
CREATE TYPE public.maintenance_status AS ENUM ('reported', 'in_progress', 'completed', 'deferred');
CREATE TYPE public.navyhub_role AS ENUM ('admin', 'commander', 'officer', 'operator', 'viewer');
CREATE TYPE public.stock_movement_type AS ENUM ('inbound', 'outbound', 'adjustment');

CREATE TABLE public.activity_logs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  activity_date date DEFAULT CURRENT_DATE NOT NULL,
  activity_time time without time zone,
  title text NOT NULL,
  description text DEFAULT ''::text NOT NULL,
  category text DEFAULT 'Umum'::text NOT NULL,
  status log_status DEFAULT 'draft'::log_status NOT NULL,
  created_by uuid NOT NULL,
  verified_by uuid,
  verified_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  CONSTRAINT activity_logs_pkey PRIMARY KEY (id),
  CONSTRAINT activity_title_length CHECK (((char_length(title) >= 3) AND (char_length(title) <= 180)))
);

CREATE TABLE public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  unit_id uuid,
  actor_id uuid,
  action text NOT NULL,
  table_name text NOT NULL,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT audit_logs_pkey PRIMARY KEY (id)
);

CREATE TABLE public.checklist_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  checklist_id uuid NOT NULL,
  item_order integer DEFAULT 1 NOT NULL,
  item_label text NOT NULL,
  is_required boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT checklist_items_checklist_id_item_order_key UNIQUE (checklist_id, item_order),
  CONSTRAINT checklist_items_pkey PRIMARY KEY (id)
);

CREATE TABLE public.checklist_responses (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  run_id uuid NOT NULL,
  checklist_item_id uuid NOT NULL,
  result check_result NOT NULL,
  notes text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT checklist_responses_run_id_checklist_item_id_key UNIQUE (run_id, checklist_item_id),
  CONSTRAINT checklist_responses_pkey PRIMARY KEY (id)
);

CREATE TABLE public.checklist_runs (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  checklist_id uuid NOT NULL,
  performed_at timestamp with time zone DEFAULT now() NOT NULL,
  performed_by uuid NOT NULL,
  summary text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  duty_date date,
  duty_role text,
  completed_at timestamp with time zone,
  department_code text,
  CONSTRAINT checklist_runs_pkey PRIMARY KEY (id)
);

CREATE TABLE public.checklists (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  category text DEFAULT 'Umum'::text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  assigned_role text,
  scheduled_time time without time zone,
  location_label text,
  instructions text,
  animation_key text,
  sequence_no integer DEFAULT 1 NOT NULL,
  department_code text,
  CONSTRAINT checklists_pkey PRIMARY KEY (id)
);

CREATE TABLE public.daily_watch_assignments (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  duty_date date DEFAULT CURRENT_DATE NOT NULL,
  duty_role text NOT NULL,
  selected_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  watch_type text,
  old_watch_personnel_id uuid,
  new_watch_personnel_id uuid,
  old_watch_name text,
  old_watch_rank text,
  old_watch_nrp text,
  new_watch_name text,
  new_watch_rank text,
  new_watch_nrp text,
  handover_notes text,
  CONSTRAINT daily_watch_assignments_unit_id_duty_date_key UNIQUE (unit_id, duty_date),
  CONSTRAINT daily_watch_assignments_pkey PRIMARY KEY (id),
  CONSTRAINT daily_watch_assignments_duty_role_check CHECK ((duty_role = ANY (ARRAY['Perwira Jaga'::text, 'KKM'::text, 'Komandan'::text]))),
  CONSTRAINT daily_watch_assignments_watch_type_check CHECK (((watch_type IS NULL) OR (watch_type = ANY (ARRAY['Jaga Laut'::text, 'Jaga Darat'::text]))))
);

CREATE TABLE public.daily_watch_reports (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  duty_date date NOT NULL,
  assignment_id uuid,
  report_data jsonb DEFAULT '{}'::jsonb NOT NULL,
  additional_notes text DEFAULT ''::text NOT NULL,
  created_by uuid NOT NULL,
  status text DEFAULT 'draft'::text NOT NULL,
  approval_text text,
  approved_by uuid,
  approved_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  CONSTRAINT daily_watch_reports_unit_id_duty_date_key UNIQUE (unit_id, duty_date),
  CONSTRAINT daily_watch_reports_pkey PRIMARY KEY (id),
  CONSTRAINT daily_watch_reports_approval_text_check CHECK (((approval_text IS NULL) OR (approval_text = 'APPROVED'::text))),
  CONSTRAINT daily_watch_reports_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'submitted'::text, 'approved'::text])))
);

CREATE TABLE public.departments (
  unit_id uuid NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  description text DEFAULT ''::text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT departments_pkey PRIMARY KEY (unit_id, code),
  CONSTRAINT departments_code_check CHECK ((code = ANY (ARRAY['OPS'::text, 'SIN'::text, 'EKA'::text, 'LOG'::text])))
);

CREATE TABLE public.inventory_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  item_code text NOT NULL,
  item_name text NOT NULL,
  category text DEFAULT 'Logistik'::text NOT NULL,
  unit_of_measure text DEFAULT 'unit'::text NOT NULL,
  minimum_stock numeric(14,3) DEFAULT 0 NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  brand text,
  caliber text,
  caliber_unit text,
  ammo_type text,
  lot_no text,
  manufacture_year integer,
  country_of_origin text,
  unit_price numeric(14,2),
  capacity_liters numeric(14,2),
  initial_quantity numeric(14,2) DEFAULT 0 NOT NULL,
  stock_ready numeric(14,2) DEFAULT 0 NOT NULL,
  stock_unready numeric(14,2) DEFAULT 0 NOT NULL,
  secondary_caliber text,
  supply_class text,
  department_code text,
  CONSTRAINT inventory_items_unit_id_item_code_key UNIQUE (unit_id, item_code),
  CONSTRAINT inventory_items_pkey PRIMARY KEY (id),
  CONSTRAINT inventory_items_capacity_check CHECK (((capacity_liters IS NULL) OR (capacity_liters > (0)::numeric))),
  CONSTRAINT inventory_items_initial_check CHECK ((initial_quantity >= (0)::numeric)),
  CONSTRAINT inventory_items_minimum_stock_check CHECK ((minimum_stock >= (0)::numeric)),
  CONSTRAINT inventory_items_price_check CHECK (((unit_price IS NULL) OR (unit_price >= (0)::numeric))),
  CONSTRAINT inventory_items_ready_check CHECK ((stock_ready >= (0)::numeric)),
  CONSTRAINT inventory_items_supply_class_check CHECK (((supply_class IS NULL) OR (supply_class = ANY (ARRAY['I'::text, 'III'::text, 'IV'::text, 'V'::text, 'VIII'::text, 'IX'::text])))),
  CONSTRAINT inventory_items_unready_check CHECK ((stock_unready >= (0)::numeric)),
  CONSTRAINT inventory_items_year_check CHECK (((manufacture_year IS NULL) OR ((manufacture_year >= 1900) AND (manufacture_year <= 2200))))
);

CREATE TABLE public.maintenance_assets (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  asset_code text NOT NULL,
  asset_name text NOT NULL,
  category text DEFAULT 'Peralatan'::text NOT NULL,  -- sama dengan produksi; selalu kirim SEWACO atau PLATFORM
  location_label text,
  condition_label text DEFAULT 'Baik'::text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  CONSTRAINT maintenance_assets_unit_id_asset_code_key UNIQUE (unit_id, asset_code),
  CONSTRAINT maintenance_assets_pkey PRIMARY KEY (id),
  CONSTRAINT maintenance_assets_category_allowed_check CHECK ((category = ANY (ARRAY['SEWACO'::text, 'PLATFORM'::text])))
);

CREATE TABLE public.maintenance_records (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  asset_id uuid,
  report_date date DEFAULT CURRENT_DATE NOT NULL,
  issue_description text NOT NULL,
  action_taken text,
  status maintenance_status DEFAULT 'reported'::maintenance_status NOT NULL,
  reported_by uuid NOT NULL,
  assigned_to uuid,
  completed_at timestamp with time zone,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  CONSTRAINT maintenance_records_pkey PRIMARY KEY (id)
);

CREATE TABLE public.personnel (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  roster_period date DEFAULT '2026-11-01'::date NOT NULL,
  sequence_no integer,
  full_name text NOT NULL,
  birth_place text,
  birth_date date,
  rank_title text,
  nrp text,
  tmt_entry text,
  tmt_last_promotion text,
  "position" text,
  education_general text,
  education_military text,
  education_professional text,
  remarks text,
  source_label text DEFAULT 'Daftar Nominatif KRI Alamang'::text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  CONSTRAINT personnel_pkey PRIMARY KEY (id)
);

CREATE TABLE public.phst_checklist_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  daily_order_id uuid NOT NULL,
  sequence_no integer DEFAULT 0 NOT NULL,
  scheduled_time time without time zone,
  activity_text text NOT NULL,
  result text DEFAULT 'pending'::text NOT NULL,
  checked_by uuid,
  checked_at timestamp with time zone,
  execution_notes text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_checklist_items_daily_order_id_sequence_no_key UNIQUE (daily_order_id, sequence_no),
  CONSTRAINT phst_checklist_items_pkey PRIMARY KEY (id),
  CONSTRAINT phst_checklist_items_result_check CHECK ((result = ANY (ARRAY['pending'::text, 'completed'::text, 'issue'::text, 'not_done'::text])))
);

CREATE TABLE public.phst_daily_orders (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  activity_date date NOT NULL,
  duty_officer text DEFAULT ''::text NOT NULL,
  duty_officer_nrp text,
  duty_division text,
  duty_nco text,
  duty_messenger text,
  duty_attire text,
  situation text,
  readiness_level text,
  main_task text,
  source_file text DEFAULT 'PHST ALAMANG 2025 copy.docx'::text NOT NULL,
  source_verified boolean DEFAULT true NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_daily_orders_unit_id_activity_date_key UNIQUE (unit_id, activity_date),
  CONSTRAINT phst_daily_orders_pkey PRIMARY KEY (id)
);

CREATE TABLE public.phst_execution_records (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  schedule_item_id uuid NOT NULL,
  executed_by uuid NOT NULL,
  executed_at timestamp with time zone DEFAULT now() NOT NULL,
  result text NOT NULL,
  actual_notes text DEFAULT ''::text NOT NULL,
  evidence_path text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_execution_records_pkey PRIMARY KEY (id),
  CONSTRAINT phst_execution_records_result_check CHECK ((result = ANY (ARRAY['completed'::text, 'not_done'::text, 'issue'::text])))
);

CREATE TABLE public.phst_schedule_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  template_id uuid,
  activity_date date NOT NULL,
  scheduled_time time without time zone,
  title text NOT NULL,
  section_code text NOT NULL,
  location_label text,
  assigned_role text,
  instructions text DEFAULT ''::text NOT NULL,
  sequence_no integer DEFAULT 0 NOT NULL,
  source_reference text,
  status text DEFAULT 'planned'::text NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_schedule_items_pkey PRIMARY KEY (id),
  CONSTRAINT phst_schedule_items_section_code_check CHECK ((section_code = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'D'::text, 'F'::text]))),
  CONSTRAINT phst_schedule_items_sequence_no_check CHECK ((sequence_no >= 0)),
  CONSTRAINT phst_schedule_items_status_check CHECK ((status = ANY (ARRAY['planned'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text]))),
  CONSTRAINT phst_schedule_items_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 180)))
);

CREATE TABLE public.phst_templates (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  template_code text NOT NULL,
  title text NOT NULL,
  section_code text NOT NULL,
  description text DEFAULT ''::text NOT NULL,
  default_location text,
  default_time time without time zone,
  assigned_role text,
  sequence_no integer DEFAULT 0 NOT NULL,
  source_reference text,
  is_active boolean DEFAULT true NOT NULL,
  created_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_templates_unit_id_template_code_key UNIQUE (unit_id, template_code),
  CONSTRAINT phst_templates_pkey PRIMARY KEY (id),
  CONSTRAINT phst_templates_section_code_check CHECK ((section_code = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'D'::text, 'F'::text]))),
  CONSTRAINT phst_templates_sequence_no_check CHECK ((sequence_no >= 0)),
  CONSTRAINT phst_templates_title_check CHECK (((char_length(title) >= 3) AND (char_length(title) <= 180)))
);

CREATE TABLE public.phst_verifications (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  execution_id uuid NOT NULL,
  verified_by uuid NOT NULL,
  verified_at timestamp with time zone DEFAULT now() NOT NULL,
  decision text NOT NULL,
  remarks text DEFAULT ''::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_verifications_execution_id_key UNIQUE (execution_id),
  CONSTRAINT phst_verifications_pkey PRIMARY KEY (id),
  CONSTRAINT phst_verifications_decision_check CHECK ((decision = ANY (ARRAY['approved'::text, 'rejected'::text, 'needs_revision'::text])))
);

CREATE TABLE public.profiles (
  id uuid DEFAULT gen_random_uuid() NOT NULL,  -- demo: tanpa auth.users, id dibuat di sini
  full_name text DEFAULT ''::text NOT NULL,
  rank_title text,
  unit_id uuid,
  role navyhub_role DEFAULT 'viewer'::navyhub_role NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  department_code text,
  is_department_head boolean DEFAULT false NOT NULL,
  can_access_class_v boolean DEFAULT false NOT NULL,
  stock_classes text[] DEFAULT ARRAY['I'::text, 'III'::text, 'IV'::text, 'VIII'::text, 'IX'::text] NOT NULL,
  CONSTRAINT profiles_pkey PRIMARY KEY (id),
  CONSTRAINT profiles_department_head_requires_department CHECK (((is_department_head = false) OR (department_code IS NOT NULL))),
  CONSTRAINT profiles_stock_classes_valid CHECK ((stock_classes <@ ARRAY['I'::text, 'III'::text, 'IV'::text, 'V'::text, 'VIII'::text, 'IX'::text]))
);

CREATE TABLE public.sea_watch_rotations (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  duty_date date NOT NULL,
  watch_code text NOT NULL,
  division text NOT NULL,
  set_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT sea_watch_rotations_one_division_per_watch UNIQUE (unit_id, duty_date, watch_code),
  CONSTRAINT sea_watch_rotations_one_watch_per_division UNIQUE (unit_id, duty_date, division) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT sea_watch_rotations_pkey PRIMARY KEY (id),
  CONSTRAINT sea_watch_rotations_division_check CHECK ((division = ANY (ARRAY['A'::text, 'B'::text, 'C'::text]))),
  CONSTRAINT sea_watch_rotations_watch_code_check CHECK ((watch_code = ANY (ARRAY['PH-MH'::text, 'PT-DH'::text, 'SH-LM'::text])))
);

CREATE TABLE public.stock_movements (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  item_id uuid NOT NULL,
  movement_type stock_movement_type NOT NULL,
  quantity numeric(14,3) NOT NULL,
  movement_date date DEFAULT CURRENT_DATE NOT NULL,
  reference_no text,
  notes text,
  recorded_by uuid NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  condition_status text DEFAULT 'ready'::text NOT NULL,
  movement_purpose text,
  approved_by uuid,
  approved_at timestamp with time zone,
  CONSTRAINT stock_movements_pkey PRIMARY KEY (id),
  CONSTRAINT stock_movements_condition_check CHECK ((condition_status = ANY (ARRAY['ready'::text, 'unready'::text, 'not_applicable'::text]))),
  CONSTRAINT stock_movements_purpose_check CHECK (((movement_purpose IS NULL) OR (movement_purpose = ANY (ARRAY['LAT'::text, 'OPS'::text, 'DIK'::text, 'PUS'::text, 'PENERIMAAN'::text, 'PENYESUAIAN'::text])))),
  CONSTRAINT stock_movements_quantity_check CHECK ((quantity > (0)::numeric))
);

CREATE TABLE public.units (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  code text NOT NULL,
  name text NOT NULL,
  unit_type text DEFAULT 'ship'::text NOT NULL,
  is_active boolean DEFAULT true NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT units_code_key UNIQUE (code),
  CONSTRAINT units_pkey PRIMARY KEY (id)
);


-- ---------- foreign keys between public tables ----------
ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.activity_logs ADD CONSTRAINT activity_logs_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.checklist_items ADD CONSTRAINT checklist_items_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES checklists(id) ON DELETE CASCADE;
ALTER TABLE public.checklist_responses ADD CONSTRAINT checklist_responses_checklist_item_id_fkey FOREIGN KEY (checklist_item_id) REFERENCES checklist_items(id);
ALTER TABLE public.checklist_responses ADD CONSTRAINT checklist_responses_run_id_fkey FOREIGN KEY (run_id) REFERENCES checklist_runs(id) ON DELETE CASCADE;
ALTER TABLE public.checklist_runs ADD CONSTRAINT checklist_runs_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES checklists(id);
ALTER TABLE public.checklist_runs ADD CONSTRAINT checklist_runs_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.checklist_runs ADD CONSTRAINT checklist_runs_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.checklists ADD CONSTRAINT checklists_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.checklists ADD CONSTRAINT checklists_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.daily_watch_assignments ADD CONSTRAINT daily_watch_assignments_new_watch_personnel_id_fkey FOREIGN KEY (new_watch_personnel_id) REFERENCES personnel(id) ON DELETE SET NULL;
ALTER TABLE public.daily_watch_assignments ADD CONSTRAINT daily_watch_assignments_old_watch_personnel_id_fkey FOREIGN KEY (old_watch_personnel_id) REFERENCES personnel(id) ON DELETE SET NULL;
ALTER TABLE public.daily_watch_assignments ADD CONSTRAINT daily_watch_assignments_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.daily_watch_reports ADD CONSTRAINT daily_watch_reports_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES daily_watch_assignments(id) ON DELETE SET NULL;
ALTER TABLE public.daily_watch_reports ADD CONSTRAINT daily_watch_reports_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.daily_watch_reports ADD CONSTRAINT daily_watch_reports_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.departments ADD CONSTRAINT departments_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.inventory_items ADD CONSTRAINT inventory_items_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.maintenance_assets ADD CONSTRAINT maintenance_assets_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.maintenance_assets ADD CONSTRAINT maintenance_assets_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.maintenance_records ADD CONSTRAINT maintenance_records_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES maintenance_assets(id);
ALTER TABLE public.maintenance_records ADD CONSTRAINT maintenance_records_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.maintenance_records ADD CONSTRAINT maintenance_records_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.personnel ADD CONSTRAINT personnel_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.personnel ADD CONSTRAINT personnel_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.phst_checklist_items ADD CONSTRAINT phst_checklist_items_daily_order_id_fkey FOREIGN KEY (daily_order_id) REFERENCES phst_daily_orders(id) ON DELETE CASCADE;
ALTER TABLE public.phst_checklist_items ADD CONSTRAINT phst_checklist_items_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.phst_daily_orders ADD CONSTRAINT phst_daily_orders_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
ALTER TABLE public.phst_execution_records ADD CONSTRAINT phst_execution_records_schedule_item_id_fkey FOREIGN KEY (schedule_item_id) REFERENCES phst_schedule_items(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_execution_records ADD CONSTRAINT phst_execution_records_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_schedule_items ADD CONSTRAINT phst_schedule_items_template_id_fkey FOREIGN KEY (template_id) REFERENCES phst_templates(id) ON DELETE SET NULL;
ALTER TABLE public.phst_schedule_items ADD CONSTRAINT phst_schedule_items_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_templates ADD CONSTRAINT phst_templates_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_verifications ADD CONSTRAINT phst_verifications_execution_id_fkey FOREIGN KEY (execution_id) REFERENCES phst_execution_records(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_verifications ADD CONSTRAINT phst_verifications_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE RESTRICT;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_department_fk FOREIGN KEY (unit_id, department_code) REFERENCES departments(unit_id, code) ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.sea_watch_rotations ADD CONSTRAINT sea_watch_rotations_set_by_fkey FOREIGN KEY (set_by) REFERENCES profiles(id);
ALTER TABLE public.sea_watch_rotations ADD CONSTRAINT sea_watch_rotations_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_item_id_fkey FOREIGN KEY (item_id) REFERENCES inventory_items(id);
ALTER TABLE public.stock_movements ADD CONSTRAINT stock_movements_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);

-- ---------- secondary indexes (incl. partial/unique indexes not expressed as constraints) ----------
CREATE INDEX idx_activity_created_by ON public.activity_logs USING btree (created_by);
CREATE INDEX idx_activity_logs_unit_department ON public.activity_logs USING btree (unit_id, department_code);
CREATE INDEX idx_activity_unit_date ON public.activity_logs USING btree (unit_id, activity_date DESC);
CREATE INDEX idx_activity_verified_by ON public.activity_logs USING btree (verified_by);
CREATE INDEX idx_audit_unit_created ON public.audit_logs USING btree (unit_id, created_at DESC);
CREATE INDEX idx_checklist_responses_item ON public.checklist_responses USING btree (checklist_item_id);
CREATE UNIQUE INDEX checklist_runs_checklist_duty_unique ON public.checklist_runs USING btree (checklist_id, duty_date, duty_role) WHERE ((duty_date IS NOT NULL) AND (duty_role IS NOT NULL));
CREATE INDEX checklist_runs_unit_date_role_idx ON public.checklist_runs USING btree (unit_id, duty_date, duty_role);
CREATE INDEX idx_checklist_runs_checklist ON public.checklist_runs USING btree (checklist_id);
CREATE INDEX idx_checklist_runs_performed_by ON public.checklist_runs USING btree (performed_by);
CREATE INDEX idx_checklist_runs_unit_date ON public.checklist_runs USING btree (unit_id, performed_at DESC);
CREATE INDEX idx_checklist_runs_unit_department ON public.checklist_runs USING btree (unit_id, department_code);
CREATE INDEX idx_checklists_created_by ON public.checklists USING btree (created_by);
CREATE INDEX idx_checklists_unit ON public.checklists USING btree (unit_id);
CREATE INDEX idx_checklists_unit_department ON public.checklists USING btree (unit_id, department_code);
CREATE INDEX daily_watch_assignments_new_personnel_idx ON public.daily_watch_assignments USING btree (new_watch_personnel_id);
CREATE INDEX daily_watch_assignments_old_personnel_idx ON public.daily_watch_assignments USING btree (old_watch_personnel_id);
CREATE INDEX daily_watch_assignments_selected_by_idx ON public.daily_watch_assignments USING btree (selected_by);
CREATE INDEX daily_watch_reports_approved_by_idx ON public.daily_watch_reports USING btree (approved_by);
CREATE INDEX daily_watch_reports_assignment_idx ON public.daily_watch_reports USING btree (assignment_id);
CREATE INDEX daily_watch_reports_created_by_idx ON public.daily_watch_reports USING btree (created_by);
CREATE INDEX daily_watch_reports_unit_date_idx ON public.daily_watch_reports USING btree (unit_id, duty_date DESC);
CREATE INDEX idx_daily_watch_reports_unit_department ON public.daily_watch_reports USING btree (unit_id, department_code);
CREATE INDEX idx_inventory_items_unit_class_department ON public.inventory_items USING btree (unit_id, supply_class, department_code);
CREATE INDEX inventory_items_unit_category_idx ON public.inventory_items USING btree (unit_id, category, is_active);
CREATE INDEX idx_maintenance_assets_unit_department ON public.maintenance_assets USING btree (unit_id, department_code);
CREATE INDEX idx_maintenance_asset ON public.maintenance_records USING btree (asset_id);
CREATE INDEX idx_maintenance_assigned_to ON public.maintenance_records USING btree (assigned_to);
CREATE INDEX idx_maintenance_records_unit_department ON public.maintenance_records USING btree (unit_id, department_code);
CREATE INDEX idx_maintenance_reported_by ON public.maintenance_records USING btree (reported_by);
CREATE INDEX idx_maintenance_unit_status ON public.maintenance_records USING btree (unit_id, status);
CREATE INDEX idx_personnel_unit_department ON public.personnel USING btree (unit_id, department_code);
CREATE INDEX personnel_search_idx ON public.personnel USING btree (unit_id, nrp);
CREATE INDEX personnel_unit_period_idx ON public.personnel USING btree (unit_id, roster_period, sequence_no);
CREATE INDEX phst_checklist_items_order_idx ON public.phst_checklist_items USING btree (daily_order_id, sequence_no);
CREATE INDEX phst_daily_orders_date_idx ON public.phst_daily_orders USING btree (unit_id, activity_date DESC);
CREATE INDEX phst_execution_schedule_idx ON public.phst_execution_records USING btree (schedule_item_id, executed_at DESC);
CREATE INDEX phst_execution_unit_time_idx ON public.phst_execution_records USING btree (unit_id, executed_at DESC);
CREATE INDEX phst_schedule_unit_date_idx ON public.phst_schedule_items USING btree (unit_id, activity_date, sequence_no);
CREATE INDEX phst_verification_unit_time_idx ON public.phst_verifications USING btree (unit_id, verified_at DESC);
CREATE INDEX idx_profiles_unit ON public.profiles USING btree (unit_id);
CREATE INDEX idx_profiles_unit_department ON public.profiles USING btree (unit_id, department_code);
CREATE INDEX sea_watch_rotations_set_by_idx ON public.sea_watch_rotations USING btree (set_by);
CREATE INDEX idx_stock_item ON public.stock_movements USING btree (item_id);
CREATE INDEX idx_stock_recorded_by ON public.stock_movements USING btree (recorded_by);
CREATE INDEX idx_stock_unit_date ON public.stock_movements USING btree (unit_id, movement_date DESC);
CREATE INDEX stock_movements_approved_by_idx ON public.stock_movements USING btree (approved_by);
CREATE INDEX stock_movements_item_date_idx ON public.stock_movements USING btree (item_id, movement_date DESC);

-- ===================== P1 Komandan Randu (kontrak SPEC; varian demo) =====================
CREATE TABLE public.phst_commander_reviews (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  unit_id uuid NOT NULL,
  daily_order_id uuid NOT NULL,
  duty_date date NOT NULL,                -- disalin dari order oleh trigger
  reviewed_by uuid NOT NULL,              -- demo: DEMO_USER_ID bila auth.uid() kosong (diisi trigger)
  reviewed_by_name text,                  -- snapshot "pangkat nama" oleh trigger
  reviewed_at timestamp with time zone DEFAULT now() NOT NULL,
  commander_note text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT phst_commander_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT phst_commander_reviews_daily_order_id_key UNIQUE (daily_order_id),
  CONSTRAINT phst_commander_reviews_note_length CHECK (((commander_note IS NULL) OR (char_length(commander_note) <= 2000)))
);
ALTER TABLE public.phst_commander_reviews ADD CONSTRAINT phst_commander_reviews_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id);
ALTER TABLE public.phst_commander_reviews ADD CONSTRAINT phst_commander_reviews_daily_order_id_fkey FOREIGN KEY (daily_order_id) REFERENCES phst_daily_orders(id) ON DELETE RESTRICT;
ALTER TABLE public.phst_commander_reviews ADD CONSTRAINT phst_commander_reviews_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id);
CREATE INDEX phst_commander_reviews_unit_date_idx ON public.phst_commander_reviews USING btree (unit_id, duty_date DESC);
CREATE INDEX phst_commander_reviews_reviewed_by_idx ON public.phst_commander_reviews USING btree (reviewed_by);

-- ===================== objek khusus demo =====================
-- Sentinel: proxy memeriksa GET demo_meta?select=is_demo&limit=1 = [{"is_demo":true}] sebelum meneruskan.
-- Barisnya baru ditulis oleh seed.sql setelah data terisi, sehingga database yang setengah jadi
-- terbaca "offline" oleh proxy (pengunjung memakai mesin cadangan di browser).
CREATE TABLE public.demo_meta (
  id smallint DEFAULT 1 NOT NULL,
  is_demo boolean DEFAULT true NOT NULL,
  label text DEFAULT 'ALNAV DMS — database demo (data fiktif)'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT demo_meta_pkey PRIMARY KEY (id),
  CONSTRAINT demo_meta_single_row CHECK ((id = 1)),
  CONSTRAINT demo_meta_is_demo CHECK (is_demo)
);

-- Templat untuk demo_ensure_today() (diisi oleh seed.sql dari src/app/demo/dataset.ts).
CREATE TABLE private.demo_duty_roster (
  idx integer NOT NULL PRIMARY KEY,
  personnel_id uuid,
  officer_profile_id uuid,
  duty_officer text NOT NULL,
  duty_officer_nrp text,
  duty_division text,
  duty_nco text,
  duty_messenger text,
  duty_attire text,
  situation text,
  readiness_level text,
  main_task text,
  source_file text NOT NULL
);
CREATE TABLE private.demo_phst_template (
  seq integer NOT NULL PRIMARY KEY,
  scheduled_time time without time zone NOT NULL,
  activity_text text NOT NULL
);
CREATE TABLE private.demo_day_logs (
  variant integer NOT NULL,
  sort integer NOT NULL,
  category text NOT NULL,
  activity_time time without time zone,
  title text NOT NULL,
  description text DEFAULT ''::text NOT NULL,
  PRIMARY KEY (variant, sort)
);

-- ===================== RLS & hak akses: hanya service_role =====================
do $rls$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end
$rls$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke truncate, references, trigger on all tables in schema public from service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke all on schema private from public, anon, authenticated, service_role;
revoke all on all tables in schema private from public, anon, authenticated, service_role;

-- Objek baru di schema public juga tidak otomatis terbuka untuk anon/authenticated.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
