/**
 * Official 29 Districts of Andhra Pradesh and deterministic district normalization
 * for colleges and student-entered city strings.
 */
const AP_DISTRICTS = [
  'Alluri Sitharama Raju',
  'Anakapalli',
  'Ananthapuramu',
  'Annamayya',
  'Bapatla',
  'Chittoor',
  'Dr. B.R. Ambedkar Konaseema',
  'East Godavari',
  'Eluru',
  'Guntur',
  'Kakinada',
  'Krishna',
  'Kurnool',
  'Madanapalle',
  'Markapuram',
  'Nandyal',
  'NTR',
  'Palnadu',
  'Parvathipuram Manyam',
  'Polavaram',
  'Prakasam',
  'Sri Potti Sriramulu Nellore',
  'Sri Sathya Sai',
  'Srikakulam',
  'Tirupati',
  'Visakhapatnam',
  'Vizianagaram',
  'West Godavari',
  'YSR Kadapa'
];

const AP_DISTRICT_BY_LOWER = new Map(AP_DISTRICTS.map((d) => [d.toLowerCase(), d]));

// Specific well-known institution name overrides where raw student-entered city was inaccurate or missing
const COLLEGE_NAME_TO_DISTRICT = [
  { pattern: /\bvit[-\s]?ap\b/i, district: 'Guntur' },
  { pattern: /\bnit\s*ap\b/i, district: 'West Godavari' },
  { pattern: /gudlavalleru/i, district: 'Krishna' },
  { pattern: /bhimavaram/i, district: 'West Godavari' },
  { pattern: /tadepalligudem/i, district: 'West Godavari' },
  { pattern: /amalapuram/i, district: 'Dr. B.R. Ambedkar Konaseema' },
  { pattern: /ramchandra\s*college|ramachandra\s*college/i, district: 'Eluru' },
  { pattern: /\bsir\s*c\s*r\s*reddy\b/i, district: 'Eluru' },
  { pattern: /madana?palle|\bmits\b/i, district: 'Madanapalle' },
  { pattern: /punganur/i, district: 'Madanapalle' },
  { pattern: /hindupur/i, district: 'Sri Sathya Sai' },
  { pattern: /kalyandurg|gooty|tadipatri|anantapur|ananthapur|sri krishna devaraya|skd|sku\b|pvkk/i, district: 'Ananthapuramu' },
  { pattern: /kuppam|chittoor|apollo university|vemu institute/i, district: 'Chittoor' },
  { pattern: /tirupati|tirupathi|\bsvce\b|sri venkateswara college of engineering|kmm institute|nbkr|siddharth institute/i, district: 'Tirupati' },
  { pattern: /nellore|geethanjali institution|narayana engineering.*nellore|narayana engineering.*gudur|visvodaya|vagdevi college of pharmacy/i, district: 'Sri Potti Sriramulu Nellore' },
  { pattern: /pulivendula|vempalli|proddatur|kadapa|annamacharya.*kadapa|ksrm|srinivasa institute.*kadapa|y\.?s\.?r/i, district: 'YSR Kadapa' },
  { pattern: /ongole|rise krishna sai|malineni lakshmaiah mba|pace institute/i, district: 'Prakasam' },
  { pattern: /markapuram|kanigiri/i, district: 'Markapuram' },
  { pattern: /chirala|bapatla|st\.?\s*ann's college of engineering/i, district: 'Bapatla' },
  { pattern: /narasaraopet|palnadu|tirumala engineering|a\.?m\.?\s*reddy/i, district: 'Palnadu' },
  { pattern: /gorantla.*guntur|priyadarshini institute.*women|chalapathi|vishwa bharathi.*pharmaceutical|vignan institute of science and arts|malineni lakshmaiah women/i, district: 'Guntur' },
  { pattern: /vijayawada|v\.?r\.?\s*siddhartha|prasad v potluri|\bpvpsit\b|\bpscmr\b|\bnri institute\b|vikas college|rk college of engineering/i, district: 'NTR' },
  { pattern: /surampalem|kakinada|pragati engineering|ideal institute|ideal college|aditya engineering|aditya college of engineering|aditya degree.*surampalem|aditya college of forensic/i, district: 'Kakinada' },
  { pattern: /rajamahendr|rajahmundry|vidyalaya college of education|global institute of management and technology|giet/i, district: 'East Godavari' },
  { pattern: /vsm college/i, district: 'Dr. B.R. Ambedkar Konaseema' },
  { pattern: /kurnool|pullaiah|brindavan institute|subba reddy|ravindra college|ashoka women|adoni|bheemi reddy/i, district: 'Kurnool' },
  { pattern: /nandyal|rgm|rajeev gandhi memorial|svr engineering/i, district: 'Nandyal' },
  { pattern: /visakhapatnam|gayatri vidya parishad|gitam|andhra university/i, district: 'Visakhapatnam' },
  { pattern: /lendi institute|vizianagaram/i, district: 'Vizianagaram' },
  { pattern: /srikakulam|aditya college of pharmacy/i, district: 'Srikakulam' },
  { pattern: /paul raj/i, district: 'Polavaram' }
];

// City/town/mandal to 29 AP District mapping (normalized lowercase substrings)
const CITY_TO_DISTRICT = [
  { keywords: ['alluri', 'paderu', 'araku', 'chintapalli'], district: 'Alluri Sitharama Raju' },
  { keywords: ['polavaram', 'rampachodavaram', 'chinturu', 'yetapaka'], district: 'Polavaram' },
  { keywords: ['anakapalli', 'anakapalle', 'narsipatnam', 'yelamanchili'], district: 'Anakapalli' },
  { keywords: ['ananthapuramu', 'ananthapur', 'anantapur', 'anatapur', 'anathapur', 'anthapur', 'gooty', 'gotty', 'utakallu', 'tadipatri', 'kalyandurg', 'dharmavaram'], district: 'Ananthapuramu' },
  { keywords: ['sri sathya sai', 'puttaparthi', 'hindupur', 'hindhupr', 'chilamathru', 'chilamathur', 'kadiri', 'penukonda'], district: 'Sri Sathya Sai' },
  { keywords: ['annamayya', 'rayachoti', 'rajampet', 'rajampeta'], district: 'Annamayya' },
  { keywords: ['madanapalle', 'madanapalli', 'punganur', 'pileru', 'piler'], district: 'Madanapalle' },
  { keywords: ['bapatla', 'chirala', 'repalle'], district: 'Bapatla' },
  { keywords: ['chittoor', 'chittor', 'kuppam', 'palamaner', 'nagari'], district: 'Chittoor' },
  { keywords: ['tirupati', 'tirupathi', 'srikalahasti', 'puttur', 'sullurpeta', 'venkatagiri', 'gudur', 'renigunta'], district: 'Tirupati' },
  { keywords: ['konaseema', 'amalapuram', 'ramchandrapuram', 'ramachandrapuram', 'nmanb', 'ravulapalem', 'mummidivaram'], district: 'Dr. B.R. Ambedkar Konaseema' },
  { keywords: ['east godavari', 'rajahmundry', 'rajamundry', 'rajamandry', 'rajamahendravaram', 'kovvur', 'nidadavole'], district: 'East Godavari' },
  { keywords: ['eluru', 'jangareddygudem', 'nuzvid', 'nuziveedu', 'kaikaluru'], district: 'Eluru' },
  { keywords: ['west godavari', 'bhimavaram', 'tadepalligudem', 'tanuku', 'palakollu', 'narsapuram'], district: 'West Godavari' },
  { keywords: ['guntur', 'tenali', 'mangalagiri', 'ponnur', 'amaravati', 'gorantla'], district: 'Guntur' },
  { keywords: ['palnadu', 'narasaraopet', 'narasaraopeta', 'sattenapalli', 'chilakaluripet', 'machela', 'vinukonda', 'gurazala'], district: 'Palnadu' },
  { keywords: ['kakinada', 'surampalem', 'peddapuram', 'samalkot', 'tuni', 'pithapuram'], district: 'Kakinada' },
  { keywords: ['krishna', 'machilipatnam', 'gudivada', 'gudlavalleru', 'challapalli'], district: 'Krishna' },
  { keywords: ['ntr', 'vijayawada', 'mylavaram', 'nandigama', 'jaggayyapeta', 'ibrahimpatnam', 'tiruvuru'], district: 'NTR' },
  { keywords: ['kurnool', 'adoni', 'yemmiganur', 'pattikonda'], district: 'Kurnool' },
  { keywords: ['nandyal', 'nandyala', 'allagadda', 'atmakur', 'banaganapalle', 'dhone'], district: 'Nandyal' },
  { keywords: ['markapuram', 'markapur', 'kanigiri', 'giddalur', 'yerragondapalem'], district: 'Markapuram' },
  { keywords: ['prakasam', 'ongole', 'valluru', 'kandukur', 'addanki', 'darsi', 'chimakurthy'], district: 'Prakasam' },
  { keywords: ['parvathipuram', 'manyam', 'salur', 'palakonda'], district: 'Parvathipuram Manyam' },
  { keywords: ['nellore', 'sps nellore', 'sri potti sriramulu nellore', 'kavali', 'atmakur'], district: 'Sri Potti Sriramulu Nellore' },
  { keywords: ['srikakulam', 'palasa', 'tekkali', 'ichchapuram', 'amadalavalasa'], district: 'Srikakulam' },
  { keywords: ['visakhapatnam', 'vizag', 'gajuwaka', 'bheemunipatnam', 'pendurthi'], district: 'Visakhapatnam' },
  { keywords: ['vizianagaram', 'bobbili', 'cheepurupalli', 'gajapathinagaram'], district: 'Vizianagaram' },
  { keywords: ['ysr kadapa', 'kadapa', 'cuddapah', 'proddatur', 'pulivendula', 'vempalli', 'jammalamadugu', 'mydukur', 'badvel', 'battalur'], district: 'YSR Kadapa' }
];

const OUTSIDE_AP_KEYWORDS = ['chennai', 'tamilnadu', 'tamil nadu', 'namakkal', 'rajkot', 'gujarat', 'peddapalli', 'telangana', 'bengaluru', 'bangalore', 'hyderabad', 'pune', 'mumbai', 'delhi'];

function matchDistrictName(raw) {
  const clean = String(raw || '').trim();
  if (!clean || clean === '—') return '';
  const direct = AP_DISTRICT_BY_LOWER.get(clean.toLowerCase());
  if (direct) return direct;
  const lower = clean.toLowerCase();
  for (const rule of CITY_TO_DISTRICT) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.district;
    }
  }
  return '';
}

function resolveCollegeDistrict(college = {}) {
  const explicitDistrict = matchDistrictName(college.district);
  if (explicitDistrict) return explicitDistrict;

  const stateLower = String(college.state || '').trim().toLowerCase();
  const cityLower = String(college.city || '').trim().toLowerCase();
  const nameLower = String(college.name || college.collegeName || '').trim().toLowerCase();

  // Check explicit college name rules first for AP colleges
  if (!stateLower || stateLower === '—' || stateLower === '-' || stateLower.includes('andhra')) {
    if (nameLower.includes('unknown college')) {
      return 'Unknown';
    }
    for (const rule of COLLEGE_NAME_TO_DISTRICT) {
      if (rule.pattern.test(nameLower)) {
        return rule.district;
      }
    }
    const byCity = matchDistrictName(cityLower);
    if (byCity) return byCity;
    if (OUTSIDE_AP_KEYWORDS.some((kw) => cityLower.includes(kw))) {
      return 'Unknown';
    }
    return 'Unknown';
  }

  return 'Unknown';
}

module.exports = {
  AP_DISTRICTS,
  resolveCollegeDistrict
};
