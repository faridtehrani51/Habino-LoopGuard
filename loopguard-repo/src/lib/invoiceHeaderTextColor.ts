const DARK_TEXT_COLOR = '#0f172a';
const WHITE_TEXT_COLOR = '#ffffff';

const getHex = (color: string): string | null => color.match(/^#([0-9a-f]{6})$/i)?.[1] ?? null;

const getRelativeLuminance = (hex: string): number => {
  const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linearChannels = channels.map(channel =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  );
  return linearChannels[0] * 0.2126 + linearChannels[1] * 0.7152 + linearChannels[2] * 0.0722;
};

const getWhiteContrast = (hex: string): number =>
  1.05 / (getRelativeLuminance(hex) + 0.05);

const mixHexColors = (color: string, target: string, colorRatio: number): string => {
  const colorHex = getHex(color) || '1e40af';
  const targetHex = getHex(target) || 'ffffff';
  const channels = [0, 2, 4].map(index => {
    const first = parseInt(colorHex.slice(index, index + 2), 16);
    const second = parseInt(targetHex.slice(index, index + 2), 16);
    return Math.round(first * colorRatio + second * (1 - colorRatio));
  });
  return `#${channels.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
};

export const getInvoiceHeaderTextColor = (brandColor: string): string => {
  const hex = getHex(brandColor);
  if (!hex) return DARK_TEXT_COLOR;

  return getWhiteContrast(hex) >= 4.5 ? `#${hex.toLowerCase()}` : DARK_TEXT_COLOR;
};

export const getModernInvoiceHeaderPalette = (brandColor: string) => {
  const hex = getHex(brandColor) || '1e40af';
  if (getWhiteContrast(hex) >= 4.5) {
    return {
      startColor: `#${hex.toLowerCase()}`,
      endColor: mixHexColors(`#${hex}`, '#000000', 0.88),
      textColor: WHITE_TEXT_COLOR
    };
  }

  return {
    startColor: mixHexColors(`#${hex}`, '#ffffff', 0.18),
    endColor: mixHexColors(`#${hex}`, '#ffffff', 0.28),
    textColor: DARK_TEXT_COLOR
  };
};
