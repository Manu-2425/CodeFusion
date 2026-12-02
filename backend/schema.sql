--
-- PostgreSQL database dump
--

\restrict HRrGanahtirVyFexDWCDbQXtMccj7JYhxANIzJglHYiMoxKtIoaZNBE6VLZee91

-- Dumped from database version 18.6 (Postgres.app)
-- Dumped by pg_dump version 18.6 (Postgres.app)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: devices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.devices (
    device_id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    device_type character varying(50) NOT NULL,
    os_name character varying(100) NOT NULL,
    os_version character varying(100) NOT NULL,
    risk_score integer DEFAULT 0,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    deleted_at timestamp without time zone,
    source character varying(20) DEFAULT 'manual'::character varying NOT NULL,
    CONSTRAINT devices_risk_score_check CHECK (((risk_score >= 0) AND (risk_score <= 100))),
    CONSTRAINT devices_source_check CHECK (((source)::text = ANY ((ARRAY['manual'::character varying, 'detected'::character varying, 'extension'::character varying])::text[])))
);


--
-- Name: software; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.software (
    software_id uuid DEFAULT gen_random_uuid() NOT NULL,
    device_id uuid NOT NULL,
    name character varying(150) NOT NULL,
    version character varying(100) NOT NULL,
    vendor character varying(150),
    cpe_name text,
    match_status character varying(20) DEFAULT 'unverified'::character varying NOT NULL,
    risk_score integer,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    deleted_at timestamp without time zone,
    source character varying(20) DEFAULT 'manual'::character varying NOT NULL,
    CONSTRAINT software_match_status_check CHECK (((match_status)::text = ANY ((ARRAY['verified'::character varying, 'unverified'::character varying])::text[]))),
    CONSTRAINT software_risk_score_check CHECK (((risk_score >= 0) AND (risk_score <= 100))),
    CONSTRAINT software_source_check CHECK (((source)::text = ANY ((ARRAY['manual'::character varying, 'detected'::character varying, 'extension'::character varying])::text[])))
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    user_id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(255) NOT NULL,
    display_name character varying(100),
    auth_provider character varying(20) DEFAULT 'email'::character varying NOT NULL,
    password_hash text,
    google_sub character varying(255),
    reminder_opt_in boolean DEFAULT false,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_auth_provider_check CHECK (((auth_provider)::text = ANY ((ARRAY['email'::character varying, 'google'::character varying])::text[]))),
    CONSTRAINT users_check CHECK (((((auth_provider)::text = 'email'::text) AND (password_hash IS NOT NULL)) OR (((auth_provider)::text = 'google'::text) AND (google_sub IS NOT NULL))))
);


--
-- Name: devices devices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_pkey PRIMARY KEY (device_id);


--
-- Name: software software_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.software
    ADD CONSTRAINT software_pkey PRIMARY KEY (software_id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_google_sub_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_google_sub_key UNIQUE (google_sub);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: idx_devices_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_devices_user_id ON public.devices USING btree (user_id);


--
-- Name: idx_software_device_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_software_device_id ON public.software USING btree (device_id);


--
-- Name: devices devices_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.devices
    ADD CONSTRAINT devices_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(user_id) ON DELETE CASCADE;


--
-- Name: software software_device_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.software
    ADD CONSTRAINT software_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.devices(device_id) ON DELETE CASCADE;



--
-- Name: score_snapshots; Type: TABLE; Schema: public
-- (also added to existing databases by migrations/002_score_snapshots.sql)
--

CREATE TABLE public.score_snapshots (
    snapshot_id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    overall_score integer NOT NULL,
    risk_level character varying(20) NOT NULL,
    device_scores jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT score_snapshots_overall_score_check CHECK (((overall_score >= 0) AND (overall_score <= 100)))
);

CREATE INDEX idx_score_snapshots_user_created ON public.score_snapshots USING btree (user_id, created_at DESC);


--
-- Known vulnerabilities from the NVD (R5)
-- (also added to existing databases by migrations/003_vulnerabilities.sql)
--

CREATE TABLE public.vulnerabilities (
    cve_id character varying(20) NOT NULL PRIMARY KEY,
    source character varying(30) DEFAULT 'nvd'::character varying NOT NULL,
    summary text,
    cvss_score numeric(3,1),
    severity character varying(20),
    published_at timestamp with time zone,
    last_modified timestamp with time zone,
    CONSTRAINT vulnerabilities_cvss_score_check CHECK (((cvss_score >= (0)::numeric) AND (cvss_score <= (10)::numeric)))
);

CREATE TABLE public.vulnerability_ranges (
    range_id bigserial PRIMARY KEY,
    cve_id character varying(20) NOT NULL REFERENCES public.vulnerabilities(cve_id) ON DELETE CASCADE,
    cpe character varying(150) NOT NULL,
    version_exact character varying(100),
    start_including character varying(100),
    start_excluding character varying(100),
    end_including character varying(100),
    end_excluding character varying(100)
);

CREATE INDEX idx_vulnerability_ranges_cpe ON public.vulnerability_ranges USING btree (cpe);

CREATE TABLE public.source_sync_state (
    source_name character varying(200) NOT NULL PRIMARY KEY,
    last_synced_at timestamp with time zone,
    last_status character varying(20) NOT NULL,
    item_count integer DEFAULT 0 NOT NULL,
    last_error text
);


--
-- Recommendations a user has dismissed (R19)
-- (also added to existing databases by migrations/004_dismissed_recommendations.sql)
--

CREATE TABLE public.dismissed_recommendations (
    user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    recommendation_id character varying(80) NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
    PRIMARY KEY (user_id, recommendation_id)
);

--
-- PostgreSQL database dump complete
--

\unrestrict HRrGanahtirVyFexDWCDbQXtMccj7JYhxANIzJglHYiMoxKtIoaZNBE6VLZee91

