-- Grouped job categories + candidate current location. Safe to run more than once.
-- Adds only; no candidate changes category.
BEGIN;
ALTER TABLE public.job_categories ADD COLUMN IF NOT EXISTS group_name text;
ALTER TABLE public.candidates ADD COLUMN IF NOT EXISTS current_location text;
CREATE TEMP TABLE new_cats (name text, icon text, group_name text, sort_order int) ON COMMIT DROP;
INSERT INTO new_cats VALUES

('Construction Worker','🏗️','Construction Workers',100),
('Mason / Bricklayer','🏗️','Construction Workers',101),
('Carpenter','🏗️','Construction Workers',102),
('Rod Bender','🏗️','Construction Workers',103),
('Steel Fixer','🏗️','Construction Workers',104),
('Scaffolder','🏗️','Construction Workers',105),
('Painter','🏗️','Construction Workers',106),
('General Labourer','🏗️','Construction Workers',107),
('Welder','🔧','Mechanical & Welding',200),
('Plumber','🔧','Mechanical & Welding',201),
('Pipe Fitter','🔧','Mechanical & Welding',202),
('Pump Operator','🔧','Mechanical & Welding',203),
('Mechanic','🔧','Mechanical & Welding',204),
('Mechanical Fitter','🔧','Mechanical & Welding',205),
('HVAC Technician','🔧','Mechanical & Welding',206),
('Steel Fabricator','🔧','Mechanical & Welding',207),
('Aluminium Cutter','🔧','Mechanical & Welding',208),
('Electrician','⚡','Electrical',300),
('Electrician Foreman','⚡','Electrical',301),
('Auto Electrician','⚡','Electrical',302),
('Cable Jointer','⚡','Electrical',303),
('Motor Coil Rewinder','⚡','Electrical',304),
('Electrical Helper / Cable Puller','⚡','Electrical',305),
('Driver','🚗','Drivers & Equipment Operators',400),
('Light Vehicle Driver','🚗','Drivers & Equipment Operators',401),
('Heavy Duty Driver','🚗','Drivers & Equipment Operators',402),
('Forklift Operator','🚗','Drivers & Equipment Operators',403),
('Crane Operator','🚗','Drivers & Equipment Operators',404),
('Bulldozer Operator','🚗','Drivers & Equipment Operators',405),
('Factory Worker','🏭','Factory & Manufacturing',500),
('Machine Operator','🏭','Factory & Manufacturing',501),
('Textile Worker / Tailor','🏭','Factory & Manufacturing',502),
('Food Processing & Packing','🏭','Factory & Manufacturing',503),
('Chef / Cook','🏨','Hotel & Hospitality',600),
('Waiter','🏨','Hotel & Hospitality',601),
('Room Attendant','🏨','Hotel & Hospitality',602),
('Receptionist','🏨','Hotel & Hospitality',603),
('Kitchen Helper','🏨','Hotel & Hospitality',604),
('Other Hotel Staff','🏨','Hotel & Hospitality',605),
('Cleaner / Housekeeping','🧹','Cleaning & Household',700),
('Dustman','🧹','Cleaning & Household',701),
('Laundry & Linen Worker','🧹','Cleaning & Household',702),
('Farmer','🌾','Farm & Garden',800),
('Gardener','🌾','Farm & Garden',801),
('Shepherd','🌾','Farm & Garden',802),
('Landscaping & Groundskeeping','🌾','Farm & Garden',803),
('Fishery & Aquaculture','🌾','Farm & Garden',804),
('Nurse / Caregiver','🏥','Healthcare & Caregiving',900),
('Dentist','🏥','Healthcare & Caregiving',901),
('Security Guard','🛡️','Security',1000),
('Warehouse Worker','📦','Warehouse & Logistics',1100),
('Retail / Supermarket Staff','🛒','Retail',1200),
('Oil & Gas Worker','🛢️','Oil & Gas',1300),
('IT Technician','💻','IT',1400),
('Other','🧩','Other',999);
INSERT INTO public.job_categories (name, icon, color, sort_order)
SELECT n.name, n.icon, 'bg-gray-500/15 text-gray-400', n.sort_order FROM new_cats n
WHERE NOT EXISTS (SELECT 1 FROM public.job_categories j WHERE lower(trim(j.name)) = lower(n.name));
UPDATE public.job_categories j SET group_name = n.group_name, sort_order = n.sort_order
FROM new_cats n WHERE lower(trim(j.name)) = lower(n.name);
COMMIT;
