const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
export const MAX_SYNC_IMAGE_DATA_URL_LENGTH = 500_000;

export const sanitizeInvoiceImageUrl = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH || /[\u0000-\u001f"'<>]/.test(candidate)) {
    return '';
  }
  const dataUrlMatch = candidate.match(/^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,([\s\S]+)$/i);
  if (dataUrlMatch) {
    const payload = dataUrlMatch[2].replace(/\s/g, '');
    if (/^[A-Za-z0-9+/=]+$/.test(payload)) {
      const normalized = `data:image/${dataUrlMatch[1].toLowerCase()};base64,${payload}`;
      return normalized.length <= MAX_SYNC_IMAGE_DATA_URL_LENGTH ? normalized : '';
    }
  }
  if (/^\/(?!\/)[A-Za-z0-9/_.,%?=&+#-]*$/.test(candidate)) return candidate;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) return candidate;
    if (
      parsed.protocol === 'blob:' &&
      parsed.origin !== 'null' &&
      (typeof window === 'undefined' || parsed.origin === window.location.origin)
    ) return candidate;
  } catch {
    return '';
  }
  return '';
};

export const compressImageToPngDataUrl = (
  file: File,
  maxDimension = 320,
  maxBytes = 3 * 1024 * 1024
): Promise<string> =>
  new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      reject(new Error('فرمت فایل مجاز نیست. فقط PNG، JPG، WebP یا SVG انتخاب کنید.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error('حجم تصویر نباید بیشتر از ۳ مگابایت باشد.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('خواندن فایل تصویر ناموفق بود.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      const image = new window.Image();
      image.onerror = () => reject(new Error('فایل انتخاب‌شده یک تصویر معتبر نیست.'));
      image.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(image.width || maxDimension, image.height || maxDimension));
        const width = Math.max(1, Math.round((image.width || maxDimension) * scale));
        const height = Math.max(1, Math.round((image.height || maxDimension) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('مرورگر از پردازش تصویر پشتیبانی نمی‌کند.'));
          return;
        }
        context.clearRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        let output = canvas.toDataURL('image/png');
        let currentWidth = width;
        let currentHeight = height;
        while (output.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH && Math.max(currentWidth, currentHeight) > 96) {
          currentWidth = Math.max(1, Math.floor(currentWidth * 0.8));
          currentHeight = Math.max(1, Math.floor(currentHeight * 0.8));
          canvas.width = currentWidth;
          canvas.height = currentHeight;
          context.clearRect(0, 0, currentWidth, currentHeight);
          context.drawImage(image, 0, 0, currentWidth, currentHeight);
          output = canvas.toDataURL('image/png');
        }
        if (output.length > MAX_SYNC_IMAGE_DATA_URL_LENGTH) {
          reject(new Error('تصویر پس از فشرده‌سازی هنوز بزرگ است؛ تصویر ساده‌تر یا کوچک‌تری انتخاب کنید.'));
          return;
        }
        resolve(output);
      };
      image.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
