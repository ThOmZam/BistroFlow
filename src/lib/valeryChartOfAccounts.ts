export type ValeryAccountClass = '1' | '2' | '3' | '4' | '5' | '6';

export interface ValeryAccount {
  code: string;
  name: string;
  accountClass: ValeryAccountClass;
  nature: 'Deudora' | 'Acreedora';
  groupLabel: string;
  isMovement: boolean;
  ledgerCategory?: string;
}

export const VALERY_CLASS_LABELS: Record<ValeryAccountClass, string> = {
  '1': '1 - Activo',
  '2': '2 - Pasivo',
  '3': '3 - Capital / Patrimonio',
  '4': '4 - Ingresos',
  '5': '5 - Costos y Egresos',
  '6': '6 - Ajuste por Inflación (API / REME)'
};

function clsOf(code: string): ValeryAccountClass {
  const c = code.trim().charAt(0);
  if (c === '1' || c === '2' || c === '3' || c === '4' || c === '5' || c === '6') return c;
  return '5';
}

function natureOf(accountClass: ValeryAccountClass): 'Deudora' | 'Acreedora' {
  return accountClass === '1' || accountClass === '5' ? 'Deudora' : 'Acreedora';
}

function acc(
  code: string,
  name: string,
  groupLabel: string,
  isMovement = true,
  ledgerCategory?: string
): ValeryAccount {
  const accountClass = clsOf(code);
  return {
    code,
    name,
    accountClass,
    nature: natureOf(accountClass),
    groupLabel,
    isMovement,
    ledgerCategory
  };
}

/**
 * Catálogo Nominal Venezolano compatible con Valery Profesional (169 cuentas exactas)
 * Distribución por clases 1..6: Activo, Pasivo, Capital, Ingresos, Costos/Egresos y Ajuste por Inflación.
 */
export const DEFAULT_VALERY_CHART_OF_ACCOUNTS: ValeryAccount[] = [
  // ================= CLASE 1: ACTIVO (42 cuentas) =================
  acc('1.1.01.001', 'Caja Principal Bolívares', 'Disponible', true),
  acc('1.1.01.002', 'Caja Chica Operativa', 'Disponible', true),
  acc('1.1.01.003', 'Caja Divisas USD Efectivo', 'Disponible', true),
  acc('1.1.01.004', 'Caja Divisas Pesos Colombianos (COP)', 'Disponible', true),
  acc('1.1.01.005', 'Caja Chica Delivery y Vueltos', 'Disponible', true),
  acc('1.1.02.001', 'Banco Banesco Cta. Corriente Bs.', 'Bancos Nacionales', true),
  acc('1.1.02.002', 'Banco Mercantil Cta. Corriente Bs.', 'Bancos Nacionales', true),
  acc('1.1.02.003', 'Banco Provincial Cta. Corriente Bs.', 'Bancos Nacionales', true),
  acc('1.1.02.004', 'Banco de Venezuela Cta. Corriente Bs.', 'Bancos Nacionales', true),
  acc('1.1.02.005', 'Banco BNC Cta. Corriente Bs.', 'Bancos Nacionales', true),
  acc('1.1.02.006', 'Punto de Venta Nacional por Liquidar', 'Bancos Nacionales', true),
  acc('1.1.02.007', 'Pago Móvil por Conciliar', 'Bancos Nacionales', true),
  acc('1.1.03.001', 'Cuenta Custodia Divisas Nacional', 'Bancos Extranjeros y Custodia', true),
  acc('1.1.03.002', 'Zelle / Banco Extranjero USD', 'Bancos Extranjeros y Custodia', true),
  acc('1.1.03.003', 'Billetera Digital / Binance USDT', 'Bancos Extranjeros y Custodia', true),
  acc('1.1.04.001', 'Cuentas por Cobrar Clientes', 'Exigible', true),
  acc('1.1.04.002', 'Cuentas por Cobrar Ventas a Crédito', 'Exigible', true),
  acc('1.1.04.003', 'Cuentas por Cobrar Tarjetas de Crédito', 'Exigible', true),
  acc('1.1.04.004', 'Cuentas por Cobrar Empleados / Préstamos', 'Exigible', true),
  acc('1.1.04.005', 'Anticipos a Proveedores', 'Exigible', true),
  acc('1.1.04.006', 'Provisión para Cuentas Incobrables', 'Exigible', true),
  acc('1.1.05.001', 'IVA Crédito Fiscal 16%', 'Créditos Fiscales SENIAT', true),
  acc('1.1.05.002', 'IVA Crédito Fiscal Alícuota Reducida 8%', 'Créditos Fiscales SENIAT', true),
  acc('1.1.05.003', 'Excedente de Crédito Fiscal Meses Anteriores', 'Créditos Fiscales SENIAT', true),
  acc('1.1.05.004', 'Retenciones de IVA Soportadas por Clientes (75%/100%)', 'Créditos Fiscales SENIAT', true),
  acc('1.1.05.005', 'ISLR Pagado por Anticipado / Retenido', 'Créditos Fiscales SENIAT', true),
  acc('1.1.05.006', 'Anticipo ISLR 1% Sujetos Pasivos Especiales', 'Créditos Fiscales SENIAT', true),
  acc('1.1.06.001', 'Inventario de Insumos y Materia Prima (Alimentos)', 'Inventarios Art. 177', true),
  acc('1.1.06.002', 'Inventario de Proteínas y Carnes', 'Inventarios Art. 177', true),
  acc('1.1.06.003', 'Inventario de Bebidas y Licores', 'Inventarios Art. 177', true),
  acc('1.1.06.004', 'Inventario de Empaques y Desechables', 'Inventarios Art. 177', true),
  acc('1.1.06.005', 'Inventario de Productos en Proceso / Cocina', 'Inventarios Art. 177', true),
  acc('1.1.06.006', 'Inventario de Suministros de Limpieza', 'Inventarios Art. 177', true),
  acc('1.1.07.001', 'Seguros Pagados por Anticipado', 'Prepagados', true),
  acc('1.1.07.002', 'Alquileres Pagados por Anticipado', 'Prepagados', true),
  acc('1.2.01.001', 'Equipos de Cocina y Refrigeración', 'Propiedad Planta y Equipo', true),
  acc('1.2.01.002', 'Mobiliario y Enseres de Salón', 'Propiedad Planta y Equipo', true),
  acc('1.2.01.003', 'Equipos de Computación, POS e Impresoras Fiscales', 'Propiedad Planta y Equipo', true),
  acc('1.2.01.004', 'Vehículos y Motos de Delivery', 'Propiedad Planta y Equipo', true),
  acc('1.2.01.005', 'Mejoras a Propiedad Arrendada', 'Propiedad Planta y Equipo', true),
  acc('1.2.02.001', 'Depreciación Acumulada Equipos de Cocina', 'Depreciación Acumulada', true),
  acc('1.2.02.002', 'Depreciación Acumulada Mobiliario y POS', 'Depreciación Acumulada', true),

  // ================= CLASE 2: PASIVO (28 cuentas) =================
  acc('2.1.01.001', 'Cuentas por Pagar Proveedores Nacionales', 'Cuentas por Pagar', true),
  acc('2.1.01.002', 'Cuentas por Pagar Proveedores de Insumos', 'Cuentas por Pagar', true),
  acc('2.1.01.003', 'Cuentas por Pagar Servicios Públicos y Privados', 'Cuentas por Pagar', true),
  acc('2.1.01.004', 'Efectos por Pagar a Corto Plazo', 'Cuentas por Pagar', true),
  acc('2.1.01.005', 'Anticipos Recibidos de Clientes / Reservas', 'Cuentas por Pagar', true),
  acc('2.1.02.001', 'IVA Débito Fiscal 16%', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.002', 'IVA Débito Fiscal Alícuota Reducida 8%', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.003', 'IVA Por Pagar (Forma 30)', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.004', 'Retenciones de IVA por Enterar (75% / 100%)', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.005', 'Retenciones de ISLR por Enterar (Decreto 1.808)', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.006', 'IGTF 3% Percibido por Enterar (SENIAT)', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.007', 'ISLR Anual por Pagar (Forma DPJ-26)', 'Obligaciones Tributarias SENIAT', true),
  acc('2.1.02.008', 'Impuesto Municipal Actividades Económicas por Pagar', 'Obligaciones Municipales', true),
  acc('2.1.02.009', 'Aporte Ley de Protección Pensiones (9%) por Pagar', 'Obligaciones Parafiscales', true),
  acc('2.1.02.010', 'LOCTI / FONA / Deporte por Pagar', 'Obligaciones Parafiscales', true),
  acc('2.1.03.001', 'Sueldos y Salarios por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.03.002', 'Cestaticket Socialista por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.03.003', 'Propinas Recaudadas por Distribuir', 'Obligaciones Laborales', true),
  acc('2.1.03.004', 'IVSS (Seguro Social) Retenciones y Aportes por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.03.005', 'FAOV / Banavih por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.03.006', 'INCES Trimestral por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.03.007', 'Vacaciones y Bono Vacacional Acumulado', 'Obligaciones Laborales', true),
  acc('2.1.03.008', 'Utilidades / Aguinaldos por Pagar', 'Obligaciones Laborales', true),
  acc('2.1.04.001', 'Prestaciones Sociales por Pagar (LOTTT)', 'Pasivos Laborales Largo Plazo', true),
  acc('2.1.04.002', 'Intereses sobre Prestaciones Sociales por Pagar', 'Pasivos Laborales Largo Plazo', true),
  acc('2.2.01.001', 'Préstamos Bancarios por Pagar Largo Plazo', 'Pasivo No Corriente', true),
  acc('2.2.01.002', 'Cuentas por Pagar Accionistas / Socios', 'Pasivo No Corriente', true),
  acc('2.2.01.003', 'Depósitos en Garantía Recibidos', 'Pasivo No Corriente', true),

  // ================= CLASE 3: CAPITAL / PATRIMONIO (11 cuentas) =================
  acc('3.1.01.001', 'Capital Social Suscrito y Pagado', 'Capital Social', true),
  acc('3.1.01.002', 'Actualización del Capital Social', 'Capital Social', true),
  acc('3.1.01.003', 'Aportes para Futuros Aumentos de Capital', 'Capital Social', true),
  acc('3.1.02.001', 'Reserva Legal (5% Código de Comercio)', 'Reservas', true),
  acc('3.1.02.002', 'Reservas Estatutarias y Voluntarias', 'Reservas', true),
  acc('3.1.03.001', 'Utilidades Retenidas Ejercicios Anteriores', 'Resultados Acumulados', true),
  acc('3.1.03.002', 'Pérdidas Acumuladas Ejercicios Anteriores', 'Resultados Acumulados', true),
  acc('3.1.03.003', 'Resultado del Ejercicio Actual (Utilidad o Pérdida)', 'Resultados Acumulados', true),
  acc('3.1.03.004', 'Dividendos Decretados por Pagar', 'Resultados Acumulados', true),
  acc('3.1.04.001', 'Superávit por Revaluación de Activos', 'Patrimonio Técnico', true),
  acc('3.1.04.002', 'Resultado Monetario Acumulado (REME)', 'Patrimonio Técnico', true),

  // ================= CLASE 4: INGRESOS (18 cuentas) =================
  acc('4.1.01.001', 'Ventas de Alimentos y Platos en Salón (Gravadas 16%)', 'Ingresos Operacionales', true, 'Ventas de Restaurante'),
  acc('4.1.01.002', 'Ventas de Bebidas No Alcohólicas (Gravadas 16%)', 'Ingresos Operacionales', true),
  acc('4.1.01.003', 'Ventas de Bebidas Alcohólicas y Coctelería (Gravadas 16%)', 'Ingresos Operacionales', true),
  acc('4.1.01.004', 'Ventas Delivery y Para Llevar (Gravadas 16%)', 'Ingresos Operacionales', true),
  acc('4.1.01.005', 'Ventas Combos y Promociones Especiales', 'Ingresos Operacionales', true),
  acc('4.1.01.006', 'Ventas Exentas / Productos No Gravados IVA', 'Ingresos Operacionales', true),
  acc('4.1.01.007', 'Ventas Gravadas Alícuota Reducida 8%', 'Ingresos Operacionales', true),
  acc('4.1.01.008', 'Servicios de Catering y Eventos Corporativos', 'Ingresos Operacionales', true),
  acc('4.1.01.009', 'Recargo por Delivery y Logística Propia', 'Ingresos Operacionales', true),
  acc('4.1.02.001', 'Devoluciones sobre Ventas (Notas de Crédito)', 'Rebajas y Devoluciones', true),
  acc('4.1.02.002', 'Descuentos y Cortesías Comerciales Concedidas', 'Rebajas y Devoluciones', true),
  acc('4.1.02.003', 'Anulaciones de Facturas en Período', 'Rebajas y Devoluciones', true),
  acc('4.2.01.001', 'Otros Ingresos Operacionales', 'Otros Ingresos', true, 'Otros Ingresos'),
  acc('4.2.01.002', 'Cobro de Crédito / Recuperación de Cartera', 'Otros Ingresos', true, 'Cobro de Crédito'),
  acc('4.2.01.003', 'Intereses Bancarios Ganados', 'Ingresos Financieros', true),
  acc('4.2.01.004', 'Ganancia en Cambio de Divisas (Diferencial BCV/Mesa)', 'Ingresos Financieros', true),
  acc('4.2.01.005', 'Descuentos Obtenidos por Pronto Pago', 'Otros Ingresos', true),
  acc('4.2.01.006', 'Ingresos por Alquiler de Espacios / Comisiones', 'Otros Ingresos', true),

  // ================= CLASE 5: COSTOS Y EGRESOS (62 cuentas) =================
  acc('5.1.01.001', 'Compra de Insumos y Materia Prima Alimentos', 'Costo de Ventas', true, 'Insumos'),
  acc('5.1.01.002', 'Compra de Carnes, Pollo y Proteínas', 'Costo de Ventas', true),
  acc('5.1.01.003', 'Compra de Verduras, Frutas y Hortalizas (Exento)', 'Costo de Ventas', true),
  acc('5.1.01.004', 'Compra de Lácteos, Quesos y Charcutería', 'Costo de Ventas', true),
  acc('5.1.01.005', 'Compra de Panadería y Masas', 'Costo de Ventas', true),
  acc('5.1.01.006', 'Compra de Bebidas, Refrescos y Licores', 'Costo de Ventas', true),
  acc('5.1.01.007', 'Compra de Empaques, Bolsas y Desechables Delivery', 'Costo de Ventas', true),
  acc('5.1.01.008', 'Fletes y Acarreos sobre Compras de Insumos', 'Costo de Ventas', true),
  acc('5.1.01.009', 'Devoluciones y Rebajas en Compras', 'Costo de Ventas', true),
  acc('5.1.02.001', 'Consumo Interno de Cocina y Producción', 'Consumo e Inventario', true),
  acc('5.1.02.002', 'Mermas, Desperdicios y Deterioro de Inventario (Art. 177)', 'Consumo e Inventario', true, 'Mermas y Desperdicios'),
  acc('5.1.02.003', 'Ajuste por Faltante de Inventario Físico', 'Consumo e Inventario', true),
  acc('5.2.01.001', 'Sueldos y Salarios Personal Administrativo', 'Gastos de Personal', true),
  acc('5.2.01.002', 'Sueldos y Salarios Personal de Cocina y Barra', 'Gastos de Personal', true, 'Nómina'),
  acc('5.2.01.003', 'Sueldos y Salarios Meseros, Caja y Delivery', 'Gastos de Personal', true),
  acc('5.2.01.004', 'Horas Extras, Feriados y Bono Nocturno', 'Gastos de Personal', true),
  acc('5.2.01.005', 'Bono de Alimentación (Cestaticket Socialista)', 'Gastos de Personal', true),
  acc('5.2.01.006', 'Bonificaciones por Productividad y Metas', 'Gastos de Personal', true),
  acc('5.2.01.007', 'Vacaciones y Bono Vacacional', 'Gastos de Personal', true),
  acc('5.2.01.008', 'Utilidades / Bonificación de Fin de Año', 'Gastos de Personal', true),
  acc('5.2.01.009', 'Prestaciones Sociales e Indemnizaciones', 'Gastos de Personal', true),
  acc('5.2.01.010', 'Aporte Patronal IVSS', 'Cargas Sociales y Parafiscales', true),
  acc('5.2.01.011', 'Aporte Patronal FAOV / Banavih', 'Cargas Sociales y Parafiscales', true),
  acc('5.2.01.012', 'Aporte Patronal INCES (2%)', 'Cargas Sociales y Parafiscales', true),
  acc('5.2.01.013', 'Contribución Especial Protección de Pensiones (9%)', 'Cargas Sociales y Parafiscales', true),
  acc('5.2.01.014', 'Uniformes, Calzado y Dotación de Personal', 'Gastos de Personal', true),
  acc('5.2.01.015', 'Cursos de Manipulación de Alimentos y Salud', 'Gastos de Personal', true),
  acc('5.2.02.001', 'Canon de Arrendamiento Local Comercial', 'Gastos Operativos y Servicios', true, 'Alquiler'),
  acc('5.2.02.002', 'Condominio y Mantenimiento de Plaza / Centro', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.003', 'Servicio de Energía Eléctrica (Corpoelec)', 'Gastos Operativos y Servicios', true, 'Servicios'),
  acc('5.2.02.004', 'Servicio de Agua Potable y Cisterna', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.005', 'Gas Industrial / Bombonas de Cocina', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.006', 'Internet Fibra Óptica, Telefonía y Datos POS', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.007', 'Aseo Urbano y Recolección de Desechos', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.008', 'Vigilancia y Seguridad Privada', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.009', 'Fumigación y Control de Plagas Sanitario', 'Gastos Operativos y Servicios', true),
  acc('5.2.02.010', 'Mantenimiento y Reparación Equipos de Cocina', 'Mantenimiento', true),
  acc('5.2.02.011', 'Mantenimiento Aires Acondicionados y Refrigeración', 'Mantenimiento', true),
  acc('5.2.02.012', 'Mantenimiento Planta Eléctrica y Combustible', 'Mantenimiento', true),
  acc('5.2.02.013', 'Mantenimiento de Local, Pintura y Plomería', 'Mantenimiento', true),
  acc('5.2.02.014', 'Artículos de Limpieza, Desinfección y Químicos', 'Suministros Operativos', true),
  acc('5.2.02.015', 'Papelería, Rollos Térmicos y Formas Libres SENIAT', 'Suministros Operativos', true),
  acc('5.2.03.001', 'Honorarios Profesionales Contables y Auditoría', 'Honorarios y Tecnología', true),
  acc('5.2.03.002', 'Honorarios Legales y Gestoría Permisos', 'Honorarios y Tecnología', true),
  acc('5.2.03.003', 'Suscripciones Software POS, Hosting y Sistemas', 'Honorarios y Tecnología', true),
  acc('5.2.03.004', 'Publicidad Digital, Meta Ads e Influencers', 'Mercadeo y Ventas', true, 'Marketing'),
  acc('5.2.03.005', 'Diseño Gráfico, Impresión Menú y Material POP', 'Mercadeo y Ventas', true),
  acc('5.2.03.006', 'Comisiones y Fletes Pagados a Motorizados Delivery', 'Mercadeo y Ventas', true),
  acc('5.2.04.001', 'Impuesto Municipal a las Actividades Económicas', 'Tributos y Tasas', true, 'Impuestos'),
  acc('5.2.04.002', 'IVA Costo / Sin Derecho a Crédito Fiscal', 'Tributos y Tasas', true),
  acc('5.2.04.003', 'IGTF 3% Pagado a Proveedores / Bancos', 'Tributos y Tasas', true),
  acc('5.2.04.004', 'Tasas Municipales, Bomberos, Sanidad y Licores', 'Tributos y Tasas', true),
  acc('5.2.04.005', 'Multas, Sanciones y Recargos Fiscales (No Deducibles)', 'Tributos y Tasas', true),
  acc('5.2.05.001', 'Comisiones Bancarias Nacionales y Puntos de Venta', 'Gastos Financieros', true),
  acc('5.2.05.002', 'Comisiones Zelle, Transferencias Internacionales y Pasarelas', 'Gastos Financieros', true),
  acc('5.2.05.003', 'Intereses sobre Préstamos y Financiamientos', 'Gastos Financieros', true),
  acc('5.2.05.004', 'Pérdida en Cambio de Divisas', 'Gastos Financieros', true),
  acc('5.2.06.001', 'Depreciación Equipos de Cocina y Refrigeración', 'Depreciaciones y Amortizaciones', true),
  acc('5.2.06.002', 'Depreciación Mobiliario, Computación y POS', 'Depreciaciones y Amortizaciones', true),
  acc('5.2.06.003', 'Amortización Mejoras a Local Arrendado', 'Depreciaciones y Amortizaciones', true),
  acc('5.2.07.001', 'Gastos Generales y Otros Egresos Operativos', 'Otros Egresos', true, 'Otros'),
  acc('5.2.07.002', 'Pólizas de Seguro Comercial y Responsabilidad', 'Otros Egresos', true),

  // ================= CLASE 6: AJUSTE POR INFLACIÓN (8 cuentas) =================
  acc('6.1.01.001', 'Ajuste por Inflación de Inventarios (API)', 'Reexpresión de Activos No Monetarios', true),
  acc('6.1.01.002', 'Ajuste por Inflación Propiedad, Planta y Equipo', 'Reexpresión de Activos No Monetarios', true),
  acc('6.1.01.003', 'Ajuste por Inflación Depreciación Acumulada', 'Reexpresión de Activos No Monetarios', true),
  acc('6.1.02.001', 'Actualización del Patrimonio Neto Fiscal', 'Reexpresión Patrimonial', true),
  acc('6.1.03.001', 'Resultado por Exposición a la Inflación (REI / REME)', 'Resultado Monetario del Ejercicio', true),
  acc('6.1.03.002', 'Ganancia o Pérdida Monetaria del Período', 'Resultado Monetario del Ejercicio', true),
  acc('6.1.03.003', 'Ajuste Regular por Inflación Fiscal (RAR)', 'Ajuste Fiscal ISLR', true),
  acc('6.1.03.004', 'Diferencial Cambiario Realizado y No Realizado (NIC 21)', 'Ajuste Cambiario', true)
];

export const CATEGORY_TO_VALERY_CODE: Record<string, string> = {
  'Ventas de Restaurante': '4.1.01.001',
  'Cobro de Crédito': '4.2.01.002',
  'Otros Ingresos': '4.2.01.001',
  'Insumos': '5.1.01.001',
  'Mermas y Desperdicios': '5.1.02.002',
  'Nómina': '5.2.01.002',
  'Alquiler': '5.2.02.001',
  'Servicios': '5.2.02.003',
  'Marketing': '5.2.03.004',
  'Impuestos': '5.2.04.001',
  'Otros': '5.2.07.001'
};

export function resolveValeryAccountForCategory(
  category: string,
  type: 'income' | 'expense',
  accounts: ValeryAccount[] = DEFAULT_VALERY_CHART_OF_ACCOUNTS
): ValeryAccount {
  const mappedCode = CATEGORY_TO_VALERY_CODE[category];
  if (mappedCode) {
    const found = accounts.find(a => a.code === mappedCode);
    if (found) return found;
  }
  const byCategory = accounts.find(
    a => a.ledgerCategory && a.ledgerCategory.toLowerCase() === (category || '').toLowerCase()
  );
  if (byCategory) return byCategory;
  const fallbackCode = type === 'income' ? '4.1.01.001' : '5.2.07.001';
  return accounts.find(a => a.code === fallbackCode) || accounts[0];
}

export function resolveTreasuryValeryCode(paymentMethod: string): { code: string; name: string } {
  const m = (paymentMethod || '').toLowerCase();
  if (m === 'cash' || m === 'divisa') return { code: '1.1.01.003', name: 'Caja Divisas USD Efectivo' };
  if (m === 'pesos_cop' || m === 'cop' || m === 'efectivo_cop' || m === 'pesos') {
    return { code: '1.1.01.004', name: 'Caja Divisas Pesos Colombianos (COP)' };
  }
  if (m === 'zelle') return { code: '1.1.03.002', name: 'Zelle / Banco Extranjero USD' };
  if (m === 'pagomovil' || m === 'pago_movil') return { code: '1.1.02.007', name: 'Pago Móvil por Conciliar' };
  if (m === 'card' || m === 'punto') return { code: '1.1.02.006', name: 'Punto de Venta Nacional por Liquidar' };
  if (m === 'bank_transfer' || m === 'transferencia') return { code: '1.1.02.001', name: 'Banco Banesco Cta. Corriente Bs.' };
  return { code: '1.1.01.001', name: 'Caja Principal Bolívares' };
}

/**
 * Importador tolerante de listados CSV / TSV / texto plano exportado desde Valery o Excel.
 * Acepta formatos como:
 *   1.1.01.001;Caja Principal;Activo;Deudora
 *   1.1.01.001,Caja Principal
 *   1.1.01.001\tCaja Principal
 */
export function parseValeryAccountsImport(rawText: string): ValeryAccount[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const parsed: ValeryAccount[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const cols = line.split(sep).map(c => c.replace(/^["']|["']$/g, '').trim());
    if (cols.length < 2) continue;

    const code = cols[0];
    const name = cols[1];
    // Skip header rows
    if (!code || !/^[1-6]/.test(code) || /codigo|cuenta/i.test(code)) continue;
    if (!name || seen.has(code)) continue;
    seen.add(code);

    const accountClass = clsOf(code);
    const natureRaw = (cols[3] || '').toLowerCase();
    const nature: 'Deudora' | 'Acreedora' =
      natureRaw.includes('acre') ? 'Acreedora' : natureRaw.includes('deud') ? 'Deudora' : natureOf(accountClass);
    const groupLabel = cols[2] || VALERY_CLASS_LABELS[accountClass];

    parsed.push({
      code,
      name,
      accountClass,
      nature,
      groupLabel,
      isMovement: true
    });
  }

  return parsed;
}
