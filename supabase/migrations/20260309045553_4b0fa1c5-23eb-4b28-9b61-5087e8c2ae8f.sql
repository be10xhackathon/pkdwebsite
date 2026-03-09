
CREATE TABLE public.ipd_admissions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  patient_name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL DEFAULT 'Male',
  contact TEXT,
  ward TEXT NOT NULL DEFAULT 'General',
  bed_number TEXT,
  diagnosis TEXT,
  treating_doctor TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'General Medicine',
  admission_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  expected_discharge DATE,
  status TEXT NOT NULL DEFAULT 'Admitted',
  notes TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.ipd_admissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read access on ipd_admissions"
  ON public.ipd_admissions FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Allow public insert on ipd_admissions"
  ON public.ipd_admissions FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

CREATE POLICY "Allow public update on ipd_admissions"
  ON public.ipd_admissions FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

CREATE POLICY "Allow public delete on ipd_admissions"
  ON public.ipd_admissions FOR DELETE
  TO anon, authenticated
  USING (true);
