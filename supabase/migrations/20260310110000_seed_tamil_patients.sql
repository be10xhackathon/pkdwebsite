INSERT INTO public.patients (
  patient_code,
  name,
  age,
  gender,
  phone,
  department,
  status,
  registered_date,
  initials
)
VALUES
  ('PTM001', 'அருண் குமார்', 34, 'Male', '9000000001', 'Cardiology', 'Outpatient', CURRENT_DATE, 'அகு'),
  ('PTM002', 'கார்த்திக் ராஜா', 29, 'Male', '9000000002', 'Neurology', 'Outpatient', CURRENT_DATE, 'காரா'),
  ('PTM003', 'பிரசன்னா வெங்கட்', 41, 'Male', '9000000003', 'Orthopedics', 'Admitted', CURRENT_DATE, 'பிவெ'),
  ('PTM004', 'முரளி தரன்', 52, 'Male', '9000000004', 'General Medicine', 'Outpatient', CURRENT_DATE, 'முத'),
  ('PTM005', 'சுரேஷ் பாலா', 37, 'Male', '9000000005', 'ENT', 'Outpatient', CURRENT_DATE, 'சுபா'),
  ('PTM006', 'லட்சுமி பிரியா', 31, 'Female', '9000000006', 'Gynecology', 'Outpatient', CURRENT_DATE, 'லபி'),
  ('PTM007', 'மீனா ராணி', 45, 'Female', '9000000007', 'Dermatology', 'Admitted', CURRENT_DATE, 'மீரா'),
  ('PTM008', 'திவ்யா செல்வி', 26, 'Female', '9000000008', 'Pediatrics', 'Outpatient', CURRENT_DATE, 'திசெ'),
  ('PTM009', 'காவ்யா நந்தினி', 33, 'Female', '9000000009', 'Ophthalmology', 'Outpatient', CURRENT_DATE, 'காந'),
  ('PTM010', 'ரேணுகா தேவி', 39, 'Female', '9000000010', 'General Surgery', 'Admitted', CURRENT_DATE, 'ரேதே'),
  ('PTM011', 'ஹரிஹரன்', 28, 'Male', '9000000011', 'Cardiology', 'Outpatient', CURRENT_DATE, 'ஹரி'),
  ('PTM012', 'விக்னேஷ்', 36, 'Male', '9000000012', 'Neurology', 'Outpatient', CURRENT_DATE, 'விக்'),
  ('PTM013', 'யுவராஜ்', 48, 'Male', '9000000013', 'Orthopedics', 'Admitted', CURRENT_DATE, 'யுவ'),
  ('PTM014', 'சந்தியா', 27, 'Female', '9000000014', 'General Medicine', 'Outpatient', CURRENT_DATE, 'சந்'),
  ('PTM015', 'ஜெயந்தி', 54, 'Female', '9000000015', 'ENT', 'Outpatient', CURRENT_DATE, 'ஜெய'),
  ('PTM016', 'நந்தினி', 32, 'Female', '9000000016', 'Gynecology', 'Outpatient', CURRENT_DATE, 'நந்'),
  ('PTM017', 'தமிழ்செல்வன்', 43, 'Male', '9000000017', 'Dermatology', 'Outpatient', CURRENT_DATE, 'தசெ'),
  ('PTM018', 'பாண்டியன்', 58, 'Male', '9000000018', 'General Surgery', 'Admitted', CURRENT_DATE, 'பாண்'),
  ('PTM019', 'அபிராமி', 24, 'Female', '9000000019', 'Pediatrics', 'Outpatient', CURRENT_DATE, 'அபி'),
  ('PTM020', 'கமலா', 47, 'Female', '9000000020', 'Ophthalmology', 'Outpatient', CURRENT_DATE, 'கம')
ON CONFLICT (patient_code) DO NOTHING;
