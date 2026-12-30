// ─── Visa processes by destination ─────────────────────────────────────────────
// Edit a country's steps here; nothing else needs to change.
//
// Step status must be draft | submitted | in_review | at_embassy | approved and
// must never go backwards, because filters, dashboard and candidate follow it.
// These step keys also update the passport record in the database:
//   medical, police, stamping, bmet, departed. 'arrived' marks the candidate Placed.
// Anything done after landing goes after 'departed' with its own key.

const s = (key, status, label, desc) => ({ key, status, label, desc })

// name: [aliases, steps]
const DATA = {
  'Saudi Arabia': [['ksa', 'saudi'], [
    s('documents', 'draft', 'Documents & Contract', 'Passport, job offer, attested demand letter and contract'),
    s('employer_visa', 'submitted', 'Saudi Employer Visa', 'Employer gets Qiwa work visa from quota; SAR 2,000 fee'),
    s('medical', 'submitted', 'Wafid Medical', 'Book Wafid (GAMCA) medical; result goes to embassy online'),
    s('skill_test', 'in_review', 'Takamol SVP Test', 'Skill test for 73 listed trades; USD 85 per attempt'),
    s('stamping', 'at_embassy', 'Tasheer Biometrics', 'Give biometrics and submit passport at Tasheer Dhaka or Ctg'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Attested demand, welfare Tk 5,500, insurance Tk 1,000, EC card'),
    s('departed', 'approved', 'Departure', 'Fly within visa validity with EC card and air ticket'),
    s('arrived', 'approved', 'Iqama in Saudi', 'Employer issues work permit and iqama within 90 days'),
  ]],
  'United Arab Emirates': [['abu dhabi', 'dubai', 'sharjah', 'uae'], [
    s('documents', 'draft', 'Documents & Offer', 'Passport, job offer and contract; verify the employer on MoHRE'),
    s('passport_submitted', 'submitted', 'Passport Number Sent', 'Employer applies for the visa on the passport number'),
    s('entry_permit', 'approved', 'Visa on Passport Number', 'MoHRE work permit and e-entry permit issued; valid 60 days'),
    s('attestation', 'approved', 'Demand Attestation', 'Attest demand letter at Bangladesh Consulate Dubai'),
    s('medical', 'approved', 'Wafid Test If Asked', 'Pre-departure Wafid test if asked; UAE fitness test after arrival'),
    s('police', 'approved', 'Police Clearance', 'PCC and certificate attestation if the employer or mission asks'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card after OEP registration, PDO and welfare fees'),
    s('departed', 'approved', 'Departure', 'Fly within 60 days of the entry permit with EC card'),
    s('arrived', 'approved', 'Medical, Emirates ID', 'Fitness test, Emirates ID and residence visa within 60 days'),
  ]],
  'Qatar': [['doha'], [
    s('documents', 'draft', 'Documents & Contract', 'Passport valid 195+ days, job offer and employment contract'),
    s('police', 'submitted', 'Police Clearance', 'PCC attested by the Qatar mission in Dhaka'),
    s('employer_visa', 'in_review', 'Work Approval & Visa', 'Employer gets MoL approval and MOI work visa (QR 300)'),
    s('qvc', 'approved', 'QVC Biometrics', 'Sign contract and give biometrics at QVC Dhaka'),
    s('medical', 'approved', 'QVC Medical Test', 'Medical at QVC; worker pays no QVC fee'),
    s('attestation', 'approved', 'Mission Attestation', 'Bangladesh Embassy Doha attests demand letter and contract'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card after agency files clearance; welfare and insurance fees'),
    s('departed', 'approved', 'Departure', 'Travel within 60 days of the QVC medical'),
    s('arrived', 'approved', 'QID & Residence', 'Employer gets residence permit and Qatar ID; work permit QR 100'),
  ]],
  'Kuwait': [[], [
    s('documents', 'draft', 'Documents & Contract', 'Passport valid 2+ years, job offer and employment contract'),
    s('medical', 'submitted', 'Wafid Medical', 'Wafid (GAMCA) test; an unfit result cancels the visa'),
    s('police', 'submitted', 'Police Clearance', 'PCC attested and translated to Arabic, valid 3 months'),
    s('employer_visa', 'in_review', 'PAM Permit & Visa', 'Employer gets PAM permit (KD 150) and MOI Article 18 visa'),
    s('stamping', 'at_embassy', 'Embassy Stamping', 'Kuwait Embassy Dhaka stamps the visa via authorised agency'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Kuwait; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly with EC card; employer sets the travel date'),
    s('arrived', 'approved', 'Residence in Kuwait', 'Article 18 residence and Civil ID within 2 months of entry'),
  ]],
  'Oman': [['muscat'], [
    s('documents', 'draft', 'Documents & Offer', 'Passport valid 6+ months, job offer and contract'),
    s('medical', 'submitted', 'Wafid & MoH Attestation', 'Wafid medical plus OMR 2 Ministry of Health attestation'),
    s('employer_permit', 'in_review', 'MoL Permit & ROP Visa', 'Employer gets work permit and ROP work visa (OMR 20)'),
    s('attestation', 'at_embassy', 'Muscat Attestation', 'Bangladesh Embassy Muscat verifies and attests demand letter'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card after OEP registration, PDO and welfare fees'),
    s('departed', 'approved', 'Departure', 'Enter Oman on the work visa, never on a visit visa'),
    s('arrived', 'approved', 'Residence Card', 'Residence card within 30 days of entry'),
  ]],
  'Bahrain': [['manama'], [
    s('documents', 'draft', 'Documents & Contract', 'Passport valid 2+ years, contract and employer job offer'),
    s('medical', 'submitted', 'Wafid Medical', 'Wafid report under 2 months old; in-Bahrain check on arrival'),
    s('employer_permit', 'in_review', 'LMRA Work Permit', 'Employer files on LMRA EMS; BHD 195 (1 yr) or 390 (2 yrs)'),
    s('attestation', 'at_embassy', 'Mission Attestation', 'Bangladesh mission in Manama attests demand letter and visa'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card after OEP registration, PDO and welfare fees'),
    s('departed', 'approved', 'Departure', 'Travel after LMRA work permit and entry visa approval'),
    s('arrived', 'approved', 'CPR & Residence', 'In-Bahrain medical; employer prints residence permit; CPR card'),
  ]],
  'Jordan': [['amman'], [
    s('documents', 'draft', 'Documents & Contract', 'Passport, offer and contract; garment/QIZ or BOESL jobs only'),
    s('medical', 'submitted', 'Medical Test', 'Medical certificate from a Jordan-approved health centre'),
    s('police', 'submitted', 'Police Clearance', 'PCC and other employer-requested documents'),
    s('employer_permit', 'in_review', 'Work Permit Approval', 'Employer gets MoL recruitment approval and work permit'),
    s('stamping', 'at_embassy', 'Visa at Jordan Mission', 'No Jordan embassy in Dhaka; visa handled via New Delhi mission'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Amman; EC card issued'),
    s('departed', 'approved', 'Departure', 'Travel with EC card; employer covers flight on BOESL jobs'),
    s('arrived', 'approved', 'Work Residence', 'Work permit and annual work residence completed in Jordan'),
  ]],
  'Malaysia': [['kl', 'kuala lumpur'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, job offer and documents; age 18-45'),
    s('attestation', 'submitted', 'Demand Attestation', 'Malaysian demand attested by Bangladesh High Commission KL'),
    s('medical', 'submitted', 'FWCMS Medical', 'Medical at one of 51 accredited centres; fee Tk 8,000'),
    s('employer_visa', 'in_review', 'Calling Visa eVDR', 'Employer gets FWCMS quota/levy and eVDR calling visa'),
    s('evisa', 'at_embassy', 'eVisa Entry Visa', 'Apply eVisa online from Bangladesh with the eVDR number'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'NOC from BOESL or processing agency; EC card before flight'),
    s('departed', 'approved', 'Departure', 'Fly after eVDR, entry visa and BMET clearance'),
    s('arrived', 'approved', 'FOMEMA & Work Pass', 'FOMEMA within 30 days; VP(TE) issued after fitness pass'),
  ]],
  'Singapore': [['sg'], [
    s('documents', 'draft', 'Offer & Documents', 'Job offer, passport, consent; worker must be outside Singapore'),
    s('skill_test', 'submitted', 'BCA SEC(K) Test', 'Construction workers pass SEC(K) at a Bangladesh test centre'),
    s('employer_visa', 'in_review', 'Work Permit Application', 'Employer applies on myMOM ($35); IPA issued in about 1 week'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card before flight; welfare Tk 5,500 and insurance Tk 1,000'),
    s('departed', 'approved', 'Departure', 'Fly with passport and IPA; employer pays bond and insurance'),
    s('arrived', 'approved', 'Medical & Work Pass', 'Medical within 2 weeks; Work Permit issued within 14 days'),
  ]],
  'Maldives': [['male'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, job offer and contract; employer must hold a quota'),
    s('medical', 'submitted', 'Medical Test', 'BMET-approved medical; domestic workers need pre-arrival tests'),
    s('employer_visa', 'in_review', 'Quota & Entry Pass', 'Employer gets quota and Entry Pass; enter within 90 days'),
    s('attestation', 'at_embassy', 'Male Attestation', 'Bangladesh High Commission Male attests demand and Entry Pass'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Smart card must be obtained before arrival in Maldives'),
    s('departed', 'approved', 'Departure', 'Travel on Entry Pass after BMET clearance and attested demand'),
    s('arrived', 'approved', 'Work e-Visa', 'Employer applies for Work e-Visa within 15 days of arrival'),
  ]],
  'Seychelles': [['victoria'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, CV, certificates and post approval from employer'),
    s('medical', 'submitted', 'Medical Test', 'Occupational health fitness certificate required for jobs over 1 month'),
    s('police', 'submitted', 'Police Clearance', 'Police clearance and SQA certificate evaluation'),
    s('employer_permit', 'in_review', 'GOP Application', 'Employer files GOP in Victoria; SCR 1,000 plus SCR 500/month'),
    s('gop', 'approved', 'GOP Issued', 'GOP issued before travel; worker must not enter early'),
    s('bmet', 'approved', 'BMET via BOESL', 'BOESL/BMET select worker and issue EC smart card'),
    s('departed', 'approved', 'Travel Authorisation', 'Apply online for Travel Authorisation; no entry visa needed'),
    s('arrived', 'approved', 'Start Work', 'Employer submits contract for attestation within 1 month'),
  ]],
  'Mauritius': [['port louis'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, contract, EIC vacancy report and lodging permit'),
    s('medical', 'submitted', 'Medical Clearance', 'Fitness tests and provisional medical clearance before permit'),
    s('employer_permit', 'in_review', 'Work Permit (NELS)', 'Employer applies on NELS; Rs 700 processing plus Rs 500/year'),
    s('permits', 'approved', 'WP & Entry Permit', 'Work Permit and Entry/Residence Permit issued before travel'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh High Commission Port Louis; EC card'),
    s('departed', 'approved', 'Departure', 'Travel within 6 months with WP, entry permit and visa'),
    s('arrived', 'approved', 'Final Medical Check', 'Final medical within one week of arrival or permit cancelled'),
  ]],
  'Poland': [['polska', 'warsaw'], [
    s('documents', 'draft', 'Job Offer & Documents', 'Passport, signed contract and employer documents'),
    s('work_permit', 'submitted', 'Work Permit Processing', 'Employer files Type A permit on praca.gov.pl; PLN 400 for over 3 months'),
    s('permit_issued', 'in_review', 'Work Permit Issued', 'Employer has the Type A work permit'),
    s('stamping', 'at_embassy', 'Visa Processing', 'D visa by e-Konsulat draw; file in person in India; EUR 200'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Warsaw; EC card'),
    s('departed', 'approved', 'Departure', 'Fly with D visa and EC card; work starts within 12 months'),
    s('arrived', 'approved', 'Residence Permit', 'Apply for residence permit after arrival in Poland'),
  ]],
  'Romania': [['bucharest'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, contract registered in REGES-ONLINE and CV'),
    s('police', 'submitted', 'Police & Insurance', 'PCC legalised by apostille and EUR 30,000 travel insurance'),
    s('work_permit', 'submitted', 'Single Permit (D/AM2)', 'Agency files on WorkinRomania; decision within 30 days'),
    s('stamping', 'at_embassy', 'Visa at New Delhi', 'In person at Romanian Embassy New Delhi; fee EUR 300'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'EC card after OEP registration, PDO and welfare fees'),
    s('departed', 'approved', 'Departure', 'Fly on the D/AM visa, valid 90 days from issue'),
    s('arrived', 'approved', 'Residence Permit', 'Apply to IGI at least 30 days before visa expiry'),
  ]],
  'Hungary': [['budapest'], [
    s('documents', 'draft', 'Offer & Documents', 'Job offer, passport and documents for an open permit route only'),
    s('work_permit', 'submitted', 'Residence Permit Bid', 'Single permit application; fee EUR 110 at a mission'),
    s('stamping', 'at_embassy', 'D Visa at Mission', 'Permit approval first, then D visa at Dhaka office/VFS'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Enter Hungary within 3 months of permit approval'),
    s('arrived', 'approved', 'Permit Card', 'Collect permit card; employer reports work start in 5 days'),
  ]],
  'Czech Republic': [['czech', 'czechia', 'prague'], [
    s('documents', 'draft', 'Job & Documents', 'Contract, accommodation proof, qualification and criminal record'),
    s('vacancy', 'submitted', 'Vacancy & Programme', 'Employer registers vacancy 30 days and gets programme slot'),
    s('stamping', 'at_embassy', 'Employee Card (Delhi)', 'In person at Czech Embassy New Delhi; fee 5,000 CZK'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly after employee card or seasonal visa is issued'),
    s('arrived', 'approved', 'Start Work', 'Collect the card in Czechia; work for the named employer'),
  ]],
  'Slovakia': [['bratislava', 'slovak republic'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, contract, accommodation proof and police clearance'),
    s('work_permit', 'submitted', 'Vacancy Confirmation', 'Employer gets Labour Office confirmation; free; 15 working days'),
    s('stamping', 'at_embassy', 'Visa at New Delhi', 'In person at Slovak Embassy New Delhi; D visa EUR 90'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Travel on the D visa with the EC card'),
    s('arrived', 'approved', 'Employment Residence', 'File temporary residence for employment; medical after permit'),
  ]],
  'Lithuania': [['vilnius'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, 6-month contract, accommodation and qualifications'),
    s('work_permit', 'submitted', 'Mediation Letter', 'Employer files in MIGRIS; state fee EUR 50'),
    s('medical', 'submitted', 'Insurance & Checks', 'Health insurance, subsistence proof and police clearance'),
    s('stamping', 'at_embassy', 'TRP at VFS India', 'TRP application and biometrics at VFS India; Indian visa needed'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Warsaw; EC card'),
    s('departed', 'approved', 'Departure', 'Fly after the TRP is issued; work only after the permit'),
    s('arrived', 'approved', 'Residence Card', 'Collect the residence card; A1 Lithuanian from 2026 test'),
  ]],
  'Latvia': [['riga'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, contract and legalised qualification documents'),
    s('work_permit', 'submitted', 'Vacancy & Invitation', 'Employer posts vacancy 10 days and gets OCMA invitation'),
    s('stamping', 'at_embassy', 'D Visa at New Delhi', 'In person at Latvian Embassy New Delhi; appointment needed'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Travel on the D visa; enter within its validity'),
    s('arrived', 'approved', 'Residence Permit', 'Get the residence card; from 2027 A1 and history course'),
  ]],
  'Estonia': [['tallinn'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, contract, insurance and proof of funds'),
    s('work_permit', 'submitted', 'PBGB Registration', 'Employer registers short-term work; EUR 130-140; 15 days'),
    s('stamping', 'at_embassy', 'D Visa at New Delhi', 'In person at Estonian Embassy New Delhi; fee EUR 120'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa; work only for the named employer'),
    s('arrived', 'approved', 'Residence Permit', 'For work over 1 year, residence permit card in Estonia'),
  ]],
  'Serbia': [['belgrade'], [
    s('documents', 'draft', 'Offer & Documents', 'Job offer, draft contract, diploma and employer documents'),
    s('work_permit', 'submitted', 'Work Permit & Contract', 'Work permit and job contract letter issued'),
    s('online_visa', 'in_review', 'Online Visa Application', 'Apply for the visa online'),
    s('visa_issued', 'approved', 'Visa Issued', 'Online visa approved'),
    s('stamping', 'approved', 'Passport to Embassy', 'Send passport to the embassy (New Delhi) for stamping'),
    s('bmet', 'approved', 'Ministry Approval & BMET', 'Prior ministry approval for Serbia, then BMET EC card'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa, which also authorises work'),
    s('arrived', 'approved', 'Unified Permit', 'Apply for unified residence and work permit in Serbia'),
  ]],
  'Bosnia and Herzegovina': [['bih', 'bosnia', 'sarajevo'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, job offer, medical certificate and police certificate'),
    s('work_permit', 'submitted', 'Employer Work Permit', 'Employer applies to entity service; decision within 30 days'),
    s('stamping', 'at_embassy', 'Visa D at New Delhi', 'Visa D at BiH Embassy New Delhi; signing suspended to 6 Jan 2027'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Ministry Approval & BMET', 'Prior ministry approval if Bosnia stays on the 12-country list; EC card'),
    s('departed', 'approved', 'Departure', 'Fly after visa D and BMET clearance are issued'),
    s('arrived', 'approved', 'Residence Permit', 'Apply to Foreigners\' Service within 15 days; fee 150 KM'),
  ]],
  'Montenegro': [['podgorica'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, job offer, contract and accommodation proof'),
    s('medical', 'submitted', 'Medical Test', 'Medical certificate, apostille and sworn Montenegrin translation'),
    s('police', 'submitted', 'Police Clearance', 'Bangladesh police clearance and apostille'),
    s('stamping', 'at_embassy', 'D Visa at VFS Dhaka', 'In person at VFS Dhaka; EUR 35 plus VFS fee; files go to Abu Dhabi'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Rome; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa and file for the permit within 10 days'),
    s('arrived', 'approved', 'Residence & Work Permit', 'Permit at MoI office: EUR 67; decision within 15 days'),
  ]],
  'North Macedonia': [['macedonia', 'skopje'], [
    s('documents', 'draft', 'Offer & Documents', 'Passport, employment contract, accommodation and insurance'),
    s('police', 'submitted', 'Police Clearance', 'Criminal-record certificate and apostille'),
    s('work_permit', 'submitted', 'Agency Opinion', 'Employer gets Employment Agency opinion; 15 working days'),
    s('stamping', 'at_embassy', 'Visa at New Delhi', 'In person at North Macedonia Embassy New Delhi; D visa EUR 70'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa after the Ministry of Interior decision'),
    s('arrived', 'approved', 'Residence & Work Permit', 'Register and collect the single permit; valid up to 1 year'),
  ]],
  'Croatia': [['zagreb'], [
    s('documents', 'draft', 'Offer & Documents', 'Contract with registered employer, qualifications and insurance'),
    s('work_permit', 'submitted', 'HZZ Test & Permit', 'Employer gets HZZ test and files single permit; fee EUR 115'),
    s('stamping', 'at_embassy', 'Visa at VFS Dhaka', 'In person at VFS Dhaka; D visa EUR 93; New Delhi rule may apply'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa; work starts for the named employer'),
    s('arrived', 'approved', 'Residence Permit Card', 'Register address in 15 days; employer pays public-health exam'),
  ]],
  'Slovenia': [['ljubljana'], [
    s('documents', 'draft', 'Offer & Documents', 'Contract, qualifications, insurance and accommodation evidence'),
    s('police', 'submitted', 'Police Clearance', 'Home-country criminal-record certificate and apostille'),
    s('work_permit', 'submitted', 'Single Permit Bid', 'Employer files market test and single permit; fee EUR 70'),
    s('stamping', 'at_embassy', 'Permit Card Collection', 'Worker collects permit card in person; D visa only if demanded'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh Embassy Vienna; EC card'),
    s('departed', 'approved', 'Departure', 'Fly on the permit card; work starts for the named employer'),
    s('arrived', 'approved', 'Work Registration', 'Employer registers work start and M1 within 15 days'),
  ]],
  'Bulgaria': [['sofia'], [
    s('documents', 'draft', 'Offer & Documents', 'Contract, qualifications and employer documents'),
    s('work_permit', 'submitted', 'Single Work Permit', 'Employer files at Migration Directorate; 20%/35% quota'),
    s('stamping', 'at_embassy', 'D Visa After Approval', 'Apply within 20 days of approval; fee EUR 100; mission unconfirmed'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'BMET Clearance', 'Demand attested by Bangladesh mission; EC card issued'),
    s('departed', 'approved', 'Departure', 'Fly on the D visa with insurance valid 3 months'),
    s('arrived', 'approved', 'Residence Card', 'Employer takes worker to Migration within 14 days'),
  ]],
  'Portugal': [['portuguese republic'], [
    s('documents', 'draft', 'Job Offer & Documents', 'Written contract of 12+ months, passport, insurance, photos'),
    s('employer_request', 'submitted', 'Employer Requests Slot', 'Portuguese employer emails embassy; VFS sends appointment to worker'),
    s('police', 'submitted', 'Police Clearance', 'Apostilled PCC plus Indian double-entry visa for New Delhi'),
    s('stamping', 'at_embassy', 'D1 Visa at VFS Delhi', 'Submit papers at VFS New Delhi and pay EUR 110; decision up to 60 days'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Attestation & BMET', 'Demand attested by BD Embassy Lisbon; BMET EC smart card'),
    s('departed', 'approved', 'Departure', 'Fly on the 4-month, two-entry D1 residence visa'),
    s('arrived', 'approved', 'AIMA Residence Permit', 'Apply to AIMA for a 2-year permit; fee EUR 247.30'),
  ]],
  'Greece': [['hellenic republic'], [
    s('documents', 'draft', 'Job Offer & Documents', 'Greek contract of 6+ months, passport valid 18 months, insurance'),
    s('metaklisi', 'submitted', 'Employer Invitation', 'Employer files metaklisi online and pays EUR 200 per worker'),
    s('police', 'submitted', 'PCC & Legalisation', 'PCC under 3 months; Greek consular legalisation, not apostille'),
    s('stamping', 'at_embassy', 'D Visa at GVCW Dhaka', 'Submit at GVCW Banani after embassy approval; New Delhi decides'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Attestation & BMET', 'Demand attested by BD Embassy Athens; BMET EC smart card'),
    s('departed', 'approved', 'Departure', 'Fly on the national D visa for the approved employer'),
    s('arrived', 'approved', 'E.4 Residence Permit', 'Apply online before visa expires; fee EUR 166; valid 3 years'),
  ]],
  'Italy': [['italian republic'], [
    s('documents', 'draft', 'Job Offer & Documents', 'Italian contract, passport, photos, qualifications, accommodation'),
    s('nulla_osta', 'submitted', 'Employer Files Request', 'Employer pre-fills on ALI portal and sends on the click day'),
    s('stamping', 'at_embassy', 'D Visa via VFS', 'File on VFS webform, submit at Dhaka/Chattogram/Sylhet, fee EUR 116'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Attestation & BMET', 'Demand attested by BD Embassy Rome; BMET EC smart card'),
    s('departed', 'approved', 'Departure', 'Travel within 6 months of the nulla osta on the D work visa'),
    s('arrived', 'approved', 'Permit of Stay', 'Sign residence contract and apply at post office within 8 working days'),
  ]],
  'Cyprus': [['republic of cyprus'], [
    s('documents', 'draft', 'Offer & Contract', 'Labour-stamped contract, passport, photos, employer documents'),
    s('labour_approval', 'submitted', 'Labour Approval', 'Employer passes the labour-market test and gets Labour Dept approval'),
    s('entry_permit', 'in_review', 'Entry Permit (CRMD)', 'Employer files entry and work permit in Nicosia; up to 4 months'),
    s('stamping', 'at_embassy', 'Entry Visa at VFS Delhi', 'After permit approval, lodge visa at VFS New Delhi; fee EUR 90'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Attestation & BMET', 'BD mission attestation unconfirmed; BMET EC smart card'),
    s('departed', 'approved', 'Departure', 'Travel only after entry permit approval and entry visa'),
    s('arrived', 'approved', 'Register & Work Permit', 'Register at CRMD within 7 days; biometrics and permit card'),
  ]],
  'Armenia': [['republic of armenia'], [
    s('documents', 'draft', 'Job Offer', 'Offer and documents received'),
    s('requested', 'submitted', 'Work Permit & TRC Filed', 'Work permit and TRC application submitted'),
    s('issued', 'approved', 'TRC Approved', 'If refused, use Mark as Rejected'),
    s('bmet', 'approved', 'BMET Clearance', 'Emigration clearance before the flight'),
    s('departed', 'approved', 'Flight', 'Worker has flown'),
    s('arrived', 'approved', 'Arrived & Joined', 'Worker started with the employer'),
  ]],
  'Georgia': [['sakartvelo'], [
    s('documents', 'draft', 'Contract & Documents', 'Fixed-term contract in Georgian and worker\'s language; insurance'),
    s('quota', 'submitted', 'Employer Quota Check', 'Quota if over 5 foreigners or 5%; turnover GEL 50,000 each'),
    s('right_to_work', 'in_review', 'Right to Work', 'Employer files on labourmigration.moh.gov.ge; GEL 200 or 400'),
    s('stamping', 'at_embassy', 'D1 Visa at VFS Delhi', 'Apply at geoconsul within 30 days; USD 20 plus VFS fee'),
    s('visa_issued', 'approved', 'Visa Issued', 'Visa or permit is in hand'),
    s('bmet', 'approved', 'Attestation & BMET', 'Demand attested by BD Embassy Ankara; BMET EC smart card'),
    s('departed', 'approved', 'Departure', 'Travel on the D1 immigration visa for the approved employer'),
    s('arrived', 'approved', 'Work Residence Permit', 'Apply to PSDA within 10 days; fee GEL 300 to 600'),
  ]],
}

const SELECTED = s('selected', 'draft', 'Selected', 'Worker selected for the job')

const PROCESSES = Object.entries(DATA).map(([name, [aliases, steps]]) => ({
  name, aliases: [name.toLowerCase(), ...aliases], steps: [SELECTED, ...steps],
}))

const GENERAL = {
  name: 'General', aliases: [],
  steps: [
    SELECTED,
    s('documents', 'draft', 'Documents Collected', 'Passport, photos and signed contract received'),
    s('requested', 'submitted', 'Submitted', 'Application submitted to authority'),
    s('review', 'in_review', 'In Review', 'Under review by visa authority'),
    s('embassy', 'at_embassy', 'At Embassy', 'Sent to embassy for processing'),
    s('issued', 'approved', 'Approved', 'Visa approved'),
    s('bmet', 'approved', 'BMET Clearance', 'Emigration clearance before departure'),
    s('departed', 'approved', 'Departed', 'Worker has flown'),
    s('arrived', 'approved', 'Arrived & Joined', 'Worker started with the employer'),
  ],
}

export function visaProcess(country) {
  const c = (country || '').trim().toLowerCase()
  return PROCESSES.find(p => p.aliases.includes(c)) ?? GENERAL
}

const STATUS_ORDER = ['draft', 'submitted', 'in_review', 'at_embassy', 'approved']

// Index of the application's current step. Older records have no step_key,
// so fall back to the first step with the same status, or else the furthest
// step that comes before that status in this country's process.
export function currentStepIndex(visa) {
  const { steps } = visaProcess(visa.country)
  const byKey = steps.findIndex(s => s.key === visa.step_key && s.status === visa.status)
  if (byKey >= 0) return byKey
  const same = steps.findIndex(s => s.status === visa.status)
  if (same >= 0) return same
  const rank = STATUS_ORDER.indexOf(visa.status)
  return Math.max(steps.filter(s => STATUS_ORDER.indexOf(s.status) < rank).length - 1, 0)
}

export function visaStepLabel(visa) {
  if (visa.status === 'rejected') return 'Rejected'
  return visaProcess(visa.country).steps[currentStepIndex(visa)]?.label ?? visa.status
}
