// Stockage et matching des templates 0..5 par couleur.
// Chaque template = ImageData "petit format" (re-projeté à une taille de référence)
// stockée comme {w, h, data: <number[]>} (Uint8ClampedArray sérialisé).
// On compare en distance L1 sur la luminance — assez robuste pour distinguer 6 glyphes.

const REF = 28; // côté carré de référence pour la comparaison

export async function loadTemplates() {
  // structure : { red: {0: {w,h,data}, 1: {...}}, blue: { ... } }
  const obj = await chrome.storage.local.get('idem.templates');
  return obj['idem.templates'] || { red: {}, blue: {} };
}

export async function saveTemplate(color, digit, imageData) {
  if (color !== 'red' && color !== 'blue') throw new Error('color must be red/blue');
  if (digit < 0 || digit > 5) throw new Error('digit must be 0..5');
  const small = projectToRef(imageData);
  const t = await loadTemplates();
  t[color][String(digit)] = { w: small.w, h: small.h, data: Array.from(small.data) };
  await chrome.storage.local.set({ 'idem.templates': t });
}

export async function templatesReady() {
  const t = await loadTemplates();
  const okRed = [0, 1, 2, 3, 4, 5].every((d) => t.red[String(d)]);
  const okBlue = [0, 1, 2, 3, 4, 5].every((d) => t.blue[String(d)]);
  return { okRed, okBlue, t };
}

// Re-projete une ImageData de taille variable vers REFxREF en niveaux de gris.
// L'idée : retirer la dépendance à la taille capturée + alignement → comparaison robuste.
export function projectToRef(imageData) {
  const { width, height, data } = imageData;
  const out = new Uint8ClampedArray(REF * REF);
  // intégration nearest-neighbour avec luminance pondérée
  for (let y = 0; y < REF; y++) {
    const sy = Math.floor((y * height) / REF);
    for (let x = 0; x < REF; x++) {
      const sx = Math.floor((x * width) / REF);
      const i = (sy * width + sx) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      // luminance Rec. 601
      const lum = (r * 299 + g * 587 + b * 114) / 1000;
      out[y * REF + x] = lum;
    }
  }
  return { w: REF, h: REF, data: out };
}

// Classifie une zone capturée par distance L1 vs les 6 templates de la couleur.
// Retourne { digit, distance, confidence } — confidence basée sur l'écart avec le second.
export function classify(imageData, templatesOfColor) {
  const probe = projectToRef(imageData);
  let bestDigit = -1, bestDist = Infinity, secondDist = Infinity;
  for (let d = 0; d <= 5; d++) {
    const t = templatesOfColor[String(d)];
    if (!t) continue;
    const dist = l1(probe.data, t.data);
    if (dist < bestDist) {
      secondDist = bestDist; bestDist = dist; bestDigit = d;
    } else if (dist < secondDist) {
      secondDist = dist;
    }
  }
  // confidence = 1 - bestDist / secondDist (gap relatif)
  const confidence = secondDist === Infinity ? 0 : Math.max(0, 1 - bestDist / Math.max(secondDist, 1));
  return { digit: bestDigit, distance: bestDist, confidence };
}

function l1(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s;
}
