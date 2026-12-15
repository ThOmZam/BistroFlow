import React, { useState } from 'react';
import { 
  Printer, 
  Copy, 
  Check, 
  MessageCircle, 
  X, 
  Share2
} from 'lucide-react';
import { useCurrency } from '../context/CurrencyContext';
import { getChangeMethodLabel } from '../lib/vueltoHelper';
import { escapeHtml } from '../lib/urlUtils';

export interface ReceiptItem {
  name: string;
  qty: number;
  price: number;
  note?: string;
  image?: string;
  customOptions?: Array<{ groupName: string; name: string }>;
}

export interface ThermalReceiptData {
  id: string;
  timestamp: string | number;
  customerName?: string;
  customerPhone?: string;
  customerCedula?: string;
  customerAddress?: string;
  deliveryType?: 'delivery' | 'pickup' | 'dinein' | string;
  deliveryZoneName?: string;
  deliveryFee?: number;
  deliveryReference?: string;
  whatsappLocation?: string;
  waiterName?: string;
  tableName?: string;
  items: ReceiptItem[];
  subtotalAmount?: number;
  discountAmount?: number;
  taxAmount?: number;
  taxRate?: number;
  isFiscal?: boolean;
  fiscalInvoice?: string;
  isPreBill?: boolean;
  serviceChargeAmount?: number;
  totalAmount: number;
  paymentMethod?: string;
  paymentReference?: string;
  paymentCurrency?: string;
  amountCOP?: number;
  copRateUsed?: number;
  cashReceivedUSD?: number;
  cashReceivedBs?: number;
  cashReceivedCOP?: number;
  changeGivenUSD?: number;
  changeGivenBs?: number;
  changeGivenCOP?: number;
  changeCurrency?: string;
  changeMethod?: string;
  vueltoPagoMovilDetails?: {
    phone?: string;
    bank?: string;
    idNumber?: string;
    reference?: string;
  } | null;
  receivedFinanceAccountName?: string;
  changeFinanceAccountName?: string;
  changePaymentMethodName?: string;
  abonoClientName?: string;
  abonoAppliedUSD?: number;
  concept?: string;
  category?: string;
  note?: string;
}

interface ThermalReceiptTicketProps {
  data: ThermalReceiptData;
  settings?: {
    restaurantName?: string;
    slogan?: string;
    logoUrl?: string;
    rif?: string;
    restaurantPhone?: string;
    whatsappPhone?: string;
    restaurantAddress?: string;
  };
  exchangeRate?: number;
  onClose?: () => void;
  showActions?: boolean;
}

export default function ThermalReceiptTicket({
  data,
  settings,
  exchangeRate,
  onClose,
  showActions = true
}: ThermalReceiptTicketProps) {
  const [copied, setCopied] = useState(false);
  const { activeCurrency, currencySymbol, currentRateBs, copRate, formatPrice, formatCOP } = useCurrency();
  const effectiveRate = exchangeRate && exchangeRate > 0 ? exchangeRate : currentRateBs;
  const effectiveCopRate = data.copRateUsed && data.copRateUsed > 0 ? data.copRateUsed : copRate;
  const isCopPayment = data.paymentCurrency === 'COP' || Boolean(data.amountCOP) || (data.paymentMethod || '').toLowerCase().includes('cop') || (data.paymentMethod || '').toLowerCase().includes('pesos');

  const restName = settings?.restaurantName || "Q' Sandwich";
  const slogan = settings?.slogan || "Menú Digital & POS";
  const rif = settings?.rif || "J-12345678-9";
  const phone = settings?.restaurantPhone || settings?.whatsappPhone || "+58 412 123 4567";
  const address = settings?.restaurantAddress || "";

  // Format date (handles epoch numbers, ISO strings, or pre-formatted strings)
  const formattedDate = (() => {
    if (typeof data.timestamp === 'number') {
      return new Date(data.timestamp).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
    }
    if (typeof data.timestamp === 'string' && data.timestamp.trim()) {
      const parsed = Date.parse(data.timestamp);
      if (!Number.isNaN(parsed) && (data.timestamp.includes('T') || /^\d{4}-\d{2}-\d{2}/.test(data.timestamp))) {
        return new Date(parsed).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
      }
      return data.timestamp;
    }
    return new Date().toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });
  })();

  // Order Code / Clean ID
  const isPreBill = Boolean(data.isPreBill);
  const rawId = data.id.startsWith('#') ? data.id.slice(1) : data.id;
  const orderCode = `${isPreBill ? '#PRE_' : '#OP_'}${rawId.slice(-5).toUpperCase()}`;

  // Calculated totals
  const subtotal = data.subtotalAmount ?? data.items.reduce((acc, it) => acc + (it.price * it.qty), 0);
  const totalUsd = data.totalAmount ?? subtotal + (data.deliveryFee || 0) + (data.taxAmount || 0);
  const totalBs = totalUsd * effectiveRate;
  const totalCop = data.amountCOP && data.amountCOP > 0 ? data.amountCOP : Math.round(totalUsd * effectiveCopRate);

  // Payment method label
  const getPaymentLabel = (method?: string) => {
    if (!method) return 'PUNTO DE VENTA';
    const m = method.toLowerCase();
    if (m === 'saldo_favor' || m === 'abono_cliente' || m === 'abono_crm') return 'SALDO A FAVOR (CRM)';
    if (m.includes('pesos') || m === 'cop' || m.includes('_cop')) return 'PESOS COLOMBIANOS (COP)';
    if (m.includes('pagomovil') || m.includes('pago móvil') || m === 'pago_movil') return 'PAGO MÓVIL';
    if (m.includes('zelle')) return 'ZELLE';
    if (m.includes('punto') || m.includes('card') || m.includes('tarjeta')) return 'TARJETA DE DÉBITO/CRÉDITO';
    if (m === 'efectivo_bs') return 'EFECTIVO (Bs.)';
    if (m.includes('cash') || m.includes('efectivo') || m === 'divisa') return `EFECTIVO (${activeCurrency})`;
    return method.toUpperCase();
  };

  // Delivery type label
  const getDeliveryLabel = (type?: string) => {
    if (!type) return 'CONSUMO PRESENCIAL';
    if (type === 'delivery') return 'DELIVERY EXPRESS';
    if (type === 'dinein') return 'CONSUMO EN MESA';
    if (type === 'pickup') return 'RETIRO EN TIENDA';
    return type.toUpperCase();
  };

  // Format vuelto summary text for copy/WhatsApp
  const hasVuelto = Boolean(data.changeGivenUSD && data.changeGivenUSD > 0.005);
  const vueltoFormattedPrimary = (() => {
    if (!hasVuelto) return '';
    if (data.changeMethod === 'pesos_cop' || data.changeCurrency === 'COP') {
      const copAmt = data.changeGivenCOP && data.changeGivenCOP > 0 ? data.changeGivenCOP : Math.round((data.changeGivenUSD || 0) * effectiveCopRate);
      return formatCOP(copAmt);
    }
    if (data.changeMethod === 'efectivo_bs' || data.changeMethod === 'pago_movil_vuelto' || data.changeCurrency === 'Bs') {
      const bsAmt = data.changeGivenBs && data.changeGivenBs > 0 ? data.changeGivenBs : (data.changeGivenUSD || 0) * effectiveRate;
      return `Bs. ${bsAmt.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return `${formatPrice(data.changeGivenUSD || 0)} ${activeCurrency}`;
  })();

  // WhatsApp share
  const handleWhatsAppShare = () => {
    const rawTarget = isPreBill && data.customerPhone
      ? data.customerPhone
      : (data.customerPhone || settings?.whatsappPhone || phone);
    const cleanPhone = (rawTarget || '').replace(/[^0-9]/g, '');

    const itemsSummary = data.items
      .map(it => {
        const opts = it.customOptions && it.customOptions.length > 0
          ? ` (${it.customOptions.map(c => c.name).join(', ')})`
          : '';
        return `• *${it.qty}x* ${it.name}${opts} - ${formatPrice(it.price * it.qty)}`;
      })
      .join('\n');

    const copLine = !isPreBill && isCopPayment
      ? `*Total COP:* *${formatCOP(totalCop)}* (Tasa: ${effectiveCopRate.toLocaleString('es-CO')} COP/${currencySymbol})\n`
      : '';

    const abonoUsedLine = !isPreBill && data.abonoAppliedUSD && data.abonoAppliedUSD > 0
      ? `*Saldo a Favor CRM Aplicado:* -${formatPrice(data.abonoAppliedUSD)} ${activeCurrency}\n`
      : '';

    const vueltoLine = !isPreBill && hasVuelto
      ? data.changeMethod === 'abono_cliente'
        ? `*Abono Acreditado a Cuenta CRM:* +${formatPrice(data.changeGivenUSD || 0)} ${activeCurrency}${data.abonoClientName ? ` (${data.abonoClientName})` : ''}\n`
        : `*Vuelto Entregado:* ${vueltoFormattedPrimary} (${getChangeMethodLabel(data.changeMethod, activeCurrency, data.changePaymentMethodName)})\n`
      : '';

    const headerTitle = isPreBill
      ? `🧾 *PRE-CUENTA / POR COBRAR - ${orderCode}*\n⏳ *ESTADO: PENDIENTE DE PAGO (NO PAGADO)*`
      : `🧾 *COMPROBANTE DE COMPRA - ${orderCode}*`;

    const paymentSection = isPreBill
      ? `⏳ *Documento informativo para revisión previa al pago.*`
      : `*Método:* ${getPaymentLabel(data.paymentMethod)}` +
        (data.receivedFinanceAccountName ? ` [${data.receivedFinanceAccountName}]` : '') +
        (data.paymentReference ? ` (Ref: ${data.paymentReference})` : '') +
        `\n${vueltoLine}\n¡Gracias por su compra!`;

    const msg = 
      `${headerTitle}\n` +
      `*${restName.toUpperCase()}*\n` +
      `RIF: ${rif}\n` +
      `------------------------------------\n` +
      `*Fecha:* ${formattedDate}\n` +
      (data.tableName ? `*Ubicación:* ${data.tableName}\n` : '') +
      (data.customerName ? `*Cliente:* ${data.customerName}\n` : '') +
      `*Servicio:* ${getDeliveryLabel(data.deliveryType)}\n` +
      `------------------------------------\n` +
      `*PRODUCTOS:*\n${itemsSummary}\n` +
      `------------------------------------\n` +
      (data.discountAmount ? `*Descuento:* -${formatPrice(data.discountAmount)} ${activeCurrency}\n` : '') +
      (data.serviceChargeAmount ? `*Servicio:* +${formatPrice(data.serviceChargeAmount)} ${activeCurrency}\n` : '') +
      `*TOTAL A PAGAR:* *${formatPrice(totalUsd)} ${activeCurrency}* (Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})\n` +
      copLine +
      abonoUsedLine +
      paymentSection;

    const waBase = cleanPhone ? `https://wa.me/${cleanPhone}` : 'https://wa.me/';
    window.open(`${waBase}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  // Copy helper
  const handleCopySummary = async () => {
    const itemsSummary = data.items
      .map(it => {
        const opts = it.customOptions && it.customOptions.length > 0
          ? ` (${it.customOptions.map(c => c.name).join(', ')})`
          : '';
        return `${it.qty}x ${it.name}${opts} - ${formatPrice(it.price * it.qty)}`;
      })
      .join('\n');

    const copLine = !isPreBill && isCopPayment
      ? `TOTAL COP: ${formatCOP(totalCop)} (Tasa: ${effectiveCopRate.toLocaleString('es-CO')} COP/${currencySymbol})\n`
      : '';

    const abonoUsedLine = !isPreBill && data.abonoAppliedUSD && data.abonoAppliedUSD > 0
      ? `SALDO A FAVOR APLICADO: -${formatPrice(data.abonoAppliedUSD)} ${activeCurrency}\n`
      : '';

    const vueltoLine = !isPreBill && hasVuelto
      ? data.changeMethod === 'abono_cliente'
        ? `ABONO A SALDO A FAVOR CRM: +${formatPrice(data.changeGivenUSD || 0)} ${activeCurrency}\n`
        : `VUELTO ENTREGADO: ${vueltoFormattedPrimary} (${getChangeMethodLabel(data.changeMethod, activeCurrency, data.changePaymentMethodName)})\n`
      : '';

    const summaryText = 
      `${isPreBill ? `PRE-CUENTA / POR COBRAR ${orderCode} (NO PAGADO)` : `COMPROBANTE DE COMPRA ${orderCode}`}\n` +
      `${restName.toUpperCase()}\n` +
      `RIF: ${rif}\n` +
      `FECHA: ${formattedDate}\n` +
      (data.tableName ? `MESA: ${data.tableName}\n` : '') +
      `CLIENTE: ${data.customerName || 'Consumidor Final'}\n` +
      `--------------------------------\n` +
      `${itemsSummary}\n` +
      `--------------------------------\n` +
      (data.discountAmount ? `DESCUENTO: -${formatPrice(data.discountAmount)} ${activeCurrency}\n` : '') +
      (data.serviceChargeAmount ? `SERVICIO: +${formatPrice(data.serviceChargeAmount)} ${activeCurrency}\n` : '') +
      `TOTAL A PAGAR: ${formatPrice(totalUsd)} ${activeCurrency} (Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})\n` +
      copLine +
      abonoUsedLine +
      (isPreBill
        ? `ESTADO: PENDIENTE POR PAGAR (PRE-CUENTA INFORMATIVA)\n`
        : `MÉTODO: ${getPaymentLabel(data.paymentMethod)}${data.receivedFinanceAccountName ? ` (${data.receivedFinanceAccountName})` : ''}\n` +
          (data.paymentReference ? `REFERENCIA: ${data.paymentReference}\n` : '') +
          vueltoLine);

    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error(e);
    }
  };

  // Print helper
  const handlePrint = () => {
    const printContent = document.getElementById(`thermal-receipt-printable-${data.id}`);
    if (!printContent) {
      window.print();
      return;
    }

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      window.print();
      return;
    }

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Ticket ${escapeHtml(orderCode)} - ${escapeHtml(restName)}</title>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body { 
              font-family: 'Courier New', Courier, monospace; 
              width: 78mm; 
              margin: 0 auto; 
              padding: 10px; 
              color: #000;
              background: #fff;
              font-size: 12px;
              line-height: 1.3;
            }
            .text-center { text-align: center; }
            .text-right { text-align: right; }
            .bold { font-weight: bold; }
            .divider { border-top: 1px dashed #000; margin: 8px 0; }
            .flex-between { display: flex; justify-content: space-between; align-items: center; }
          </style>
        </head>
        <body>
          ${printContent.innerHTML}
          <script>
            setTimeout(() => {
              window.print();
              window.close();
            }, 300);
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  };

  return (
    <div className="w-full max-w-[392px] mx-auto select-text font-sans overflow-x-hidden">
      
      {/* FLOATING ACTION TOOLBAR */}
      {showActions && (
        <div className="sticky top-0 z-20 mb-2.5 flex items-center justify-between gap-1.5 bg-slate-900/95 text-white px-2.5 py-2 rounded-2xl backdrop-blur-md shadow-xl border border-slate-800">
          <div className="flex items-center gap-1.5 pl-1 min-w-0">
            <span className="text-[11px] font-bold font-mono text-slate-200 truncate">{orderCode}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
              title="Compartir por WhatsApp"
            >
              <MessageCircle size={13} />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handleCopySummary}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap"
              title="Copiar texto"
            >
              {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
              <span>{copied ? 'Listo' : 'Copiar'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-2.5 py-1.5 rounded-xl btn-brand font-bold text-[11px] flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap active:scale-95"
              title="Imprimir o guardar PDF"
            >
              <Printer size={13} />
              <span>Imprimir</span>
            </button>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
                title="Cerrar ticket"
              >
                <X size={15} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* THERMAL TICKET PAPER BODY */}
      <div 
        id={`thermal-receipt-printable-${data.id}`}
        className="bg-white text-slate-900 p-5 sm:p-6 rounded-2xl shadow-2xl border border-slate-200/90 relative overflow-hidden font-mono text-xs leading-relaxed break-words"
        style={{
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1), 0 0 0 1px rgba(0, 0, 0, 0.05)'
        }}
      >
        
        {/* TOP ZIGZAG DECORATIVE TEAR LINE */}
        <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200" />

        {/* 1. RESTAURANT BRANDING HEADER */}
        <div className="text-center space-y-1 pb-3">
          {settings?.logoUrl ? (
            <img 
              src={settings.logoUrl} 
              alt={restName} 
              className="w-16 h-16 rounded-full object-cover mx-auto mb-2 border border-slate-200 shadow-2xs"
            />
          ) : null}

          <h2 className="text-base sm:text-lg font-black tracking-tight text-slate-900 uppercase font-sans">
            {restName}
          </h2>

          {slogan && (
            <p className="text-[10px] text-slate-500 font-sans italic font-medium">
              "{slogan}"
            </p>
          )}

          {rif && (
            <p className="text-[11px] text-slate-700 font-bold tracking-wider">
              RIF: {rif}
            </p>
          )}

          {phone && (
            <p className="text-[10px] text-slate-500">
              Telf: {phone}
            </p>
          )}

          {address && (
            <p className="text-[10px] text-slate-500 max-w-[220px] mx-auto leading-tight">
              {address}
            </p>
          )}
        </div>

        {/* DASHED DIVIDER */}
        <div className="border-t-2 border-dashed border-slate-300 my-3" />

        {/* 2. TICKET METADATA */}
        <div className="space-y-1 text-[11px] text-slate-800">
          {isPreBill && (
            <div className="mb-2 py-1.5 px-2.5 bg-amber-50 border-2 border-dashed border-amber-400 rounded-lg text-center font-sans">
              <span className="block text-[11px] font-black text-amber-950 tracking-wider uppercase">
                PRE-CUENTA • PENDIENTE POR PAGAR
              </span>
              <span className="block text-[9px] font-bold text-amber-800">
                NO PAGADO — SOLO INFORMATIVO
              </span>
            </div>
          )}

          <div className="flex justify-between items-center font-bold font-sans gap-2">
            <span className="uppercase text-slate-500 text-[10px]">
              {isPreBill ? 'ESTADO DE CUENTA' : 'COMPROBANTE DE COMPRA'}
            </span>
            <span className="text-brand">{orderCode}</span>
          </div>

          <div className="flex justify-between gap-2">
            <span className="text-slate-500 shrink-0">FECHA:</span>
            <span className="font-semibold text-right">{formattedDate}</span>
          </div>

          {data.customerName && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">CLIENTE:</span>
              <span className="font-bold text-slate-900 uppercase text-right">{data.customerName}</span>
            </div>
          )}

          {data.customerCedula && (
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 shrink-0">CÉDULA / RIF:</span>
              <span className="font-semibold text-right">{data.customerCedula}</span>
            </div>
          )}

          {data.customerPhone && (
            <div className="flex justify-between">
              <span className="text-slate-500">TELÉFONO:</span>
              <span>{data.customerPhone}</span>
            </div>
          )}

          {data.waiterName && (
            <div className="flex justify-between">
              <span className="text-slate-500">MESERO:</span>
              <span>{data.waiterName}</span>
            </div>
          )}

          <div className="flex justify-between">
            <span className="text-slate-500">SERVICIO:</span>
            <span className="font-bold text-slate-900">{getDeliveryLabel(data.deliveryType)}</span>
          </div>

          {data.customerAddress && (
            <div className="pt-1 text-[10px] text-slate-600">
              <span className="text-slate-500 block">DIRECCIÓN DE ENTREGA:</span>
              <span className="font-medium italic leading-tight">{data.customerAddress}</span>
            </div>
          )}
        </div>

        {/* DASHED DIVIDER */}
        <div className="border-t-2 border-dashed border-slate-300 my-3" />

        {/* 3. ITEM TABLE */}
        <div className="space-y-2">
          <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase pb-1 border-b border-slate-200">
            <span>CANT / DESCRIPCIÓN</span>
            <span>TOTAL</span>
          </div>

          <div className="space-y-2 pt-1">
            {data.items.map((it, idx) => (
              <div key={idx} className="space-y-0.5">
                <div className="flex justify-between items-start gap-2 text-xs">
                  <span className="font-bold text-slate-900 flex-1 leading-tight">
                    {it.qty}x {it.name}
                  </span>
                  <span className="font-bold text-slate-900 shrink-0">
                    {formatPrice(it.price * it.qty)}
                  </span>
                </div>

                <div className="flex justify-between text-[10px] text-slate-500 pl-4">
                  <span>Precio Un.: {formatPrice(it.price)}</span>
                </div>

                {it.customOptions && it.customOptions.length > 0 && (
                  <p className="text-[10px] text-emerald-800 font-bold pl-4">
                    [OPCIONES: {it.customOptions.map(c => `${c.groupName}: ${c.name}`).join(' | ')}]
                  </p>
                )}

                {it.note && (
                  <p className="text-[10px] text-amber-700 italic pl-4 font-sans">
                    * {it.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* DASHED DIVIDER */}
        <div className="border-t-2 border-dashed border-slate-300 my-3" />

        {/* 4. TOTALS & CURRENCY CONVERSION */}
        <div className="space-y-1.5 text-xs">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal Productos:</span>
            <span className="font-semibold">{formatPrice(subtotal)} {activeCurrency}</span>
          </div>

          {data.discountAmount ? (
            <div className="flex justify-between text-emerald-700">
              <span>Descuento / Cupón:</span>
              <span className="font-semibold">-{formatPrice(data.discountAmount)} {activeCurrency}</span>
            </div>
          ) : null}

          {data.serviceChargeAmount ? (
            <div className="flex justify-between text-slate-600">
              <span>Servicio de Mesa:</span>
              <span className="font-semibold">+{formatPrice(data.serviceChargeAmount)} {activeCurrency}</span>
            </div>
          ) : null}

          {data.deliveryFee ? (
            <div className="flex justify-between text-slate-600">
              <span>Costo Envío / Delivery:</span>
              <span className="font-semibold">+{formatPrice(data.deliveryFee)} {activeCurrency}</span>
            </div>
          ) : null}

          {data.taxAmount ? (
            <div className="flex justify-between text-slate-600">
              <span>Impuesto IVA ({data.taxRate || 16}%):</span>
              <span className="font-semibold">+{formatPrice(data.taxAmount)} {activeCurrency}</span>
            </div>
          ) : !isPreBill ? (
            <div className="flex justify-between text-[10px] text-slate-500 italic">
              <span>Condición Fiscal:</span>
              <span>Venta Exenta de IVA</span>
            </div>
          ) : null}

          {/* TOTAL IN ACTIVE CURRENCY */}
          <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline font-sans">
            <span className="font-extrabold text-slate-900 text-sm">
              TOTAL A PAGAR:
            </span>
            <span className="font-black text-lg text-brand">
              {formatPrice(totalUsd)} {activeCurrency}
            </span>
          </div>

          {/* CONVERSION IN BOLÍVARES (BS) */}
          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 space-y-1 mt-1 font-sans">
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Tasa {activeCurrency}:</span>
              <span className="font-bold text-slate-800">Bs. {effectiveRate.toFixed(2)} / {currencySymbol}</span>
            </div>
            <div className="flex justify-between items-baseline pt-1 border-t border-slate-200">
              <span className="font-bold text-slate-900 text-xs">TOTAL EN BOLÍVARES:</span>
              <span className="font-extrabold text-sm text-slate-900">
                Bs. {totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          {/* CONVERSION IN COLOMBIAN PESOS (COP) WHEN PAID IN COP */}
          {isCopPayment && (
            <div className="bg-amber-50/90 p-2.5 rounded-xl border border-amber-200/90 space-y-1 mt-1 font-sans">
              <div className="flex justify-between text-[11px] text-amber-800">
                <span>Tasa Manual COP:</span>
                <span className="font-bold">{effectiveCopRate.toLocaleString('es-CO')} COP / {currencySymbol}</span>
              </div>
              <div className="flex justify-between items-baseline pt-1 border-t border-amber-200/80">
                <span className="font-bold text-amber-950 text-xs">TOTAL EN PESOS (COP):</span>
                <span className="font-black text-sm text-amber-950">
                  {formatCOP(totalCop)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* DASHED DIVIDER */}
        <div className="border-t-2 border-dashed border-slate-300 my-3" />

        {/* 5. PAYMENT METHOD & REFERENCE (OR PRE-BILL STATUS) */}
        {isPreBill ? (
          <div className="space-y-1.5 text-xs">
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-center space-y-0.5 font-sans">
              <span className="block text-[11px] font-black text-amber-950 uppercase">
                ESTADO: CUENTA ABIERTA (POR PAGAR)
              </span>
              <span className="block text-[10px] text-amber-800 font-medium">
                Presente este detalle para proceder al pago en mesa o caja.
              </span>
            </div>

            {(data.note || data.concept) && (
              <div className="pt-1.5 text-[10px] text-slate-600 font-sans italic">
                <span className="font-bold text-slate-500 not-italic block uppercase text-[9px]">
                  Concepto / Nota:
                </span>
                "{data.note || data.concept}"
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">MÉTODO DE PAGO:</span>
              <span className="font-bold text-slate-900">{getPaymentLabel(data.paymentMethod)}</span>
            </div>

            {data.receivedFinanceAccountName && (
              <div className="flex justify-between">
                <span className="text-slate-500">CUENTA / CAJA:</span>
                <span className="font-bold text-slate-900">{data.receivedFinanceAccountName}</span>
              </div>
            )}

            {data.abonoAppliedUSD && data.abonoAppliedUSD > 0 ? (
              <div className="flex justify-between text-emerald-800">
                <span>SALDO A FAVOR APLICADO:</span>
                <span className="font-black font-mono">-{formatPrice(data.abonoAppliedUSD)} {activeCurrency}</span>
              </div>
            ) : null}

            {data.paymentReference && (
              <div className="flex justify-between">
                <span className="text-slate-500">N° REFERENCIA:</span>
                <span className="font-bold font-mono text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  {data.paymentReference}
                </span>
              </div>
            )}

            {(data.cashReceivedCOP || data.cashReceivedBs || data.cashReceivedUSD) ? (
              <div className="flex justify-between">
                <span className="text-slate-500">RECIBIDO:</span>
                <span className="font-bold font-mono text-slate-900">
                  {data.cashReceivedCOP
                    ? formatCOP(data.cashReceivedCOP)
                    : data.cashReceivedBs
                      ? `Bs. ${Number(data.cashReceivedBs).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : `${formatPrice(Number(data.cashReceivedUSD || 0))} ${activeCurrency}`}
                </span>
              </div>
            ) : null}

            {hasVuelto && (
              <div className={`mt-1.5 rounded-lg p-2 space-y-0.5 text-[11px] border ${
                data.changeMethod === 'abono_cliente'
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}>
                <div className="flex justify-between items-center">
                  <span className="text-slate-700 font-bold">
                    {data.changeMethod === 'abono_cliente' ? 'ABONO A CUENTA CRM:' : 'VUELTO ENTREGADO:'}
                  </span>
                  <span className="font-black font-mono text-slate-900">
                    {data.changeMethod === 'abono_cliente'
                      ? `+${formatPrice(data.changeGivenUSD || 0)} ${activeCurrency}`
                      : vueltoFormattedPrimary}
                  </span>
                </div>
                <div className="flex justify-between items-center text-[10px] text-slate-500">
                  <span>Modalidad:</span>
                  <span className="font-bold text-slate-700">
                    {getChangeMethodLabel(data.changeMethod, activeCurrency, data.changePaymentMethodName)}
                  </span>
                </div>
                {data.changeMethod === 'abono_cliente' && data.abonoClientName && (
                  <div className="flex justify-between items-center text-[10px] text-emerald-800">
                    <span>Acreditado a:</span>
                    <span className="font-bold">{data.abonoClientName}</span>
                  </div>
                )}
                {data.changeFinanceAccountName && data.changeMethod !== 'abono_cliente' && (
                  <div className="flex justify-between items-center text-[10px] text-slate-500">
                    <span>Sale de caja/banco:</span>
                    <span className="font-bold text-slate-700">{data.changeFinanceAccountName}</span>
                  </div>
                )}
                {data.changeMethod !== 'abono_cliente' && data.vueltoPagoMovilDetails?.reference && (
                  <div className="flex justify-between items-center text-[10px] text-slate-500">
                    <span>Ref. Vuelto:</span>
                    <span className="font-mono font-bold text-slate-700">{data.vueltoPagoMovilDetails.reference}</span>
                  </div>
                )}
              </div>
            )}

            {(data.note || data.concept) && (
              <div className="pt-1.5 text-[10px] text-slate-600 font-sans italic">
                <span className="font-bold text-slate-500 not-italic block uppercase text-[9px]">
                  Concepto / Nota:
                </span>
                "{data.note || data.concept}"
              </div>
            )}
          </div>
        )}

        {/* DASHED DIVIDER */}
        <div className="border-t-2 border-dashed border-slate-300 my-4" />

        {/* 6. TICKET FOOTER & BARCODE */}
        <div className="text-center space-y-2 pt-1 font-sans">
          <p className="font-extrabold text-xs text-slate-900 uppercase tracking-wider">
            {isPreBill ? 'PRE-CUENTA INFORMATIVA' : '¡Gracias por su preferencia!'}
          </p>
          <p className="text-[10px] text-slate-400 max-w-[200px] mx-auto leading-tight">
            {isPreBill
              ? 'Verifique los montos y productos antes de efectuar su pago. No válido como factura o recibo pagado.'
              : 'Conserve este ticket como comprobante digital oficial de compra.'}
          </p>

          {/* SIMULATED BARCODE */}
          <div className="pt-2 flex flex-col items-center justify-center opacity-80">
            <div className="h-9 w-48 bg-[repeating-linear-gradient(90deg,#000_0px,#000_2px,transparent_2px,transparent_4px,#000_4px,#000_7px,transparent_7px,transparent_9px)]" />
            <span className="text-[9px] font-mono tracking-widest text-slate-500 mt-1">
              *{isPreBill ? 'PRE' : 'OP'}-{data.id.slice(-6).toUpperCase()}*
            </span>
          </div>
        </div>

        {/* BOTTOM ZIGZAG DECORATIVE TEAR LINE */}
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-slate-200 via-slate-300 to-slate-200" />

      </div>
    </div>
  );
}
