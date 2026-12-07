const { normalizeCollegeNameKey } = require('./mongoSchemaMap');

/**
 * Curated institutional directory requested for the Admin & Leaderboard views.
 * Deduplicated from the 60-row official TPO list into 54 unique institutions,
 * preserving all CSV aliases, cluster2 aliases, zones, districts, and TPO contacts.
 */
const RAW_CURATED_COLLEGES = [
  {
    id: 'CUR-001',
    name: 'Dr.K.V.Subba Reddy Institute of Technology',
    code: 'DRKVSRIT',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Kurnool',
    city: 'Kurnool',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.B.Mahesh',
    contactPhone: '9440970549',
    tpoEmails: ['placements@drkvsrit.in'],
    aliases: ['Dr. K.V. Subba Reddy Institute of Technology']
  },
  {
    id: 'CUR-002',
    name: 'Geethanjali College of Engineering & Technology',
    code: 'GCET',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Keesara',
    city: 'Keesara',
    state: 'Telangana',
    tpoName: 'ENVS Kishore',
    contactPhone: '9951311888',
    tpoEmails: ['kishorecr@gcet.edu.in'],
    aliases: ['Geethanjali College of Engineering and Technology']
  },
  {
    id: 'CUR-003',
    name: 'Srinivasa Ramanujan Institute of Technology',
    code: 'SRIT',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Ananthapuramu',
    city: 'Anantapur',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. S Bhargava Reddy',
    contactPhone: '9515811111',
    tpoEmails: ['tpo@srit.ac.in'],
    aliases: ['Srinivasa Ramanujan Institute of Technology (SRIT)']
  },
  {
    id: 'CUR-004',
    name: 'Gates Institute of Technology',
    code: 'GATES',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Ananthapuramu',
    city: 'Gooty',
    state: 'Andhra Pradesh',
    tpoName: 'Tanveer Ahammad Shaik',
    contactPhone: '6302744481',
    tpoEmails: ['tpo@gatesit.ac.in'],
    aliases: []
  },
  {
    id: 'CUR-005',
    name: 'MITS UNIVERSITY',
    code: 'MITS',
    type: 'University',
    zone: 'South',
    district: 'Annamayya',
    city: 'Madanapalle',
    state: 'Andhra Pradesh',
    tpoName: 'Naveen Kumar S',
    contactPhone: '9553333450',
    tpoEmails: ['naveenkumars@mits.ac.in'],
    aliases: [
      'MITS DEEMED TO UNIVERSITY',
      'MITS Deemed to be University',
      'Madanapalle Institute of Technology & Science',
      'Madanapalle Institute of Technology and Science',
      'Madanapalle Institute of Technology & Science (MITS)'
    ]
  },
  {
    id: 'CUR-006',
    name: 'PSCMR College of Engineering and Technology',
    code: 'PSCMR',
    type: 'Autonomous College',
    zone: 'South',
    district: 'NTR',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    tpoName: 'G S Srinivas Murthy',
    contactPhone: '9177650018',
    tpoEmails: ['placements@pscmr.ac.in'],
    aliases: [
      'Potti Sreeramulu Chalavadhi Mallikarjuna Rao College of Engineering and Technology'
    ]
  },
  {
    id: 'CUR-007',
    name: 'Chadalawada Ramanamma Engineering College (A)',
    code: 'CREC',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Tirupati',
    city: 'Tirupati',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.A.Babu Naidu',
    contactPhone: '9908844144',
    tpoEmails: ['placements@crectirupati.ac.in'],
    aliases: ['CHADALAWADA RAMANAMMA ENGINEERING COLLEGE']
  },
  {
    id: 'CUR-008',
    name: 'Audisankara college of engg and technology',
    code: 'ASCET',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Sri Potti Sriramulu Nellore',
    city: 'Gudur',
    state: 'Andhra Pradesh',
    tpoName: 'K.sreenivasa rao',
    contactPhone: '9951201973',
    tpoEmails: ['ksraoaits@gmail.com'],
    aliases: ['AUDISANKARA COLLEGE OF ENGINEERING AND TECHNOLOGY']
  },
  {
    id: 'CUR-009',
    name: 'Bapatla engineering college',
    code: 'BEC',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Bapatla',
    city: 'Bapatla',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.B.Vijaya krishna',
    contactPhone: '9032337526',
    tpoEmails: ['placements@becbapatla.ac.in'],
    aliases: ['Bapatla Engineering College']
  },
  {
    id: 'CUR-010',
    name: 'VEMU institute of Technology',
    code: 'VEMU',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Chittoor',
    city: 'Chittoor',
    state: 'Andhra Pradesh',
    tpoName: 'Dr T Yeswanth Sai',
    contactPhone: '9573414287',
    tpoEmails: ['placements@vemu.org'],
    aliases: [
      'VEMU Institute of Technology',
      'Vemu Institue of Technology (Autonomus) Chittor District'
    ]
  },
  {
    id: 'CUR-011',
    name: 'Sree vahini institute of science and technology',
    code: 'SVIST',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'NTR',
    city: 'Tiruvuru',
    state: 'Andhra Pradesh',
    tpoName: 'Shaik Shareef',
    contactPhone: '7780480526',
    tpoEmails: ['tpo@sreevahini.edu.in'],
    aliases: ['Sree Vahini Institute of Science and Technology']
  },
  {
    id: 'CUR-012',
    name: 'Mother Theresa Institute of Engineering and Technology',
    code: 'MTIEAT',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Chittoor',
    city: 'Palamaner',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.A.Reddy prasad',
    contactPhone: '9866451341',
    tpoEmails: ['placement@mtieat.org'],
    aliases: []
  },
  {
    id: 'CUR-013',
    name: 'PBR Visvodaya Institute of Technology and Science',
    code: 'PBRVITS',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Sri Potti Sriramulu Nellore',
    city: 'Kavali',
    state: 'Andhra Pradesh',
    tpoName: 'Dr B Vamsee Mohan',
    contactPhone: '9246428710',
    tpoEmails: ['vamsee@visvodayata.ac.in'],
    aliases: ['PBR VISVODAYA INSTITUTE OF TECHNOLOGY & SCIENCE']
  },
  {
    id: 'CUR-014',
    name: 'Sai Rajeswari Institute of Technology',
    code: 'SRITK',
    type: 'Autonomous College',
    zone: 'South',
    district: 'YSR Kadapa',
    city: 'Proddatur',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. Pandurangan Ravi',
    contactPhone: '7799667007',
    tpoEmails: ['sritdirector@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-015',
    name: 'RISE Krishna Sai Prakasam Group of institutions',
    code: 'RISEPKM',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Prakasam',
    city: 'Ongole',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.N.V.Raghu babu',
    contactPhone: '8919717868',
    tpoEmails: ['ragutpo@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-016',
    name: 'RISE Krishna Sai Gandhi Group of institutions',
    code: 'RISEGND',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Prakasam',
    city: 'Ongole',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.N.V.Raghu babu',
    contactPhone: '9491708675',
    tpoEmails: ['rise.tpcell@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-017',
    name: 'Helapuri insistute of Technology and science',
    code: 'HITS',
    type: 'Affiliated College',
    zone: 'Central',
    district: 'Eluru',
    city: 'Eluru',
    state: 'Andhra Pradesh',
    tpoName: 'T. Rajesh',
    contactPhone: '9440322097',
    tpoEmails: ['tnp@helapuri.org.in'],
    aliases: [
      'HELAPURI INSTITUTE OF TECHNOLOGY AND SCIENCE',
      'Helapuri Institute of Technology and Science'
    ]
  },
  {
    id: 'CUR-018',
    name: 'Pydah College of Engineering',
    code: 'PYDAH',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Kakinada',
    city: 'Kakinada',
    state: 'Andhra Pradesh',
    tpoName: 'Dr Suma Sunkara',
    contactPhone: '9849617788',
    tpoEmails: ['tpo@pydah.edu.in'],
    aliases: []
  },
  {
    id: 'CUR-019',
    name: 'Chalapathi Univerisity',
    code: 'CHALAPATHI',
    type: 'University',
    zone: 'South',
    district: 'Guntur',
    city: 'Guntur',
    state: 'Andhra Pradesh',
    tpoName: 'Jayachandra Medara',
    contactPhone: '9492425010',
    tpoEmails: ['jayachandramedara@cuniv.edu.in'],
    aliases: ['CHALAPATHI UNIVERSITY', 'Chalapathi University']
  },
  {
    id: 'CUR-020',
    name: "Vignan's Nirula Institute of Technology and Science for Women",
    code: 'VNITW',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Guntur',
    city: 'Guntur',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.K.Chaitanya',
    contactPhone: '9603956946',
    tpoEmails: ['vignannirulatnp@gmail.com'],
    aliases: ['NIRULA INSTITUTE OF TECHNOLOGY AND SCIENCE FOR WOMEN']
  },
  {
    id: 'CUR-021',
    name: "St.Ann's College of Engineering & Technology",
    code: 'SACET',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Bapatla',
    city: 'Chirala',
    state: 'Andhra Pradesh',
    tpoName: 'Purna Chandra Rao Nuthalapati',
    contactPhone: '9951109888',
    tpoEmails: ['pcraohr@gmail.com'],
    aliases: [
      "St. Ann's College of Engineering and Technology",
      "St.ann's College of Engineering and Technology , Autonomus , Chirala"
    ]
  },
  {
    id: 'CUR-022',
    name: 'Dhanekula Institute of Engineering & Technology',
    code: 'DIET',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Krishna',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    tpoName: 'Mr. S. Sri Harsha',
    contactPhone: '9494888355',
    tpoEmails: ['placementcell.diet@gmail.com'],
    aliases: ['DHANEKULA INSTITUTE OF TECHNOLOGY']
  },
  {
    id: 'CUR-023',
    name: 'SRK INSTITUTE OF TECHNOLOGY',
    code: 'SRKIT',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'NTR',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    tpoName: 'A.SIVA NAGESWARA RAO',
    contactPhone: '9849651651',
    tpoEmails: ['srk.placementcell@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-024',
    name: 'KKR & kSR INSTITUTE OF TECHNOLOGY AND SCIENCES',
    code: 'KITS',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Guntur',
    city: 'Guntur',
    state: 'Andhra Pradesh',
    tpoName: 'Ch Chandra Sekhar Reddy',
    contactPhone: '9966604239',
    tpoEmails: ['corporaterelations@kitsguntur.ac.in'],
    aliases: ['KKR and KSR Institute of Technology and Sciences']
  },
  {
    id: 'CUR-025',
    name: 'Chaitanya Bharathi Institute of Technology, Proddatur',
    code: 'CBITP',
    type: 'Autonomous College',
    zone: 'South',
    district: 'YSR Kadapa',
    city: 'Proddatur',
    state: 'Andhra Pradesh',
    tpoName: 'Y.Sreedhar',
    contactPhone: '9963855537',
    tpoEmails: ['tpo@cbit.edu.in'],
    aliases: ['CHAITANYA BHARATHI INSTITUTE OF TECHNOLOGY, PRODDATUR']
  },
  {
    id: 'CUR-026',
    name: 'NBKR Institute of Science and Technology',
    code: 'NBKRIST',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Sri Potti Sriramulu Nellore',
    city: 'Vidyanagar',
    state: 'Andhra Pradesh',
    tpoName: 'Kishandar',
    contactPhone: '9100069777',
    tpoEmails: ['placement@nbkrist.org'],
    aliases: ['NBKR Institute of Science & Technology (NBKRIST)']
  },
  {
    id: 'CUR-027',
    name: 'Sri Vasavi Institute of Engineering and Technology',
    code: 'SVIET',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Krishna',
    city: 'Pedana',
    state: 'Andhra Pradesh',
    tpoName: 'Dr Nancharaiah Murari',
    contactPhone: '9491346890',
    tpoEmails: ['tpo@sviet.edu.in'],
    aliases: ['SRI VASAVI INSTITUTE OF ENGINEERING AND TECHNOLOGY']
  },
  {
    id: 'CUR-028',
    name: 'ESWAR COLLEGE OF ENGINEERING',
    code: 'ESWAR',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Palnadu',
    city: 'Narasaraopet',
    state: 'Andhra Pradesh',
    tpoName: 'Dr SHAIK MUZEER',
    contactPhone: '9573247861',
    tpoEmails: ['shaikmuzeer786@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-029',
    name: 'Sri Venkateswara College of Engineering',
    code: 'SVCK',
    type: 'Affiliated College',
    zone: 'South',
    district: 'YSR Kadapa',
    city: 'Kadapa',
    state: 'Andhra Pradesh',
    tpoName: 'G.Sreenivasulu',
    contactPhone: '9884610057',
    tpoEmails: ['tpo@svck.edu.in'],
    aliases: []
  },
  {
    id: 'CUR-030',
    name: 'VISAKHA INSTITUTE of Engineering and Technology',
    code: 'VIET',
    type: 'Autonomous College',
    zone: 'North',
    district: 'Visakhapatnam',
    city: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    tpoName: 'Varma Dendukuri',
    contactPhone: '8886888445',
    tpoEmails: ['deancdc@viet.edu.in'],
    aliases: []
  },
  {
    id: 'CUR-031',
    name: 'Sir C R Reddy College of Engineering',
    code: 'CRREDDY',
    type: 'Affiliated College',
    zone: 'Central',
    district: 'Eluru',
    city: 'Eluru',
    state: 'Andhra Pradesh',
    tpoName: 'M Lakshmi Deepak',
    contactPhone: '9052334545',
    tpoEmails: ['placements@sircrrengg.ac.in'],
    aliases: []
  },
  {
    id: 'CUR-032',
    name: 'Kuppam Engineering College',
    code: 'KEC',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Chittoor',
    city: 'Kuppam',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. D. Jayakumar',
    contactPhone: '9603929625',
    tpoEmails: ['cdo@kec.ac.in'],
    aliases: []
  },
  {
    id: 'CUR-033',
    name: 'RK College of engineering,Vijayawada',
    code: 'RKCE',
    type: 'Autonomous College',
    zone: 'South',
    district: 'NTR',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.P.JANARDHAN',
    contactPhone: '7095164519',
    tpoEmails: ['tpo@rkce.ac.in'],
    aliases: ['RK COLLEGE OF ENGINEERING', 'RK College of Engineering']
  },
  {
    id: 'CUR-034',
    name: 'MVGR College Of Engineering',
    code: 'MVGR',
    type: 'Autonomous College',
    zone: 'North',
    district: 'Vizianagaram',
    city: 'Vizianagaram',
    state: 'Andhra Pradesh',
    tpoName: 'Dr M Sunil Prakash',
    contactPhone: '9985093219',
    tpoEmails: ['dean.tnp@mvgrce.edu.in'],
    aliases: []
  },
  {
    id: 'CUR-035',
    name: 'N S Raju Institute of Engineering & Technology (NSRIET)',
    code: 'NSRIET',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Visakhapatnam',
    city: 'Visakhapatnam',
    state: 'Andhra Pradesh',
    tpoName: 'Mr.T Adhibabu',
    contactPhone: '9963482382',
    tpoEmails: ['tpo@nsriet.edu.in'],
    aliases: ['N S Raju Institute of Engineering and Technology']
  },
  {
    id: 'CUR-036',
    name: 'Audisankara Deemed to be University',
    code: 'AUDISANKARA',
    type: 'University',
    zone: 'South',
    district: 'Sri Potti Sriramulu Nellore',
    city: 'Gudur',
    state: 'Andhra Pradesh',
    tpoName: 'Mrs .Archana.B',
    contactPhone: '9014500811',
    tpoEmails: ['placement@audisankara.ac.in'],
    aliases: ['AUDISANKARA DEEMED TO BE UNIVERSITY']
  },
  {
    id: 'CUR-037',
    name: 'GOUTHAMI INSTITUTE OF TECHNOLOGY AND MANAGEMENT FOR WOMEN (AUTONOMOUS)',
    code: 'GITAMW',
    type: 'Autonomous College',
    zone: 'South',
    district: 'YSR Kadapa',
    city: 'Proddatur',
    state: 'Andhra Pradesh',
    tpoName: 'C SHAILUSHA',
    contactPhone: '7093655256',
    tpoEmails: ['placements@gitamw.ac.in'],
    aliases: ['Gouthami Institute of Technology and Management for Women']
  },
  {
    id: 'CUR-038',
    name: 'MOHAN BABU UNIVERSITY',
    code: 'MBU',
    type: 'University',
    zone: 'Central',
    district: 'Tirupati',
    city: 'Tirupati',
    state: 'Andhra Pradesh',
    tpoName: 'NOORA HEMANTH KUMAR',
    contactPhone: '9441645991',
    tpoEmails: ['placementofficer@vidyanikethan.edu'],
    aliases: []
  },
  {
    id: 'CUR-055',
    name: 'Mohan Babu University',
    code: 'MBU-2',
    type: 'University',
    zone: 'South',
    district: 'Tirupati',
    city: 'Tirupati',
    state: 'Andhra Pradesh',
    tpoName: 'Hemanth Kumar Noora',
    contactPhone: '9441645991',
    tpoEmails: ['hemanth.n@mbu.asia'],
    aliases: [],
    isSplitVariant: true
  },
  {
    id: 'CUR-039',
    name: 'V.K.R.,&V.N.B ENGINEERING COLLEGE Gudivada',
    code: 'VKRVNB',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Krishna',
    city: 'Gudivada',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.N.DhanunjayaRao',
    contactPhone: '9428215555',
    tpoEmails: ['velagaletinagadurga@gmail.com'],
    aliases: []
  },
  {
    id: 'CUR-056',
    name: 'VKR VNB engineering college',
    code: 'VKRVNB-2',
    type: 'Autonomous College',
    zone: 'North',
    district: 'Krishna',
    city: 'Gudivada',
    state: 'Andhra Pradesh',
    tpoName: 'N.Dhanunjaya Rao',
    contactPhone: '9428215555',
    tpoEmails: ['palisettipavani660@gmail.com'],
    aliases: [],
    isSplitVariant: true
  },
  {
    id: 'CUR-057',
    name: 'VKR & VNB COLLEGE OF ENGINEERING',
    code: 'VKRVNB-3',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Krishna',
    city: 'Gudivada',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. N. DHANUNJAYA RAO',
    contactPhone: '9428215555',
    tpoEmails: ['mahendhradronadula@gmail.com'],
    aliases: [],
    isSplitVariant: true
  },
  {
    id: 'CUR-040',
    name: 'Tadipatri Engineering College',
    code: 'TEC',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Ananthapuramu',
    city: 'Tadipatri',
    state: 'Andhra Pradesh',
    tpoName: 'Durga Naresh E R V',
    contactPhone: '8106149345',
    tpoEmails: ['placementofficer@tec.ac.in'],
    aliases: []
  },
  {
    id: 'CUR-041',
    name: 'St Marys Group GUNTUR',
    code: 'STMARYS',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Guntur',
    city: 'Guntur',
    state: 'Andhra Pradesh',
    tpoName: 'B.T.Sai Kiran',
    contactPhone: '8309574285',
    tpoEmails: ['bodathirumalasaikiran@stmarysgroup.com'],
    aliases: ["St Mary's Group of Institutions Guntur"]
  },
  {
    id: 'CUR-042',
    name: 'RV Institute of Technology',
    code: 'RVIT',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Guntur',
    city: 'Chebrolu',
    state: 'Andhra Pradesh',
    tpoName: 'M Yadeedhya',
    contactPhone: '9494998810',
    tpoEmails: ['tpo@rvit.edu.in'],
    aliases: []
  },
  {
    id: 'CUR-043',
    name: 'GMRIT Deemed to be University',
    code: 'GMRIT',
    type: 'University',
    zone: 'North',
    district: 'Vizianagaram',
    city: 'Rajam',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. Surya Narayan Dash',
    contactPhone: '7032127525',
    tpoEmails: ['suryanarayan.dash@gmrgroup.in'],
    aliases: ['GMR Institute of Technology']
  },
  {
    id: 'CUR-044',
    name: 'Lingayas Institute of Management and Technology, Vijayawada (Autonomous)',
    code: 'LIMAT',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'NTR',
    city: 'Vijayawada',
    state: 'Andhra Pradesh',
    tpoName: 'Prof. Kanaka Durga',
    contactPhone: '9642608889',
    tpoEmails: ['tpo.lingayas@limat.edu.in'],
    aliases: ['Lingayas Institute of Management and Technology']
  },
  {
    id: 'CUR-045',
    name: 'Usha Rama college of Engineering and Technology',
    code: 'URCET',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Krishna',
    city: 'Telaprolu',
    state: 'Andhra Pradesh',
    tpoName: 'Kranthi Kondru',
    contactPhone: '9950312255',
    tpoEmails: ['tpo@usharama.in'],
    aliases: []
  },
  {
    id: 'CUR-046',
    name: 'Ideal Kakinada of Technology',
    code: 'IDEAL',
    type: 'Affiliated College',
    zone: 'South',
    district: 'Kakinada',
    city: 'Kakinada',
    state: 'Andhra Pradesh',
    tpoName: 'A.Ramesh',
    contactPhone: '9032549988',
    tpoEmails: ['tpo@idealtech.edu.in'],
    aliases: ['IDEAL INSTITUTE OF TECHNOLOGY', 'Ideal Institute of Technology']
  },
  {
    id: 'CUR-047',
    name: 'Rajahmundry institute of engineering and technology',
    code: 'RIET',
    type: 'Autonomous College',
    zone: 'South',
    district: 'East Godavari',
    city: 'Rajahmundry',
    state: 'Andhra Pradesh',
    tpoName: 'Cvs.Anirudh',
    contactPhone: '7780294737',
    tpoEmails: ['hradmin@itglobeindia.com'],
    aliases: ['Rajahmundry Institute of Engineering and Technology']
  },
  {
    id: 'CUR-048',
    name: 'VSM College of Engineering',
    code: 'VSM',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Dr. B.R. Ambedkar Konaseema',
    city: 'Ramachandrapuram',
    state: 'Andhra Pradesh',
    tpoName: 'V Ravindra',
    contactPhone: '9000434007',
    tpoEmails: ['tpo@vsm.edu.in'],
    aliases: ['VSM college of enginnering']
  },
  {
    id: 'CUR-058',
    name: 'VSM college of Engineering',
    code: 'VSM-2',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Dr. B.R. Ambedkar Konaseema',
    city: 'Ramachandrapuram',
    state: 'Andhra Pradesh',
    tpoName: 'Dr.Winson Vundrajavarapu',
    contactPhone: '9949854577',
    tpoEmails: ['winson.sst@gmail.com'],
    aliases: [],
    isSplitVariant: true
  },
  {
    id: 'CUR-049',
    name: 'Maline lakshmaiah women enginnering college',
    code: 'MLWEC',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Palnadu',
    city: 'Pulladigunta',
    state: 'Andhra Pradesh',
    tpoName: 'Swetha mam',
    contactPhone: '9000894676',
    tpoEmails: ['ashwinimekala25@gmail.com'],
    aliases: [
      'MALINENI LAKSHMAIAH WOMEN ENGINEERING COLLEGE',
      "Malineni Lakshmaiah Women's Engineering College"
    ]
  },
  {
    id: 'CUR-050',
    name: 'Pragati Engineering College',
    code: 'PRAGATI',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Kakinada',
    city: 'Surampalem',
    state: 'Andhra Pradesh',
    tpoName: 'Dr. M. Radhika Mani',
    contactPhone: '7702666337',
    tpoEmails: ['tpo@pragati.ac.in'],
    aliases: []
  },
  {
    id: 'CUR-051',
    name: 'Narasaraopeta Engineering College',
    code: 'NRTEC',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Palnadu',
    city: 'Narasaraopet',
    state: 'Andhra Pradesh',
    tpoName: 'Syam Kumar Reddy K',
    contactPhone: '9885553622',
    tpoEmails: ['placements@nrtec.in'],
    aliases: ['Narasaraopet Engineering College']
  },
  {
    id: 'CUR-052',
    name: 'Lendi Institute of engineering and technology',
    code: 'LENDI',
    type: 'Autonomous College',
    zone: 'North',
    district: 'Vizianagaram',
    city: 'Jonnnada',
    state: 'Andhra Pradesh',
    tpoName: 'G Prakash Babu',
    contactPhone: '7093461111',
    tpoEmails: ['tpo.lendi@gmail.com'],
    aliases: ['LENDI INSTITUTE OF ENGINEERING AAND TECHNOLOGY']
  },
  {
    id: 'CUR-053',
    name: 'Sri Chaitanya Institute of Technology and Research',
    code: 'SCITR',
    type: 'Autonomous College',
    zone: 'South',
    district: 'Khammam',
    city: 'Khammam',
    state: 'Telangana',
    tpoName: 'Dr Rajesh Kanuganti',
    contactPhone: '9550194699',
    tpoEmails: ['placement.scitr@gmail.com'],
    aliases: ['CHAITANYA INSTITUTE OF TECHNOLOGY AND RESEARCH']
  },
  {
    id: 'CUR-054',
    name: "NEWTON'S INSTITUTE OF ENGINEERING",
    code: 'NEWTON',
    type: 'Autonomous College',
    zone: 'Central',
    district: 'Palnadu',
    city: 'Macherla',
    state: 'Andhra Pradesh',
    tpoName: 'S KISHORE BABU',
    contactPhone: '9490888445',
    tpoEmails: ['tpo@newton.edu.in'],
    aliases: ["Newton's Institute of Engineering"]
  }
];

function getCuratedColleges(clusterColleges = []) {
  const byNameKey = new Map();
  for (const col of clusterColleges || []) {
    if (!col) continue;
    const key = normalizeCollegeNameKey(col.name || col.shortName || '');
    if (key && !byNameKey.has(key)) {
      byNameKey.set(key, col);
    }
  }

  const claimedClusterIds = new Set();

  return RAW_CURATED_COLLEGES.map((entry) => {
    let matchedClusterCol = null;
    if (!entry.isSplitVariant) {
      const candidateKeys = [entry.name, ...(entry.aliases || [])]
        .map((name) => normalizeCollegeNameKey(name))
        .filter(Boolean);

      for (const k of candidateKeys) {
        const candidate = byNameKey.get(k);
        if (candidate && !claimedClusterIds.has(candidate.id)) {
          matchedClusterCol = candidate;
          claimedClusterIds.add(candidate.id);
          break;
        }
      }
    }

    const primaryId = matchedClusterCol?.id || entry.id;
    const aliasIds = Array.from(
      new Set(
        [
          primaryId,
          entry.id,
          entry.name,
          ...(entry.aliases || []),
          ...(matchedClusterCol?.aliasIds || [])
        ]
          .map((v) => String(v || '').trim())
          .filter(Boolean)
      )
    );

    const tpoEmails = (entry.tpoEmails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean);
    const rawEmails = tpoEmails.map((email, idx) => ({
      field: idx === 0 ? 'tpoEmail' : `tpoEmail_${idx + 1}`,
      email
    }));

    return {
      id: primaryId,
      aliasIds,
      aliases: entry.aliases || [],
      name: entry.name,
      shortName: entry.name,
      code: (!entry.isSplitVariant && matchedClusterCol?.code) || entry.code,
      city:
        !entry.isSplitVariant && matchedClusterCol?.city && matchedClusterCol.city !== '—'
          ? matchedClusterCol.city
          : entry.city,
      district: entry.district,
      zone: entry.zone,
      state:
        !entry.isSplitVariant && matchedClusterCol?.state && matchedClusterCol.state !== '—'
          ? matchedClusterCol.state
          : entry.state,
      type: entry.type,
      logoUrl: (!entry.isSplitVariant && matchedClusterCol?.logoUrl) || null,
      coordinatorEmail: tpoEmails[0] || '',
      principalEmail: '',
      tpoEmail: tpoEmails[0] || '',
      repEmail: '',
      tpoName: entry.tpoName,
      contactPhone: entry.contactPhone,
      rawEmails
    };
  });
}

module.exports = {
  RAW_CURATED_COLLEGES,
  getCuratedColleges
};
