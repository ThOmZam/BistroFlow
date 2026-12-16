import React, { useEffect, useState } from 'react';
import { generateQRDataUrl, getQRCodeUrl } from '../lib/qrUtils';

interface QRCodeImageProps {
  url: string;
  size?: number;
  alt?: string;
  className?: string;
}

export default function QRCodeImage({ url, size = 240, alt = 'Código QR', className = '' }: QRCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!url) {
      setDataUrl('');
      return;
    }
    generateQRDataUrl(url, size)
      .then((res) => {
        if (active && res) setDataUrl(res);
      })
      .catch(() => {
        if (active) setDataUrl(getQRCodeUrl(url, size));
      });
    return () => {
      active = false;
    };
  }, [url, size]);

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-slate-100 rounded-xl animate-pulse text-[10px] font-bold text-slate-400 ${className}`}
      >
        QR...
      </div>
    );
  }

  return <img src={dataUrl} alt={alt} className={className} />;
}
