import QRCode from 'qrcode';

export async function generateQRDataUrl(url: string, size = 300): Promise<string> {
  if (!url) return '';
  return QRCode.toDataURL(url, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff'
    }
  });
}

export function getQRCodeUrl(url: string, size = 300): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(url)}`;
}

export function getFallbackQRCodeUrl(url: string, size = 300): string {
  return `https://quickchart.io/qr?size=${size}&text=${encodeURIComponent(url)}`;
}
