export const APP_VERSION = "v1.3.7";
export type Role = 'admin' | 'waiter' | 'cook' | 'client' | 'finance' | 'delivery';
export type TableStatus = 'free' | 'occupied' | 'waiting_bill';
export type OrderStatus = 'pending' | 'preparing' | 'ready' | 'delivered' | 'enviado';
export type SessionStatus = 'active' | 'closed';

export interface User {
  id: string;
  name: string;
  role: Role;
  pin: string;
  email?: string;
  phone?: string;
  employeeId?: string;
  isAvailable?: boolean;
}

export interface Table {
  id: string;
  number: number | string;
  status: TableStatus;
  x?: number;
  y?: number;
  capacity?: number;
}

export interface DeliveryZone {
  id: string;
  name: string;
  priceUSD: number;
  estimatedTime?: string;
  coveredAreas?: string;
}

export interface Session {
  id: string;
  tableId: string;
  tableNumber?: number | string;
  tableName?: string;
  createdAt?: string;
  waiterName?: string;
  startTime: string;
  status: SessionStatus;
  totalAmount: number;
  totalUSD?: number;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentReference?: string;
  paymentReceiptImage?: string;
  payment?: any;
  pendingPayment?: any;
  type?: 'dine-in' | 'delivery' | 'pickup' | 'takeout';
  deliveryType?: 'delivery' | 'pickup';
  customerName?: string;
  customerPhone?: string;
  customerCedula?: string;
  customerAddress?: string;
  deliveryZoneId?: string;
  deliveryZoneName?: string;
  deliveryFee?: number;
  deliveryReference?: string;
  whatsappLocation?: string;
  accounts?: { id: string; name: string; status?: 'active' | 'paid' }[];
  tipAmount?: number;
  tipPercent?: number;
  clientId?: string;
  rejectionReason?: string;
  couponCode?: string;
  couponDiscountUSD?: number;
  orderNumber?: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedDriverPhone?: string;
  deliveryStatus?: 'unassigned' | 'assigned' | 'in_transit' | 'delivered';
  deliveryDispatchedAt?: string;
  deliveryDeliveredAt?: string;
  driverCollectedAmount?: number;
  driverCollectedMethod?: 'cash_usd' | 'cash_bs' | 'pago_movil' | 'already_paid';
  driverCollectedRef?: string;
  driverSettledWithCashier?: boolean;
  driverSettledAt?: string;
}

export interface Account {
  id: string;
  sessionId: string;
  label: string;
}

export type CourseType = 'starter' | 'main' | 'dessert' | 'beverage';
export type CourseStatus = 'hold' | 'fired';

export interface ExtraOption {
  name: string;
  price: number;
  ingredientId?: string;
  quantity?: number;
}

export interface CustomDishOption {
  id: string;
  name: string;
  price: number; // added price, 0 for included
  ingredientId?: string;
  quantity?: number;
}

export interface CustomDishGroup {
  id: string;
  name: string; // e.g. "Proteínas", "Bases", "Salsas"
  min: number; // e.g. 1 or 2
  max: number; // e.g. 2
  options: CustomDishOption[];
}

export interface SelectedCustomOption {
  groupId: string;
  groupName: string;
  optionId: string;
  name: string;
  price: number;
  ingredientId?: string;
  quantity?: number;
}

export interface MenuItemVariant {
  id: string;
  name: string; // e.g. "15 cm", "30 cm", "Mediano", "Grande", "Con Camarón", "Con Pollo"
  price: number;
  recipe?: { ingredientId: string; quantity: number }[];
  recipeMode?: 'replace' | 'add';
}

export interface OrderItem {
  id: string;
  accountId: string;
  menuItemId: string;
  quantity: number;
  status: OrderStatus;
  timestamp: string;
  note?: string;
  course?: CourseType;
  courseStatus?: CourseStatus;
  seatNumber?: number;
  extras?: ExtraOption[];
  customOptions?: SelectedCustomOption[];
  variantId?: string;
  variantName?: string;
  variantPrice?: number;
  excludedIngredientIds?: string[];
  inventoryDeducted?: boolean;
  // Extended info for UI
  menuItem?: MenuItem;
}

export interface MenuItem {
  id: string;
  name: string;
  price: number;
  category: string;
  image: string;
  description?: string;
  recipe?: { ingredientId: string; quantity: number }[];
  scheduleType?: 'always' | 'breakfast' | 'lunch' | 'dinner' | 'custom';
  availableFrom?: string;
  availableTo?: string;
  alerts?: string[];
  course?: CourseType;
  is86ed?: boolean;
  extras?: ExtraOption[];
  variants?: MenuItemVariant[];
  isCustomizable?: boolean;
  customGroups?: CustomDishGroup[];
  preparationTime?: number;
  isCombo?: boolean;
  comboItems?: {
    menuItemId: string;
    name: string;
    price: number;
    quantity: number;
    category?: string;
  }[];
}

export interface Ingredient {
  id: string;
  name: string;
  unit: string;
  stock: number;
  minStock: number;
  cost?: number;
  purchaseUnit?: string;
  conversionFactor?: number;
  yieldSamplePurchaseQty?: number;
  yieldSampleRecipeQty?: number;
  isPrepared?: boolean;
  yieldQty?: number;
  recipe?: { ingredientId: string; quantity: number }[];
}

export interface IngredientProduction {
  id: string;
  preparedIngredientId: string;
  preparedIngredientName: string;
  unit: string;
  batches: number;
  producedQty: number;
  totalCost: number;
  unitCost: number;
  consumedIngredients: {
    ingredientId: string;
    ingredientName: string;
    unit: string;
    quantity: number;
    unitCost: number;
  }[];
  note?: string;
  timestamp: string;
}

export type InventoryKardexMovementType =
  | 'sale'
  | 'sale_reversal'
  | 'purchase'
  | 'waste'
  | 'waste_reversal'
  | 'production_consume'
  | 'production_output'
  | 'production_reversal'
  | 'adjustment';

export interface InventoryKardexMovement {
  id: string;
  ingredientId: string;
  ingredientName: string;
  unit: string;
  type: InventoryKardexMovementType;
  quantityDelta: number;
  previousStock: number;
  newStock: number;
  unitCost: number;
  totalCost: number;
  referenceLabel: string;
  note?: string;
  menuItemId?: string;
  menuItemName?: string;
  sessionId?: string;
  source?: string;
  timestamp: string;
}

export interface Client {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  cedula?: string;
  correo?: string;
  email?: string;
  debt?: number;
  creditBalance?: number;
  lastCreditMovementAt?: string;
  sentiment?: 'happy' | 'neutral' | 'sad';
  notes?: string;
  createdAt?: string;
  totalSpent?: number;
  totalOrders?: number;
}

export interface Transaction {
  id: string;
  sessionId: string;
  amount: number;
  method: string;
  timestamp: string;
  tipAmount?: number;
  rating?: number;
  feedbackComment?: string;
  currency?: string;
  amountCOP?: number;
  copRateUsed?: number;
  receivedFinanceAccountId?: string;
  receivedFinanceAccountName?: string;
  changeFinanceAccountId?: string;
  changeFinanceAccountName?: string;
  changePaymentMethodId?: string;
  changePaymentMethodName?: string;
  abonoClientId?: string;
  abonoAmountUSD?: number;
}

export interface Promotion {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  badge: string;
  image: string;
  actionText?: string;
  filterCategory?: string;
  filterQuery?: string;
  accentColor?: string;
  badgeBg?: string;
  badgeText?: string;
}

export interface CustomerFeedback {
  id?: string;
  orderId?: string;
  sessionId?: string;
  tableName?: string;
  customerName?: string;
  rating: number; // 1 to 5 stars
  tags: string[];
  comment?: string;
  timestamp: string;
}

export type CurrencyCode = 'USD' | 'EUR' | 'USDT';

export interface ExchangeRateInfo {
  code: CurrencyCode;
  name: string;
  symbol: string;
  rate: number; // Tasa en Bolívares (VES)
  source: string;
  lastUpdated?: string;
}

export interface AppCurrencyRates {
  USD: ExchangeRateInfo;
  EUR: ExchangeRateInfo;
  USDT: ExchangeRateInfo;
}

export interface PaymentMethodItem {
  id: string;
  name: string;
  type: 'pago_movil' | 'punto' | 'zelle' | 'divisa' | 'credito' | 'pesos_cop' | 'custom';
  currency: 'USD' | 'Bs' | 'EUR' | 'USDT' | 'COP' | 'any';
  enabled: boolean;
  requiresReference: boolean;
  details?: {
    bank?: string;
    phone?: string;
    idNumber?: string;
    email?: string;
    accountHolder?: string;
    notes?: string;
  };
}

export interface Coupon {
  id: string;
  code: string;
  title: string;
  description?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  minSpend?: number;
  maxDiscount?: number;
  usageLimit?: number | null;
  usedCount: number;
  perUserLimit?: number;
  expiresAt?: string;
  startsAt?: string;
  status: 'active' | 'paused' | 'expired';
  applicableChannel?: 'all' | 'delivery' | 'dine-in';
  createdAt: string;
}

export interface FlashDeal {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  badge: string;
  image?: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  appliesTo: 'all' | 'category' | 'items';
  targetCategory?: string;
  targetItemIds?: string[];
  startsAt: string;
  endsAt: string;
  status: 'active' | 'scheduled' | 'expired' | 'paused';
  createdAt: string;
}

