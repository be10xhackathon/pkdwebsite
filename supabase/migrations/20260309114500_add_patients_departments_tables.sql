CREATE TABLE public.patients (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL DEFAULT 'Male',
  phone TEXT DEFAULT '',
  department TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Outpatient',
  registered_date DATE NOT NULL DEFAULT CURRENT_DATE,
  initials TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE TABLE public.departments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  head TEXT NOT NULL,
  doctors INTEGER NOT NULL DEFAULT 0,
  patients INTEGER NOT NULL DEFAULT 0,
  beds INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on patients"
  ON public.patients FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Allow public insert on patients"
  ON public.patients FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Allow public update on patients"
  ON public.patients FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow public delete on patients"
  ON public.patients FOR DELETE
  TO anon, authenticated
  USING (true);

CREATE POLICY "Allow public read on departments"
  ON public.departments FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Allow public insert on departments"
  ON public.departments FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Allow public update on departments"
  ON public.departments FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow public delete on departments"
  ON public.departments FOR DELETE
  TO anon, authenticated
  USING (true);
