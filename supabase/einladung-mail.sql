-- Einladungen per E-Mail (Supabase-Funktion „invite-mail“, gilt für Vokaboom und Teilmal)
-- Merkt sich, wann und wie oft eine Einladung verschickt wurde – für die Grenzen gegen zu viele E-Mails
-- (dieselbe Einladung höchstens 5-mal und frühestens nach 1 Minute nochmals, höchstens 20 pro Lehrperson und Tag).
-- Einmal im SQL-Editor ausführen; mehrmals ausführen schadet nicht.
alter table if exists public.vokaboom_class_invites add column if not exists mailed_at timestamptz;
alter table if exists public.vokaboom_class_invites add column if not exists mail_n integer not null default 0;
alter table if exists public.einmaleins_class_invites add column if not exists mailed_at timestamptz;
alter table if exists public.einmaleins_class_invites add column if not exists mail_n integer not null default 0;
