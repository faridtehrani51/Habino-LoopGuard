const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);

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
        resolve(canvas.toDataURL('image/png'));
      };
      image.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
