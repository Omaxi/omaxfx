import Papa from 'papaparse';

const aliases = {
  time: ['time', 'timestamp', 'time stamp', 'datetime', 'date time', 'gmt time', 'utc time', 'local time'],
  date: ['date', 'day', 'trading date'],
  clock: ['clock', 'hour', 'time of day', 'time'],
  open: ['open', 'o', 'open price', 'bid open', 'ask open', 'open bid', 'open ask'],
  high: ['high', 'h', 'high price', 'bid high', 'ask high', 'high bid', 'high ask'],
  low: ['low', 'l', 'low price', 'bid low', 'ask low', 'low bid', 'low ask'],
  close: ['close', 'c', 'last', 'close price', 'bid close', 'ask close', 'close bid', 'close ask'],
  volume: ['volume', 'vol', 'tick volume', 'real volume', 'tickvol'],
};

const cleanHeader = value => String(value ?? '')
  .replace(/^\uFEFF/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase()
  .replace(/[<>()[\]{}]/g, ' ')
  .replace(/[._\/-]+/g, ' ').replace(/\s+/g, ' ').trim();

function detectDelimiter(sampleText) {
  const candidates = [',', ';', '\t', '|'];
  const ranked = candidates.map(delimiter => {
    const rows = Papa.parse(sampleText, { delimiter, skipEmptyLines: 'greedy', preview: 12 }).data
      .filter(row => Array.isArray(row) && row.some(value => String(value ?? '').trim() !== ''));
    const widths = rows.map(row => row.length);
    const counts = new Map();
    widths.forEach(width => counts.set(width, (counts.get(width) || 0) + 1));
    const modeWidth = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 1;
    const consistency = (counts.get(modeWidth) || 0) / Math.max(1, widths.length);
    const score = consistency * 100 + Math.min(modeWidth, 12) * 2 - Math.max(0, modeWidth - 12) * 20;
    return { delimiter, score, modeWidth };
  });
  return ranked.sort((a, b) => b.score - a.score)[0]?.delimiter || ',';
}

function normalizeNumber(value, decimalComma) {
  if (typeof value === 'number') return value;
  let raw = String(value ?? '').trim().replace(/[\s'’]/g, '');
  if (!raw) return NaN;
  if (decimalComma) {
    if (raw.includes(',') && raw.includes('.')) raw = raw.replace(/\./g, '').replace(',', '.');
    else raw = raw.replace(',', '.');
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) {
    raw = raw.replace(/,/g, '');
  }
  return Number(raw);
}

function normalizeClockTime(value) {
  const raw = String(value ?? '').trim();
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?$/);
  if (!match) return raw;
  return `${match[1].padStart(2, '0')}:${match[2]}${match[3] == null ? '' : `:${match[3]}${match[4] || ''}`}`;
}

function parseDateTimeText(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw) return null;
  const explicitZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  let normalized = raw;
  const ymd = normalized.match(/^(\d{4})[./](\d{1,2})[./](\d{1,2})(.*)$/);
  const dmy = normalized.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(.*)$/);
  if (ymd) normalized = `${ymd[1]}-${ymd[2].padStart(2,'0')}-${ymd[3].padStart(2,'0')}${ymd[4]}`;
  else if (dmy) normalized = `${dmy[3]}-${dmy[2].padStart(2,'0')}-${dmy[1].padStart(2,'0')}${dmy[4]}`;
  normalized = normalized.replace(/^(\d{4})(\d{2})(\d{2})(?=T|\s|$)/, '$1-$2-$3');
  if (normalized.includes(' ') && !normalized.includes('T')) normalized = normalized.replace(/\s+/, 'T');
  const parsed = Date.parse(explicitZone ? normalized : `${normalized}Z`);
  const ambiguousDate = !!dmy && String(value).includes('/') && Number(dmy[1]) <= 12 && Number(dmy[2]) <= 12;
  return Number.isFinite(parsed) ? { time: Math.floor(parsed / 1000), isUtc: explicitZone, ambiguousDate } : null;
}

function parseTimestamp(row, keys) {
  const pick = candidates => {
    for (const key of candidates) {
      const value = row?.[key];
      if (value !== undefined && value !== null && String(value).trim() !== '') return value;
    }
    return undefined;
  };
  const raw = pick(keys.time);
  if (raw !== undefined) {
    const text = String(raw).trim();
    if (/^\d{13}$/.test(text)) return { time: Math.floor(Number(text) / 1000), isUtc: true };
    if (/^\d{10}$/.test(text)) return { time: Number(text), isUtc: true };
    if (/^\d{8}$/.test(text)) {
      const parsed = parseDateTimeText(`${text.slice(0,4)}-${text.slice(4,6)}-${text.slice(6,8)}`);
      if (parsed) return parsed;
    }
    if (!/^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) {
      const parsed = parseDateTimeText(text);
      if (parsed) return parsed;
    }
  }
  const date = pick(keys.date);
  const clock = pick(keys.clock);
  if (date === undefined || clock === undefined) return null;
  let d = String(date).trim();
  if (/^\d{8}$/.test(d)) d = `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`;
  else {
    const yearFirst = d.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
    const dayFirst = d.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (yearFirst) d = `${yearFirst[1]}-${yearFirst[2].padStart(2,'0')}-${yearFirst[3].padStart(2,'0')}`;
    else if (dayFirst) d = `${dayFirst[3]}-${dayFirst[2].padStart(2,'0')}-${dayFirst[1].padStart(2,'0')}`;
  }
  return parseDateTimeText(`${d}T${normalizeClockTime(clock)}`);
}

function scoreHeader(row) {
  const values = (row || []).map(cleanHeader);
  const has = candidates => candidates.some(candidate => values.some(value => value === candidate || value.startsWith(candidate + ' ') || value.endsWith(' ' + candidate)));
  let score = 0;
  if (has(aliases.time) || (has(aliases.date) && has(aliases.clock))) score += 2;
  for (const key of ['open', 'high', 'low', 'close']) if (has(aliases[key])) score += 1;
  return score;
}

function findHeaderInfo(sampleRows) {
  for (let index = 0; index < Math.min(sampleRows.length, 12); index++) {
    if (scoreHeader(sampleRows[index]) >= 5) {
      return { header: true, headerRowIndex: index, fields: sampleRows[index].map((v, i) => String(v ?? '').trim() || `column_${i + 1}`) };
    }
  }
  const first = sampleRows.find(row => row?.length >= 5 && row.some(value => String(value ?? '').trim() !== ''));
  if (!first) throw new Error('The CSV file is empty.');
  const firstValue = String(first[0] ?? '').trim();
  const hasSeparateDateTime = /^(\d{8}|\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{4})$/.test(firstValue)
    && /^\d{1,2}:\d{2}/.test(String(first[1] ?? '').trim());
  const fields = hasSeparateDateTime
    ? ['date', 'time', 'open', 'high', 'low', 'close', 'volume']
    : ['time', 'open', 'high', 'low', 'close', 'volume'];
  return { header: false, headerRowIndex: 0, fields, hasSeparateDateTime };
}

function makeKeys(fields) {
  const normalized = fields.map(field => cleanHeader(field));
  const result = {};
  for (const [name, candidates] of Object.entries(aliases)) {
    result[name] = [];
    for (const candidate of candidates) {
      const index = normalized.findIndex(value => value === candidate || value.startsWith(candidate + ' ') || value.endsWith(' ' + candidate));
      if (index >= 0 && !result[name].includes(fields[index])) result[name].push(fields[index]);
    }
  }
  return result;
}

function createRowNormalizer(fields, { headerless = false, decimalComma = false, delimiter = ',' } = {}) {
  if (!fields.length) throw new Error('The CSV has no readable columns.');
  const keys = makeKeys(fields);
  const candles = [];
  let invalidRows = 0, ambiguousDateRows = 0, previousTime = -Infinity, isChronological = true, timestampsAreUtc = true;
  let sawUtcTimestamp = false, sawLocalTimestamp = false;
  const addRows = rows => {
    for (const input of rows || []) {
      const row = Array.isArray(input)
        ? Object.fromEntries(fields.map((field, index) => [field, input[index]]))
        : input;
      const parsedTimestamp = parseTimestamp(row, keys);
      const time = parsedTimestamp?.time;
      if (parsedTimestamp?.ambiguousDate) {
        ambiguousDateRows++;
        invalidRows++;
        continue;
      }
      if (parsedTimestamp) {
        if (parsedTimestamp.isUtc) sawUtcTimestamp = true;
        else { sawLocalTimestamp = true; timestampsAreUtc = false; }
      }
      const value = key => {
        const raw = keys[key].map(name => row?.[name]).find(v => v !== undefined && v !== null && String(v).trim() !== '');
        return normalizeNumber(raw, decimalComma);
      };
      const open = value('open'), high = value('high'), low = value('low'), close = value('close');
      const volumeRaw = keys.volume.map(name => row?.[name]).find(v => v !== undefined && v !== null && String(v).trim() !== '');
      const volume = volumeRaw == null ? 0 : normalizeNumber(volumeRaw, decimalComma);
      if (time == null || ![open, high, low, close].every(Number.isFinite) ||
          high < Math.max(open, close, low) || low > Math.min(open, close, high)) {
        invalidRows++;
        continue;
      }
      if (time < previousTime) isChronological = false;
      previousTime = time;
      candles.push({
        time, open, high, low, close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
        timestampIsUtc: parsedTimestamp.isUtc,
      });
    }
  };
  const finish = parserWarnings => {
    if (!candles.length) {
      const ambiguity = ambiguousDateRows ? ` ${ambiguousDateRows} rows use ambiguous dates such as 03/04/2024; rewrite them with an unambiguous date or ISO timestamp.` : '';
      throw new Error(`No valid candles found (${invalidRows} rejected rows; delimiter ${JSON.stringify(delimiter)}; decimal-comma ${decimalComma}).${ambiguity} Detected columns: ${fields.join(', ')}. Expected a timestamp (or Date + Time) and Open, High, Low, Close. Supported delimiters include comma, semicolon, tab and pipe.`);
    }
    const normalizedTimestamp = candle => Number(candle.time) - (candle.timestampIsUtc ? 0 : 3 * 3600);
    if (!isChronological || sawUtcTimestamp && sawLocalTimestamp) {
      candles.sort((a, b) => normalizedTimestamp(a) - normalizedTimestamp(b));
    }
    const unique = [];
    let duplicateRows = 0, lastTime = -Infinity;
    for (const candle of candles) {
      const normalizedTime = normalizedTimestamp(candle);
      if (normalizedTime <= lastTime) { duplicateRows++; continue; }
      unique.push(candle); lastTime = normalizedTime;
    }
    const missingIntervals = [];
    let missingMinutes = 0;
    let marketClosureMinutes = 0;
    let largestGapMinutes = 0;
    for (let index = 1; index < unique.length; index++) {
      const previous = unique[index - 1], current = unique[index];
      const deltaSeconds = normalizedTimestamp(current) - normalizedTimestamp(previous);
      if (deltaSeconds <= 60) continue;
      const gapMinutes = Math.max(0, Math.round(deltaSeconds / 60) - 1);
      if (!gapMinutes) continue;
      const likelyMarketClosure = deltaSeconds >= 3 * 3600;
      if (likelyMarketClosure) marketClosureMinutes += gapMinutes;
      else missingMinutes += gapMinutes;
      largestGapMinutes = Math.max(largestGapMinutes, gapMinutes);
      missingIntervals.push({
        from: normalizedTimestamp(previous) + 60,
        to: normalizedTimestamp(current) - 60,
        missingMinutes: gapMinutes,
        likelyMarketClosure,
      });
    }
    return {
      candles: unique, invalidRows, ambiguousDateRows, duplicateRows, parserWarnings, timestampsAreUtc,
      mixedTimestampZones: sawUtcTimestamp && sawLocalTimestamp,
      missingIntervals, missingMinutes, marketClosureMinutes, largestGapMinutes,
      fields: [...fields], delimiter, headerDetected: !headerless,
      detectedFormat: `${headerless ? 'Headerless OHLC' : 'Header-based'} · ${delimiter === '\t' ? 'Tab' : delimiter === ';' ? 'Semicolon' : delimiter === '|' ? 'Pipe' : 'Comma'} separated`,
    };
  };
  return { addRows, finish };
}

export function normalizeMarketRows(parsed) {
  const data = parsed?.data || [];
  const delimiter = parsed?.meta?.delimiter || ',';
  const suppliedFields = parsed?.meta?.fields;
  const info = suppliedFields?.length
    ? { header: true, fields: suppliedFields }
    : findHeaderInfo(data.slice(0, 12));
  const rows = info.header && !suppliedFields ? data.slice(info.headerRowIndex + 1) : data;
  const decimalComma = delimiter !== ',' && rows.some(row => Array.isArray(row) && row.some(value => typeof value === 'string' && /^-?\\d+,\\d+$/.test(value.trim())));
  const normalizer = createRowNormalizer(info.fields, { headerless: !info.header, delimiter, decimalComma });
  normalizer.addRows(rows);
  return normalizer.finish(parsed?.errors?.length || 0);
}

async function inspectCsv(file) {
  const sample = await file.slice(0, Math.min(file.size || 256 * 1024, 256 * 1024)).text();
  const delimiter = detectDelimiter(sample);
  const parsed = Papa.parse(sample, { delimiter, skipEmptyLines: 'greedy', preview: 12 });
  const info = findHeaderInfo(parsed.data || []);
  const rows = info.header ? parsed.data.slice(info.headerRowIndex + 1) : parsed.data;
  const decimalComma = delimiter !== ',' && rows.some(row => Array.isArray(row) && row.some(value => typeof value === 'string' && /^-?\d+,\d+$/.test(value.trim())));
  return { ...info, delimiter, decimalComma };
}

export function parseMarketCsvText(text) {
  const raw = String(text);
  const sampleText = raw.slice(0, 256 * 1024);
  const delimiter = detectDelimiter(sampleText);
  const sample = Papa.parse(sampleText, { delimiter, skipEmptyLines: 'greedy', preview: 12 });
  const info = findHeaderInfo(sample.data || []);
  const sampleRows = sample.data || [];
  const decimalComma = delimiter !== ',' && sampleRows.some(row => Array.isArray(row) && row.some(value => typeof value === 'string' && /^-?\d+,\d+$/.test(value.trim())));
  const content = raw.split(/\r\n|\n|\r/).slice(info.headerRowIndex).join('\n');
  const full = Papa.parse(content, { delimiter, header: info.header, skipEmptyLines: 'greedy', dynamicTyping: false });
  const normalizer = createRowNormalizer(info.fields, { headerless: !info.header, delimiter, decimalComma });
  normalizer.addRows(full.data || []);
  return normalizer.finish(full.errors?.length || 0);
}

export function parseMarketCsv(file, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    let normalizer = null, parserWarnings = 0, settled = false, processedBytes = 0;
    const fileSize = Number(file?.size) || 0;
    const fail = error => { if (!settled) { settled = true; reject(error); } };
    (async () => {
      try {
        onProgress({ loaded: 0, total: fileSize, percent: 0, stage: 'detecting' });
        const info = await inspectCsv(file);
        onProgress({ loaded: 0, total: fileSize, percent: 0, stage: 'parsing', detectedFormat: info });
        const beforeFirstChunk = chunk => {
          if (info.headerRowIndex <= 0) return chunk;
          return chunk.split(/\r\n|\n|\r/).slice(info.headerRowIndex).join('\n');
        };
        Papa.parse(file, {
          delimiter: info.delimiter,
          header: info.header,
          skipEmptyLines: 'greedy',
          dynamicTyping: false,
          worker: false,
          chunkSize: 1024 * 1024,
          beforeFirstChunk,
          chunk: results => {
            try {
              if (!normalizer) normalizer = createRowNormalizer(
                info.fields,
                { headerless: !info.header, decimalComma: info.decimalComma, delimiter: info.delimiter },
              );
              normalizer.addRows(results.data || []);
              parserWarnings += results.errors?.length || 0;
              const cursor = Number(results.meta?.cursor);
              processedBytes = cursor > processedBytes ? Math.min(fileSize, cursor) : Math.min(fileSize, processedBytes + 1024 * 1024);
              onProgress({ loaded: processedBytes, total: fileSize, percent: fileSize ? Math.min(99, Math.round(processedBytes / fileSize * 100)) : 0, stage: 'parsing' });
            } catch (error) { fail(error); }
          },
          complete: () => {
            if (settled) return;
            try {
              if (!normalizer) throw new Error('The CSV file is empty or has no readable data.');
              const result = normalizer.finish(parserWarnings);
              result.detectedFormat = `${info.header ? 'Header-based' : 'Headerless OHLC'} · ${info.delimiter === '\t' ? 'Tab' : info.delimiter === ';' ? 'Semicolon' : info.delimiter === '|' ? 'Pipe' : 'Comma'} separated`;
              onProgress({ loaded: fileSize, total: fileSize, percent: 100, stage: 'verified' });
              settled = true;
              resolve(result);
            } catch (error) { fail(error); }
          },
          error: fail,
        });
      } catch (error) { fail(error); }
    })();
  });
}
