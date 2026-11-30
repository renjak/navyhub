-- ALNAV DMS 2.1.5 - Onboard sensor readings: true heading from the gyro repeater (NMEA HDT), depth from
-- the echo sounder (DPT/DBT) and weather/wind (MDA/MWV), delivered by the onboard bridge through the
-- existing hardware ingest path (/api/gps with the onboard hardware token).
-- Rules (CLAUDE.md): COG is never heading - heading_true_deg comes ONLY from a gyro/AHRS source; demo
-- simulation is never written here (no client can insert; only the server-side ingest function with
-- the hardware token can).
--
-- Additive only: one new table, one new SECURITY DEFINER function public.ingest_vessel_sensor, one
-- immutability trigger function, one select policy. public.ingest_vessel_gps,
-- private.vessel_gps_ingest_config and public.vessel_gps_positions are NOT changed; the new function
-- validates the same hardware token in exactly the same way (SHA-256 hex digest looked up in
-- private.vessel_gps_ingest_config) and is executable only by the role ingest_vessel_gps is granted to
-- (service_role, used by /api/gps on the server). Not applied by agents.
--
-- ===================================================================================================
-- Contract
--   Server (service_role key, never in the browser):
--     rpc('ingest_vessel_sensor', { p_token, p_reading_at, p_source, p_heading, p_depth, p_air_temp,
--          p_humidity, p_pressure, p_wind_speed, p_wind_dir, p_raw })
--       p_token      text         hardware ingest token (same as ingest_vessel_gps)
--       p_reading_at timestamptz  null = now(); more than 5 minutes in the future is refused
--       p_source     text         'gyro' | 'echo_sounder' | 'weather_station' | 'onboard_sensor'
--                                 (null/'' = 'onboard_sensor'; case-insensitive)
--       p_heading    numeric      true heading, 0 <= x < 360   (HDT only; never HDG/HDM, never COG)
--       p_depth      numeric      metres, 0..12000
--       p_air_temp   numeric      deg C, -50..70
--       p_humidity   numeric      %, 0..100
--       p_pressure   numeric      hPa, 800..1100
--       p_wind_speed numeric      knots, 0..200
--       p_wind_dir   numeric      degrees, 0..360
--       p_raw        text         raw sentence, trimmed and cut to 200 characters
--     At least one measurement must be present. One call stores one row.
--     Returns jsonb {"ok": true, "reading_id": <bigint>, "unit_id": <uuid>, "source": <text>}.
--     Errors (SQLSTATE / message, English like ingest_vessel_gps):
--       42501 Invalid sensor ingest credential
--       22023 Invalid sensor source | Invalid sensor reading time | Invalid sensor heading |
--             Invalid sensor depth | Invalid sensor air temperature | Invalid sensor humidity |
--             Invalid sensor pressure | Invalid sensor wind speed | Invalid sensor wind direction |
--             Sensor reading has no measurement
--       42501 permission denied for function ingest_vessel_sensor (anon / authenticated)
--   Clients (authenticated): select vessel_sensor_readings of the own unit (active profile), e.g. the
--     latest gyro heading: .select('heading_true_deg,reading_at,source').not('heading_true_deg','is',null)
--     .order('reading_at',{ascending:false}).limit(1); freshness (gyro <= 120 s, depth/weather <= 10 min)
--     is decided by the client. No insert/update/delete for clients.
--   columns: id (bigint), unit_id, reading_at, received_at, source, heading_true_deg, depth_m,
--     air_temp_c, humidity_pct, pressure_hpa, wind_speed_kn, wind_dir_deg, raw_sentence.
--   Rows are immutable (UPDATE refused for every role: "Data sensor tidak dapat diubah.").
--
-- Rollback (only while no sensor reading must be kept):
--   drop function if exists public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric,
--     numeric, numeric, numeric, numeric, text);
--   drop table if exists public.vessel_sensor_readings;
--   drop function if exists private.block_vessel_sensor_reading_update();

create table public.vessel_sensor_readings (
  id bigint generated always as identity primary key,
  unit_id uuid not null references public.units(id),
  reading_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null check (source in ('gyro', 'echo_sounder', 'weather_station', 'onboard_sensor')),
  heading_true_deg numeric check (heading_true_deg is null or (heading_true_deg >= 0 and heading_true_deg < 360)),
  depth_m numeric check (depth_m is null or (depth_m >= 0 and depth_m <= 12000)),
  air_temp_c numeric check (air_temp_c is null or (air_temp_c >= -50 and air_temp_c <= 70)),
  humidity_pct numeric check (humidity_pct is null or (humidity_pct >= 0 and humidity_pct <= 100)),
  pressure_hpa numeric check (pressure_hpa is null or (pressure_hpa >= 800 and pressure_hpa <= 1100)),
  wind_speed_kn numeric check (wind_speed_kn is null or (wind_speed_kn >= 0 and wind_speed_kn <= 200)),
  wind_dir_deg numeric check (wind_dir_deg is null or (wind_dir_deg >= 0 and wind_dir_deg <= 360)),
  raw_sentence text check (raw_sentence is null or char_length(raw_sentence) <= 200),
  constraint vessel_sensor_readings_measurement_check check (
    num_nonnulls(heading_true_deg, depth_m, air_temp_c, humidity_pct, pressure_hpa, wind_speed_kn, wind_dir_deg) > 0
  )
);

comment on table public.vessel_sensor_readings is
  'Onboard sensor telemetry (gyro true heading, echo-sounder depth, weather/wind). Written only by '
  'public.ingest_vessel_sensor with the hardware token; never simulated data.';
comment on column public.vessel_sensor_readings.heading_true_deg is
  'True heading from a gyro/AHRS (NMEA HDT). Never derived from GPS COG; magnetic HDG/HDM not accepted.';

create index vessel_sensor_readings_unit_time_idx on public.vessel_sensor_readings (unit_id, reading_at desc);
create index vessel_sensor_readings_unit_source_time_idx
  on public.vessel_sensor_readings (unit_id, source, reading_at desc);

-- Readings never change (every role; deleting old telemetry stays possible for the database owner).
create or replace function private.block_vessel_sensor_reading_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Data sensor tidak dapat diubah.' using errcode = '42501';
end;
$$;

revoke all on function private.block_vessel_sensor_reading_update() from public, anon, authenticated;

create trigger block_vessel_sensor_reading_update
  before update on public.vessel_sensor_readings
  for each row execute function private.block_vessel_sensor_reading_update();

alter table public.vessel_sensor_readings enable row level security;

create policy "unit members read vessel sensor readings" on public.vessel_sensor_readings
  for select to authenticated
  using (unit_id = (select private.current_unit_id()));

revoke all on table public.vessel_sensor_readings from anon, authenticated;
grant select on table public.vessel_sensor_readings to authenticated;

-- Hardware ingest. Token check identical to public.ingest_vessel_gps.
create or replace function public.ingest_vessel_sensor(
  p_token text,
  p_reading_at timestamptz,
  p_source text,
  p_heading numeric,
  p_depth numeric,
  p_air_temp numeric,
  p_humidity numeric,
  p_pressure numeric,
  p_wind_speed numeric,
  p_wind_dir numeric,
  p_raw text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_unit uuid;
  v_source text;
  v_reading_at timestamptz;
  inserted_id bigint;
begin
  select c.unit_id into target_unit
  from private.vessel_gps_ingest_config c
  where c.ingest_token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if target_unit is null then
    raise exception 'Invalid sensor ingest credential' using errcode = '42501';
  end if;

  v_source := coalesce(nullif(lower(btrim(p_source)), ''), 'onboard_sensor');
  if v_source not in ('gyro', 'echo_sounder', 'weather_station', 'onboard_sensor') then
    raise exception 'Invalid sensor source' using errcode = '22023';
  end if;
  v_reading_at := coalesce(p_reading_at, now());
  if v_reading_at > now() + interval '5 minutes' then
    raise exception 'Invalid sensor reading time' using errcode = '22023';
  end if;
  if p_heading is not null and not (p_heading >= 0 and p_heading < 360) then
    raise exception 'Invalid sensor heading' using errcode = '22023';
  end if;
  if p_depth is not null and not (p_depth >= 0 and p_depth <= 12000) then
    raise exception 'Invalid sensor depth' using errcode = '22023';
  end if;
  if p_air_temp is not null and not (p_air_temp >= -50 and p_air_temp <= 70) then
    raise exception 'Invalid sensor air temperature' using errcode = '22023';
  end if;
  if p_humidity is not null and not (p_humidity >= 0 and p_humidity <= 100) then
    raise exception 'Invalid sensor humidity' using errcode = '22023';
  end if;
  if p_pressure is not null and not (p_pressure >= 800 and p_pressure <= 1100) then
    raise exception 'Invalid sensor pressure' using errcode = '22023';
  end if;
  if p_wind_speed is not null and not (p_wind_speed >= 0 and p_wind_speed <= 200) then
    raise exception 'Invalid sensor wind speed' using errcode = '22023';
  end if;
  if p_wind_dir is not null and not (p_wind_dir >= 0 and p_wind_dir <= 360) then
    raise exception 'Invalid sensor wind direction' using errcode = '22023';
  end if;
  if num_nonnulls(p_heading, p_depth, p_air_temp, p_humidity, p_pressure, p_wind_speed, p_wind_dir) = 0 then
    raise exception 'Sensor reading has no measurement' using errcode = '22023';
  end if;

  insert into public.vessel_sensor_readings
    (unit_id, reading_at, received_at, source, heading_true_deg, depth_m, air_temp_c, humidity_pct,
     pressure_hpa, wind_speed_kn, wind_dir_deg, raw_sentence)
  values
    (target_unit, v_reading_at, now(), v_source, p_heading, p_depth, p_air_temp, p_humidity,
     p_pressure, p_wind_speed, p_wind_dir, nullif(left(btrim(p_raw), 200), ''))
  returning id into inserted_id;

  return jsonb_build_object('ok', true, 'reading_id', inserted_id, 'unit_id', target_unit, 'source', v_source);
end;
$$;

revoke all on function public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, text) from public, anon, authenticated;
grant execute on function public.ingest_vessel_sensor(text, timestamptz, text, numeric, numeric, numeric, numeric,
  numeric, numeric, numeric, text) to service_role;
