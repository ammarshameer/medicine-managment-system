/**
 * 2-Tier Hybrid Salt & AI Medicine Alternative Finder
 *
 * Tier 1 (Deterministic, Instant, $0):
 *   - Looks up searched brand in `DrugSaltReference` (seeded from 39k+ real pharmacy brands)
 *   - Checks built-in international brand -> salt map (USA/UAE/Pakistan common brands)
 *   - Or treats query directly as a generic salt name
 *
 * Tier 2 (AI Fallback — Gemini API):
 *   - If Tier 1 finds no salt match (typos, rare international brands, etc.) and
 *     GEMINI_API_KEY is configured, calls Gemini 2.5 Flash with JSON schema output
 *     to resolve the generic active salt(s).
 *
 * Finally, matches resolved salt(s) ONLY against the tenant's live in-stock
 * `Medicines` inventory so the system never hallucinates fake stock.
 */

const BUILTIN_BRAND_SALTS = {
  panadol: { brand: 'Panadol', raw: 'Paracetamol 500 mg', salts: ['Paracetamol'] },
  tylenol: { brand: 'Tylenol', raw: 'Paracetamol (Acetaminophen) 500 mg', salts: ['Paracetamol', 'Acetaminophen'] },
  calpol: { brand: 'Calpol', raw: 'Paracetamol', salts: ['Paracetamol'] },
  advil: { brand: 'Advil', raw: 'Ibuprofen 200 mg', salts: ['Ibuprofen'] },
  brufen: { brand: 'Brufen', raw: 'Ibuprofen 400 mg', salts: ['Ibuprofen'] },
  motrin: { brand: 'Motrin', raw: 'Ibuprofen', salts: ['Ibuprofen'] },
  augmentin: { brand: 'Augmentin', raw: 'Amoxicillin + Clavulanic Acid', salts: ['Amoxicillin', 'Clavulanic Acid'] },
  amoxil: { brand: 'Amoxil', raw: 'Amoxicillin', salts: ['Amoxicillin'] },
  lipitor: { brand: 'Lipitor', raw: 'Atorvastatin', salts: ['Atorvastatin'] },
  glucophage: { brand: 'Glucophage', raw: 'Metformin', salts: ['Metformin'] },
  nexium: { brand: 'Nexium', raw: 'Esomeprazole', salts: ['Esomeprazole'] },
  losec: { brand: 'Losec', raw: 'Omeprazole', salts: ['Omeprazole'] },
  risek: { brand: 'Risek', raw: 'Omeprazole', salts: ['Omeprazole'] },
  zyrtec: { brand: 'Zyrtec', raw: 'Cetirizine', salts: ['Cetirizine'] },
  allegra: { brand: 'Allegra', raw: 'Fexofenadine', salts: ['Fexofenadine'] },
  ventolin: { brand: 'Ventolin', raw: 'Salbutamol', salts: ['Salbutamol'] },
  zithromax: { brand: 'Zithromax', raw: 'Azithromycin', salts: ['Azithromycin'] },
  cipro: { brand: 'Cipro', raw: 'Ciprofloxacin', salts: ['Ciprofloxacin'] },
  ciproxin: { brand: 'Ciproxin', raw: 'Ciprofloxacin', salts: ['Ciprofloxacin'] },
  voltaren: { brand: 'Voltaren', raw: 'Diclofenac', salts: ['Diclofenac'] },
  flagyl: { brand: 'Flagyl', raw: 'Metronidazole', salts: ['Metronidazole'] },
  ponstan: { brand: 'Ponstan', raw: 'Mefenamic Acid', salts: ['Mefenamic Acid'] },
  disprin: { brand: 'Disprin', raw: 'Aspirin', salts: ['Aspirin'] },
  motilium: { brand: 'Motilium', raw: 'Domperidone', salts: ['Domperidone'] },
  imodium: { brand: 'Imodium', raw: 'Loperamide', salts: ['Loperamide'] },
  norvasc: { brand: 'Norvasc', raw: 'Amlodipine', salts: ['Amlodipine'] },
  cozaar: { brand: 'Cozaar', raw: 'Losartan', salts: ['Losartan'] },
  lasix: { brand: 'Lasix', raw: 'Furosemide', salts: ['Furosemide'] },
  plavix: { brand: 'Plavix', raw: 'Clopidogrel', salts: ['Clopidogrel'] }
};

// Map common US/UK generic synonyms so searching Tylenol (Acetaminophen) also matches Paracetamol
const SALT_SYNONYMS = {
  acetaminophen: 'Paracetamol',
  paracetamol: 'Acetaminophen',
  albuterol: 'Salbutamol',
  salbutamol: 'Albuterol',
  epinephrine: 'Adrenaline',
  adrenaline: 'Epinephrine'
};

function extractSaltNames(rawIngredients) {
  if (!rawIngredients || typeof rawIngredients !== 'string') return [];
  const cleaned = rawIngredients
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|kg|ml|l|iu|%|w\/v|w\/w|v\/v|meq|mmol)(?:\/\s*\d*(?:\.\d+)?\s*(?:ml|mg|g|l))?\b/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\b/g, ' ');

  const parts = cleaned
    .split(/[+,;&/]+/)
    .map((s) => s.replace(/[^a-zA-Z\s-]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 3);

  const seen = new Set();
  const salts = [];
  for (const p of parts) {
    const key = p.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      salts.push(p);
    }
  }
  return salts;
}

function expandWithSynonyms(salts) {
  const seen = new Set();
  const out = [];
  for (const s of salts) {
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
    const syn = SALT_SYNONYMS[k];
    if (syn && !seen.has(syn.toLowerCase())) {
      seen.add(syn.toLowerCase());
      out.push(syn);
    }
  }
  return out;
}

async function resolveWithGemini(searchQuery) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || /placeholder|your_/i.test(apiKey)) {
    return null;
  }

  const prompt = `You are a licensed pharmacology reference assistant. Given a medicine brand name, generic name, or misspelled drug name "${searchQuery}", return ONLY valid JSON with:
{
  "brandName": "corrected brand or generic name",
  "activeSalts": ["primary generic salt name without dosage, e.g. Amoxicillin"],
  "rawComposition": "short composition with typical strength if known",
  "dosageForm": "Tablet/Capsule/Syrup/Injection or null",
  "therapeuticClass": "short therapeutic category"
}
If the input is not a real medicine, return {"brandName": null, "activeSalts": [], "rawComposition": null, "dosageForm": null, "therapeuticClass": null}.`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1
        }
      })
    });
    if (!res.ok) return null;
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed.activeSalts) || parsed.activeSalts.length === 0) return null;
    return {
      source: 'ai_gemini',
      resolvedBrand: parsed.brandName || searchQuery,
      rawComposition: parsed.rawComposition || parsed.activeSalts.join(' + '),
      dosageForm: parsed.dosageForm || null,
      therapeuticClass: parsed.therapeuticClass || null,
      salts: parsed.activeSalts.map((s) => String(s).trim()).filter((s) => s.length >= 3)
    };
  } catch (err) {
    console.warn('Gemini salt lookup skipped:', err?.message);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function findMedicineAlternatives(dbQuery, { businessId, queryText }) {
  const q = String(queryText || '').trim();
  const aiConfigured = Boolean(process.env.GEMINI_API_KEY && !/placeholder|your_/i.test(process.env.GEMINI_API_KEY));

  if (q.length < 2) {
    return {
      query: q,
      source: 'none',
      aiConfigured,
      resolvedBrand: null,
      rawComposition: null,
      salts: [],
      safetyNotice: 'Pharmacist must verify active salt, strength, dosage form, and patient allergies before dispensing.',
      exactInStore: [],
      alternatives: []
    };
  }

  // 1. Check exact / direct in-store matches first
  const directRows = await dbQuery(
    `SELECT m.MedicineId, m.Name, m.ActiveIngredients, m.Description, m.Price, m.TradePrice,
            m.Stock, m.PurchaseUnit, m.BaseUnit, m.UnitsPerPack, m.Manufacturer,
            m.RequiresPrescription, m.DEASchedule, m.UAEClassification, m.IsTaxable, m.PriceIncludesTax,
            c.CategoryId, c.CategoryName
     FROM Medicines m
     LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
     WHERE m.BusinessId = ? AND m.IsActive = TRUE
       AND (m.Name LIKE ? OR m.ActiveIngredients LIKE ?)
     ORDER BY m.Stock DESC, m.Name ASC
     LIMIT 15`,
    [businessId, `%${q}%`, `%${q}%`]
  );

  // 2. Resolve Brand -> Salt(s)
  let resolved = null;

  // Tier 1a: If direct in-store match has ActiveIngredients, we already know the salt!
  const directWithSalt = directRows.find((r) => r.ActiveIngredients && r.ActiveIngredients.trim());
  if (directWithSalt && directWithSalt.Name.toLowerCase().includes(q.toLowerCase())) {
    const salts = extractSaltNames(directWithSalt.ActiveIngredients);
    if (salts.length > 0) {
      resolved = {
        source: 'store_catalog',
        resolvedBrand: directWithSalt.Name,
        rawComposition: directWithSalt.ActiveIngredients,
        dosageForm: null,
        salts
      };
    }
  }

  // Tier 1b: Local DrugSaltReference table (39,000+ brands)
  if (!resolved) {
    const refRows = await dbQuery(
      `SELECT BrandName, ActiveIngredients, DosageForm, Company
       FROM DrugSaltReference
       WHERE LOWER(BrandName) = LOWER(?)
          OR BrandName LIKE ?
          OR BrandName LIKE ?
       ORDER BY
         CASE
           WHEN LOWER(BrandName) = LOWER(?) THEN 0
           WHEN BrandName LIKE ? THEN 1
           ELSE 2
         END,
         LENGTH(BrandName) ASC
       LIMIT 5`,
      [q, `${q}%`, `%${q}%`, q, `${q}%`]
    );
    if (refRows.length > 0) {
      const top = refRows[0];
      const salts = extractSaltNames(top.ActiveIngredients);
      if (salts.length > 0) {
        resolved = {
          source: 'local_reference',
          resolvedBrand: top.BrandName,
          rawComposition: top.ActiveIngredients,
          dosageForm: top.DosageForm || null,
          salts
        };
      }
    }
  }

  // Tier 1c: Built-in international brand dictionary (Panadol, Tylenol, Augmentin, Lipitor, etc.)
  if (!resolved) {
    const firstWord = q.toLowerCase().split(/\s+/)[0];
    const hit = BUILTIN_BRAND_SALTS[q.toLowerCase()] || BUILTIN_BRAND_SALTS[firstWord];
    if (hit) {
      resolved = {
        source: 'builtin_reference',
        resolvedBrand: hit.brand,
        rawComposition: hit.raw,
        dosageForm: null,
        salts: hit.salts
      };
    }
  }

  // Tier 1d: Check if the query itself is a generic salt name present in DrugSaltReference
  if (!resolved) {
    const saltRef = await dbQuery(
      'SELECT ActiveIngredients FROM DrugSaltReference WHERE ActiveIngredients LIKE ? LIMIT 1',
      [`%${q}%`]
    );
    if (saltRef.length > 0) {
      const extracted = extractSaltNames(q);
      resolved = {
        source: 'direct_salt',
        resolvedBrand: q,
        rawComposition: q,
        dosageForm: null,
        salts: extracted.length > 0 ? extracted : [q]
      };
    }
  }

  // Tier 2: Gemini AI fallback (handles typos, global US/UAE brands not in local CSV)
  if (!resolved && aiConfigured) {
    resolved = await resolveWithGemini(q);
  }

  // Fallback: treat query as salt search token directly
  const salts = resolved?.salts?.length ? resolved.salts : [];
  const searchSalts = expandWithSynonyms(salts);

  // 3. Match resolved salt(s) against live IN-STOCK medicines in this store
  let alternatives = [];
  if (searchSalts.length > 0) {
    const likeClauses = searchSalts.map(() => '(m.ActiveIngredients LIKE ? OR m.Description LIKE ? OR m.Name LIKE ?)').join(' OR ');
    const likeParams = [];
    for (const s of searchSalts) {
      const pat = `%${s}%`;
      likeParams.push(pat, pat, pat);
    }

    const altRows = await dbQuery(
      `SELECT m.MedicineId, m.Name, m.ActiveIngredients, m.Description, m.Price, m.TradePrice,
              m.Stock, m.PurchaseUnit, m.BaseUnit, m.UnitsPerPack, m.Manufacturer,
              m.RequiresPrescription, m.DEASchedule, m.UAEClassification, m.IsTaxable, m.PriceIncludesTax,
              c.CategoryId, c.CategoryName
       FROM Medicines m
       LEFT JOIN Categories c ON m.CategoryId = c.CategoryId
       WHERE m.BusinessId = ? AND m.IsActive = TRUE AND m.Stock > 0
         AND (${likeClauses})
       ORDER BY m.Stock DESC, m.Price ASC
       LIMIT 30`,
      [businessId, ...likeParams]
    );

    alternatives = altRows.map((m) => {
      const haystack = `${m.ActiveIngredients || ''} ${m.Description || ''} ${m.Name || ''}`.toLowerCase();
      const matchedSalts = searchSalts.filter((s) => haystack.includes(s.toLowerCase()));
      return {
        id: m.MedicineId,
        name: m.Name,
        activeIngredients: m.ActiveIngredients || null,
        description: m.Description,
        price: parseFloat(m.Price),
        tradePrice: m.TradePrice != null ? parseFloat(m.TradePrice) : null,
        stock: m.Stock,
        purchaseUnit: m.PurchaseUnit || 'Box',
        baseUnit: m.BaseUnit || 'Piece',
        unitsPerPack: parseInt(m.UnitsPerPack, 10) || 1,
        manufacturer: m.Manufacturer,
        requiresPrescription: Boolean(m.RequiresPrescription),
        deaSchedule: m.DEASchedule || 'None',
        uaeClassification: m.UAEClassification || 'OTC',
        isTaxable: Boolean(m.IsTaxable !== 0),
        priceIncludesTax: Boolean(m.PriceIncludesTax !== 0),
        isActive: true,
        category: m.CategoryId ? { id: m.CategoryId, name: m.CategoryName } : null,
        matchedSalts,
        matchScore: matchedSalts.length
      };
    }).sort((a, b) => b.matchScore - a.matchScore || b.stock - a.stock);
  }

  return {
    query: q,
    source: resolved?.source || 'not_found',
    aiConfigured,
    resolvedBrand: resolved?.resolvedBrand || null,
    rawComposition: resolved?.rawComposition || null,
    dosageForm: resolved?.dosageForm || null,
    therapeuticClass: resolved?.therapeuticClass || null,
    salts,
    safetyNotice: 'Pharmacist must verify active salt, strength, dosage form, and patient allergies before dispensing.',
    exactInStore: directRows.map((m) => ({
      id: m.MedicineId,
      name: m.Name,
      activeIngredients: m.ActiveIngredients || null,
      price: parseFloat(m.Price),
      stock: m.Stock,
      manufacturer: m.Manufacturer
    })),
    alternatives
  };
}

module.exports = {
  extractSaltNames,
  expandWithSynonyms,
  findMedicineAlternatives
};

