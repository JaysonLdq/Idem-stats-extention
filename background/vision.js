// Pipeline de capture : data URL → ImageBitmap → OffscreenCanvas → crop des 2 zones.

// Capture l'onglet visible (PNG) → ImageBitmap.
export async function captureAsBitmap() {
  const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: 'png' });
  const blob = await (await fetch(dataUrl)).blob();
  return createImageBitmap(blob);
}

// Découpe une zone (en pixels de la capture) → ImageData.
// captureW/H servent à rescaler si la capture courante a une taille différente de la calibration.
export function cropToImageData(bitmap, rect, refW, refH) {
  const scaleX = bitmap.width / refW;
  const scaleY = bitmap.height / refH;
  const sx = Math.round(rect.x * scaleX);
  const sy = Math.round(rect.y * scaleY);
  const sw = Math.max(1, Math.round(rect.w * scaleX));
  const sh = Math.max(1, Math.round(rect.h * scaleY));
  const canvas = new OffscreenCanvas(sw, sh);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no_offscreen_2d_context');
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
  return ctx.getImageData(0, 0, sw, sh);
}

// "Validité" de la capture : trop sombre / trop uniforme = pub ou écran de chargement → skip.
// Renvoie true si l'image semble contenir un chiffre (variance suffisante).
export function looksLikeDigit(imageData) {
  const { data } = imageData;
  let sum = 0, sum2 = 0, n = 0;
  for (let i = 0; i < data.length; i += 4 * 8) { // sous-échantillonne pour aller vite
    const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    sum += lum; sum2 += lum * lum; n++;
  }
  const mean = sum / n;
  const variance = sum2 / n - mean * mean;
  return variance > 200; // seuil empirique : un chiffre net a une bonne variance
}
