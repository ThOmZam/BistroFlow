import React, { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, doc, updateDoc, addDoc, writeBatch, deleteDoc, deleteField } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import CurrencySelector from '../components/CurrencySelector';
import NumericInput from '../components/NumericInput';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';
import { Ingredient, MenuItem, ExtraOption, MenuItemVariant } from '../types';
import { PAYMENT_METHOD_DEFINITIONS } from '../lib/financeAccounts';
import { motion, AnimatePresence } from 'motion/react';
import { playClickSound, playSuccessSound, playErrorSound } from '../lib/audio';
import { 
  Plus, 
  AlertTriangle, 
  RefreshCw, 
  Database, 
  Trash2, 
  Edit, 
  DollarSign, 
  ClipboardList, 
  TrendingUp, 
  Percent, 
  Save, 
  X, 
  Eye, 
  PackageCheck,
  TrendingDown,
  ShoppingBag,
  Search,
  Filter,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  UtensilsCrossed,
  Tag,
  Sparkles,
  Layers,
  FlaskConical,
  Check,
  Clock,
  Image as ImageIcon,
  ChevronDown,
  ChevronUp,
  Package,
  Link2,
  List,
  LayoutGrid,
  SlidersHorizontal,
  Minus
} from 'lucide-react';

interface IngredientWithCost extends Ingredient {
  cost?: number; // Cost per unit in active currency
}

export default function InventoryView() {
  const { menu } = useRestaurantData();
  const { 
    activeCurrency, 
    currentRateBs, 
    currencySymbol, 
    formatPrice, 
    formatActive, 
    formatBs, 
    formatWithBs,
    toBolivares 
  } = useCurrency();
  const exchangeRate = currentRateBs || 874.73;
  const [ingredients, setIngredients] = useState<IngredientWithCost[]>([]);
  const [activeTab, setActiveTab] = useState<'menu' | 'stock' | 'recipes' | 'purchases' | 'waste'>('menu');
  const [isSeeding, setIsSeeding] = useState(false);

  // --- MENU MANAGEMENT STATES ---
  const [menuSearchTerm, setMenuSearchTerm] = useState('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('all');
  const [menuViewMode, setMenuViewMode] = useState<'list' | 'cards'>('list');
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>([]);
  const [isBulkEditing, setIsBulkEditing] = useState(false);
  const [isApplyingBulk, setIsApplyingBulk] = useState(false);
  const [bulkCategoryEnabled, setBulkCategoryEnabled] = useState(false);
  const [bulkCategoryValue, setBulkCategoryValue] = useState('');
  const [bulkCustomCategory, setBulkCustomCategory] = useState('');
  const [bulkPriceEnabled, setBulkPriceEnabled] = useState(false);
  const [bulkPriceMode, setBulkPriceMode] = useState<'percent' | 'fixed_delta' | 'set'>('percent');
  const [bulkPriceValue, setBulkPriceValue] = useState('');
  const [bulkExtraEnabled, setBulkExtraEnabled] = useState(false);
  const [bulkExtraName, setBulkExtraName] = useState('');
  const [bulkExtraPrice, setBulkExtraPrice] = useState('');
  const [bulkExtraIngId, setBulkExtraIngId] = useState('');
  const [bulkExtraIngQty, setBulkExtraIngQty] = useState('1');
  const [bulkPrepEnabled, setBulkPrepEnabled] = useState(false);
  const [bulkPrepTime, setBulkPrepTime] = useState('12');
  const [bulkScheduleEnabled, setBulkScheduleEnabled] = useState(false);
  const [bulkScheduleType, setBulkScheduleType] = useState<'always' | 'breakfast' | 'lunch' | 'dinner' | 'custom'>('always');
  const [bulkAvailableFrom, setBulkAvailableFrom] = useState('08:00');
  const [bulkAvailableTo, setBulkAvailableTo] = useState('22:00');
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [isCreatingDish, setIsCreatingDish] = useState(false);
  const [isSavingDish, setIsSavingDish] = useState(false);
  const [dishForm, setDishForm] = useState<{
    name: string;
    price: number;
    category: string;
    description: string;
    image: string;
    preparationTime: number | '';
    scheduleType: 'always' | 'breakfast' | 'lunch' | 'dinner' | 'custom';
    availableFrom: string;
    availableTo: string;
    alerts: string[];
    recipe: { ingredientId: string; quantity: number }[];
    variants: MenuItemVariant[];
    extras: ExtraOption[];
  }>({
    name: '',
    price: 0,
    category: 'Hamburguesas & Sandwiches',
    description: '',
    image: '',
    preparationTime: 12,
    scheduleType: 'always',
    availableFrom: '08:00',
    availableTo: '22:00',
    alerts: [],
    recipe: [],
    variants: [],
    extras: []
  });

  // Sub-form & UI states for dish modal (tabs, progressive disclosure, recipe, variants, extras)
  const [dishModalTab, setDishModalTab] = useState<'general' | 'variants' | 'extras' | 'recipe'>('general');
  const [showGeneralAdvanced, setShowGeneralAdvanced] = useState(false);
  const [showImageUrlInput, setShowImageUrlInput] = useState(false);
  const [expandedVariantStockIdx, setExpandedVariantStockIdx] = useState<number | null>(null);
  const [expandedExtraStockIdx, setExpandedExtraStockIdx] = useState<number | null>(null);
  const [extraLinkStock, setExtraLinkStock] = useState(false);
  const [dishRecipeIngId, setDishRecipeIngId] = useState('');
  const [dishRecipeQty, setDishRecipeQty] = useState('1');
  const [variantFormName, setVariantFormName] = useState('');
  const [variantFormPrice, setVariantFormPrice] = useState('');
  const [variantFormIngId, setVariantFormIngId] = useState('');
  const [variantFormQty, setVariantFormQty] = useState('1');
  const [extraFormIngId, setExtraFormIngId] = useState('');
  const [extraFormName, setExtraFormName] = useState('');
  const [extraFormPrice, setExtraFormPrice] = useState('');
  const [extraFormQty, setExtraFormQty] = useState('1');

  // Combo Modal state
  const [isCreatingCombo, setIsCreatingCombo] = useState(false);
  const [editingComboId, setEditingComboId] = useState<string | null>(null);
  const [comboForm, setComboForm] = useState<{
    name: string;
    price: number | '';
    description: string;
    image: string;
    items: {
      menuItemId: string;
      name: string;
      price: number;
      quantity: number;
    }[];
  }>({
    name: '',
    price: '',
    description: '',
    image: '',
    items: []
  });
  const [selectedMenuIdToAdd, setSelectedMenuIdToAdd] = useState('');
  const [selectedQtyToAdd, setSelectedQtyToAdd] = useState<number>(1);

  // --- STOCK STATES ---
  const [editingIng, setEditingIng] = useState<IngredientWithCost | null>(null);
  const [isCreatingIng, setIsCreatingIng] = useState(false);
  const [isSavingIng, setIsSavingIng] = useState(false);
  const [ingForm, setIngForm] = useState<{
    name: string;
    unit: string;
    stock: number;
    minStock: number;
    cost: number;
    hasConversion: boolean;
    purchaseUnit: string;
    samplePurchaseQty: number;
    sampleRecipeQty: number;
    stockEntryUnit: 'purchase' | 'recipe';
    costEntryMode: 'per_purchase' | 'per_recipe' | 'total_stock';
    registerAsExpense: boolean;
    expensePaymentMethod: string;
  }>({
    name: '',
    unit: 'und',
    stock: 0,
    minStock: 5,
    cost: 0,
    hasConversion: false,
    purchaseUnit: 'kg',
    samplePurchaseQty: 1,
    sampleRecipeQty: 10,
    stockEntryUnit: 'recipe',
    costEntryMode: 'per_recipe',
    registerAsExpense: false,
    expensePaymentMethod: 'cash'
  });

  // --- RECIPE STATES ---
  const [selectedRecipeItem, setSelectedRecipeItem] = useState<MenuItem | null>(null);
  const [recipeIngredients, setRecipeIngredients] = useState<{ ingredientId: string; quantity: number }[]>([]);
  const [newRecipeIngId, setNewRecipeIngId] = useState('');
  const [newRecipeQty, setNewRecipeQty] = useState('');
  const [isSavingRecipe, setIsSavingRecipe] = useState(false);

  // --- PURCHASE STATES ---
  const [purchaseIngId, setPurchaseIngId] = useState('');
  const [purchaseQty, setPurchaseQty] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [purchaseMinStock, setPurchaseMinStock] = useState<string>('');
  const [purchaseUnitMode, setPurchaseUnitMode] = useState<'purchase' | 'recipe'>('recipe');
  const [purchasePaymentMethod, setPurchasePaymentMethod] = useState<string>('cash');
  const [isSubmittingPurchase, setIsSubmittingPurchase] = useState(false);

  // --- WASTE STATES ---
  const [wasteIngId, setWasteIngId] = useState('');
  const [wasteQty, setWasteQty] = useState('');
  const [wasteReason, setWasteReason] = useState('Dañado/Vencido');
  const [wasteNote, setWasteNote] = useState('');
  const [isSubmittingWaste, setIsSubmittingWaste] = useState(false);
  const [wastes, setWastes] = useState<any[]>([]);

  // Search & Filter for Insumos (Stock)
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | 'critical' | 'optimal'>('all');
  const [sortBy, setSortBy] = useState<'name' | 'stock' | 'cost' | 'status'>('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  // Search & Filter for Recetas
  const [recipeSearchTerm, setRecipeSearchTerm] = useState('');
  const [recipeCategoryFilter, setRecipeCategoryFilter] = useState<string>('all');

  useEffect(() => {
    return onSnapshot(collection(db, 'inventory_wastes'), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      list.sort((a: any, b: any) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() || 0 : 0;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() || 0 : 0;
        return timeB - timeA;
      });
      setWastes(list);
    });
  }, []);

  useEffect(() => {
    if (purchaseIngId) {
      const selected = ingredients.find(i => i.id === purchaseIngId);
      if (selected) {
        setPurchaseMinStock(selected.minStock.toString());
        const hasConv = Boolean(selected.purchaseUnit && selected.conversionFactor && selected.conversionFactor > 0);
        setPurchaseUnitMode(hasConv ? 'purchase' : 'recipe');
      }
    } else {
      setPurchaseMinStock('');
      setPurchaseUnitMode('recipe');
    }
  }, [purchaseIngId, ingredients]);

  useEffect(() => {
    return onSnapshot(collection(db, 'inventory'), (snap) => {
      setIngredients(snap.docs.map(d => ({ ...d.data(), id: d.id } as IngredientWithCost)));
    });
  }, []);

  const seedData = async () => {
    setIsSeeding(true);
    try {
      const batch = writeBatch(db);
      const ingItems = [
        { name: 'Pan de Hamburguesa', unit: 'und', stock: 100, minStock: 20, cost: 0.40 },
        { name: 'Carne de Res (150g)', unit: 'und', stock: 50, minStock: 10, cost: 2.20 },
        { name: 'Queso Cheddar', unit: 'und', stock: 200, minStock: 50, cost: 0.15 },
        { name: 'Salsa Bistro', unit: 'ml', stock: 5000, minStock: 1000, cost: 0.002 },
        { name: 'Papas Congeladas', unit: 'kg', stock: 40, minStock: 5, cost: 1.80 },
        { name: 'Tomate Fresco', unit: 'kg', stock: 15, minStock: 3, cost: 1.20 },
        { name: 'Lechuga', unit: 'und', stock: 12, minStock: 3, cost: 0.80 },
      ];

      for (const item of ingItems) {
        const ref = doc(collection(db, 'inventory'));
        batch.set(ref, item);
      }

      await batch.commit();
      playSuccessSound();
      alert('¡Insumos inicializados correctamente con costos demo!');
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error al seedear data');
    }
    setIsSeeding(false);
  };

  // --- DISH & COMBO ACTIONS ---
  const resetDishSubForms = () => {
    setDishModalTab('general');
    setShowGeneralAdvanced(false);
    setShowImageUrlInput(false);
    setExpandedVariantStockIdx(null);
    setExpandedExtraStockIdx(null);
    setExtraLinkStock(false);
    setDishRecipeIngId('');
    setDishRecipeQty('1');
    setVariantFormName('');
    setVariantFormPrice('');
    setVariantFormIngId('');
    setVariantFormQty('1');
    setExtraFormIngId('');
    setExtraFormName('');
    setExtraFormPrice('');
    setExtraFormQty('1');
  };

  const handleOpenCreateDish = () => {
    setEditingDish(null);
    setIsCreatingDish(true);
    resetDishSubForms();
    setDishForm({
      name: '',
      price: 0,
      category: 'Hamburguesas & Sandwiches',
      description: '',
      image: '',
      preparationTime: 12,
      scheduleType: 'always',
      availableFrom: '08:00',
      availableTo: '22:00',
      alerts: [],
      recipe: [],
      variants: [],
      extras: []
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditDish = (item: MenuItem) => {
    if (item.isCombo || item.category === 'Combos & Promos') {
      setEditingComboId(item.id);
      setIsCreatingCombo(true);
      setComboForm({
        name: item.name,
        price: item.price,
        description: item.description || '',
        image: item.image || '',
        items: item.comboItems || []
      });
      return;
    }
    setEditingDish(item);
    setIsCreatingDish(false);
    resetDishSubForms();
    setShowGeneralAdvanced(
      (item.scheduleType && item.scheduleType !== 'always') || (item.alerts && item.alerts.length > 0) || false
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setDishForm({
      name: item.name,
      price: item.price,
      category: item.category || 'Hamburguesas & Sandwiches',
      description: item.description || '',
      image: item.image || '',
      preparationTime: item.preparationTime ?? 12,
      scheduleType: item.scheduleType || 'always',
      availableFrom: item.availableFrom || '08:00',
      availableTo: item.availableTo || '22:00',
      alerts: item.alerts || [],
      recipe: item.recipe || [],
      variants: item.variants || [],
      extras: item.extras || []
    });
  };

  const handleSaveDish = async () => {
    if (isSavingDish) return;
    if (!dishForm.name.trim()) return;
    setIsSavingDish(true);
    try {
      const payload = {
        name: dishForm.name.trim(),
        price: Number(dishForm.price) || 0,
        category: dishForm.category.trim() || 'General',
        description: dishForm.description.trim(),
        image: dishForm.image.trim() || 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&q=80&w=600',
        preparationTime: dishForm.preparationTime !== '' ? Number(dishForm.preparationTime) : 12,
        scheduleType: dishForm.scheduleType || 'always',
        availableFrom: dishForm.scheduleType === 'custom' ? dishForm.availableFrom : '',
        availableTo: dishForm.scheduleType === 'custom' ? dishForm.availableTo : '',
        alerts: dishForm.alerts || [],
        recipe: dishForm.recipe || [],
        variants: dishForm.variants || [],
        extras: dishForm.extras || []
      };

      if (isCreatingDish) {
        await addDoc(collection(db, 'menu'), payload);
      } else if (editingDish) {
        await updateDoc(doc(db, 'menu', editingDish.id), payload);
      }
      playSuccessSound();
      setIsCreatingDish(false);
      setEditingDish(null);
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error guardando el plato');
    } finally {
      setIsSavingDish(false);
    }
  };

  const handleDeleteDish = async (id: string) => {
    if (confirm('¿Estás seguro de eliminar este plato del menú?')) {
      try {
        await deleteDoc(doc(db, 'menu', id));
        setSelectedMenuIds(prev => prev.filter(itemId => itemId !== id));
        playSuccessSound();
      } catch (err) {
        playErrorSound();
        alert('Error eliminando plato');
      }
    }
  };

  const handleSaveCombo = async () => {
    if (!comboForm.name.trim()) return;
    const finalPrice = typeof comboForm.price === 'number' ? comboForm.price : parseFloat(String(comboForm.price)) || 0;
    if (finalPrice <= 0 || comboForm.items.length === 0) {
      alert('Ingresa un nombre, precio válido e incluye al menos un plato en el combo.');
      return;
    }

    try {
      const aggregatedRecipe: { ingredientId: string; quantity: number }[] = [];
      const itemNamesWithQty: string[] = [];

      comboForm.items.forEach(ci => {
        const menuItem = menu.find(m => m.id === ci.menuItemId);
        itemNamesWithQty.push(`${ci.quantity > 1 ? `${ci.quantity}x ` : ''}${ci.name}`);

        if (menuItem && menuItem.recipe && Array.isArray(menuItem.recipe)) {
          menuItem.recipe.forEach(r => {
            const qtyNeeded = r.quantity * (ci.quantity || 1);
            const existing = aggregatedRecipe.find(ar => ar.ingredientId === r.ingredientId);
            if (existing) {
              existing.quantity += qtyNeeded;
            } else {
              aggregatedRecipe.push({ ingredientId: r.ingredientId, quantity: qtyNeeded });
            }
          });
        }
      });

      const payload = {
        name: comboForm.name.trim(),
        price: finalPrice,
        category: 'Combos & Promos',
        image: comboForm.image || 'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&q=80&w=600',
        description: comboForm.description || `Combo con: ${itemNamesWithQty.join(', ')}`,
        recipe: aggregatedRecipe,
        scheduleType: 'always',
        alerts: itemNamesWithQty,
        preparationTime: 15,
        isCombo: true,
        comboItems: comboForm.items
      };

      if (editingComboId) {
        await updateDoc(doc(db, 'menu', editingComboId), payload);
      } else {
        await addDoc(collection(db, 'menu'), payload);
      }

      playSuccessSound();
      setIsCreatingCombo(false);
      setEditingComboId(null);
      setSelectedMenuIds([]);
      setComboForm({ name: '', price: '', description: '', image: '', items: [] });
    } catch (err) {
      console.error(err);
      playErrorSound();
    }
  };

  // --- MULTI-SELECT & BULK ACTIONS ---
  const selectedMenuItems = menu.filter((m) => selectedMenuIds.includes(m.id));
  const selectedNonComboItems = selectedMenuItems.filter((m) => !m.isCombo && m.category !== 'Combos & Promos');

  const toggleSelectMenuItem = (id: string) => {
    playClickSound();
    setSelectedMenuIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const computeBulkNewPrice = (oldPrice: number) => {
    const val = parseFloat(bulkPriceValue);
    if (isNaN(val)) return oldPrice;
    if (bulkPriceMode === 'set') return Math.max(0.01, Math.round(val * 100) / 100);
    if (bulkPriceMode === 'fixed_delta') return Math.max(0.01, Math.round((oldPrice + val) * 100) / 100);
    return Math.max(0.01, Math.round(oldPrice * (1 + val / 100) * 100) / 100);
  };

  const handleCreateComboFromSelected = () => {
    if (selectedNonComboItems.length === 0) {
      alert('Selecciona al menos un plato individual (que no sea combo) para armar un combo.');
      return;
    }
    playClickSound();
    const items = selectedNonComboItems.map((m) => ({
      menuItemId: m.id,
      name: m.name,
      price: m.price,
      quantity: 1
    }));
    const regularSum = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
    const suggestedPrice =
      items.length >= 2
        ? Math.max(0.5, Math.round(regularSum * 0.9 * 100) / 100)
        : Math.round(regularSum * 100) / 100;
    const suggestedName =
      items.length === 1
        ? `Combo ${items[0].name}`
        : items.length === 2
          ? `Combo ${items[0].name} + ${items[1].name}`
          : `Combo ${items[0].name} + ${items[1].name} (+${items.length - 2})`;
    const firstWithImage = selectedNonComboItems.find((m) => Boolean(m.image));

    setEditingComboId(null);
    setComboForm({
      name: suggestedName,
      price: suggestedPrice,
      description: `Combo especial con: ${items.map((i) => i.name).join(', ')}`,
      image: firstWithImage?.image || '',
      items
    });
    setIsCreatingCombo(true);
  };

  const handleOpenBulkEdit = () => {
    if (selectedMenuItems.length === 0) return;
    playClickSound();
    setBulkCategoryEnabled(false);
    setBulkCategoryValue(menuCategories[0] || 'Hamburguesas & Sandwiches');
    setBulkCustomCategory('');
    setBulkPriceEnabled(false);
    setBulkPriceMode('percent');
    setBulkPriceValue('');
    setBulkExtraEnabled(false);
    setBulkExtraName('');
    setBulkExtraPrice('');
    setBulkExtraIngId('');
    setBulkExtraIngQty('1');
    setBulkPrepEnabled(false);
    setBulkPrepTime('12');
    setBulkScheduleEnabled(false);
    setBulkScheduleType('always');
    setBulkAvailableFrom('08:00');
    setBulkAvailableTo('22:00');
    setIsBulkEditing(true);
  };

  const handleApplyBulkEdit = async () => {
    if (selectedMenuItems.length === 0) return;
    const hasAnyChange =
      bulkCategoryEnabled ||
      bulkPriceEnabled ||
      bulkExtraEnabled ||
      bulkPrepEnabled ||
      bulkScheduleEnabled;

    if (!hasAnyChange) {
      alert('Activa al menos una propiedad para modificar en lote.');
      return;
    }

    const resolvedCategory =
      bulkCategoryValue === '__custom__' ? bulkCustomCategory.trim() : bulkCategoryValue;
    if (bulkCategoryEnabled && !resolvedCategory) {
      alert('Indica la categoría destino.');
      return;
    }

    if (bulkPriceEnabled && (bulkPriceValue.trim() === '' || isNaN(parseFloat(bulkPriceValue)))) {
      alert('Indica un valor numérico válido para el ajuste de precio.');
      return;
    }

    if (bulkExtraEnabled && !bulkExtraName.trim()) {
      alert('Indica el nombre del extra a agregar.');
      return;
    }

    setIsApplyingBulk(true);
    try {
      const batch = writeBatch(db);
      const extraPriceNum = Math.max(0, parseFloat(bulkExtraPrice) || 0);
      const extraQtyNum = Math.max(0.01, parseFloat(bulkExtraIngQty) || 1);

      selectedMenuItems.forEach((item) => {
        const updates: Record<string, any> = {};

        if (bulkCategoryEnabled && resolvedCategory) {
          updates.category = resolvedCategory;
        }

        if (bulkPriceEnabled) {
          updates.price = computeBulkNewPrice(item.price);
        }

        if (bulkPrepEnabled) {
          updates.preparationTime = Math.max(1, Number(bulkPrepTime) || 12);
        }

        if (bulkScheduleEnabled) {
          updates.scheduleType = bulkScheduleType;
          if (bulkScheduleType === 'custom') {
            updates.availableFrom = bulkAvailableFrom;
            updates.availableTo = bulkAvailableTo;
          }
        }

        if (bulkExtraEnabled && bulkExtraName.trim()) {
          const existingExtras: ExtraOption[] = Array.isArray(item.extras) ? [...item.extras] : [];
          const normalizedNew = bulkExtraName.trim().toLowerCase();
          const alreadyExists = existingExtras.some(
            (e) => e.name.trim().toLowerCase() === normalizedNew
          );
          if (!alreadyExists) {
            const newExtra: ExtraOption = {
              name: bulkExtraName.trim(),
              price: extraPriceNum,
              ...(bulkExtraIngId ? { ingredientId: bulkExtraIngId, quantity: extraQtyNum } : {})
            };
            existingExtras.push(newExtra);
          }
          updates.extras = existingExtras;
        }

        if (Object.keys(updates).length > 0) {
          batch.update(doc(db, 'menu', item.id), updates);
        }
      });

      await batch.commit();
      playSuccessSound();
      setIsBulkEditing(false);
      setSelectedMenuIds([]);
    } catch (err) {
      console.error('Error aplicando edición en lote:', err);
      playErrorSound();
      alert('Error aplicando cambios en lote.');
    } finally {
      setIsApplyingBulk(false);
    }
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedMenuItems.length === 0) return;
    if (!confirm(`¿Eliminar ${selectedMenuItems.length} plato(s) seleccionados del menú? Esta acción no se puede deshacer.`)) {
      return;
    }
    try {
      const batch = writeBatch(db);
      selectedMenuItems.forEach((item) => {
        batch.delete(doc(db, 'menu', item.id));
      });
      await batch.commit();
      playSuccessSound();
      setSelectedMenuIds([]);
    } catch (err) {
      console.error('Error eliminando en lote:', err);
      playErrorSound();
      alert('Error eliminando platos seleccionados.');
    }
  };

  const handleGoToRecipe = (item: MenuItem) => {
    setSelectedRecipeItem(item);
    setRecipeIngredients(item.recipe || []);
    setNewRecipeIngId('');
    setNewRecipeQty('');
    setActiveTab('recipes');
  };

  // --- INGREDIENT CONVERSION HELPERS ---
  const roundQty = (val: number) => Math.round((Number.isFinite(val) ? val : 0) * 10000) / 10000;
  const roundCost = (val: number) => Math.round((Number.isFinite(val) ? val : 0) * 10000) / 10000;
  const formatQty = (val: number) => {
    if (!Number.isFinite(val)) return '0';
    return Number.isInteger(val) ? String(val) : String(Math.round(val * 1000) / 1000);
  };
  const formatUnitCost = (cost: number, unit: string) => {
    const safeCost = Number.isFinite(cost) ? cost : 0;
    const decimals = unit === 'ml' || unit === 'g' || (safeCost > 0 && safeCost < 0.05) ? 4 : 2;
    return activeCurrency === 'EUR' ? `${safeCost.toFixed(decimals)} €` : `${currencySymbol}${safeCost.toFixed(decimals)}`;
  };

  const getIngConversionFactor = (form: typeof ingForm) => {
    if (!form.hasConversion) return 1;
    if (form.purchaseUnit.trim().toLowerCase() === form.unit.trim().toLowerCase()) return 0;
    const pQty = Number(form.samplePurchaseQty);
    const rQty = Number(form.sampleRecipeQty);
    if (!Number.isFinite(pQty) || !Number.isFinite(rQty) || pQty <= 0 || rQty <= 0) return 0;
    return roundQty(rQty / pQty);
  };

  const computeIngFormPreview = (form: typeof ingForm) => {
    const sameUnitError =
      form.hasConversion &&
      form.purchaseUnit.trim().toLowerCase() === form.unit.trim().toLowerCase();
    const factor = getIngConversionFactor(form);
    const hasValidConversion = form.hasConversion && !sameUnitError && factor > 0;
    const safeFactor = hasValidConversion ? factor : 1;
    const rawStock = Math.max(0, Number(form.stock) || 0);
    const resolvedStock = (hasValidConversion && form.stockEntryUnit === 'purchase')
      ? roundQty(rawStock * safeFactor)
      : roundQty(rawStock);

    const rawCost = Math.max(0, Number(form.cost) || 0);
    let resolvedCost = rawCost;
    if (form.costEntryMode === 'per_purchase' && hasValidConversion) {
      resolvedCost = roundCost(rawCost / safeFactor);
    } else if (form.costEntryMode === 'total_stock') {
      resolvedCost = resolvedStock > 0 ? roundCost(rawCost / resolvedStock) : 0;
    } else {
      resolvedCost = roundCost(rawCost);
    }

    const totalInitialValue = form.costEntryMode === 'total_stock'
      ? Math.round(rawCost * 100) / 100
      : Math.round(resolvedStock * resolvedCost * 100) / 100;

    return {
      factor,
      sameUnitError,
      hasValidConversion,
      resolvedStock,
      resolvedCost,
      costPerPurchaseUnit: hasValidConversion ? roundCost(resolvedCost * safeFactor) : resolvedCost,
      totalInitialValue
    };
  };

  // --- INGREDIENT ACTIONS ---
  const handleEditIng = (ing: IngredientWithCost) => {
    const hasConv = Boolean(ing.purchaseUnit && ing.conversionFactor && ing.conversionFactor > 0);
    setEditingIng(ing);
    setIsCreatingIng(false);
    setIngForm({
      name: ing.name,
      unit: ing.unit,
      stock: ing.stock,
      minStock: ing.minStock,
      cost: ing.cost || 0,
      hasConversion: hasConv,
      purchaseUnit: ing.purchaseUnit || (ing.unit === 'und' ? 'kg' : 'caja'),
      samplePurchaseQty: ing.yieldSamplePurchaseQty || 1,
      sampleRecipeQty: ing.yieldSampleRecipeQty || ing.conversionFactor || 10,
      stockEntryUnit: 'recipe',
      costEntryMode: 'per_recipe',
      registerAsExpense: false,
      expensePaymentMethod: 'cash'
    });
  };

  const handleOpenCreateIng = () => {
    setIsCreatingIng(true);
    setEditingIng(null);
    setIngForm({
      name: '',
      unit: 'und',
      stock: 0,
      minStock: 5,
      cost: 0,
      hasConversion: false,
      purchaseUnit: 'kg',
      samplePurchaseQty: 1,
      sampleRecipeQty: 10,
      stockEntryUnit: 'recipe',
      costEntryMode: 'per_recipe',
      registerAsExpense: false,
      expensePaymentMethod: 'cash'
    });
  };

  const handleSaveIng = async () => {
    if (isSavingIng) return;
    if (!ingForm.name.trim()) return;

    const preview = computeIngFormPreview(ingForm);
    if (ingForm.hasConversion) {
      if (preview.sameUnitError) {
        alert(`La unidad de compra (${ingForm.purchaseUnit}) y la unidad en receta (${ingForm.unit}) deben ser diferentes (ej. compra en kg y receta en und).`);
        return;
      }
      if (!ingForm.purchaseUnit.trim() || preview.factor <= 0) {
        alert('Indica una unidad de compra y cantidades válidas mayores a 0 para la conversión.');
        return;
      }
    }

    if (preview.resolvedStock < 0 || (Number(ingForm.minStock) || 0) < 0 || preview.resolvedCost < 0) {
      alert('El stock, alerta mínima y costo no pueden ser negativos.');
      return;
    }

    setIsSavingIng(true);
    try {
      const baseData = {
        name: ingForm.name.trim(),
        unit: ingForm.unit,
        stock: preview.resolvedStock,
        minStock: Math.max(0, Number(ingForm.minStock) || 0),
        cost: preview.resolvedCost
      };

      if (isCreatingIng) {
        const createData: Record<string, any> = {
          ...baseData,
          ...(ingForm.hasConversion
            ? {
                purchaseUnit: ingForm.purchaseUnit.trim(),
                conversionFactor: preview.factor,
                yieldSamplePurchaseQty: Number(ingForm.samplePurchaseQty) || 1,
                yieldSampleRecipeQty: Number(ingForm.sampleRecipeQty) || preview.factor
              }
            : {})
        };

        const batch = writeBatch(db);
        const invRef = doc(collection(db, 'inventory'));
        batch.set(invRef, createData);

        if (ingForm.registerAsExpense && preview.resolvedStock > 0 && preview.totalInitialValue > 0) {
          const finRef = doc(collection(db, 'finance_entries'));
          const qtyDesc =
            ingForm.hasConversion && ingForm.stockEntryUnit === 'purchase'
              ? `${formatQty(Number(ingForm.stock) || 0)} ${ingForm.purchaseUnit.trim()} (= ${formatQty(preview.resolvedStock)} ${ingForm.unit})`
              : `${formatQty(preview.resolvedStock)} ${ingForm.unit}`;
          batch.set(finRef, {
            type: 'expense',
            category: 'Insumos',
            amount: preview.totalInitialValue,
            description: `Compra Inicial de Insumo: ${qtyDesc} de ${ingForm.name.trim()} (Registrado desde Nuevo Insumo)`,
            timestamp: new Date().toISOString(),
            isFiscal: false,
            paymentMethod: ingForm.expensePaymentMethod || 'cash'
          });
        }

        await batch.commit();
      } else if (editingIng) {
        const updateData: Record<string, any> = {
          ...baseData,
          ...(ingForm.hasConversion
            ? {
                purchaseUnit: ingForm.purchaseUnit.trim(),
                conversionFactor: preview.factor,
                yieldSamplePurchaseQty: Number(ingForm.samplePurchaseQty) || 1,
                yieldSampleRecipeQty: Number(ingForm.sampleRecipeQty) || preview.factor
              }
            : {
                purchaseUnit: deleteField(),
                conversionFactor: deleteField(),
                yieldSamplePurchaseQty: deleteField(),
                yieldSampleRecipeQty: deleteField()
              })
        };
        await updateDoc(doc(db, 'inventory', editingIng.id), updateData);
      }

      playSuccessSound();
      setIsCreatingIng(false);
      setEditingIng(null);
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error guardando insumo');
    } finally {
      setIsSavingIng(false);
    }
  };

  const handleDeleteIng = async (id: string) => {
    if (confirm('¿Estás seguro de eliminar este insumo del inventario?')) {
      try {
        await deleteDoc(doc(db, 'inventory', id));
        playSuccessSound();
      } catch (err) {
        playErrorSound();
        alert('Error eliminando insumo');
      }
    }
  };

  // --- RECIPE ACTIONS ---
  const handleOpenRecipeModal = (item: MenuItem) => {
    setSelectedRecipeItem(item);
    setRecipeIngredients(item.recipe || []);
    setNewRecipeIngId('');
    setNewRecipeQty('');
  };

  const handleAddRecipeIngredient = () => {
    if (!newRecipeIngId || !newRecipeQty || Number(newRecipeQty) <= 0) return;
    if (recipeIngredients.some(ri => ri.ingredientId === newRecipeIngId)) {
      alert('Este insumo ya forma parte de la receta.');
      return;
    }

    setRecipeIngredients([
      ...recipeIngredients,
      { ingredientId: newRecipeIngId, quantity: Number(newRecipeQty) }
    ]);
    setNewRecipeIngId('');
    setNewRecipeQty('');
  };

  const handleRemoveRecipeIngredient = (ingId: string) => {
    setRecipeIngredients(recipeIngredients.filter(ri => ri.ingredientId !== ingId));
  };

  const handleSaveRecipe = async () => {
    if (isSavingRecipe || !selectedRecipeItem) return;
    setIsSavingRecipe(true);
    try {
      await updateDoc(doc(db, 'menu', selectedRecipeItem.id), {
        recipe: recipeIngredients
      });
      playSuccessSound();
      setSelectedRecipeItem(null);
    } catch (err) {
      playErrorSound();
      alert('Error guardando la receta del plato');
    } finally {
      setIsSavingRecipe(false);
    }
  };

  // --- PURCHASE ACTION ---
  const handleRegisterPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingPurchase) return;
    if (!purchaseIngId || !purchaseQty || !purchasePrice) return;

    const qty = Number(purchaseQty);
    const totalPaid = Number(purchasePrice);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(totalPaid) || totalPaid <= 0) {
      alert('Ingresa una cantidad y un monto total válidos mayores a 0.');
      return;
    }

    setIsSubmittingPurchase(true);
    try {
      const selectedIng = ingredients.find(i => i.id === purchaseIngId);
      if (!selectedIng) return;

      const hasConv = Boolean(selectedIng.purchaseUnit && selectedIng.conversionFactor && selectedIng.conversionFactor > 0);
      const factor = hasConv ? Number(selectedIng.conversionFactor) : 1;
      const usingPurchaseUnit = hasConv && purchaseUnitMode === 'purchase';

      const addedRecipeQty = usingPurchaseUnit ? roundQty(qty * factor) : roundQty(qty);
      if (addedRecipeQty <= 0) {
        alert('La cantidad convertida debe ser mayor a 0.');
        return;
      }

      const newUnitCost = roundCost(totalPaid / addedRecipeQty);
      const newStock = roundQty((selectedIng.stock || 0) + addedRecipeQty);
      const newMinStock = purchaseMinStock !== '' ? Math.max(0, Number(purchaseMinStock) || 0) : selectedIng.minStock;

      const qtyDesc = usingPurchaseUnit
        ? `${formatQty(qty)} ${selectedIng.purchaseUnit} (= ${formatQty(addedRecipeQty)} ${selectedIng.unit})`
        : `${formatQty(addedRecipeQty)} ${selectedIng.unit}`;

      const batch = writeBatch(db);
      batch.update(doc(db, 'inventory', selectedIng.id), {
        stock: newStock,
        cost: newUnitCost,
        minStock: newMinStock
      });

      batch.set(doc(collection(db, 'finance_entries')), {
        type: 'expense',
        category: 'Insumos',
        amount: Math.round(totalPaid * 100) / 100,
        description: `Compra de Insumo: ${qtyDesc} de ${selectedIng.name} (Registrado desde Inventario)`,
        timestamp: new Date().toISOString(),
        isFiscal: false,
        paymentMethod: purchasePaymentMethod || 'cash'
      });

      await batch.commit();

      playSuccessSound();
      alert(`Compra registrada con éxito. Stock de ${selectedIng.name} actualizado a ${formatQty(newStock)} ${selectedIng.unit}. Egreso de ${formatPrice(totalPaid)} ${activeCurrency} registrado en Finanzas.`);
      setPurchaseIngId('');
      setPurchaseQty('');
      setPurchasePrice('');
      setPurchaseMinStock('');
      setPurchaseUnitMode('recipe');
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error registrando la compra.');
    } finally {
      setIsSubmittingPurchase(false);
    }
  };

  // --- WASTE ACTION ---
  const handleRegisterWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wasteIngId || !wasteQty || !wasteReason) return;
    
    setIsSubmittingWaste(true);
    try {
      const selectedIng = ingredients.find(i => i.id === wasteIngId);
      if (!selectedIng) return;

      const qty = Number(wasteQty);
      if (qty <= 0) {
        alert('Por favor ingresa una cantidad válida mayor a 0.');
        setIsSubmittingWaste(false);
        return;
      }

      if (selectedIng.stock < qty) {
        if (!confirm(`La cantidad a mermar (${qty} ${selectedIng.unit}) es mayor al stock disponible (${selectedIng.stock} ${selectedIng.unit}). ¿Deseas forzar el registro?`)) {
          setIsSubmittingWaste(false);
          return;
        }
      }

      const totalLoss = qty * (selectedIng.cost || 0);
      const newStock = Math.max(0, selectedIng.stock - qty);

      await updateDoc(doc(db, 'inventory', selectedIng.id), {
        stock: newStock
      });

      const wasteDocRef = await addDoc(collection(db, 'inventory_wastes'), {
        ingredientId: selectedIng.id,
        ingredientName: selectedIng.name,
        unit: selectedIng.unit,
        quantity: qty,
        cost: selectedIng.cost || 0,
        totalLoss: totalLoss,
        reason: wasteReason,
        note: wasteNote.trim(),
        timestamp: new Date().toISOString()
      });

      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: 'Mermas y Desperdicios',
        amount: totalLoss,
        description: `Merma de Insumo: ${qty} ${selectedIng.unit} de ${selectedIng.name} por ${wasteReason}. Nota: ${wasteNote.trim() || 'Sin notas.'}`,
        timestamp: new Date().toISOString(),
        isFiscal: false,
        paymentMethod: 'cash',
        wasteRefId: wasteDocRef.id
      });

      playSuccessSound();
      alert(`Merma registrada con éxito. Stock de ${selectedIng.name} reducido a ${newStock} ${selectedIng.unit}. Pérdida de ${formatPrice(totalLoss)} ${activeCurrency} registrada.`);
      
      setWasteIngId('');
      setWasteQty('');
      setWasteReason('Dañado/Vencido');
      setWasteNote('');
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error registrando la merma.');
    }
    setIsSubmittingWaste(false);
  };

  const handleDeleteWaste = async (waste: any) => {
    if (!confirm(`¿Estás seguro de cancelar esta merma? Se devolverán ${waste.quantity} ${waste.unit} al stock de ${waste.ingredientName}.`)) return;

    try {
      const ing = ingredients.find(i => i.id === waste.ingredientId);
      if (ing) {
        await updateDoc(doc(db, 'inventory', waste.ingredientId), {
          stock: ing.stock + waste.quantity
        });
      }

      await deleteDoc(doc(db, 'inventory_wastes', waste.id));

      const { getDocs, query, where, collection: firestoreCollection } = await import('firebase/firestore');
      const financeQuery = query(firestoreCollection(db, 'finance_entries'), where('wasteRefId', '==', waste.id));
      const financeSnap = await getDocs(financeQuery);
      for (const docSnapshot of financeSnap.docs) {
        await deleteDoc(doc(db, 'finance_entries', docSnapshot.id));
      }

      playSuccessSound();
      alert('Merma cancelada y stock restaurado.');
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error al cancelar la merma.');
    }
  };

  // Cost calculations helpers
  const calculateFoodCost = (item: MenuItem) => {
    if (!item.recipe || item.recipe.length === 0) return 0;
    return item.recipe.reduce((total, ri) => {
      const ingredient = ingredients.find(ing => ing.id === ri.ingredientId);
      const ingCost = ingredient?.cost || 0;
      return total + (ingCost * ri.quantity);
    }, 0);
  };

  // Stock status counts
  const criticalCount = ingredients.filter(ing => ing.stock <= ing.minStock).length;
  const optimalCount = ingredients.filter(ing => ing.stock > ing.minStock).length;
  const lowStockCount = criticalCount;

  // Filtered ingredients
  const filteredAndSortedIngredients = ingredients
    .filter((ing) => {
      const term = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !term ||
        ing.name.toLowerCase().includes(term) ||
        ing.unit.toLowerCase().includes(term) ||
        (ing.purchaseUnit || '').toLowerCase().includes(term);
      const isLow = ing.stock <= ing.minStock;
      if (filterStatus === 'critical' && !isLow) return false;
      if (filterStatus === 'optimal' && isLow) return false;
      return matchesSearch;
    })
    .sort((a, b) => {
      let comparison = 0;
      if (sortBy === 'name') {
        comparison = a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
      } else if (sortBy === 'stock') {
        comparison = a.stock - b.stock;
      } else if (sortBy === 'cost') {
        comparison = (a.cost || 0) - (b.cost || 0);
      } else if (sortBy === 'status') {
        const aLow = a.stock <= a.minStock ? 1 : 0;
        const bLow = b.stock <= b.minStock ? 1 : 0;
        comparison = bLow - aLow;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });

  const sortedIngredientsAlphabetical = [...ingredients].sort((a, b) => 
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
  );

  // Categories
  const menuCategories = Array.from(new Set(menu.map(i => i.category))).filter(Boolean);
  const recipeCategories = menuCategories;

  // Filtered Menu Items
  const filteredMenuItems = menu.filter((item) => {
    const term = menuSearchTerm.trim().toLowerCase();
    const matchesSearch = !term || item.name.toLowerCase().includes(term) || item.category.toLowerCase().includes(term);
    if (menuCategoryFilter !== 'all' && item.category !== menuCategoryFilter) return false;
    return matchesSearch;
  });

  const normalizeSearchText = (text: string) =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

  const ingredientById = useMemo(() => {
    const map = new Map<string, Ingredient>();
    ingredients.forEach((ing) => map.set(ing.id, ing));
    return map;
  }, [ingredients]);

  const getDishIngredientMatches = (item: MenuItem, normalizedTerm: string) => {
    if (!normalizedTerm) return [] as { label: string }[];
    const matches: { label: string }[] = [];
    const seen = new Set<string>();

    const checkEntry = (ingredientId: string | undefined, qty?: number, contextPrefix?: string) => {
      if (!ingredientId) return;
      const ing = ingredientById.get(ingredientId);
      if (!ing) return;
      if (normalizeSearchText(ing.name).includes(normalizedTerm)) {
        const qtyStr = qty !== undefined ? ` (${qty} ${ing.unit})` : '';
        const prefix = contextPrefix ? `${contextPrefix}: ` : '';
        const label = `${prefix}${ing.name}${qtyStr}`;
        if (!seen.has(label)) {
          seen.add(label);
          matches.push({ label });
        }
      }
    };

    (item.recipe || []).forEach((ri) => checkEntry(ri.ingredientId, ri.quantity));

    (item.variants || []).forEach((v) => {
      (v.recipe || []).forEach((ri) => checkEntry(ri.ingredientId, ri.quantity, v.name));
    });

    (item.extras || []).forEach((ex) => {
      checkEntry(ex.ingredientId, ex.quantity, `Extra ${ex.name}`);
    });

    if (item.isCombo && item.comboItems) {
      item.comboItems.forEach((ci) => {
        const subItem = menu.find((m) => m.id === ci.menuItemId);
        if (subItem) {
          (subItem.recipe || []).forEach((ri) =>
            checkEntry(ri.ingredientId, ri.quantity * (ci.quantity || 1), subItem.name)
          );
        }
      });
    }

    return matches;
  };

  // Filtered Recipes list (matches dish name, category, or any ingredient/insumo in recipe, variants, extras, or combo)
  const normalizedRecipeTerm = normalizeSearchText(recipeSearchTerm.trim());
  const filteredRecipes = menu.filter((item) => {
    if (recipeCategoryFilter !== 'all' && item.category !== recipeCategoryFilter) return false;
    if (!normalizedRecipeTerm) return true;
    const matchesDish =
      normalizeSearchText(item.name || '').includes(normalizedRecipeTerm) ||
      normalizeSearchText(item.category || '').includes(normalizedRecipeTerm);
    if (matchesDish) return true;
    return getDishIngredientMatches(item, normalizedRecipeTerm).length > 0;
  });

  const allFilteredSelected =
    filteredMenuItems.length > 0 &&
    filteredMenuItems.every((m) => selectedMenuIds.includes(m.id));

  const toggleSelectAllFiltered = () => {
    playClickSound();
    const filteredIds = filteredMenuItems.map((m) => m.id);
    if (allFilteredSelected) {
      setSelectedMenuIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedMenuIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  return (
    <div className="w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      {!(isCreatingDish || editingDish || isBulkEditing || isCreatingCombo || isCreatingIng || editingIng || selectedRecipeItem) && (
        <>
          <ERPPageHeader
            icon={<UtensilsCrossed size={20} />}
            title="Menú, Inventario & Costos"
            subtitle="Catálogo de platos, combos, insumos en stock, recetas y rentabilidad"
        actions={
          <>
            {activeTab === 'menu' && (
              <>
                <button
                  onClick={() => {
                    setComboForm({ name: '', price: '', description: '', image: '', items: [] });
                    setEditingComboId(null);
                    setIsCreatingCombo(true);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-xs border border-slate-200/80 shadow-2xs transition-all cursor-pointer"
                >
                  <Layers size={15} className="text-brand" />
                  <span>Nuevo Combo</span>
                </button>
                <button
                  onClick={handleOpenCreateDish}
                  className="flex items-center gap-2 px-4 py-2 btn-brand rounded-xl font-bold text-xs cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Nuevo Plato</span>
                </button>
              </>
            )}

            {activeTab === 'stock' && (
              <>
                {ingredients.length === 0 && (
                  <button
                    onClick={seedData}
                    disabled={isSeeding}
                    className="flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200/80 rounded-xl font-bold text-xs transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {isSeeding ? <RefreshCw size={14} className="animate-spin" /> : <Database size={14} />}
                    <span>Cargar Insumos Demo</span>
                  </button>
                )}
                <button
                  onClick={handleOpenCreateIng}
                  className="flex items-center gap-2 px-4 py-2 btn-brand rounded-xl font-bold text-xs cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Nuevo Insumo</span>
                </button>
              </>
            )}
          </>
        }
      />

      {/* Low Stock Banner Alert */}
      {lowStockCount > 0 && activeTab !== 'menu' && (
        <div className="p-4 bg-rose-50 border border-rose-200/80 rounded-2xl flex items-center gap-3.5 text-rose-950">
          <div className="w-10 h-10 bg-rose-600 text-white rounded-xl flex items-center justify-center shrink-0">
            <AlertTriangle size={18} />
          </div>
          <div>
            <div className="font-extrabold text-sm">Stock Crítico Detectado</div>
            <p className="text-rose-700 text-xs">Hay {lowStockCount} insumo(s) que están por debajo de su stock de alerta.</p>
          </div>
        </div>
      )}

      {/* SUB-MENU TABS DE NAVEGACIÓN (White Rounded-2xl Bar) */}
      <ERPSubMenuTabs
        activeId={activeTab}
        onChange={(id) => {
          playClickSound();
          setActiveTab(id as any);
        }}
        tabs={[
          { id: 'menu', label: 'Menú & Carta', icon: <UtensilsCrossed size={14} />, badge: menu.length > 0 ? menu.length : undefined },
          { id: 'stock', label: 'Insumos (Stock)', icon: <ClipboardList size={14} />, badge: ingredients.length > 0 ? ingredients.length : undefined },
          { id: 'recipes', label: 'Costos & Recetas', icon: <TrendingUp size={14} />, badge: menu.length > 0 ? menu.length : undefined },
          { id: 'purchases', label: 'Registrar Compra', icon: <ShoppingBag size={14} /> },
          { id: 'waste', label: 'Mermas y Bajas', icon: <Trash2 size={14} />, badge: wastes.length > 0 ? wastes.length : undefined }
        ]}
      />

      {/* --- TAB 1: MENÚ & CARTA (PLATOS & COMBOS) --- */}
      {activeTab === 'menu' && (
        <div className="space-y-4">
          {/* Controls: Search, View Toggle & Category Filter */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input 
                  type="text"
                  value={menuSearchTerm}
                  onChange={(e) => setMenuSearchTerm(e.target.value)}
                  placeholder="Buscar plato, combo o categoría..."
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
                />
                {menuSearchTerm && (
                  <button 
                    onClick={() => setMenuSearchTerm('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {filteredMenuItems.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      allFilteredSelected
                        ? 'bg-brand-soft text-brand border-brand/30'
                        : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-md flex items-center justify-center border transition-colors ${
                        allFilteredSelected
                          ? 'bg-brand border-brand text-white'
                          : 'bg-white border-slate-300'
                      }`}
                    >
                      {allFilteredSelected && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span>{allFilteredSelected ? 'Quitar selección' : `Seleccionar (${filteredMenuItems.length})`}</span>
                  </button>
                )}

                {/* Vista Lista / Tarjetas Toggle */}
                <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => { playClickSound(); setMenuViewMode('list'); }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      menuViewMode === 'list'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="Vista en Lista"
                  >
                    <List size={14} />
                    <span>Lista</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { playClickSound(); setMenuViewMode('cards'); }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      menuViewMode === 'cards'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="Vista en Tarjetas"
                  >
                    <LayoutGrid size={14} />
                    <span>Tarjetas</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
              <button
                onClick={() => setMenuCategoryFilter('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                  menuCategoryFilter === 'all'
                    ? 'tab-brand-active'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Todas ({menu.length})
              </button>
              {menuCategories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setMenuCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
                    menuCategoryFilter === cat
                      ? 'tab-brand-active'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Contextual Bulk Selection Toolbar */}
          {selectedMenuIds.length > 0 && (
            <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-white/15 text-xs font-black tracking-wide">
                  {selectedMenuIds.length} {selectedMenuIds.length === 1 ? 'seleccionado' : 'seleccionados'}
                </span>
                {!allFilteredSelected && filteredMenuItems.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllFiltered}
                    className="text-xs font-semibold text-slate-300 hover:text-white underline underline-offset-2 cursor-pointer"
                  >
                    Seleccionar visibles ({filteredMenuItems.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => { playClickSound(); setSelectedMenuIds([]); }}
                  className="text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Limpiar
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleCreateComboFromSelected}
                  disabled={selectedNonComboItems.length === 0}
                  className="flex items-center gap-1.5 px-3.5 py-2 btn-brand rounded-xl text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  title={selectedNonComboItems.length === 0 ? 'Selecciona platos individuales para armar un combo' : 'Armar un combo con los platos seleccionados'}
                >
                  <Layers size={14} />
                  <span>Armar Combo ({selectedNonComboItems.length})</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenBulkEdit}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-white text-slate-900 hover:bg-slate-100 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <SlidersHorizontal size={14} />
                  <span>Editar en Lote</span>
                </button>

                <button
                  type="button"
                  onClick={handleBulkDeleteSelected}
                  className="flex items-center gap-1.5 px-3 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 hover:text-white border border-rose-400/30 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  title="Eliminar platos seleccionados"
                >
                  <Trash2 size={14} />
                  <span>Eliminar</span>
                </button>
              </div>
            </div>
          )}

          {/* Menu Items List or Cards */}
          {filteredMenuItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-12 text-center space-y-3">
              <UtensilsCrossed size={40} className="text-slate-300 mx-auto" />
              <h4 className="font-bold text-slate-800 text-base">No hay platos en esta categoría</h4>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">Comienza agregando un nuevo plato o combo para armar tu carta digital.</p>
              <button
                onClick={handleOpenCreateDish}
                className="mt-2 px-5 py-2.5 btn-brand rounded-xl text-xs font-bold cursor-pointer"
              >
                + Crear Plato
              </button>
            </div>
          ) : menuViewMode === 'list' ? (
            /* --- VISTA EN LISTA --- */
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/80 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="py-3 pl-4 pr-2 w-10">
                        <button
                          type="button"
                          onClick={toggleSelectAllFiltered}
                          aria-label="Seleccionar todos los platos visibles"
                          className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
                            allFilteredSelected
                              ? 'bg-brand border-brand text-white'
                              : 'bg-white border-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {allFilteredSelected && <Check size={12} strokeWidth={3} />}
                        </button>
                      </th>
                      <th className="py-3 px-3">Plato / Combo</th>
                      <th className="py-3 px-3">Categoría</th>
                      <th className="py-3 px-3 text-right">Precio</th>
                      <th className="py-3 px-3 text-right">Food Cost</th>
                      <th className="py-3 px-3 text-right">Margen Bruto</th>
                      <th className="py-3 px-3 text-center">Receta</th>
                      <th className="py-3 pl-3 pr-4 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredMenuItems.map((item) => {
                      const foodCost = calculateFoodCost(item);
                      const grossMargin = item.price - foodCost;
                      const marginPercent = item.price > 0 ? (grossMargin / item.price) * 100 : 0;
                      const recipeCount = item.recipe?.length || 0;
                      const isSelected = selectedMenuIds.includes(item.id);
                      const variantCount = item.variants?.length || 0;
                      const extraCount = item.extras?.length || 0;

                      return (
                        <tr
                          key={item.id}
                          onClick={() => toggleSelectMenuItem(item.id)}
                          className={`transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-brand-soft/40 hover:bg-brand-soft/60'
                              : 'hover:bg-slate-50/90'
                          }`}
                        >
                          <td className="py-3 pl-4 pr-2 align-middle">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelectMenuItem(item.id);
                              }}
                              aria-label={`Seleccionar ${item.name}`}
                              className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-brand border-brand text-white'
                                  : 'bg-white border-slate-300 hover:border-slate-500'
                              }`}
                            >
                              {isSelected && <Check size={12} strokeWidth={3} />}
                            </button>
                          </td>

                          <td className="py-3 px-3 align-middle">
                            <div className="flex items-center gap-3 min-w-[220px]">
                              <div className="w-11 h-11 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200/70">
                                {item.image ? (
                                  <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-slate-300">
                                    <UtensilsCrossed size={16} />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 truncate max-w-[240px]">{item.name}</span>
                                  {item.isCombo && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase shrink-0">
                                      <Layers size={10} /> Combo
                                    </span>
                                  )}
                                </div>
                                {(variantCount > 0 || extraCount > 0 || item.description) && (
                                  <div className="text-[11px] text-slate-400 truncate max-w-[260px] mt-0.5">
                                    {variantCount > 0 || extraCount > 0 ? (
                                      <span className="font-medium text-slate-500">
                                        {variantCount > 0 ? `${variantCount} ${variantCount === 1 ? 'variante' : 'variantes'}` : ''}
                                        {variantCount > 0 && extraCount > 0 ? ' · ' : ''}
                                        {extraCount > 0 ? `${extraCount} ${extraCount === 1 ? 'extra' : 'extras'}` : ''}
                                      </span>
                                    ) : (
                                      item.description
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold text-[11px]">
                              {item.category}
                            </span>
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <div className="font-mono font-black text-sm text-slate-900">{formatPrice(item.price)}</div>
                            <div className="font-mono text-[10px] text-slate-400">{formatBs(toBolivares(item.price))}</div>
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap font-mono font-bold text-slate-700">
                            {formatPrice(foodCost)}
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <span className={`font-mono font-bold ${grossMargin > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                              {formatPrice(grossMargin)} <span className="text-[11px] opacity-80">({marginPercent.toFixed(0)}%)</span>
                            </span>
                          </td>

                          <td className="py-3 px-3 align-middle text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleGoToRecipe(item)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold text-[11px] transition-colors cursor-pointer ${
                                recipeCount > 0
                                  ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80'
                              }`}
                              title="Ver / Asignar Insumos Escandallo"
                            >
                              <FlaskConical size={12} />
                              <span>{recipeCount > 0 ? `${recipeCount} Insumos` : '+ Escandallo'}</span>
                            </button>
                          </td>

                          <td className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleEditDish(item)}
                                className="p-2 hover:bg-slate-200/80 text-slate-600 rounded-lg transition-colors cursor-pointer"
                                title="Editar Plato"
                              >
                                <Edit size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDish(item.id)}
                                className="p-2 hover:bg-rose-100 text-rose-600 rounded-lg transition-colors cursor-pointer"
                                title="Eliminar Plato"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* --- VISTA EN TARJETAS --- */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMenuItems.map((item) => {
                const foodCost = calculateFoodCost(item);
                const grossMargin = item.price - foodCost;
                const marginPercent = item.price > 0 ? (grossMargin / item.price) * 100 : 0;
                const recipeCount = item.recipe?.length || 0;
                const isSelected = selectedMenuIds.includes(item.id);

                return (
                  <div
                    key={item.id}
                    className={`bg-white rounded-3xl border shadow-xs overflow-hidden hover:shadow-md transition-all flex flex-col justify-between group ${
                      isSelected
                        ? 'border-brand ring-2 ring-brand/25'
                        : 'border-slate-100'
                    }`}
                  >
                    <div>
                      {/* Image header */}
                      <div className="relative h-40 bg-slate-100 overflow-hidden">
                        {item.image ? (
                          <img src={item.image} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-300">
                            <UtensilsCrossed size={36} />
                          </div>
                        )}

                        {/* Multi-select checkbox on card */}
                        <button
                          type="button"
                          onClick={() => toggleSelectMenuItem(item.id)}
                          aria-label={`Seleccionar ${item.name}`}
                          className={`absolute top-3 left-3 w-7 h-7 rounded-xl border flex items-center justify-center shadow-sm transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-brand border-brand text-white scale-105'
                              : 'bg-white/90 backdrop-blur-sm border-slate-200 text-transparent hover:border-slate-400'
                          }`}
                        >
                          <Check size={14} strokeWidth={3} />
                        </button>

                        <span className="absolute bottom-3 left-3 bg-black/75 backdrop-blur-md text-white font-bold text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider">
                          {item.category}
                        </span>

                        {item.isCombo && (
                          <span className="absolute top-3 right-3 bg-amber-500 text-white font-black text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-xs">
                            <Layers size={11} /> Combo
                          </span>
                        )}
                      </div>

                      {/* Content */}
                      <div className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-black text-slate-900 text-base leading-snug">{item.name}</h3>
                          <div className="text-right shrink-0">
                            <span className="font-mono font-black text-lg text-slate-900 block">{formatPrice(item.price)}</span>
                            <span className="text-[10px] text-slate-400 font-mono block">{formatBs(toBolivares(item.price))}</span>
                          </div>
                        </div>

                        {item.description && (
                          <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">{item.description}</p>
                        )}

                        {/* Variants & Extras clean metadata line */}
                        {((item.variants && item.variants.length > 0) || (item.extras && item.extras.length > 0)) && (
                          <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                            {item.variants && item.variants.length > 0 && (
                              <span>
                                {item.variants.length} {item.variants.length === 1 ? 'variante' : 'variantes'}
                              </span>
                            )}
                            {item.variants && item.variants.length > 0 && item.extras && item.extras.length > 0 && (
                              <span aria-hidden="true" className="text-slate-300">·</span>
                            )}
                            {item.extras && item.extras.length > 0 && (
                              <span>
                                {item.extras.length} {item.extras.length === 1 ? 'extra' : 'extras'}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Costing & Margins Bar */}
                        <div className="bg-slate-50 border border-slate-100 rounded-2xl p-3 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">Food Cost (Receta)</span>
                            <span className="font-mono font-bold text-slate-800">
                              {formatPrice(foodCost)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">Margen Bruto</span>
                            <span className={`font-mono font-bold ${grossMargin > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                              {formatPrice(grossMargin)} ({marginPercent.toFixed(0)}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="p-4 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        onClick={() => handleGoToRecipe(item)}
                        className={`flex-1 py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          recipeCount > 0
                            ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                            : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                        title="Ver / Asignar Insumos Escandallo"
                      >
                        <FlaskConical size={14} />
                        <span>{recipeCount > 0 ? `${recipeCount} Insumos` : '+ Escandallo'}</span>
                      </button>

                      <button
                        onClick={() => handleEditDish(item)}
                        className="p-2 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
                        title="Editar Plato"
                      >
                        <Edit size={16} />
                      </button>

                      <button
                        onClick={() => handleDeleteDish(item.id)}
                        className="p-2 hover:bg-rose-100 text-rose-600 rounded-xl transition-colors cursor-pointer"
                        title="Eliminar Plato"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* --- TAB 2: INSUMOS (STOCK) --- */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          {/* Controls Bar: Search & Filters */}
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input 
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar insumo por nombre o unidad (ej. Queso, Carne, kg)..."
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
                />
                {searchTerm && (
                  <button 
                    onClick={() => setSearchTerm('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none shrink-0">
                <button
                  onClick={() => setFilterStatus('all')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    filterStatus === 'all' 
                      ? 'bg-black text-white shadow-xs' 
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <span>Todos</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${filterStatus === 'all' ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                    {ingredients.length}
                  </span>
                </button>

                <button
                  onClick={() => setFilterStatus('critical')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    filterStatus === 'critical' 
                      ? 'bg-rose-600 text-white shadow-xs' 
                      : 'bg-rose-50 text-rose-700 border border-rose-100 hover:bg-rose-100'
                  }`}
                >
                  <AlertTriangle size={12} />
                  <span>Stock Crítico</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${filterStatus === 'critical' ? 'bg-white/20 text-white' : 'bg-rose-200/60 text-rose-800'}`}>
                    {criticalCount}
                  </span>
                </button>

                <button
                  onClick={() => setFilterStatus('optimal')}
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    filterStatus === 'optimal' 
                      ? 'bg-emerald-600 text-white shadow-xs' 
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-100 hover:bg-emerald-100'
                  }`}
                >
                  <span>Óptimo</span>
                  <span className={`px-1.5 py-0.5 rounded-md text-[10px] ${filterStatus === 'optimal' ? 'bg-white/20 text-white' : 'bg-emerald-200/60 text-emerald-800'}`}>
                    {optimalCount}
                  </span>
                </button>
              </div>
            </div>

            {/* Sort Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
              <div className="flex items-center gap-2 text-slate-500 font-medium flex-wrap">
                <div className="flex items-center gap-1 text-slate-400">
                  <Filter size={13} />
                  <span>Ordenar por:</span>
                </div>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                  {[
                    { id: 'name', label: 'Nombre' },
                    { id: 'stock', label: 'Stock' },
                    { id: 'cost', label: 'Costo' },
                    { id: 'status', label: 'Estado' },
                  ].map((s) => (
                    <button
                      key={s.id}
                      onClick={() => {
                        if (sortBy === s.id) {
                          setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
                        } else {
                          setSortBy(s.id as any);
                          setSortOrder('asc');
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition-all cursor-pointer ${
                        sortBy === s.id 
                          ? 'bg-white text-black shadow-xs' 
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition-colors cursor-pointer"
                >
                  {sortOrder === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                  <span>{sortOrder === 'asc' ? 'Ascendente' : 'Descendente'}</span>
                </button>

                {(searchTerm || filterStatus !== 'all') && (
                  <button
                    onClick={() => { setSearchTerm(''); setFilterStatus('all'); }}
                    className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer ml-1"
                  >
                    Limpiar Filtros
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Insumos Table */}
          <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden">
            {filteredAndSortedIngredients.length === 0 ? (
              <div className="py-16 px-4 text-center space-y-3">
                <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto">
                  <Search size={22} />
                </div>
                <h5 className="font-bold text-slate-800 text-sm">No se encontraron insumos</h5>
                <p className="text-slate-400 text-xs max-w-sm mx-auto">No hay insumos que coincidan con la búsqueda o el filtro.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="bg-slate-50/50 border-b border-slate-100">
                      <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Insumo</th>
                      <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Costo Unitario ({currencySymbol} {activeCurrency})</th>
                      <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Stock Actual</th>
                      <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Alerta Min.</th>
                      <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Estado</th>
                      <th className="p-6"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAndSortedIngredients.map((ing) => {
                      const isLow = ing.stock <= ing.minStock;
                      const hasConv = Boolean(ing.purchaseUnit && ing.conversionFactor && ing.conversionFactor > 0);
                      const factor = hasConv ? Number(ing.conversionFactor) : 1;
                      const stockInPurchaseUnit = hasConv ? roundQty(ing.stock / factor) : null;
                      const costPerPurchaseUnit = hasConv ? roundCost((ing.cost || 0) * factor) : null;
                      return (
                        <tr key={ing.id} className="border-b border-slate-50 hover:bg-slate-50/30 transition-colors">
                          <td className="p-6">
                            <div className="font-bold text-slate-900">{ing.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono uppercase">
                              Unidad receta: {ing.unit}
                            </div>
                            {hasConv && (
                              <div className="text-[10px] text-indigo-600 font-bold mt-0.5">
                                Compra: 1 {ing.purchaseUnit} = {formatQty(factor)} {ing.unit}
                              </div>
                            )}
                          </td>
                          <td className="p-6">
                            <div className="font-mono font-bold text-slate-800">
                              {activeCurrency === 'EUR' ? `${(ing.cost || 0).toFixed(ing.unit === 'ml' || ing.unit === 'g' ? 4 : 2)} €` : `${currencySymbol}${(ing.cost || 0).toFixed(ing.unit === 'ml' || ing.unit === 'g' ? 4 : 2)}`}
                              <span className="text-[10px] text-slate-400 font-normal"> / {ing.unit}</span>
                            </div>
                            {hasConv && costPerPurchaseUnit !== null && (
                              <div className="text-[10px] text-indigo-600 font-mono font-bold">
                                {formatPrice(costPerPurchaseUnit)} / {ing.purchaseUnit}
                              </div>
                            )}
                            <div className="text-[10px] text-slate-400 font-mono">
                              {formatBs(toBolivares(ing.cost || 0))}
                            </div>
                          </td>
                          <td className="p-6">
                            <div className={`font-mono font-bold text-lg ${isLow ? 'text-rose-500' : 'text-slate-900'}`}>
                              {formatQty(ing.stock)} <span className="text-xs text-slate-400 font-bold uppercase">{ing.unit}</span>
                            </div>
                            {hasConv && stockInPurchaseUnit !== null && (
                              <div className="text-[10px] text-slate-500 font-mono">
                                ≈ {formatQty(stockInPurchaseUnit)} {ing.purchaseUnit}
                              </div>
                            )}
                          </td>
                          <td className="p-6">
                            <div className="font-mono text-slate-400 text-sm">
                              {formatQty(ing.minStock)} <span className="text-[10px] uppercase">{ing.unit}</span>
                            </div>
                          </td>
                          <td className="p-6">
                            {isLow ? (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-tight bg-rose-50 text-rose-600 border border-rose-100">
                                <AlertTriangle size={10} /> Stock Crítico
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-tight bg-emerald-50 text-emerald-600 border border-emerald-100">
                                Óptimo
                              </span>
                            )}
                          </td>
                          <td className="p-6 text-right">
                            <div className="flex gap-2 justify-end">
                              <button 
                                onClick={() => handleEditIng(ing)}
                                className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 hover:text-black transition-colors cursor-pointer"
                              >
                                <Edit size={16} />
                              </button>
                              <button 
                                onClick={() => handleDeleteIng(ing.id)}
                                className="p-2 hover:bg-rose-50 rounded-lg text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- TAB 3: RECETAS & COSTOS --- */}
      {activeTab === 'recipes' && (
        <div className="space-y-4">
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="relative flex-1 w-full">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input 
                type="text"
                value={recipeSearchTerm}
                onChange={(e) => setRecipeSearchTerm(e.target.value)}
                placeholder="Buscar plato, categoría o insumo (ej. queso parmesano)..."
                className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
              />
              {recipeSearchTerm && (
                <button 
                  onClick={() => setRecipeSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <span className="text-xs text-slate-400 font-bold shrink-0">Categoría:</span>
              <select
                value={recipeCategoryFilter}
                onChange={(e) => setRecipeCategoryFilter(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-2xl px-3 py-2 text-xs font-bold outline-none focus:border-black w-full sm:w-auto"
              >
                <option value="all">Todas ({menu.length})</option>
                {recipeCategories.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[650px]">
                <thead>
                  <tr className="bg-slate-50/50 border-b border-slate-100">
                    <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Plato / Bebida</th>
                    <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Precio Venta</th>
                    <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Costo Estimado (Alimentos)</th>
                    <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Margen Bruto ({currencySymbol})</th>
                    <th className="p-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Margen %</th>
                    <th className="p-6"></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRecipes.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-10 text-center text-xs text-slate-400 font-medium">
                        No se encontraron platos ni recetas que coincidan con "{recipeSearchTerm}".
                      </td>
                    </tr>
                  ) : filteredRecipes.map((item) => {
                    const foodCost = calculateFoodCost(item);
                    const grossMargin = item.price - foodCost;
                    const marginPercent = item.price > 0 ? (grossMargin / item.price) * 100 : 0;
                    const matchedIngredients = normalizedRecipeTerm
                      ? getDishIngredientMatches(item, normalizedRecipeTerm)
                      : [];
                    
                    return (
                      <tr key={item.id} className="border-b border-slate-50 hover:bg-slate-50/30 transition-colors">
                        <td className="p-6 flex items-center gap-4">
                          {item.image && (
                            <img src={item.image} alt={item.name} className="w-12 h-12 rounded-xl object-cover" />
                          )}
                          <div>
                            <div className="font-bold text-slate-900">{item.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono uppercase">{item.category}</div>
                            <div className="text-[10px] text-slate-400 block mt-0.5">
                              Receta: {item.recipe?.length || 0} ingredientes
                            </div>
                            {matchedIngredients.length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {matchedIngredients.map((m, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[10px] font-bold"
                                  >
                                    {m.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="p-6">
                          <div className="font-mono font-bold text-slate-900">{formatPrice(item.price)}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{formatBs(toBolivares(item.price))}</div>
                        </td>
                        <td className="p-6">
                          <div className="font-mono font-bold text-slate-800">{formatPrice(foodCost)}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{formatBs(toBolivares(foodCost))}</div>
                        </td>
                        <td className="p-6">
                          <div className={`font-mono font-bold ${grossMargin > 0 ? 'text-emerald-600' : 'text-rose-500'}`}>
                            {formatPrice(grossMargin)}
                          </div>
                        </td>
                        <td className="p-6">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-bold px-2 py-1 rounded-lg ${
                              marginPercent > 60 
                                ? 'bg-emerald-50 text-emerald-700' 
                                : marginPercent > 40 
                                ? 'bg-amber-50 text-amber-700' 
                                : 'bg-rose-50 text-rose-700'
                            }`}>
                              {marginPercent.toFixed(1)}%
                            </span>
                            {marginPercent < 40 && (
                              <span className="text-slate-400" title="Margen bajo"><TrendingDown size={14} className="text-rose-400" /></span>
                            )}
                          </div>
                        </td>
                        <td className="p-6 text-right">
                          <button 
                            onClick={() => handleOpenRecipeModal(item)}
                            className="text-xs bg-black text-white hover:bg-slate-800 px-4 py-2 rounded-xl font-bold transition-colors cursor-pointer"
                          >
                            Configurar Receta
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* --- TAB 4: COMPRAS --- */}
      {activeTab === 'purchases' && (() => {
        const selectedPurchaseIng = ingredients.find(i => i.id === purchaseIngId);
        const purchaseHasConv = Boolean(
          selectedPurchaseIng?.purchaseUnit &&
          selectedPurchaseIng?.conversionFactor &&
          selectedPurchaseIng.conversionFactor > 0
        );
        const purchaseFactor = purchaseHasConv ? Number(selectedPurchaseIng!.conversionFactor) : 1;
        const usingPurchaseUnit = purchaseHasConv && purchaseUnitMode === 'purchase';
        const rawPurchaseQty = Number(purchaseQty) || 0;
        const rawPurchaseTotal = Number(purchasePrice) || 0;
        const previewAddedRecipeQty = usingPurchaseUnit ? roundQty(rawPurchaseQty * purchaseFactor) : roundQty(rawPurchaseQty);
        const previewUnitCost = previewAddedRecipeQty > 0 && rawPurchaseTotal > 0 ? roundCost(rawPurchaseTotal / previewAddedRecipeQty) : 0;

        return (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="md:col-span-1 bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 h-fit">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-8 h-8 bg-black text-white rounded-lg flex items-center justify-center">
                  <ShoppingBag size={16} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">Registrar Compra</h3>
                  <p className="text-[11px] text-slate-400">Suma stock y registra el egreso en Finanzas</p>
                </div>
              </div>

              <form onSubmit={handleRegisterPurchase} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Insumo</label>
                  <select
                    value={purchaseIngId}
                    onChange={e => setPurchaseIngId(e.target.value)}
                    required
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  >
                    <option value="">Selecciona...</option>
                    {sortedIngredientsAlphabetical.map(i => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.purchaseUnit && i.conversionFactor ? `${i.purchaseUnit} → ${i.unit}` : i.unit})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedPurchaseIng && purchaseHasConv && (
                  <div className="bg-indigo-50/70 border border-indigo-200/70 rounded-2xl p-3 space-y-2">
                    <div className="text-[10px] font-bold text-indigo-800 uppercase tracking-wider">
                      Unidad de entrada (1 {selectedPurchaseIng.purchaseUnit} = {formatQty(purchaseFactor)} {selectedPurchaseIng.unit})
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 bg-white p-1 rounded-xl border border-indigo-100">
                      <button
                        type="button"
                        onClick={() => setPurchaseUnitMode('purchase')}
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          purchaseUnitMode === 'purchase'
                            ? 'bg-black text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Por {selectedPurchaseIng.purchaseUnit}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPurchaseUnitMode('recipe')}
                        className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          purchaseUnitMode === 'recipe'
                            ? 'bg-black text-white shadow-2xs'
                            : 'text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        Por {selectedPurchaseIng.unit}
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                      Cantidad {selectedPurchaseIng ? `(${usingPurchaseUnit ? selectedPurchaseIng.purchaseUnit : selectedPurchaseIng.unit})` : ''}
                    </label>
                    <NumericInput
                      step="any"
                      value={purchaseQty}
                      onChange={e => setPurchaseQty(e.target.value)}
                      required
                      placeholder={usingPurchaseUnit ? 'Ej. 2' : 'Ej. 10'}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Total ({currencySymbol} {activeCurrency})</label>
                    <NumericInput
                      step="any"
                      value={purchasePrice}
                      onChange={e => setPurchasePrice(e.target.value)}
                      required
                      placeholder="Ej. 12.00"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    />
                  </div>
                </div>

                {selectedPurchaseIng && rawPurchaseQty > 0 && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Ingreso al inventario:</span>
                      <span className="font-mono font-bold text-slate-900">
                        +{formatQty(previewAddedRecipeQty)} {selectedPurchaseIng.unit}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Stock resultante:</span>
                      <span className="font-mono font-bold text-emerald-700">
                        {formatQty(roundQty((selectedPurchaseIng.stock || 0) + previewAddedRecipeQty))} {selectedPurchaseIng.unit}
                      </span>
                    </div>
                    {previewUnitCost > 0 && (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>Nuevo costo receta:</span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatUnitCost(previewUnitCost, selectedPurchaseIng.unit)} / {selectedPurchaseIng.unit}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                      Alerta Min. {selectedPurchaseIng ? `(${selectedPurchaseIng.unit})` : ''}
                    </label>
                    <NumericInput
                      step="any"
                      value={purchaseMinStock}
                      onChange={e => setPurchaseMinStock(e.target.value)}
                      required
                      placeholder="Mínimo"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Método Pago</label>
                    <select
                      value={purchasePaymentMethod}
                      onChange={e => setPurchasePaymentMethod(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-3 text-xs font-bold outline-none focus:border-black"
                    >
                      {PAYMENT_METHOD_DEFINITIONS.map(pm => (
                        <option key={pm.id} value={pm.id}>{pm.shortLabel}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="p-3 bg-amber-50/70 border border-amber-200/70 rounded-xl text-[11px] text-amber-900 font-medium">
                  Al confirmar, el monto pagado se suma automáticamente como <strong>egreso (Insumos)</strong> en Finanzas.
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingPurchase}
                  className="w-full bg-black text-white py-4 rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all shadow-md mt-2 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingPurchase ? 'Registrando...' : 'Ingresar al Inventario'}
                </button>
              </form>
            </div>

            <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-[32px] p-8 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-lg mb-4">¿Cómo funciona el Inventario, Conversión y Finanzas?</h3>
                <div className="space-y-4 text-slate-600 text-sm leading-relaxed">
                  <p><strong>1. Conversión de Compra a Receta:</strong> Si compras por bulto o kilo (ej. 2 kg de pollo) y vendes o armas recetas por porciones (ej. 20 und), configúralo una sola vez en <em>Nuevo/Editar Insumo</em>. Cada compra futura en kg se convertirá automáticamente a unidades disponibles.</p>
                  <p><strong>2. Registro de Compras vs. Nuevo Insumo:</strong> Toda compra registrada en esta pestaña suma el stock y registra automáticamente un <strong>egreso en Finanzas</strong> bajo la categoría <em>Insumos</em>. Crear o editar un insumo en la pestaña <em>Insumos (Stock)</em> solo configura el catálogo/stock inicial, salvo que marques explícitamente registrar esa compra inicial como egreso.</p>
                  <p><strong>3. Costo del Plato (Food Cost):</strong> Se calcula automáticamente usando el costo unitario exacto por porción/receta.</p>
                </div>
              </div>
              <div className="p-4 bg-white/70 rounded-2xl border border-slate-200 text-xs font-mono text-slate-500 mt-6">
                💡 <strong>Tip BistroFlow:</strong> Opera con un Margen de Contribución Bruto entre el <strong>60% y el 70%</strong>.
              </div>
            </div>
          </div>
        );
      })()}

      {/* --- TAB 5: MERMAS --- */}
      {activeTab === 'waste' && (
        <div className="space-y-8 animate-fade-in">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-3xl border border-slate-100 p-6 flex items-center gap-4 shadow-sm">
              <div className="w-12 h-12 bg-rose-50 rounded-2xl flex items-center justify-center text-rose-500 shrink-0">
                <Trash2 size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Total Incidentes</span>
                <span className="text-2xl font-black text-slate-900">{wastes.length}</span>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-100 p-6 flex items-center gap-4 shadow-sm">
              <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-500 shrink-0">
                <DollarSign size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Pérdida Económica</span>
                <span className="text-2xl font-black text-rose-600">
                  ${wastes.reduce((sum, w) => sum + (w.totalLoss || 0), 0).toFixed(2)}
                </span>
                <span className="text-xs text-slate-400 font-medium block">
                  Bs. {(wastes.reduce((sum, w) => sum + (w.totalLoss || 0), 0) * exchangeRate).toFixed(2)}
                </span>
              </div>
            </div>

            <div className="bg-white rounded-3xl border border-slate-100 p-6 flex items-center gap-4 shadow-sm">
              <div className="w-12 h-12 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-500 shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">Insumo Crítico</span>
                <span className="text-sm font-bold text-slate-800 line-clamp-1">
                  {(() => {
                    const lossByIng: { [key: string]: { name: string; loss: number } } = {};
                    wastes.forEach(w => {
                      if (!lossByIng[w.ingredientId]) lossByIng[w.ingredientId] = { name: w.ingredientName, loss: 0 };
                      lossByIng[w.ingredientId].loss += (w.totalLoss || 0);
                    });
                    const sorted = Object.values(lossByIng).sort((a, b) => b.loss - a.loss);
                    return sorted.length > 0 ? `${sorted[0].name} ($${sorted[0].loss.toFixed(2)})` : 'Ninguno';
                  })()}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-1 bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 h-fit">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-8 h-8 bg-rose-500 text-white rounded-lg flex items-center justify-center">
                  <Trash2 size={16} />
                </div>
                <h3 className="font-bold text-slate-900">Registrar Desperdicio</h3>
              </div>

              <form onSubmit={handleRegisterWaste} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Insumo</label>
                  <select
                    value={wasteIngId}
                    onChange={e => setWasteIngId(e.target.value)}
                    required
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  >
                    <option value="">Selecciona...</option>
                    {sortedIngredientsAlphabetical.map(i => (
                      <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                      Cantidad {wasteIngId ? `(${ingredients.find(i => i.id === wasteIngId)?.unit || ''})` : ''}
                    </label>
                    <NumericInput
                      step="any"
                      value={wasteQty}
                      onChange={e => setWasteQty(e.target.value)}
                      required
                      placeholder="Ej. 1.5"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Motivo</label>
                    <select
                      value={wasteReason}
                      onChange={e => setWasteReason(e.target.value)}
                      required
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    >
                      <option value="Dañado/Vencido">Dañado / Vencido</option>
                      <option value="Error de Cocina">Error de Cocina</option>
                      <option value="Derrame/Caída">Derrame / Caída</option>
                      <option value="Devolución de Cliente">Devolución</option>
                      <option value="Otro">Otro</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Notas</label>
                  <textarea
                    value={wasteNote}
                    onChange={e => setWasteNote(e.target.value)}
                    placeholder="Justificación del desperdicio..."
                    rows={3}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingWaste}
                  className="w-full bg-black text-white py-4 rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all shadow-md mt-4 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmittingWaste ? 'Procesando...' : 'Registrar Merma'}
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden p-6">
                <h3 className="font-bold text-slate-900 text-sm mb-4">Registro Histórico</h3>
                {wastes.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 italic text-sm">
                    No se han registrado incidentes.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[500px]">
                      <thead>
                        <tr className="border-b border-slate-100 text-slate-400 text-[10px] uppercase tracking-widest font-bold">
                          <th className="pb-3 pr-4">Fecha / Insumo</th>
                          <th className="pb-3 pr-4">Cantidad</th>
                          <th className="pb-3 pr-4">Pérdida</th>
                          <th className="pb-3 pr-4">Motivo</th>
                          <th className="pb-3"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {wastes.map(w => (
                          <tr key={w.id} className="border-b border-slate-50 hover:bg-slate-50/20 text-xs transition-colors">
                            <td className="py-4 pr-4">
                              <div className="font-bold text-slate-900">{w.ingredientName}</div>
                              <div className="text-[10px] text-slate-400">{new Date(w.timestamp).toLocaleString('es-ES')}</div>
                            </td>
                            <td className="py-4 pr-4 font-bold font-mono text-slate-800">
                              {w.quantity} <span className="text-[10px] text-slate-400 uppercase">{w.unit}</span>
                            </td>
                            <td className="py-4 pr-4">
                              <div className="font-mono font-bold text-rose-600">{formatPrice(w.totalLoss || 0)}</div>
                            </td>
                            <td className="py-4 pr-4">
                              <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase bg-slate-100 text-slate-700">
                                {w.reason}
                              </span>
                            </td>
                            <td className="py-4 text-right">
                              <button
                                onClick={() => handleDeleteWaste(w)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {/* --- FULL-SCREEN INLINE EDITOR: CREATE / EDIT DISH (NO FLOATING MODAL) --- */}
      {(isCreatingDish || editingDish) && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="w-full flex flex-col bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-xs shrink-0"
        >
          {/* Full-Page Header */}
          <div className="px-4 sm:px-7 pt-5 pb-4 border-b border-slate-100 bg-white rounded-t-2xl sm:rounded-t-3xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => { setIsCreatingDish(false); setEditingDish(null); }}
                  className="px-3 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                >
                  <ArrowLeft size={15} />
                  <span>Volver</span>
                </button>
                <div className="min-w-0">
                  <h2 className="font-extrabold text-lg sm:text-xl text-slate-900 leading-tight truncate">
                    {isCreatingDish ? 'Nuevo Plato' : editingDish?.name || 'Editar Plato'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {isCreatingDish
                      ? 'Completa los datos básicos y usa las pestañas solo si necesitas variantes, extras o receta.'
                      : 'Navega por las pestañas para editar datos, variantes, extras o receta.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => { setIsCreatingDish(false); setEditingDish(null); }}
                  className="hidden sm:inline-flex px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveDish}
                  disabled={!dishForm.name.trim() || isSavingDish}
                  className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save size={15} />
                  <span>{isSavingDish ? 'Guardando...' : 'Guardar Plato'}</span>
                </button>
              </div>
            </div>

            {/* Clean 4-Tab Segmented Switcher */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100/90 rounded-xl max-w-2xl">
              {[
                { id: 'general' as const, label: 'General', count: 0 },
                { id: 'variants' as const, label: 'Variantes', count: dishForm.variants.length },
                { id: 'extras' as const, label: 'Extras', count: dishForm.extras.length },
                { id: 'recipe' as const, label: 'Receta', count: dishForm.recipe.length }
              ].map((tab) => {
                const isActive = dishModalTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setDishModalTab(tab.id);
                    }}
                    className={`py-2.5 px-2 sm:px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'tab-brand-active shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className={`text-[10px] font-mono tabular-nums ${isActive ? 'opacity-90' : 'text-slate-400'}`}>
                        ({tab.count})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Spacious Full-Page Form Body */}
          <div className="p-4 sm:p-7 max-w-4xl w-full">
                {/* ==================== TAB 1: GENERAL ==================== */}
                {dishModalTab === 'general' && (
                  <div className="space-y-5">
                    {/* Photo + Main Fields */}
                    <div className="flex flex-col sm:flex-row gap-5 items-start">
                      {/* Clickable Photo Uploader */}
                      <div className="flex sm:flex-col items-center gap-2.5 shrink-0 w-full sm:w-28">
                        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-slate-50 border border-dashed border-slate-300 overflow-hidden flex items-center justify-center relative group shrink-0">
                          {dishForm.image ? (
                            <>
                              <img src={dishForm.image} alt="Vista previa del platillo" className="w-full h-full object-cover" />
                              <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5">
                                <label className="text-[11px] font-bold text-white cursor-pointer hover:underline">
                                  Cambiar
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      if (!file) return;
                                      const reader = new FileReader();
                                      reader.onload = (ev) => {
                                        const img = new Image();
                                        img.onload = () => {
                                          const canvas = document.createElement('canvas');
                                          const maxSize = 600;
                                          let { width, height } = img;
                                          if (width > height && width > maxSize) {
                                            height = Math.round((height * maxSize) / width);
                                            width = maxSize;
                                          } else if (height > maxSize) {
                                            width = Math.round((width * maxSize) / height);
                                            height = maxSize;
                                          }
                                          canvas.width = width;
                                          canvas.height = height;
                                          const ctx = canvas.getContext('2d');
                                          if (ctx) {
                                            ctx.drawImage(img, 0, 0, width, height);
                                            setDishForm(prev => ({ ...prev, image: canvas.toDataURL('image/jpeg', 0.85) }));
                                          }
                                        };
                                        img.src = ev.target?.result as string;
                                      };
                                      reader.readAsDataURL(file);
                                    }}
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() => setDishForm(prev => ({ ...prev, image: '' }))}
                                  className="text-[10px] font-semibold text-rose-200 hover:text-white cursor-pointer"
                                >
                                  Quitar
                                </button>
                              </div>
                            </>
                          ) : (
                            <label className="w-full h-full flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-brand hover:bg-brand-soft/30 transition-colors cursor-pointer p-2 text-center">
                              <ImageIcon size={22} />
                              <span className="text-[11px] font-semibold leading-tight">Subir foto</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const reader = new FileReader();
                                  reader.onload = (ev) => {
                                    const img = new Image();
                                    img.onload = () => {
                                      const canvas = document.createElement('canvas');
                                      const maxSize = 600;
                                      let { width, height } = img;
                                      if (width > height && width > maxSize) {
                                        height = Math.round((height * maxSize) / width);
                                        width = maxSize;
                                      } else if (height > maxSize) {
                                        width = Math.round((width * maxSize) / height);
                                        height = maxSize;
                                      }
                                      canvas.width = width;
                                      canvas.height = height;
                                      const ctx = canvas.getContext('2d');
                                      if (ctx) {
                                        ctx.drawImage(img, 0, 0, width, height);
                                        setDishForm(prev => ({ ...prev, image: canvas.toDataURL('image/jpeg', 0.85) }));
                                      }
                                    };
                                    img.src = ev.target?.result as string;
                                  };
                                  reader.readAsDataURL(file);
                                }}
                              />
                            </label>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowImageUrlInput(prev => !prev)}
                          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1 cursor-pointer"
                        >
                          <Link2 size={12} />
                          <span>{showImageUrlInput ? 'Ocultar enlace' : 'Usar enlace'}</span>
                        </button>
                      </div>

                      {/* Core Fields: Name, Category, Price */}
                      <div className="flex-1 w-full space-y-3.5">
                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1.5">Nombre del plato</label>
                          <input
                            type="text"
                            value={dishForm.name}
                            onChange={e => setDishForm({ ...dishForm, name: e.target.value })}
                            placeholder="Ej. Burger Smash Doble Queso"
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">Categoría</label>
                            <input
                              type="text"
                              list="inventory-dish-categories"
                              value={dishForm.category}
                              onChange={e => setDishForm({ ...dishForm, category: e.target.value })}
                              placeholder="Ej. Hamburguesas"
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                            />
                            <datalist id="inventory-dish-categories">
                              {menuCategories.map(cat => (
                                <option key={cat} value={cat} />
                              ))}
                            </datalist>
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                              Precio base ({currencySymbol})
                            </label>
                            <NumericInput
                              step="any"
                              min="0"
                              value={dishForm.price}
                              onChange={e => setDishForm({ ...dishForm, price: Number(e.target.value) })}
                              placeholder="0.00"
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold font-mono tabular-nums text-right text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {showImageUrlInput && (
                      <div>
                        <label className="text-xs font-semibold text-slate-600 block mb-1">Enlace de imagen (URL)</label>
                        <input
                          type="text"
                          value={dishForm.image.startsWith('data:image') ? '' : dishForm.image}
                          onChange={e => setDishForm({ ...dishForm, image: e.target.value })}
                          placeholder="https://..."
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                      </div>
                    )}

                    {/* Description + Prep Time */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                      <div className="sm:col-span-8">
                        <label className="text-xs font-semibold text-slate-700 block mb-1.5">Descripción (opcional)</label>
                        <input
                          type="text"
                          value={dishForm.description}
                          onChange={e => setDishForm({ ...dishForm, description: e.target.value })}
                          placeholder="Pan brioche, doble carne, queso cheddar y salsa especial..."
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="text-xs font-semibold text-slate-700 block mb-1.5">Preparación (min)</label>
                        <NumericInput
                          allowDecimal={false}
                          min="1"
                          value={dishForm.preparationTime}
                          onChange={e => setDishForm({ ...dishForm, preparationTime: e.target.value ? Number(e.target.value) : '' })}
                          placeholder="12"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium font-mono tabular-nums text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                      </div>
                    </div>

                    {/* Collapsible: Horario y Etiquetas */}
                    <div className="pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setShowGeneralAdvanced(prev => !prev)}
                        className="w-full flex items-center justify-between py-1.5 text-left cursor-pointer group"
                      >
                        <div>
                          <span className="text-xs font-bold text-slate-700 group-hover:text-slate-900">
                            Horario y etiquetas
                          </span>
                          <span className="text-xs text-slate-400 ml-2">
                            {dishForm.scheduleType === 'always' ? 'Siempre disponible' :
                              dishForm.scheduleType === 'breakfast' ? 'Desayuno' :
                              dishForm.scheduleType === 'lunch' ? 'Almuerzo' :
                              dishForm.scheduleType === 'dinner' ? 'Cena' :
                              `${dishForm.availableFrom}–${dishForm.availableTo}`}
                            {dishForm.alerts.length > 0 ? ` · ${dishForm.alerts.length} etiquetas` : ''}
                          </span>
                        </div>
                        {showGeneralAdvanced ? (
                          <ChevronUp size={16} className="text-slate-400" />
                        ) : (
                          <ChevronDown size={16} className="text-slate-400" />
                        )}
                      </button>

                      {showGeneralAdvanced && (
                        <div className="mt-3.5 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                            <div>
                              <label className="text-xs font-semibold text-slate-600 block mb-1.5">Disponibilidad</label>
                              <select
                                value={dishForm.scheduleType}
                                onChange={e => setDishForm({ ...dishForm, scheduleType: e.target.value as any })}
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-800 outline-none focus:bg-white focus:border-brand"
                              >
                                <option value="always">Siempre disponible</option>
                                <option value="breakfast">Desayuno (06:00 - 11:30)</option>
                                <option value="lunch">Almuerzo (11:30 - 17:00)</option>
                                <option value="dinner">Cena (17:00 - 23:59)</option>
                                <option value="custom">Horario personalizado</option>
                              </select>
                            </div>
                            {dishForm.scheduleType === 'custom' && (
                              <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1.5">Desde</label>
                                  <input
                                    type="time"
                                    value={dishForm.availableFrom}
                                    onChange={e => setDishForm({ ...dishForm, availableFrom: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand"
                                  />
                                </div>
                                <div>
                                  <label className="text-xs font-semibold text-slate-600 block mb-1.5">Hasta</label>
                                  <input
                                    type="time"
                                    value={dishForm.availableTo}
                                    onChange={e => setDishForm({ ...dishForm, availableTo: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand"
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          <div>
                            <label className="text-xs font-semibold text-slate-600 block mb-2">Etiquetas del plato</label>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { id: 'Popular', label: 'Más vendido' },
                                { id: 'Chef-Special', label: 'Recomendado' },
                                { id: 'New', label: 'Nuevo' },
                                { id: 'Spicy', label: 'Picante' },
                                { id: 'Gluten-Free', label: 'Sin gluten' },
                                { id: 'Lactose-Free', label: 'Sin lactosa' },
                                { id: 'Vegan', label: 'Vegano' },
                                { id: 'Vegetarian', label: 'Vegetariano' },
                                { id: 'Slow-Prep', label: 'Prep. lenta' }
                              ].map(tag => {
                                const isSelected = dishForm.alerts.includes(tag.id);
                                return (
                                  <button
                                    type="button"
                                    key={tag.id}
                                    onClick={() => {
                                      setDishForm(prev => ({
                                        ...prev,
                                        alerts: prev.alerts.includes(tag.id)
                                          ? prev.alerts.filter(id => id !== tag.id)
                                          : [...prev.alerts, tag.id]
                                      }));
                                    }}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border cursor-pointer ${
                                      isSelected
                                        ? 'tab-brand-active border-brand'
                                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {tag.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* ==================== TAB 2: VARIANTES ==================== */}
                {dishModalTab === 'variants' && (
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Tamaños, sabores o presentaciones</h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Cada variante reemplaza el precio base. Solo necesitas nombre y precio.
                      </p>
                    </div>

                    {/* Simple 2-Field Quick Add Row */}
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        placeholder="Nombre (ej. Pequeño, Grande, Con Pollo...)"
                        value={variantFormName}
                        onChange={e => setVariantFormName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const name = variantFormName.trim();
                            if (!name) return;
                            const price = variantFormPrice !== '' ? parseFloat(variantFormPrice) || 0 : Number(dishForm.price) || 0;
                            setDishForm(prev => ({
                              ...prev,
                              variants: [...prev.variants, { id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, price }]
                            }));
                            setVariantFormName('');
                            setVariantFormPrice('');
                          }
                        }}
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                      <div className="flex gap-2">
                        <div className="relative w-32 shrink-0">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                            {currencySymbol}
                          </span>
                          <NumericInput
                            step="0.01"
                            min="0"
                            placeholder={Number(dishForm.price || 0).toFixed(2)}
                            value={variantFormPrice}
                            onChange={e => setVariantFormPrice(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const name = variantFormName.trim();
                                if (!name) return;
                                const price = variantFormPrice !== '' ? parseFloat(variantFormPrice) || 0 : Number(dishForm.price) || 0;
                                setDishForm(prev => ({
                                  ...prev,
                                  variants: [...prev.variants, { id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, price }]
                                }));
                                setVariantFormName('');
                                setVariantFormPrice('');
                              }
                            }}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-7 pr-3 py-2.5 text-sm font-bold font-mono tabular-nums text-right outline-none focus:bg-white focus:border-brand transition-colors"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const name = variantFormName.trim();
                            if (!name) return;
                            const price = variantFormPrice !== '' ? parseFloat(variantFormPrice) || 0 : Number(dishForm.price) || 0;
                            setDishForm(prev => ({
                              ...prev,
                              variants: [...prev.variants, { id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name, price }]
                            }));
                            setVariantFormName('');
                            setVariantFormPrice('');
                          }}
                          disabled={!variantFormName.trim()}
                          className="px-4 py-2.5 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                        >
                          <Plus size={15} />
                          <span>Agregar</span>
                        </button>
                      </div>
                    </div>

                    {/* Quick Presets Bar */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-slate-400 font-medium">Plantillas rápidas:</span>
                      <button
                        type="button"
                        onClick={() => {
                          const base = Number(dishForm.price) || 8;
                          const p30 = Math.round(base * 1.35 * 10) / 10;
                          setDishForm(prev => ({
                            ...prev,
                            variants: [
                              ...prev.variants,
                              { id: `var-${Date.now()}-1`, name: '15 cm (Regular)', price: base },
                              { id: `var-${Date.now()}-2`, name: '30 cm (Grande)', price: p30 }
                            ]
                          }));
                        }}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer transition-colors"
                      >
                        + 15cm / 30cm
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const base = Number(dishForm.price) || 10;
                          setDishForm(prev => ({
                            ...prev,
                            variants: [
                              ...prev.variants,
                              { id: `var-${Date.now()}-p`, name: 'Pequeño', price: Math.round(base * 0.8 * 10) / 10 },
                              { id: `var-${Date.now()}-m`, name: 'Mediano', price: base },
                              { id: `var-${Date.now()}-g`, name: 'Grande', price: Math.round(base * 1.4 * 10) / 10 }
                            ]
                          }));
                        }}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer transition-colors"
                      >
                        + Pequeño / Mediano / Grande
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const base = Number(dishForm.price) || 12;
                          setDishForm(prev => ({
                            ...prev,
                            variants: [
                              ...prev.variants,
                              { id: `var-${Date.now()}-pol`, name: 'Con Pollo', price: base },
                              { id: `var-${Date.now()}-cam`, name: 'Con Camarón', price: base + 3 },
                              { id: `var-${Date.now()}-mix`, name: 'Mixto', price: base + 5 }
                            ]
                          }));
                        }}
                        className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer transition-colors"
                      >
                        + Pollo / Camarón / Mixto
                      </button>
                    </div>

                    {/* Clean Variants List */}
                    {dishForm.variants.length === 0 ? (
                      <div className="py-10 text-center border border-dashed border-slate-200 rounded-2xl">
                        <p className="text-sm font-semibold text-slate-600">Sin variantes agregadas</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Este plato se venderá al precio único de {formatPrice(Number(dishForm.price) || 0)}.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                        {dishForm.variants.map((variant, vIdx) => {
                          const linkedCount = variant.recipe?.length || 0;
                          const isStockOpen = expandedVariantStockIdx === vIdx;
                          return (
                            <div key={variant.id || vIdx} className="bg-white">
                              <div className="px-3.5 py-2.5 flex items-center gap-2.5">
                                <input
                                  type="text"
                                  value={variant.name}
                                  onChange={(e) => {
                                    const updated = [...dishForm.variants];
                                    updated[vIdx] = { ...updated[vIdx], name: e.target.value };
                                    setDishForm(prev => ({ ...prev, variants: updated }));
                                  }}
                                  className="flex-1 min-w-0 bg-transparent hover:bg-slate-50 focus:bg-slate-50 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-800 outline-none transition-colors"
                                />
                                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 shrink-0">
                                  <span className="text-xs font-bold text-slate-400">{currencySymbol}</span>
                                  <NumericInput
                                    step="0.01"
                                    min="0"
                                    value={variant.price}
                                    onChange={(e) => {
                                      const val = parseFloat(e.target.value) || 0;
                                      const updated = [...dishForm.variants];
                                      updated[vIdx] = { ...updated[vIdx], price: val };
                                      setDishForm(prev => ({ ...prev, variants: updated }));
                                    }}
                                    className="w-16 bg-transparent font-mono tabular-nums text-xs font-bold text-slate-900 outline-none text-right"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setExpandedVariantStockIdx(isStockOpen ? null : vIdx);
                                    setVariantFormIngId('');
                                    setVariantFormQty('1');
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                                    linkedCount > 0 || isStockOpen
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                  }`}
                                  title="Configurar descuento de inventario para esta variante"
                                >
                                  <Package size={13} />
                                  <span className="hidden sm:inline">
                                    {linkedCount > 0 ? `Stock (${linkedCount})` : 'Stock'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (expandedVariantStockIdx === vIdx) setExpandedVariantStockIdx(null);
                                    setDishForm(prev => ({ ...prev, variants: prev.variants.filter((_, i) => i !== vIdx) }));
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                  title="Eliminar variante"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>

                              {/* Optional Per-Variant Inventory Drawer */}
                              {isStockOpen && (
                                <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 space-y-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold text-slate-600">
                                      Insumos que descuenta "{variant.name}" (opcional)
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setExpandedVariantStockIdx(null)}
                                      className="text-xs font-semibold text-slate-400 hover:text-slate-700 cursor-pointer"
                                    >
                                      Listo
                                    </button>
                                  </div>

                                  {variant.recipe && variant.recipe.length > 0 ? (
                                    <div className="space-y-1.5">
                                      {variant.recipe.map((ri, riIdx) => {
                                        const ing = ingredients.find(i => i.id === ri.ingredientId);
                                        return (
                                          <div key={riIdx} className="flex items-center justify-between gap-2 text-xs bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                                            <span className="font-semibold text-slate-700 truncate">
                                              {ing ? ing.name : 'Insumo'}
                                            </span>
                                            <div className="flex items-center gap-2 shrink-0">
                                              <NumericInput
                                                step="any"
                                                min="0.01"
                                                value={ri.quantity}
                                                onChange={(e) => {
                                                  const val = parseFloat(e.target.value) || 0;
                                                  const updated = [...dishForm.variants];
                                                  const rec = [...(updated[vIdx].recipe || [])];
                                                  rec[riIdx] = { ...rec[riIdx], quantity: val };
                                                  updated[vIdx] = { ...updated[vIdx], recipe: rec };
                                                  setDishForm(prev => ({ ...prev, variants: updated }));
                                                }}
                                                className="w-16 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-center font-mono tabular-nums font-bold text-slate-800 outline-none"
                                              />
                                              <span className="text-slate-500 w-8">{ing ? ing.unit : 'und'}</span>
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  const updated = [...dishForm.variants];
                                                  updated[vIdx] = { ...updated[vIdx], recipe: (updated[vIdx].recipe || []).filter((_, i) => i !== riIdx) };
                                                  setDishForm(prev => ({ ...prev, variants: updated }));
                                                }}
                                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                                              >
                                                <X size={14} />
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <p className="text-xs text-slate-400">
                                      Si no agregas insumos aquí, usará la receta base del plato.
                                    </p>
                                  )}

                                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                                    <select
                                      value={variantFormIngId}
                                      onChange={e => setVariantFormIngId(e.target.value)}
                                      className="flex-1 min-w-0 w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-brand"
                                    >
                                      <option value="">Elegir insumo del inventario...</option>
                                      {sortedIngredientsAlphabetical.map(ing => (
                                        <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                                      ))}
                                    </select>
                                    <NumericInput
                                      step="any"
                                      min="0.01"
                                      value={variantFormQty}
                                      onChange={e => setVariantFormQty(e.target.value)}
                                      placeholder="Cant."
                                      className="w-20 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold font-mono tabular-nums text-center outline-none focus:border-brand"
                                    />
                                    <button
                                      type="button"
                                      disabled={!variantFormIngId}
                                      onClick={() => {
                                        if (!variantFormIngId) return;
                                        const qty = parseFloat(variantFormQty) || 1;
                                        const updated = [...dishForm.variants];
                                        const currentRecipe = [...(updated[vIdx].recipe || [])];
                                        const existingIdx = currentRecipe.findIndex(r => r.ingredientId === variantFormIngId);
                                        if (existingIdx >= 0) {
                                          currentRecipe[existingIdx] = { ...currentRecipe[existingIdx], quantity: currentRecipe[existingIdx].quantity + qty };
                                        } else {
                                          currentRecipe.push({ ingredientId: variantFormIngId, quantity: qty });
                                        }
                                        updated[vIdx] = { ...updated[vIdx], recipe: currentRecipe };
                                        setDishForm(prev => ({ ...prev, variants: updated }));
                                        setVariantFormIngId('');
                                        setVariantFormQty('1');
                                      }}
                                      className="px-3 py-1.5 btn-brand rounded-lg text-xs font-bold cursor-pointer disabled:opacity-40"
                                    >
                                      Añadir
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== TAB 3: EXTRAS / ADICIONALES ==================== */}
                {dishModalTab === 'extras' && (
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Extras y adicionales</h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Opciones que el cliente o mesero puede sumar al plato por un costo extra.
                      </p>
                    </div>

                    {/* Simple 2-Field Quick Add Row */}
                    <div className="space-y-2.5">
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <input
                          type="text"
                          placeholder="Nombre del extra (ej. Tocineta, Queso Cheddar, Huevo...)"
                          value={extraFormName}
                          onChange={e => setExtraFormName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const name = extraFormName.trim();
                              if (!name) return;
                              const price = parseFloat(extraFormPrice) || 0;
                              const qty = parseFloat(extraFormQty) || 1;
                              const newExtra: ExtraOption = {
                                name,
                                price,
                                ...(extraLinkStock && extraFormIngId ? { ingredientId: extraFormIngId, quantity: qty } : {})
                              };
                              setDishForm(prev => ({ ...prev, extras: [...prev.extras, newExtra] }));
                              setExtraFormIngId('');
                              setExtraFormName('');
                              setExtraFormPrice('');
                              setExtraFormQty('1');
                            }
                          }}
                          className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                        <div className="flex gap-2">
                          <div className="relative w-32 shrink-0">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                              +{currencySymbol}
                            </span>
                            <NumericInput
                              step="0.01"
                              min="0"
                              placeholder="1.50"
                              value={extraFormPrice}
                              onChange={e => setExtraFormPrice(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const name = extraFormName.trim();
                                  if (!name) return;
                                  const price = parseFloat(extraFormPrice) || 0;
                                  const qty = parseFloat(extraFormQty) || 1;
                                  const newExtra: ExtraOption = {
                                    name,
                                    price,
                                    ...(extraLinkStock && extraFormIngId ? { ingredientId: extraFormIngId, quantity: qty } : {})
                                  };
                                  setDishForm(prev => ({ ...prev, extras: [...prev.extras, newExtra] }));
                                  setExtraFormIngId('');
                                  setExtraFormName('');
                                  setExtraFormPrice('');
                                  setExtraFormQty('1');
                                }
                              }}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-sm font-bold font-mono tabular-nums text-right outline-none focus:bg-white focus:border-brand transition-colors"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const name = extraFormName.trim();
                              if (!name) return;
                              const price = parseFloat(extraFormPrice) || 0;
                              const qty = parseFloat(extraFormQty) || 1;
                              const newExtra: ExtraOption = {
                                name,
                                price,
                                ...(extraLinkStock && extraFormIngId ? { ingredientId: extraFormIngId, quantity: qty } : {})
                              };
                              setDishForm(prev => ({ ...prev, extras: [...prev.extras, newExtra] }));
                              setExtraFormIngId('');
                              setExtraFormName('');
                              setExtraFormPrice('');
                              setExtraFormQty('1');
                            }}
                            disabled={!extraFormName.trim()}
                            className="px-4 py-2.5 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                          >
                            <Plus size={15} />
                            <span>Agregar</span>
                          </button>
                        </div>
                      </div>

                      {/* Optional Inventory Link Toggle */}
                      <div className="space-y-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={extraLinkStock}
                            onChange={(e) => {
                              setExtraLinkStock(e.target.checked);
                              if (!e.target.checked) setExtraFormIngId('');
                            }}
                            className="rounded border-slate-300 text-brand focus:ring-0 cursor-pointer"
                          />
                          <span>Vincular a un insumo del inventario para descontar stock</span>
                        </label>

                        {extraLinkStock && (
                          <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center bg-slate-50 border border-slate-200/80 rounded-xl p-2.5">
                            <select
                              value={extraFormIngId}
                              onChange={(e) => {
                                const ingId = e.target.value;
                                setExtraFormIngId(ingId);
                                const sel = ingredients.find(i => i.id === ingId);
                                if (sel && !extraFormName) setExtraFormName(sel.name);
                              }}
                              className="flex-1 min-w-0 w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand"
                            >
                              <option value="">Selecciona un insumo...</option>
                              {sortedIngredientsAlphabetical.map(ing => (
                                <option key={ing.id} value={ing.id}>
                                  {ing.name} ({ing.stock} {ing.unit})
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <NumericInput
                                step="any"
                                min="0.01"
                                value={extraFormQty}
                                onChange={e => setExtraFormQty(e.target.value)}
                                className="w-16 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold font-mono tabular-nums text-center outline-none focus:border-brand"
                              />
                              <span className="text-xs text-slate-500 font-medium">
                                {ingredients.find(i => i.id === extraFormIngId)?.unit || 'und'}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Clean Extras List */}
                    {dishForm.extras.length === 0 ? (
                      <div className="py-10 text-center border border-dashed border-slate-200 rounded-2xl">
                        <p className="text-sm font-semibold text-slate-600">Sin extras configurados</p>
                        <p className="text-xs text-slate-400 mt-1">
                          Agrega toppings, salsas o porciones adicionales arriba.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                        {dishForm.extras.map((extra, idx) => {
                          const linkedIng = ingredients.find(i => i.id === extra.ingredientId);
                          const isStockOpen = expandedExtraStockIdx === idx;
                          return (
                            <div key={idx} className="bg-white">
                              <div className="px-3.5 py-2.5 flex items-center gap-2.5">
                                <input
                                  type="text"
                                  value={extra.name}
                                  onChange={(e) => {
                                    const updated = [...dishForm.extras];
                                    updated[idx] = { ...updated[idx], name: e.target.value };
                                    setDishForm(prev => ({ ...prev, extras: updated }));
                                  }}
                                  className="flex-1 min-w-0 bg-transparent hover:bg-slate-50 focus:bg-slate-50 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-800 outline-none transition-colors"
                                />
                                <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 shrink-0">
                                  <span className="text-xs font-bold text-slate-400">+{currencySymbol}</span>
                                  <NumericInput
                                    step="0.01"
                                    min="0"
                                    value={extra.price}
                                    onChange={(e) => {
                                      const val = parseFloat(e.target.value) || 0;
                                      const updated = [...dishForm.extras];
                                      updated[idx] = { ...updated[idx], price: val };
                                      setDishForm(prev => ({ ...prev, extras: updated }));
                                    }}
                                    className="w-16 bg-transparent font-mono tabular-nums text-xs font-bold text-slate-900 outline-none text-right"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setExpandedExtraStockIdx(isStockOpen ? null : idx)}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                                    linkedIng || isStockOpen
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                                  }`}
                                  title="Vincular con inventario"
                                >
                                  <Package size={13} />
                                  <span className="hidden sm:inline">
                                    {linkedIng ? `${extra.quantity ?? 1} ${linkedIng.unit}` : 'Stock'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (expandedExtraStockIdx === idx) setExpandedExtraStockIdx(null);
                                    setDishForm(prev => ({ ...prev, extras: prev.extras.filter((_, i) => i !== idx) }));
                                  }}
                                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                                  title="Eliminar extra"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>

                              {/* Optional Per-Extra Stock Drawer */}
                              {isStockOpen && (
                                <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center gap-2">
                                  <select
                                    value={extra.ingredientId || ''}
                                    onChange={(e) => {
                                      const ingId = e.target.value;
                                      const updated = [...dishForm.extras];
                                      if (!ingId) {
                                        const { ingredientId: _removedId, quantity: _removedQty, ...rest } = updated[idx];
                                        updated[idx] = rest;
                                      } else {
                                        updated[idx] = { ...updated[idx], ingredientId: ingId, quantity: updated[idx].quantity ?? 1 };
                                      }
                                      setDishForm(prev => ({ ...prev, extras: updated }));
                                    }}
                                    className="flex-1 min-w-[180px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand"
                                  >
                                    <option value="">Sin descontar inventario</option>
                                    {sortedIngredientsAlphabetical.map(ing => (
                                      <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                                    ))}
                                  </select>
                                  {extra.ingredientId && (
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs text-slate-500">Descontar:</span>
                                      <NumericInput
                                        step="any"
                                        min="0.01"
                                        value={extra.quantity ?? 1}
                                        onChange={(e) => {
                                          const val = parseFloat(e.target.value) || 0;
                                          const updated = [...dishForm.extras];
                                          updated[idx] = { ...updated[idx], quantity: val };
                                          setDishForm(prev => ({ ...prev, extras: updated }));
                                        }}
                                        className="w-16 bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold font-mono tabular-nums text-center outline-none focus:border-brand"
                                      />
                                      <span className="text-xs font-semibold text-slate-600">
                                        {linkedIng?.unit || 'und'}
                                      </span>
                                    </div>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedExtraStockIdx(null)}
                                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 ml-auto cursor-pointer"
                                  >
                                    Listo
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* ==================== TAB 4: RECETA (ESCANDALLO) ==================== */}
                {dishModalTab === 'recipe' && (() => {
                  const baseFoodCost = dishForm.recipe.reduce((acc, ri) => {
                    const ing = ingredients.find(i => i.id === ri.ingredientId);
                    return acc + ((ing?.cost || 0) * ri.quantity);
                  }, 0);
                  const salePrice = Number(dishForm.price) || 0;
                  const marginAmount = salePrice - baseFoodCost;
                  const marginPct = salePrice > 0 ? (marginAmount / salePrice) * 100 : 0;
                  const selectedRecipeIng = ingredients.find(i => i.id === dishRecipeIngId);

                  return (
                    <div className="space-y-5">
                      {/* Live Cost & Margin Bar */}
                      <div className="grid grid-cols-3 divide-x divide-slate-200/80 bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 text-center">
                        <div>
                          <span className="text-[11px] font-medium text-slate-500 block">Precio venta</span>
                          <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                            {formatPrice(salePrice)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-slate-500 block">Costo insumos</span>
                          <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                            {formatPrice(baseFoodCost)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-slate-500 block">Margen bruto</span>
                          <span className={`text-sm font-extrabold font-mono tabular-nums ${marginAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            {formatPrice(marginAmount)} ({marginPct.toFixed(0)}%)
                          </span>
                        </div>
                      </div>

                      {/* Simple 1-Line Ingredient Picker */}
                      <div className="flex flex-col sm:flex-row gap-2.5">
                        <select
                          value={dishRecipeIngId}
                          onChange={e => setDishRecipeIngId(e.target.value)}
                          className="flex-1 min-w-0 w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-brand transition-colors"
                        >
                          <option value="">Selecciona un insumo del inventario...</option>
                          {sortedIngredientsAlphabetical.map(ing => (
                            <option key={ing.id} value={ing.id}>
                              {ing.name} (Stock: {ing.stock} {ing.unit})
                            </option>
                          ))}
                        </select>
                        <div className="flex gap-2">
                          <div className="relative w-28 shrink-0">
                            <NumericInput
                              step="any"
                              min="0.01"
                              placeholder="1"
                              value={dishRecipeQty}
                              onChange={e => setDishRecipeQty(e.target.value)}
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-10 py-2.5 text-sm font-bold font-mono tabular-nums outline-none focus:bg-white focus:border-brand transition-colors"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                              {selectedRecipeIng ? selectedRecipeIng.unit : 'und'}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={!dishRecipeIngId}
                            onClick={() => {
                              if (!dishRecipeIngId) return;
                              const qty = parseFloat(dishRecipeQty) || 1;
                              const existingIdx = dishForm.recipe.findIndex(r => r.ingredientId === dishRecipeIngId);
                              const updated = [...dishForm.recipe];
                              if (existingIdx >= 0) {
                                updated[existingIdx] = { ...updated[existingIdx], quantity: updated[existingIdx].quantity + qty };
                              } else {
                                updated.push({ ingredientId: dishRecipeIngId, quantity: qty });
                              }
                              setDishForm(prev => ({ ...prev, recipe: updated }));
                              setDishRecipeIngId('');
                              setDishRecipeQty('1');
                            }}
                            className="px-4 py-2.5 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                          >
                            <Plus size={15} />
                            <span>Agregar</span>
                          </button>
                        </div>
                      </div>

                      {/* Recipe Ingredients List */}
                      {dishForm.recipe.length === 0 ? (
                        <div className="py-10 text-center border border-dashed border-slate-200 rounded-2xl">
                          <p className="text-sm font-semibold text-slate-600">Sin receta asignada</p>
                          <p className="text-xs text-slate-400 mt-1">
                            Agrega los insumos que se descuentan automáticamente al vender este plato.
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                          {dishForm.recipe.map((recipeItem, idx) => {
                            const ing = ingredients.find(i => i.id === recipeItem.ingredientId);
                            const ingCost = (ing?.cost || 0) * recipeItem.quantity;
                            return (
                              <div key={idx} className="px-4 py-2.5 bg-white flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <span className="text-sm font-semibold text-slate-800 block truncate">
                                    {ing ? ing.name : 'Insumo'}
                                  </span>
                                  {ing && (
                                    <span className="text-xs text-slate-400">
                                      Disponible: {ing.stock} {ing.unit}
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1">
                                    <NumericInput
                                      step="any"
                                      min="0.01"
                                      value={recipeItem.quantity}
                                      onChange={(e) => {
                                        const val = parseFloat(e.target.value) || 0;
                                        const updated = [...dishForm.recipe];
                                        updated[idx] = { ...updated[idx], quantity: val };
                                        setDishForm(prev => ({ ...prev, recipe: updated }));
                                      }}
                                      className="w-16 bg-transparent font-mono tabular-nums text-xs font-bold text-slate-900 outline-none text-center"
                                    />
                                    <span className="text-xs font-medium text-slate-500">{ing ? ing.unit : 'und'}</span>
                                  </div>
                                  <span className="text-xs font-bold font-mono tabular-nums text-slate-600 w-16 text-right">
                                    {formatPrice(ingCost)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setDishForm(prev => ({ ...prev, recipe: prev.recipe.filter((_, i) => i !== idx) }))}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                    title="Quitar insumo"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

          {/* Bottom Action Footer with Live Summary */}
          <div className="px-4 sm:px-7 py-4 border-t border-slate-100 bg-slate-50/70 rounded-b-2xl sm:rounded-b-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500 font-medium flex flex-wrap items-center gap-1.5">
              <span className="font-mono tabular-nums font-bold text-slate-800">
                {formatPrice(Number(dishForm.price) || 0)}
              </span>
              {dishForm.variants.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{dishForm.variants.length} {dishForm.variants.length === 1 ? 'variante' : 'variantes'}</span>
                </>
              )}
              {dishForm.extras.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{dishForm.extras.length} {dishForm.extras.length === 1 ? 'extra' : 'extras'}</span>
                </>
              )}
              {dishForm.recipe.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{dishForm.recipe.length} {dishForm.recipe.length === 1 ? 'insumo' : 'insumos'}</span>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => { setIsCreatingDish(false); setEditingDish(null); }}
                className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar y Volver
              </button>
              <button
                type="button"
                onClick={handleSaveDish}
                disabled={!dishForm.name.trim() || isSavingDish}
                className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save size={15} />
                <span>{isSavingDish ? 'Guardando...' : 'Guardar Plato'}</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* --- FULL-SCREEN INLINE VIEW: EDICIÓN EN LOTE --- */}
      {isBulkEditing && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5"
        >
          {/* Top Header */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => { playClickSound(); setIsBulkEditing(false); }}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Volver al Menú</span>
              </button>
              <div>
                <h2 className="text-lg font-black text-slate-900">Edición en Lote</h2>
                <p className="text-xs text-slate-500">
                  Aplicar cambios simultáneos a <span className="font-bold text-slate-800">{selectedMenuItems.length}</span> {selectedMenuItems.length === 1 ? 'plato seleccionado' : 'platos seleccionados'}. Solo se actualizarán los bloques activados.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsBulkEditing(false)}
                className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleApplyBulkEdit}
                disabled={
                  isApplyingBulk ||
                  selectedMenuItems.length === 0 ||
                  !(bulkCategoryEnabled || bulkPriceEnabled || bulkExtraEnabled || bulkPrepEnabled || bulkScheduleEnabled)
                }
                className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save size={15} />
                <span>{isApplyingBulk ? 'Aplicando...' : `Aplicar a ${selectedMenuItems.length} platos`}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left: Toggleable Bulk Controls */}
            <div className="lg:col-span-7 space-y-4">
              {/* 1. Categoría */}
              <div className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${bulkCategoryEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'}`}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkCategoryEnabled}
                      onChange={(e) => setBulkCategoryEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">Cambiar Categoría</div>
                      <div className="text-xs text-slate-500">Mueve todos los platos seleccionados a una categoría existente o nueva.</div>
                    </div>
                  </div>
                  <Tag size={16} className="text-slate-400 shrink-0" />
                </label>

                {bulkCategoryEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <select
                      value={bulkCategoryValue}
                      onChange={(e) => setBulkCategoryValue(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 outline-none focus:border-black"
                    >
                      {menuCategories.map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                      <option value="__custom__">+ Nueva categoría...</option>
                    </select>
                    {bulkCategoryValue === '__custom__' && (
                      <input
                        type="text"
                        value={bulkCustomCategory}
                        onChange={(e) => setBulkCustomCategory(e.target.value)}
                        placeholder="Ej. Especiales de Temporada"
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-black"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* 2. Precios */}
              <div className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${bulkPriceEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'}`}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkPriceEnabled}
                      onChange={(e) => setBulkPriceEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">Ajustar Precios en Lote</div>
                      <div className="text-xs text-slate-500">Aumenta o reduce por porcentaje, suma/resta un monto o fija un precio único.</div>
                    </div>
                  </div>
                  <DollarSign size={16} className="text-slate-400 shrink-0" />
                </label>

                {bulkPriceEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'percent', label: '% Porcentaje' },
                        { id: 'fixed_delta', label: `${currencySymbol} Sumar / Restar` },
                        { id: 'set', label: 'Precio Fijo' }
                      ].map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setBulkPriceMode(mode.id as any)}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            bulkPriceMode === mode.id
                              ? 'tab-brand-active border-transparent'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <NumericInput
                        allowNegative
                        step="any"
                        value={bulkPriceValue}
                        onChange={(e) => setBulkPriceValue(e.target.value)}
                        placeholder={
                          bulkPriceMode === 'percent'
                            ? 'Ej. 10 para +10% o -15 para -15%'
                            : bulkPriceMode === 'fixed_delta'
                              ? 'Ej. 1.5 para +$1.50 o -1 para -$1.00'
                              : 'Ej. 9.99'
                        }
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold outline-none focus:border-black"
                      />

                      {bulkPriceMode === 'percent' && (
                        <div className="flex items-center gap-1.5">
                          {['-10', '-5', '5', '10', '15'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setBulkPriceValue(preset)}
                              className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                            >
                              {Number(preset) > 0 ? `+${preset}%` : `${preset}%`}
                            </button>
                          ))}
                        </div>
                      )}

                      {bulkPriceMode === 'fixed_delta' && (
                        <div className="flex items-center gap-1.5">
                          {['-1', '-0.5', '0.5', '1', '2'].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setBulkPriceValue(preset)}
                              className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                            >
                              {Number(preset) > 0 ? `+${currencySymbol}${preset}` : `-${currencySymbol}${Math.abs(Number(preset))}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Agregar Extra en Lote */}
              <div className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${bulkExtraEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'}`}>
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkExtraEnabled}
                      onChange={(e) => setBulkExtraEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">Agregar Extra Compartido</div>
                      <div className="text-xs text-slate-500">Añade un extra (ej. Queso Amarillo, Tocineta) a todos los platos sin borrar sus extras actuales.</div>
                    </div>
                  </div>
                  <Plus size={16} className="text-slate-400 shrink-0" />
                </label>

                {bulkExtraEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      value={bulkExtraName}
                      onChange={(e) => setBulkExtraName(e.target.value)}
                      placeholder="Nombre del extra (ej. Extra Tocineta)"
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-black"
                    />
                    <NumericInput
                      step="any"
                      min="0"
                      value={bulkExtraPrice}
                      onChange={(e) => setBulkExtraPrice(e.target.value)}
                      placeholder={`Precio extra (${currencySymbol})`}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                    />
                    <select
                      value={bulkExtraIngId}
                      onChange={(e) => setBulkExtraIngId(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-black"
                    >
                      <option value="">Sin vincular a insumo (opcional)</option>
                      {ingredients.map((ing) => (
                        <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                      ))}
                    </select>
                    {bulkExtraIngId && (
                      <NumericInput
                        step="any"
                        min="0.01"
                        value={bulkExtraIngQty}
                        onChange={(e) => setBulkExtraIngQty(e.target.value)}
                        placeholder="Cantidad a descontar"
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* 4. Tiempo de preparación y horario */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className={`bg-white rounded-2xl border transition-all p-5 space-y-3 ${bulkPrepEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'}`}>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkPrepEnabled}
                      onChange={(e) => setBulkPrepEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div className="text-sm font-black text-slate-900">Tiempo Prep. (min)</div>
                  </label>
                  {bulkPrepEnabled && (
                    <NumericInput
                      allowDecimal={false}
                      min="1"
                      value={bulkPrepTime}
                      onChange={(e) => setBulkPrepTime(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                    />
                  )}
                </div>

                <div className={`bg-white rounded-2xl border transition-all p-5 space-y-3 ${bulkScheduleEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'}`}>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkScheduleEnabled}
                      onChange={(e) => setBulkScheduleEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div className="text-sm font-black text-slate-900">Disponibilidad / Horario</div>
                  </label>
                  {bulkScheduleEnabled && (
                    <div className="space-y-2">
                      <select
                        value={bulkScheduleType}
                        onChange={(e) => setBulkScheduleType(e.target.value as any)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-black"
                      >
                        <option value="always">Todo el día</option>
                        <option value="breakfast">Solo Desayuno</option>
                        <option value="lunch">Solo Almuerzo</option>
                        <option value="dinner">Solo Cena</option>
                        <option value="custom">Horario Personalizado</option>
                      </select>
                      {bulkScheduleType === 'custom' && (
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="time"
                            value={bulkAvailableFrom}
                            onChange={(e) => setBulkAvailableFrom(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
                          />
                          <input
                            type="time"
                            value={bulkAvailableTo}
                            onChange={(e) => setBulkAvailableTo(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Live Preview of Selected Dishes */}
            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900">Vista Previa ({selectedMenuItems.length})</h3>
                  <p className="text-[11px] text-slate-500">Revisa cómo quedarán tus platos antes de aplicar.</p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {selectedMenuItems.map((item) => {
                  const previewPrice = bulkPriceEnabled && bulkPriceValue.trim() !== ''
                    ? computeBulkNewPrice(item.price)
                    : item.price;
                  const priceDiff = previewPrice - item.price;
                  const resolvedCat =
                    bulkCategoryEnabled
                      ? (bulkCategoryValue === '__custom__' ? bulkCustomCategory.trim() || item.category : bulkCategoryValue)
                      : item.category;

                  return (
                    <div key={item.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span>{item.category}</span>
                          {bulkCategoryEnabled && resolvedCat !== item.category && (
                            <span className="font-bold text-brand">→ {resolvedCat}</span>
                          )}
                          {bulkExtraEnabled && bulkExtraName.trim() && (
                            <span className="text-emerald-700 font-semibold">+ Extra: {bulkExtraName.trim()}</span>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        {bulkPriceEnabled && priceDiff !== 0 ? (
                          <div>
                            <span className="text-[10px] font-mono text-slate-400 line-through mr-1.5">
                              {formatPrice(item.price)}
                            </span>
                            <span className="text-xs font-mono font-black text-slate-900">
                              {formatPrice(previewPrice)}
                            </span>
                            <div className={`text-[10px] font-mono font-bold ${priceDiff > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {priceDiff > 0 ? `+${formatPrice(priceDiff)}` : formatPrice(priceDiff)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs font-mono font-bold text-slate-700">{formatPrice(item.price)}</span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const next = selectedMenuIds.filter((id) => id !== item.id);
                          setSelectedMenuIds(next);
                          if (next.length === 0) setIsBulkEditing(false);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="Quitar de este lote"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </motion.div>
      )}

      {/* --- FULL-SCREEN INLINE VIEW: CREATE / EDIT COMBO --- */}
      {isCreatingCombo && (() => {
        const regularSum = comboForm.items.reduce((acc, ci) => acc + (ci.price || 0) * (ci.quantity || 1), 0);
        const comboNumericPrice = typeof comboForm.price === 'number' ? comboForm.price : parseFloat(String(comboForm.price)) || 0;
        const savings = regularSum - comboNumericPrice;
        const savingsPct = regularSum > 0 ? (savings / regularSum) * 100 : 0;

        return (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsCreatingCombo(false)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <ArrowLeft size={15} />
                  <span>Volver al Menú</span>
                </button>
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    {editingComboId ? 'Editar Combo' : 'Nuevo Combo / Promoción'}
                  </h2>
                  <p className="text-xs text-slate-500">Agrupa platos y calcula el ahorro automático para el cliente.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCreatingCombo(false)}
                  className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveCombo}
                  className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer"
                >
                  <Save size={15} />
                  <span>Guardar Combo</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 max-w-3xl space-y-5">
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Nombre del Combo</label>
                <input 
                  type="text" 
                  value={comboForm.name}
                  onChange={e => setComboForm({ ...comboForm, name: e.target.value })}
                  placeholder="Ej. Combo Familiar Q' Sandwich (2 Burgers + Papas + Bebida)"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Precio Combo ({currencySymbol} {activeCurrency})</label>
                  <NumericInput 
                    step="any"
                    value={comboForm.price}
                    onChange={e => setComboForm({ ...comboForm, price: e.target.value !== '' ? Number(e.target.value) : '' })}
                    placeholder="12.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-right font-mono outline-none focus:border-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">URL Foto Combo</label>
                  <input 
                    type="text" 
                    value={comboForm.image}
                    onChange={e => setComboForm({ ...comboForm, image: e.target.value })}
                    placeholder="https://..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>
              </div>

              {comboForm.items.length > 0 && (
                <div className="bg-slate-50 border border-slate-200/70 rounded-2xl px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Valor por separado</span>
                    <span className="font-mono font-black text-slate-800">{formatPrice(regularSum)}</span>
                  </div>
                  {comboNumericPrice > 0 && (
                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        {savings >= 0 ? 'Ahorro para el cliente' : 'Sobreprecio'}
                      </span>
                      <span className={`font-mono font-black ${savings >= 0 ? 'text-emerald-600' : 'text-amber-600'}`}>
                        {savings >= 0 ? `${formatPrice(savings)} (${savingsPct.toFixed(0)}%)` : `+${formatPrice(Math.abs(savings))}`}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Platos que componen el combo</label>
                <div className="flex gap-2 mb-3">
                  <select
                    value={selectedMenuIdToAdd}
                    onChange={e => setSelectedMenuIdToAdd(e.target.value)}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-black"
                  >
                    <option value="">Selecciona plato de la carta...</option>
                    {menu.filter(m => !m.isCombo && m.category !== 'Combos & Promos').map(m => (
                      <option key={m.id} value={m.id}>{m.name} ({formatPrice(m.price)})</option>
                    ))}
                  </select>
                  <NumericInput
                    allowDecimal={false}
                    min="1"
                    value={selectedQtyToAdd}
                    onChange={e => setSelectedQtyToAdd(Number(e.target.value) || 1)}
                    className="w-16 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs text-center font-bold outline-none focus:border-black"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!selectedMenuIdToAdd) return;
                      const itemToAdd = menu.find(m => m.id === selectedMenuIdToAdd);
                      if (!itemToAdd) return;
                      const existingIdx = comboForm.items.findIndex(ci => ci.menuItemId === itemToAdd.id);
                      if (existingIdx >= 0) {
                        const updated = [...comboForm.items];
                        updated[existingIdx] = {
                          ...updated[existingIdx],
                          quantity: updated[existingIdx].quantity + selectedQtyToAdd
                        };
                        setComboForm({ ...comboForm, items: updated });
                      } else {
                        setComboForm({
                          ...comboForm,
                          items: [
                            ...comboForm.items,
                            { menuItemId: itemToAdd.id, name: itemToAdd.name, price: itemToAdd.price, quantity: selectedQtyToAdd }
                          ]
                        });
                      }
                      setSelectedMenuIdToAdd('');
                      setSelectedQtyToAdd(1);
                    }}
                    className="bg-black text-white px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Añadir
                  </button>
                </div>

                {comboForm.items.length > 0 && (
                  <div className="space-y-2">
                    {comboForm.items.map((ci, idx) => (
                      <div key={ci.menuItemId || idx} className="flex items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold">
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-slate-900">{ci.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {formatPrice(ci.price)} c/u · Subtotal {formatPrice(ci.price * ci.quantity)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const updated = [...comboForm.items];
                              if (updated[idx].quantity <= 1) {
                                updated.splice(idx, 1);
                              } else {
                                updated[idx] = { ...updated[idx], quantity: updated[idx].quantity - 1 };
                              }
                              setComboForm({ ...comboForm, items: updated });
                            }}
                            className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="w-6 text-center font-mono">{ci.quantity}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = [...comboForm.items];
                              updated[idx] = { ...updated[idx], quantity: updated[idx].quantity + 1 };
                              setComboForm({ ...comboForm, items: updated });
                            }}
                            className="w-6 h-6 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setComboForm({
                                ...comboForm,
                                items: comboForm.items.filter((_, i) => i !== idx)
                              });
                            }}
                            className="text-rose-500 hover:text-rose-700 p-1 ml-1 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        );
      })()}

      {/* --- FULL-SCREEN INLINE VIEW: CREATE / EDIT INGREDIENT --- */}
      {(isCreatingIng || editingIng) && (() => {
        const preview = computeIngFormPreview(ingForm);
        const purchaseUnitOptions = ['kg', 'g', 'lt', 'ml', 'caja', 'bulto', 'paquete', 'saco', 'bandeja', 'botella', 'lata', 'und'];
        return (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => { setIsCreatingIng(false); setEditingIng(null); }}
                  className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <ArrowLeft size={15} />
                  <span>Volver a Insumos</span>
                </button>
                <div>
                  <h2 className="text-lg font-black text-slate-900">
                    {isCreatingIng ? 'Nuevo Insumo' : 'Editar Insumo'}
                  </h2>
                  <p className="text-xs text-slate-500">Configura unidad en receta, conversión de compra/rendimiento, costo y stock.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => { setIsCreatingIng(false); setEditingIng(null); }}
                  className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveIng}
                  disabled={!ingForm.name.trim() || isSavingIng}
                  className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save size={15} />
                  <span>{isSavingIng ? 'Guardando...' : 'Guardar Insumo'}</span>
                </button>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 max-w-3xl space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Nombre del Insumo</label>
                  <input 
                    type="text" 
                    value={ingForm.name}
                    onChange={e => setIngForm({ ...ingForm, name: e.target.value })}
                    placeholder="Ej. Pollo para carne, Queso Cheddar..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Unidad en Receta / Uso</label>
                  <select 
                    value={ingForm.unit}
                    onChange={e => setIngForm({ ...ingForm, unit: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  >
                    <option value="und">Unidad / Porción (und)</option>
                    <option value="kg">Kilogramo (kg)</option>
                    <option value="g">Gramo (g)</option>
                    <option value="lt">Litro (lt)</option>
                    <option value="ml">Mililitro (ml)</option>
                  </select>
                </div>
              </div>

              {/* Conversión de Compra a Receta */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ingForm.hasConversion}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setIngForm(prev => ({
                        ...prev,
                        hasConversion: enabled,
                        stockEntryUnit: enabled && isCreatingIng ? 'purchase' : 'recipe',
                        costEntryMode: enabled && isCreatingIng ? 'per_purchase' : 'per_recipe'
                      }));
                    }}
                    className="mt-0.5 w-4 h-4 rounded accent-black cursor-pointer"
                  />
                  <div>
                    <span className="text-xs font-extrabold text-slate-900 block">
                      Configurar conversión de compra / rendimiento (ej. 2 kg → 20 und)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Actívalo si compras en kilos, cajas o bultos pero tus platos o recetas descuentan por unidad/porción o gramos.
                    </span>
                  </div>
                </label>

                {ingForm.hasConversion && (
                  <div className="pt-2 space-y-3 border-t border-slate-200/70">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Si compro</label>
                        <NumericInput
                          step="any"
                          value={ingForm.samplePurchaseQty}
                          onChange={e => setIngForm({ ...ingForm, samplePurchaseQty: Number(e.target.value) })}
                          placeholder="2"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-black text-right font-mono"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">Unidad Compra</label>
                        <select
                          value={ingForm.purchaseUnit}
                          onChange={e => {
                            const nextPurchase = e.target.value;
                            setIngForm(prev => ({
                              ...prev,
                              purchaseUnit: nextPurchase,
                              ...(nextPurchase.toLowerCase() === prev.unit.toLowerCase()
                                ? {
                                    stockEntryUnit: 'recipe',
                                    costEntryMode: prev.costEntryMode === 'per_purchase' ? 'per_recipe' : prev.costEntryMode
                                  }
                                : {})
                            }));
                          }}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-black"
                        >
                          {purchaseUnitOptions.map(u => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2 text-center py-2 text-xs font-black text-indigo-600 uppercase">
                        equivale a
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                          Rendimiento
                        </label>
                        <NumericInput
                          step="any"
                          value={ingForm.sampleRecipeQty}
                          onChange={e => setIngForm({ ...ingForm, sampleRecipeQty: Number(e.target.value) })}
                          placeholder="20"
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-black text-right font-mono"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                          Unidad Receta
                        </label>
                        <select
                          value={ingForm.unit}
                          onChange={e => {
                            const nextUnit = e.target.value;
                            setIngForm(prev => ({
                              ...prev,
                              unit: nextUnit,
                              ...(nextUnit.toLowerCase() === prev.purchaseUnit.toLowerCase()
                                ? {
                                    stockEntryUnit: 'recipe',
                                    costEntryMode: prev.costEntryMode === 'per_purchase' ? 'per_recipe' : prev.costEntryMode
                                  }
                                : {})
                            }));
                          }}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-sm font-bold outline-none focus:border-black"
                        >
                          <option value="und">und (porción)</option>
                          <option value="g">g (gramo)</option>
                          <option value="ml">ml (mililitro)</option>
                          <option value="kg">kg (kilo)</option>
                          <option value="lt">lt (litro)</option>
                        </select>
                      </div>
                    </div>

                    {preview.sameUnitError ? (
                      <div className="bg-amber-50 border border-amber-300/80 rounded-xl px-3.5 py-2.5 text-xs space-y-2">
                        <div className="font-bold text-amber-900">
                          La unidad de compra ({ingForm.purchaseUnit}) y la unidad en receta ({ingForm.unit}) son iguales. Elige en qué unidad lo usarás en recetas:
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {ingForm.purchaseUnit !== 'und' && (
                            <button
                              type="button"
                              onClick={() => setIngForm(prev => ({ ...prev, unit: 'und' }))}
                              className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              Usar unidades / porciones (und)
                            </button>
                          )}
                          {ingForm.purchaseUnit === 'kg' && (
                            <button
                              type="button"
                              onClick={() => setIngForm(prev => ({ ...prev, unit: 'g' }))}
                              className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              Usar gramos (g)
                            </button>
                          )}
                          {ingForm.purchaseUnit === 'lt' && (
                            <button
                              type="button"
                              onClick={() => setIngForm(prev => ({ ...prev, unit: 'ml' }))}
                              className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              Usar mililitros (ml)
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50 border border-indigo-200/70 rounded-xl px-3.5 py-2 text-xs">
                        <span className="font-bold text-indigo-900">
                          Factor guardado: {preview.factor > 0 ? `1 ${ingForm.purchaseUnit} = ${formatQty(preview.factor)} ${ingForm.unit}` : 'Ingresa cantidades válidas mayores a 0'}
                        </span>
                        {isCreatingIng && preview.factor > 0 && Number(ingForm.samplePurchaseQty) > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setIngForm(prev => ({
                                ...prev,
                                stockEntryUnit: 'purchase',
                                stock: Number(prev.samplePurchaseQty) || 0
                              }))
                            }
                            className="px-2.5 py-1 bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                          >
                            Usar {formatQty(Number(ingForm.samplePurchaseQty))} {ingForm.purchaseUnit} como stock inicial
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Stock & Costo */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                      {isCreatingIng ? 'Stock Inicial' : 'Stock Actual'}
                    </label>
                    {preview.hasValidConversion && (
                      <div className="inline-flex bg-slate-100 rounded-lg p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            if (ingForm.stockEntryUnit !== 'purchase') {
                              setIngForm(prev => ({
                                ...prev,
                                stockEntryUnit: 'purchase',
                                stock: roundQty((Number(prev.stock) || 0) / preview.factor)
                              }));
                            }
                          }}
                          className={`px-2 py-0.5 rounded-md cursor-pointer ${ingForm.stockEntryUnit === 'purchase' ? 'bg-white text-black shadow-2xs' : 'text-slate-500'}`}
                        >
                          {ingForm.purchaseUnit}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (ingForm.stockEntryUnit !== 'recipe') {
                              setIngForm(prev => ({
                                ...prev,
                                stockEntryUnit: 'recipe',
                                stock: roundQty((Number(prev.stock) || 0) * preview.factor)
                              }));
                            }
                          }}
                          className={`px-2 py-0.5 rounded-md cursor-pointer ${ingForm.stockEntryUnit === 'recipe' ? 'bg-white text-black shadow-2xs' : 'text-slate-500'}`}
                        >
                          {ingForm.unit}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="relative">
                    <NumericInput 
                      step="any"
                      value={ingForm.stock}
                      onChange={e => setIngForm({ ...ingForm, stock: Number(e.target.value) })}
                      placeholder="0"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-4 pr-12 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 uppercase">
                      {preview.hasValidConversion && ingForm.stockEntryUnit === 'purchase' ? ingForm.purchaseUnit : ingForm.unit}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                      Costo ({currencySymbol} {activeCurrency})
                    </label>
                    <select
                      value={ingForm.costEntryMode}
                      onChange={e => {
                        const nextMode = e.target.value as 'per_purchase' | 'per_recipe' | 'total_stock';
                        const safeFactor = preview.hasValidConversion ? preview.factor : 1;
                        let nextCost = preview.resolvedCost;
                        if (nextMode === 'per_purchase' && preview.hasValidConversion) {
                          nextCost = roundCost(preview.resolvedCost * safeFactor);
                        } else if (nextMode === 'total_stock') {
                          nextCost = Math.round(preview.resolvedCost * preview.resolvedStock * 100) / 100;
                        }
                        setIngForm(prev => ({
                          ...prev,
                          costEntryMode: nextMode,
                          cost: nextCost
                        }));
                      }}
                      className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-lg px-1.5 py-0.5 outline-none cursor-pointer"
                    >
                      {preview.hasValidConversion && (
                        <option value="per_purchase">por 1 {ingForm.purchaseUnit}</option>
                      )}
                      <option value="per_recipe">por 1 {ingForm.unit}</option>
                      <option value="total_stock">total del stock</option>
                    </select>
                  </div>
                  <NumericInput 
                    step="any"
                    value={ingForm.cost}
                    onChange={e => setIngForm({ ...ingForm, cost: Number(e.target.value) })}
                    placeholder="1.50"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                    Alerta Min. ({ingForm.unit})
                  </label>
                  <NumericInput 
                    step="any"
                    value={ingForm.minStock}
                    onChange={e => setIngForm({ ...ingForm, minStock: Number(e.target.value) })}
                    placeholder="5"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                  />
                </div>
              </div>

              {/* Resumen exacto de lo que se guardará */}
              <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3.5 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold">Se guardará en inventario:</span>{' '}
                  <span className="font-mono font-black">{formatQty(preview.resolvedStock)} {ingForm.unit}</span>
                  {preview.hasValidConversion && (
                    <span className="text-emerald-700 ml-1">
                      (≈ {formatQty(roundQty(preview.resolvedStock / preview.factor))} {ingForm.purchaseUnit})
                    </span>
                  )}
                </div>
                <div className="font-mono font-bold">
                  Costo receta: {formatUnitCost(preview.resolvedCost, ingForm.unit)} / {ingForm.unit}
                  {preview.hasValidConversion && (
                    <span className="text-emerald-700 ml-2">
                      ({formatPrice(preview.costPerPurchaseUnit)} / {ingForm.purchaseUnit})
                    </span>
                  )}
                </div>
              </div>

              {/* Claridad financiera + Opción de registrar egreso en Nuevo Insumo */}
              {isCreatingIng && (
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-3">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ingForm.registerAsExpense}
                      onChange={e => setIngForm({ ...ingForm, registerAsExpense: e.target.checked })}
                      disabled={preview.resolvedStock <= 0 || preview.totalInitialValue <= 0}
                      className="mt-0.5 w-4 h-4 rounded accent-black cursor-pointer disabled:opacity-40"
                    />
                    <div className="flex-1">
                      <span className="text-xs font-extrabold text-slate-900 block">
                        Registrar este stock inicial como egreso en Finanzas
                        {preview.totalInitialValue > 0 ? ` (${formatPrice(preview.totalInitialValue)})` : ''}
                      </span>
                      <span className="text-[11px] text-slate-500 block">
                        {ingForm.registerAsExpense
                          ? 'Se creará un registro de egreso en Finanzas bajo la categoría Insumos junto con el alta del producto.'
                          : 'Desmarcado (por defecto): solo crea el insumo y su stock inicial sin sumar egreso en Finanzas. Usa "Registrar Compra" para futuras compras con egreso automático.'}
                      </span>
                    </div>
                  </label>

                  {ingForm.registerAsExpense && preview.totalInitialValue > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <span className="text-[11px] font-bold text-slate-600">Método de pago del egreso inicial:</span>
                      <select
                        value={ingForm.expensePaymentMethod}
                        onChange={e => setIngForm({ ...ingForm, expensePaymentMethod: e.target.value })}
                        className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-black"
                      >
                        {PAYMENT_METHOD_DEFINITIONS.map(pm => (
                          <option key={pm.id} value={pm.id}>{pm.shortLabel}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        );
      })()}

      {/* --- FULL-SCREEN INLINE VIEW: CONFIGURE RECIPE --- */}
      {selectedRecipeItem && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedRecipeItem(null)}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Volver</span>
              </button>
              <div>
                <h2 className="text-lg font-black text-slate-900">Receta Estándar (Escandallo)</h2>
                <p className="text-xs text-slate-500">Configura los insumos de <strong className="text-slate-800">{selectedRecipeItem.name}</strong></p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedRecipeItem(null)}
                className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveRecipe}
                disabled={isSavingRecipe}
                className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save size={15} />
                <span>{isSavingRecipe ? 'Guardando...' : 'Guardar Receta'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 max-w-3xl space-y-6">
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/80 space-y-3">
              <h4 className="font-bold text-xs uppercase tracking-wider text-slate-500">Agregar Insumo a la Receta</h4>
              <div className="flex flex-col sm:flex-row gap-3">
                <select
                  value={newRecipeIngId}
                  onChange={e => setNewRecipeIngId(e.target.value)}
                  className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-black"
                >
                  <option value="">Selecciona insumo...</option>
                  {sortedIngredientsAlphabetical.map(ing => (
                    <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                  ))}
                </select>
                
                <div className="relative w-full sm:w-28">
                  <NumericInput 
                    step="any"
                    placeholder="Cant."
                    value={newRecipeQty}
                    onChange={e => setNewRecipeQty(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none text-right focus:border-black"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleAddRecipeIngredient}
                  className="bg-black text-white hover:bg-slate-800 px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus size={14} /> Añadir
                </button>
              </div>
            </div>

            <div>
              <h4 className="font-bold text-xs uppercase tracking-wider text-slate-400 mb-3">Insumos de esta Receta</h4>
              {recipeIngredients.length === 0 ? (
                <p className="text-slate-400 text-xs italic text-center py-4">No hay insumos definidos en la receta de este plato.</p>
              ) : (
                <div className="space-y-2">
                  {recipeIngredients.map((ri, index) => {
                    const ing = ingredients.find(i => i.id === ri.ingredientId);
                    if (!ing) return null;
                    const lineCost = (ing.cost || 0) * ri.quantity;
                    
                    return (
                      <div key={ri.ingredientId || index} className="flex items-center justify-between p-3 bg-slate-50/60 border border-slate-100 rounded-xl text-xs">
                        <div className="flex-1">
                          <span className="font-bold text-slate-800">{ing.name}</span>
                          <span className="text-slate-400 ml-2 font-mono">
                            ({ri.quantity} {ing.unit})
                          </span>
                        </div>
                        <div className="flex items-center gap-4">
                          <span className="font-mono text-slate-500 font-medium">
                            Costo: {formatPrice(lineCost)}
                          </span>
                          <button 
                            type="button"
                            onClick={() => handleRemoveRecipeIngredient(ri.ingredientId)}
                            className="text-rose-400 hover:text-rose-600 p-1 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-sm bg-slate-50 p-4 rounded-2xl">
              <div>
                <span className="text-slate-400 text-xs block font-bold uppercase tracking-widest">Costo total alimentos</span>
                <span className="font-mono font-bold text-slate-900 text-lg">
                  {formatPrice(recipeIngredients.reduce((total, ri) => {
                    const ing = ingredients.find(i => i.id === ri.ingredientId);
                    return total + ((ing?.cost || 0) * ri.quantity);
                  }, 0))}
                </span>
              </div>
              <div className="text-right">
                <span className="text-slate-400 text-xs block font-bold uppercase tracking-widest">Precio Venta</span>
                <span className="font-mono font-bold text-emerald-600 text-lg">
                  {formatPrice(selectedRecipeItem.price)}
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
