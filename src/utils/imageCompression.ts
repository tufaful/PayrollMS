export interface CompressImageOptions {
  maxDimension?: number;
  quality?: number;
  maxOriginalBytes?: number;
}

export interface CompressedImageResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((base64.length * 3) / 4);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Invalid image file.'));
    img.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function compressImageToDataUrl(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult> {
  const {maxDimension = 360, quality = 0.8, maxOriginalBytes = 8_000_000} = options;

  const ALLOWED_RASTER_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
  if (!ALLOWED_RASTER_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Please select a valid raster image file (JPG, PNG, WebP, or GIF).');
  }
  if (file.size > maxOriginalBytes) {
    throw new Error('Image file size must be under 8 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Image dimensions could not be determined.');
  }

  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: rawDataUrl,
      originalBytes: file.size,
      compressedBytes: estimateDataUrlBytes(rawDataUrl),
    };
  }

  // Fill clean white canvas background so transparent PNGs compress cleanly as JPEG if WebP is unsupported
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let compressedUrl = canvas.toDataURL('image/webp', quality);
  if (!compressedUrl.startsWith('data:image/webp')) {
    compressedUrl = canvas.toDataURL('image/jpeg', quality);
  }

  const compressedBytes = estimateDataUrlBytes(compressedUrl);
  const rawBytes = estimateDataUrlBytes(rawDataUrl);

  // If the original image was already smaller (e.g. tiny optimized icon), keep the smaller one
  if (rawBytes < compressedBytes && srcWidth <= maxDimension && srcHeight <= maxDimension) {
    return {
      dataUrl: rawDataUrl,
      originalBytes: file.size,
      compressedBytes: rawBytes,
    };
  }

  return {
    dataUrl: compressedUrl,
    originalBytes: file.size,
    compressedBytes,
  };
}
