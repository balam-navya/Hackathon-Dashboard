const zlib = require('zlib');
const { isValidEmail, normalizePhone } = require('./validationUtils');

function readZipEntries(buffer) {
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65558); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid XLSX archive: EOCD not found.');
  }

  const cdCount = buffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map();

  for (let idx = 0; idx < cdCount; idx += 1) {
    if (buffer.readUInt32LE(cdOffset) !== 0x02014b50) {
      throw new Error('Invalid XLSX central directory entry.');
    }
    const method = buffer.readUInt16LE(cdOffset + 10);
    const compressedSize = buffer.readUInt32LE(cdOffset + 20);
    const fileNameLen = buffer.readUInt16LE(cdOffset + 28);
    const extraLen = buffer.readUInt16LE(cdOffset + 30);
    const commentLen = buffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42);
    const fileName = buffer.toString('utf8', cdOffset + 46, cdOffset + 46 + fileNameLen);

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buffer.subarray(dataStart, dataStart + compressedSize);

    const content = method === 8 ? zlib.inflateRawSync(rawSlice) : rawSlice;
    entries.set(fileName, content.toString('utf8'));
    cdOffset += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractTextRuns(xmlFragment) {
  const parts = [];
  const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
  let match;
  while ((match = tRegex.exec(xmlFragment)) !== null) {
    parts.push(decodeXmlEntities(match[1]));
  }
  return parts.join('');
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const items = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRegex.exec(xml)) !== null) {
    items.push(extractTextRuns(m[1]));
  }
  return items;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
  let rMatch;

  while ((rMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowObj = {};
    let cMatch;
    cellRegex.lastIndex = 0;
    while ((cMatch = cellRegex.exec(rMatch[1])) !== null) {
      const attrs = cMatch[1];
      const inner = cMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      if (!refMatch) continue;
      const col = refMatch[1];
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        value = extractTextRuns(inner);
      } else {
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        if (vMatch) {
          value =
            cellType === 's'
              ? sharedStrings[Number(vMatch[1])] ?? ''
              : decodeXmlEntities(vMatch[1]);
        }
      }
      rowObj[col] = String(value).trim();
    }
    rows.push(rowObj);
  }
  return rows;
}

function parseCsvRows(text) {
  const cleanText = String(text || '').replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim() !== '');
  return lines.map((line) => {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    const rowObj = {};
    cells.forEach((val, idx) => {
      const col = String.fromCharCode(65 + (idx % 26));
      rowObj[col] = val;
    });
    return rowObj;
  });
}

function normalizeHeaderKey(headerVal = '') {
  return String(headerVal || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Parses an uploaded Excel (.xlsx) or CSV buffer into normalized bulk-mail entries.
 * Supports both structured header sheets (email, fullName, phone, college, role)
 * and plain headerless email lists.
 */
function parseBulkMailBuffer(buffer, fileName = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const lowerName = String(fileName || '').toLowerCase();
  const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

  let rawRows;
  if (isZip || lowerName.endsWith('.xlsx')) {
    const zipEntries = readZipEntries(buffer);
    const sharedStrings = parseSharedStrings(zipEntries.get('xl/sharedStrings.xml'));
    const sheetXml =
      zipEntries.get('xl/worksheets/sheet1.xml') ||
      Array.from(zipEntries.entries()).find(([name]) =>
        /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)
      )?.[1];
    if (!sheetXml) {
      throw new Error('Could not read worksheet data from the uploaded Excel (.xlsx) file.');
    }
    rawRows = parseWorksheetRows(sheetXml, sharedStrings);
  } else {
    rawRows = parseCsvRows(buffer.toString('utf8'));
  }

  if (!rawRows || rawRows.length === 0) {
    return [];
  }

  const firstRow = rawRows[0] || {};
  const colToField = {};
  let hasHeaderRow = false;

  for (const [col, val] of Object.entries(firstRow)) {
    const norm = normalizeHeaderKey(val);
    if (['email', 'emailid', 'mail', 'mailid', 'officialemail', 'emailaddress'].includes(norm)) {
      colToField[col] = 'email';
      hasHeaderRow = true;
    } else if (['fullname', 'name', 'username', 'repname'].includes(norm)) {
      colToField[col] = 'fullName';
      hasHeaderRow = true;
    } else if (['phone', 'phonenumber', 'mobile', 'mobilenumber', 'contact', 'number'].includes(norm)) {
      colToField[col] = 'phone';
      hasHeaderRow = true;
    } else if (['college', 'collegename', 'collegeid', 'collegecode', 'institution'].includes(norm)) {
      colToField[col] = 'collegeRef';
      hasHeaderRow = true;
    } else if (['role', 'designation', 'usertype'].includes(norm)) {
      colToField[col] = 'role';
      hasHeaderRow = true;
    }
  }

  const dataRows = hasHeaderRow ? rawRows.slice(1) : rawRows;
  const parsed = [];

  for (const row of dataRows) {
    const entries = Object.entries(row);
    if (entries.length === 0) continue;

    let email = '';
    let fullName = '';
    let phone = '';
    let collegeRef = '';
    let role = '';

    if (hasHeaderRow && Object.values(colToField).includes('email')) {
      for (const [col, field] of Object.entries(colToField)) {
        const val = String(row[col] || '').trim();
        if (field === 'email') email = val.toLowerCase();
        else if (field === 'fullName') fullName = val;
        else if (field === 'phone') phone = normalizePhone(val);
        else if (field === 'collegeRef') collegeRef = val;
        else if (field === 'role') role = val;
      }
    } else {
      for (const [, val] of entries) {
        const trimmed = String(val || '').trim();
        if (!email && isValidEmail(trimmed)) {
          email = trimmed.toLowerCase();
        } else if (!phone && /^\+?\d[\d\s()-]{8,16}$/.test(trimmed)) {
          phone = normalizePhone(trimmed);
        } else if (!fullName && trimmed && !isValidEmail(trimmed)) {
          fullName = trimmed;
        }
      }
    }

    if (!email && Object.values(row).every((v) => !String(v || '').trim())) {
      continue;
    }

    parsed.push({
      email,
      fullName,
      phone,
      collegeRef,
      role
    });
  }

  return parsed;
}

module.exports = {
  readZipEntries,
  parseSharedStrings,
  parseWorksheetRows,
  parseBulkMailBuffer
};
