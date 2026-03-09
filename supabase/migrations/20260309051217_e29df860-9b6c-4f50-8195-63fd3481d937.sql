
CREATE TABLE public.doctors (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  dept TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  patients INTEGER NOT NULL DEFAULT 0,
  rating NUMERIC(2,1) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Available',
  initials TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.doctors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow public read on doctors" ON public.doctors FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Allow public insert on doctors" ON public.doctors FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "Allow public update on doctors" ON public.doctors FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Allow public delete on doctors" ON public.doctors FOR DELETE TO anon, authenticated USING (true);
