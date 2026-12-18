import React, { useState, useEffect, useMemo } from 'react';
import { collection, onSnapshot, doc, updateDoc, addDoc, writeBatch, deleteDoc, deleteField, getDocs, query, where, runTransaction, orderBy, limit } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import CurrencySelector from '../components/CurrencySelector';
import NumericInput from '../components/NumericInput';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';
import UnifiedMenuManager from '../components/UnifiedMenuManager';
import { Ingredient, IngredientProduction, InventoryKardexMovement, InventoryKardexMovementType, MenuItem } from '../types';
import {
  computePreparedRecipeCost,
  getEffectiveRecipeForVariant,
  getMenuItemPriceSummary,
  resolveIngredientUnitCost,
  wouldCreateIngredientCycle
} from '../lib/stockUtils';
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
  Minus,
  RotateCcw,
  CheckCircle2,
  History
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
  const [activeTab, setActiveTab] = useState<'menu' | 'stock' | 'recipes' | 'production' | 'purchases' | 'waste' | 'kardex'>('menu');
  const [isSeeding, setIsSeeding] = useState(false);

  // --- UNIFIED MENU MANAGER COORDINATION STATES ---
  const [isMenuSubViewOpen, setIsMenuSubViewOpen] = useState(false);
  const [createDishTrigger, setCreateDishTrigger] = useState(0);
  const [createComboTrigger, setCreateComboTrigger] = useState(0);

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
    isPrepared: boolean;
    yieldQty: number;
    recipe: { ingredientId: string; quantity: number }[];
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
    expensePaymentMethod: 'cash',
    isPrepared: false,
    yieldQty: 1,
    recipe: []
  });
  const [subRecipeIngId, setSubRecipeIngId] = useState('');
  const [subRecipeQty, setSubRecipeQty] = useState('');

  // --- PRODUCTION (SUB-RECIPE BATCHES) STATES ---
  const [productions, setProductions] = useState<IngredientProduction[]>([]);
  const [prodIngId, setProdIngId] = useState('');
  const [prodInputMode, setProdInputMode] = useState<'batches' | 'qty'>('batches');
  const [prodInputValue, setProdInputValue] = useState('1');
  const [prodNote, setProdNote] = useState('');
  const [isSubmittingProd, setIsSubmittingProd] = useState(false);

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

  // Kardex (Movimientos individuales por insumo)
  const [kardexMovements, setKardexMovements] = useState<InventoryKardexMovement[]>([]);
  const [kardexIngredientFilter, setKardexIngredientFilter] = useState<string>('all');
  const [kardexTypeFilter, setKardexTypeFilter] = useState<string>('all');
  const [kardexSearchTerm, setKardexSearchTerm] = useState<string>('');

  // In-app toast & confirmation modal (replaces native confirm/alert blocked inside iframes)
  const [invToast, setInvToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const [invConfirm, setInvConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'warning';
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [isInvConfirmRunning, setIsInvConfirmRunning] = useState(false);

  const showInvToast = (type: 'success' | 'error', msg: string) => {
    setInvToast({ type, msg });
    setTimeout(() => {
      setInvToast(prev => (prev?.msg === msg ? null : prev));
    }, 5000);
  };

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

  useEffect(() => {
    return onSnapshot(collection(db, 'inventory_productions'), (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as IngredientProduction));
      list.sort((a, b) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() || 0 : 0;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() || 0 : 0;
        return timeB - timeA;
      });
      setProductions(list);
    });
  }, []);

  useEffect(() => {
    const q = query(collection(db, 'inventory_kardex'), orderBy('timestamp', 'desc'), limit(400));
    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as InventoryKardexMovement));
      list.sort((a, b) => {
        const timeA = a.timestamp ? new Date(a.timestamp).getTime() || 0 : 0;
        const timeB = b.timestamp ? new Date(b.timestamp).getTime() || 0 : 0;
        return timeB - timeA;
      });
      setKardexMovements(list);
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

  // Propagate unit cost updates to any prepared ingredients depending on a changed ingredient
  const collectDependentPreparedCostUpdates = (changedIng: IngredientWithCost) => {
    const nextList = ingredients.some(i => i.id === changedIng.id)
      ? ingredients.map(i => (i.id === changedIng.id ? changedIng : i))
      : [...ingredients, changedIng];

    const updates: { id: string; cost: number }[] = [];
    for (const item of nextList) {
      if (item.id === changedIng.id || !item.isPrepared || !item.recipe || item.recipe.length === 0) continue;
      const recalculated = resolveIngredientUnitCost(item.id, nextList);
      if (Math.abs(recalculated - (Number(item.cost) || 0)) > 0.00001) {
        updates.push({ id: item.id, cost: recalculated });
      }
    }
    return updates;
  };

  // --- INGREDIENT ACTIONS ---
  const handleEditIng = (ing: IngredientWithCost) => {
    const isPrepared = Boolean(ing.isPrepared);
    const hasConv = !isPrepared && Boolean(ing.purchaseUnit && ing.conversionFactor && ing.conversionFactor > 0);
    setEditingIng(ing);
    setIsCreatingIng(false);
    setSubRecipeIngId('');
    setSubRecipeQty('');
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
      expensePaymentMethod: 'cash',
      isPrepared,
      yieldQty: Number(ing.yieldQty) > 0 ? Number(ing.yieldQty) : 1,
      recipe: Array.isArray(ing.recipe) ? ing.recipe.map(r => ({ ...r })) : []
    });
  };

  const handleOpenCreateIng = (presetPrepared: boolean = false) => {
    setIsCreatingIng(true);
    setEditingIng(null);
    setSubRecipeIngId('');
    setSubRecipeQty('');
    setIngForm({
      name: '',
      unit: presetPrepared ? 'ml' : 'und',
      stock: 0,
      minStock: presetPrepared ? 200 : 5,
      cost: 0,
      hasConversion: false,
      purchaseUnit: 'kg',
      samplePurchaseQty: 1,
      sampleRecipeQty: 10,
      stockEntryUnit: 'recipe',
      costEntryMode: 'per_recipe',
      registerAsExpense: false,
      expensePaymentMethod: 'cash',
      isPrepared: presetPrepared,
      yieldQty: presetPrepared ? 1000 : 1,
      recipe: []
    });
  };

  const handleAddSubRecipeIngredient = () => {
    const qty = Number(subRecipeQty);
    if (!subRecipeIngId || !Number.isFinite(qty) || qty <= 0) return;
    if (editingIng && wouldCreateIngredientCycle(editingIng.id, subRecipeIngId, ingredients)) {
      alert('No puedes agregar este insumo porque generaría una dependencia circular en la receta.');
      return;
    }
    if (ingForm.recipe.some(ri => ri.ingredientId === subRecipeIngId)) {
      alert('Este insumo ya forma parte de la receta del insumo preparado.');
      return;
    }
    setIngForm(prev => ({
      ...prev,
      recipe: [...prev.recipe, { ingredientId: subRecipeIngId, quantity: qty }]
    }));
    setSubRecipeIngId('');
    setSubRecipeQty('');
  };

  const handleUpdateSubRecipeIngredientQty = (ingId: string, nextQty: number) => {
    setIngForm(prev => ({
      ...prev,
      recipe: prev.recipe.map(ri => (ri.ingredientId === ingId ? { ...ri, quantity: Math.max(0, nextQty) } : ri))
    }));
  };

  const handleRemoveSubRecipeIngredient = (ingId: string) => {
    setIngForm(prev => ({
      ...prev,
      recipe: prev.recipe.filter(ri => ri.ingredientId !== ingId)
    }));
  };

  const handleSaveIng = async () => {
    if (isSavingIng) return;
    if (!ingForm.name.trim()) return;

    if (ingForm.isPrepared) {
      const yieldNum = Number(ingForm.yieldQty);
      if (!Number.isFinite(yieldNum) || yieldNum <= 0) {
        alert('Indica un rendimiento válido mayor a 0 para 1 lote de este insumo preparado.');
        return;
      }
      const cleanRecipe = ingForm.recipe.filter(r => r.ingredientId && Number(r.quantity) > 0);
      if (cleanRecipe.length === 0) {
        alert('Agrega al menos un ingrediente a la receta del insumo preparado.');
        return;
      }
      if (editingIng && cleanRecipe.some(r => wouldCreateIngredientCycle(editingIng.id, r.ingredientId, ingredients))) {
        alert('La receta contiene una dependencia circular no permitida.');
        return;
      }
      const stockNum = roundQty(Math.max(0, Number(ingForm.stock) || 0));
      const minStockNum = Math.max(0, Number(ingForm.minStock) || 0);
      const { unitCost } = computePreparedRecipeCost(cleanRecipe, yieldNum, ingredients, editingIng?.id);

      setIsSavingIng(true);
      try {
        const preparedData: Record<string, any> = {
          name: ingForm.name.trim(),
          unit: ingForm.unit,
          stock: stockNum,
          minStock: minStockNum,
          cost: unitCost,
          isPrepared: true,
          yieldQty: roundQty(yieldNum),
          recipe: cleanRecipe.map(r => ({ ingredientId: r.ingredientId, quantity: roundQty(Number(r.quantity)) }))
        };

        const batch = writeBatch(db);
        const nowIso = new Date().toISOString();
        if (isCreatingIng) {
          const invRef = doc(collection(db, 'inventory'));
          batch.set(invRef, preparedData);
          if (stockNum > 0) {
            batch.set(doc(collection(db, 'inventory_kardex')), {
              ingredientId: invRef.id,
              ingredientName: preparedData.name,
              unit: preparedData.unit,
              type: 'adjustment',
              quantityDelta: stockNum,
              previousStock: 0,
              newStock: stockNum,
              unitCost,
              totalCost: Math.round(stockNum * unitCost * 10000) / 10000,
              referenceLabel: 'Stock inicial (Insumo preparado)',
              timestamp: nowIso
            });
          }
        } else if (editingIng) {
          const prevStock = roundQty(Number(editingIng.stock || 0));
          const delta = roundQty(stockNum - prevStock);
          batch.update(doc(db, 'inventory', editingIng.id), {
            ...preparedData,
            purchaseUnit: deleteField(),
            conversionFactor: deleteField(),
            yieldSamplePurchaseQty: deleteField(),
            yieldSampleRecipeQty: deleteField()
          });
          if (Math.abs(delta) > 0.0001) {
            batch.set(doc(collection(db, 'inventory_kardex')), {
              ingredientId: editingIng.id,
              ingredientName: preparedData.name,
              unit: preparedData.unit,
              type: 'adjustment',
              quantityDelta: delta,
              previousStock: prevStock,
              newStock: stockNum,
              unitCost,
              totalCost: Math.round(Math.abs(delta) * unitCost * 10000) / 10000,
              referenceLabel: 'Ajuste manual de stock (Insumo preparado)',
              timestamp: nowIso
            });
          }
          const depUpdates = collectDependentPreparedCostUpdates({
            ...editingIng,
            ...preparedData,
            id: editingIng.id
          } as IngredientWithCost);
          depUpdates.forEach(u => batch.update(doc(db, 'inventory', u.id), { cost: u.cost }));
        }
        await batch.commit();

        playSuccessSound();
        setIsCreatingIng(false);
        setEditingIng(null);
      } catch (err) {
        console.error(err);
        playErrorSound();
        alert('Error guardando insumo preparado');
      } finally {
        setIsSavingIng(false);
      }
      return;
    }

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
        const nowIso = new Date().toISOString();
        const invRef = doc(collection(db, 'inventory'));
        batch.set(invRef, createData);

        if (preview.resolvedStock > 0) {
          batch.set(doc(collection(db, 'inventory_kardex')), {
            ingredientId: invRef.id,
            ingredientName: baseData.name,
            unit: baseData.unit,
            type: ingForm.registerAsExpense ? 'purchase' : 'adjustment',
            quantityDelta: preview.resolvedStock,
            previousStock: 0,
            newStock: preview.resolvedStock,
            unitCost: baseData.cost,
            totalCost: Math.round(preview.resolvedStock * baseData.cost * 10000) / 10000,
            referenceLabel: ingForm.registerAsExpense
              ? `Compra inicial de insumo: ${formatQty(preview.resolvedStock)} ${baseData.unit}`
              : 'Stock inicial de inventario',
            timestamp: nowIso
          });
        }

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
            timestamp: nowIso,
            isFiscal: false,
            paymentMethod: ingForm.expensePaymentMethod || 'cash'
          });
        }

        await batch.commit();
      } else if (editingIng) {
        const updateData: Record<string, any> = {
          ...baseData,
          isPrepared: deleteField(),
          yieldQty: deleteField(),
          recipe: deleteField(),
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
        const batch = writeBatch(db);
        const prevStock = roundQty(Number(editingIng.stock || 0));
        const delta = roundQty(preview.resolvedStock - prevStock);
        batch.update(doc(db, 'inventory', editingIng.id), updateData);
        if (Math.abs(delta) > 0.0001) {
          batch.set(doc(collection(db, 'inventory_kardex')), {
            ingredientId: editingIng.id,
            ingredientName: baseData.name,
            unit: baseData.unit,
            type: 'adjustment',
            quantityDelta: delta,
            previousStock: prevStock,
            newStock: preview.resolvedStock,
            unitCost: baseData.cost,
            totalCost: Math.round(Math.abs(delta) * baseData.cost * 10000) / 10000,
            referenceLabel: 'Ajuste manual de stock',
            timestamp: new Date().toISOString()
          });
        }
        const depUpdates = collectDependentPreparedCostUpdates({
          ...editingIng,
          ...baseData,
          isPrepared: false,
          id: editingIng.id
        } as IngredientWithCost);
        depUpdates.forEach(u => batch.update(doc(db, 'inventory', u.id), { cost: u.cost }));
        await batch.commit();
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

  const executeDeleteIng = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'inventory', id));
      playSuccessSound();
      showInvToast('success', 'Insumo eliminado del inventario.');
    } catch (err) {
      playErrorSound();
      showInvToast('error', 'Error eliminando insumo.');
    }
  };

  const handleDeleteIng = (id: string) => {
    const ing = ingredients.find(i => i.id === id);
    setInvConfirm({
      title: 'Eliminar Insumo',
      message: `¿Estás seguro de eliminar "${ing?.name || 'este insumo'}" del inventario?`,
      confirmLabel: 'Sí, Eliminar',
      tone: 'danger',
      onConfirm: () => executeDeleteIng(id)
    });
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

      const nowIso = new Date().toISOString();
      const prevStock = roundQty(selectedIng.stock || 0);
      const batch = writeBatch(db);
      batch.update(doc(db, 'inventory', selectedIng.id), {
        stock: newStock,
        cost: newUnitCost,
        minStock: newMinStock
      });

      const depUpdates = collectDependentPreparedCostUpdates({
        ...selectedIng,
        stock: newStock,
        cost: newUnitCost,
        minStock: newMinStock
      });
      depUpdates.forEach(u => batch.update(doc(db, 'inventory', u.id), { cost: u.cost }));

      batch.set(doc(collection(db, 'finance_entries')), {
        type: 'expense',
        category: 'Insumos',
        amount: Math.round(totalPaid * 100) / 100,
        description: `Compra de Insumo: ${qtyDesc} de ${selectedIng.name} (Registrado desde Inventario)`,
        timestamp: nowIso,
        isFiscal: false,
        paymentMethod: purchasePaymentMethod || 'cash'
      });

      batch.set(doc(collection(db, 'inventory_kardex')), {
        ingredientId: selectedIng.id,
        ingredientName: selectedIng.name,
        unit: selectedIng.unit,
        type: 'purchase',
        quantityDelta: addedRecipeQty,
        previousStock: prevStock,
        newStock,
        unitCost: newUnitCost,
        totalCost: Math.round(totalPaid * 10000) / 10000,
        referenceLabel: `Compra: ${qtyDesc}`,
        timestamp: nowIso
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
  const executeRegisterWaste = async (selectedIng: IngredientWithCost, qty: number) => {
    setIsSubmittingWaste(true);
    try {
      const totalLoss = qty * (selectedIng.cost || 0);
      const prevStock = roundQty(selectedIng.stock || 0);
      const newStock = Math.max(0, roundQty(prevStock - qty));
      const actualDelta = roundQty(newStock - prevStock);
      const nowIso = new Date().toISOString();

      const batch = writeBatch(db);
      batch.update(doc(db, 'inventory', selectedIng.id), {
        stock: newStock
      });

      const wasteDocRef = doc(collection(db, 'inventory_wastes'));
      batch.set(wasteDocRef, {
        ingredientId: selectedIng.id,
        ingredientName: selectedIng.name,
        unit: selectedIng.unit,
        quantity: qty,
        cost: selectedIng.cost || 0,
        totalLoss: totalLoss,
        reason: wasteReason,
        note: wasteNote.trim(),
        timestamp: nowIso
      });

      batch.set(doc(collection(db, 'finance_entries')), {
        type: 'expense',
        category: 'Mermas y Desperdicios',
        amount: totalLoss,
        description: `Merma de Insumo: ${qty} ${selectedIng.unit} de ${selectedIng.name} por ${wasteReason}. Nota: ${wasteNote.trim() || 'Sin notas.'}`,
        timestamp: nowIso,
        isFiscal: false,
        paymentMethod: 'ajuste_inventario',
        wasteRefId: wasteDocRef.id
      });

      batch.set(doc(collection(db, 'inventory_kardex')), {
        ingredientId: selectedIng.id,
        ingredientName: selectedIng.name,
        unit: selectedIng.unit,
        type: 'waste',
        quantityDelta: actualDelta !== 0 ? actualDelta : -roundQty(qty),
        previousStock: prevStock,
        newStock,
        unitCost: Number(selectedIng.cost || 0),
        totalCost: Math.round(totalLoss * 10000) / 10000,
        referenceLabel: `Merma: ${wasteReason}`,
        note: wasteNote.trim() || undefined,
        timestamp: nowIso
      });

      await batch.commit();

      playSuccessSound();
      showInvToast('success', `Merma registrada. Stock de ${selectedIng.name} reducido a ${newStock} ${selectedIng.unit} (Pérdida: ${formatPrice(totalLoss)}).`);
      
      setWasteIngId('');
      setWasteQty('');
      setWasteReason('Dañado/Vencido');
      setWasteNote('');
    } catch (err) {
      console.error(err);
      playErrorSound();
      showInvToast('error', 'Error registrando la merma.');
    } finally {
      setIsSubmittingWaste(false);
    }
  };

  const handleRegisterWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wasteIngId || !wasteQty || !wasteReason) return;

    const selectedIng = ingredients.find(i => i.id === wasteIngId);
    if (!selectedIng) return;

    const qty = Number(wasteQty);
    if (qty <= 0) {
      showInvToast('error', 'Por favor ingresa una cantidad válida mayor a 0.');
      return;
    }

    if (selectedIng.stock < qty) {
      setInvConfirm({
        title: 'Merma Mayor al Stock Disponible',
        message: `La cantidad a mermar (${qty} ${selectedIng.unit}) supera el stock disponible (${selectedIng.stock} ${selectedIng.unit}) de ${selectedIng.name}. ¿Deseas forzar el registro?`,
        confirmLabel: 'Sí, Forzar Registro',
        tone: 'warning',
        onConfirm: () => executeRegisterWaste(selectedIng, qty)
      });
      return;
    }

    await executeRegisterWaste(selectedIng, qty);
  };

  const executeDeleteWaste = async (waste: any) => {
    if (!waste?.id) return;
    try {
      const financeQuery = query(collection(db, 'finance_entries'), where('wasteRefId', '==', waste.id));
      const financeSnap = await getDocs(financeQuery);

      // Prepare offsetting accounting reversal payloads before executing atomic stock/waste mutation
      const reversalsToCreate: Array<Record<string, any>> = [];
      for (const docSnapshot of financeSnap.docs) {
        const existingRevQuery = query(collection(db, 'finance_entries'), where('reversedEntryId', '==', docSnapshot.id));
        const existingRevSnap = await getDocs(existingRevQuery);
        if (!existingRevSnap.empty) continue;

        const orig = docSnapshot.data() as any;
        const origCategory = orig.category || 'Mermas y Desperdicios';
        const isOrigExpense = orig.type !== 'income';
        reversalsToCreate.push({
          type: orig.type === 'income' ? 'expense' : 'income',
          category: 'Anulación / Reverso',
          amount: Math.abs(Number(orig.amount ?? waste.totalLoss ?? 0) || 0),
          description: `Reverso contable de merma: ${waste.quantity} ${waste.unit} de ${waste.ingredientName} (Ref #${docSnapshot.id.slice(0, 8)})`,
          timestamp: new Date().toISOString(),
          paymentMethod: 'ajuste_inventario',
          ...(orig.accountId ? { accountId: orig.accountId } : {}),
          isFiscal: false,
          reversedEntryId: docSnapshot.id,
          reversedCategory: origCategory,
          isExpenseReversal: isOrigExpense,
          isWasteReversal: true
        });
      }

      await runTransaction(db, async (transaction) => {
        const wasteRef = doc(db, 'inventory_wastes', waste.id);
        const wasteSnap = await transaction.get(wasteRef);
        if (!wasteSnap.exists()) {
          throw new Error('WASTE_ALREADY_CANCELLED');
        }

        const ingRef = waste.ingredientId ? doc(db, 'inventory', waste.ingredientId) : null;
        const ingSnap = ingRef ? await transaction.get(ingRef) : null;

        if (ingRef && ingSnap?.exists()) {
          const ingData = ingSnap.data() as IngredientWithCost;
          const currentStock = roundQty(Number(ingData?.stock || 0));
          const restoredQty = roundQty(Number(waste.quantity || 0));
          const nextStock = roundQty(currentStock + restoredQty);
          transaction.update(ingRef, {
            stock: nextStock
          });
          transaction.set(doc(collection(db, 'inventory_kardex')), {
            ingredientId: waste.ingredientId,
            ingredientName: ingData?.name || waste.ingredientName,
            unit: ingData?.unit || waste.unit || 'und',
            type: 'waste_reversal',
            quantityDelta: restoredQty,
            previousStock: currentStock,
            newStock: nextStock,
            unitCost: Number(waste.cost ?? ingData?.cost ?? 0),
            totalCost: Number(waste.totalLoss ?? 0),
            referenceLabel: `Anulación de merma (${waste.reason || 'Reverso'})`,
            timestamp: new Date().toISOString()
          });
        }

        for (const reversalData of reversalsToCreate) {
          const reversalRef = doc(collection(db, 'finance_entries'));
          transaction.set(reversalRef, reversalData);
        }

        transaction.delete(wasteRef);
      });

      playSuccessSound();
      showInvToast('success', 'Merma cancelada, stock restaurado y contra-asiento contable de reverso registrado.');
    } catch (err: any) {
      if (err?.message === 'WASTE_ALREADY_CANCELLED') {
        showInvToast('error', 'Esta merma ya fue cancelada previamente.');
        return;
      }
      console.error(err);
      playErrorSound();
      showInvToast('error', 'Error al cancelar la merma.');
    }
  };

  const handleDeleteWaste = (waste: any) => {
    if (!waste?.id) return;
    setInvConfirm({
      title: 'Cancelar Merma y Revertir Contabilidad',
      message: `¿Estás seguro de cancelar esta merma? Se devolverán ${waste.quantity} ${waste.unit} al stock de ${waste.ingredientName} y se registrará un contra-asiento de reverso en Finanzas.`,
      confirmLabel: 'Sí, Cancelar Merma',
      tone: 'danger',
      onConfirm: () => executeDeleteWaste(waste)
    });
  };

  // --- PRODUCTION (SUB-RECIPE BATCHES) ACTIONS ---
  const preparedIngredients = useMemo(
    () =>
      ingredients
        .filter(i => Boolean(i.isPrepared))
        .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })),
    [ingredients]
  );

  const handleOpenProductionFor = (ing: IngredientWithCost) => {
    setProdIngId(ing.id);
    setProdInputMode('batches');
    setProdInputValue('1');
    setProdNote('');
    setActiveTab('production');
  };

  const handleRegisterProduction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingProd) return;

    const targetPrepId = prodIngId || preparedIngredients[0]?.id || '';
    const selectedPrep = ingredients.find(i => i.id === targetPrepId && i.isPrepared);
    if (!selectedPrep || !Array.isArray(selectedPrep.recipe) || selectedPrep.recipe.length === 0) {
      alert('Selecciona un insumo preparado que tenga una receta configurada.');
      return;
    }

    const yieldPerBatch = Number(selectedPrep.yieldQty) > 0 ? Number(selectedPrep.yieldQty) : 1;
    const rawInput = Number(prodInputValue);
    if (!Number.isFinite(rawInput) || rawInput <= 0) {
      alert('Ingresa una cantidad válida mayor a 0.');
      return;
    }

    const batches = prodInputMode === 'batches' ? roundQty(rawInput) : roundQty(rawInput / yieldPerBatch);
    const producedQty = prodInputMode === 'batches' ? roundQty(rawInput * yieldPerBatch) : roundQty(rawInput);

    if (batches <= 0 || producedQty <= 0) {
      alert('La cantidad a producir debe ser mayor a 0.');
      return;
    }

    setIsSubmittingProd(true);
    try {
      await runTransaction(db, async (transaction) => {
        const prepRef = doc(db, 'inventory', selectedPrep.id);
        const prepSnap = await transaction.get(prepRef);
        if (!prepSnap.exists()) {
          throw new Error('PREPARED_NOT_FOUND');
        }
        const prepFresh = prepSnap.data() as IngredientWithCost;
        const freshYield = Number(prepFresh.yieldQty) > 0 ? Number(prepFresh.yieldQty) : yieldPerBatch;
        const freshRecipe = Array.isArray(prepFresh.recipe) ? prepFresh.recipe : selectedPrep.recipe!;
        const freshBatches = roundQty(producedQty / freshYield);

        const baseRefs = freshRecipe.map(ri => ({
          ri,
          ref: doc(db, 'inventory', ri.ingredientId)
        }));

        const baseSnaps = [];
        for (const item of baseRefs) {
          const snap = await transaction.get(item.ref);
          if (!snap.exists()) {
            throw new Error(`MISSING_BASE:${item.ri.ingredientId}`);
          }
          baseSnaps.push({
            ri: item.ri,
            ref: item.ref,
            data: snap.data() as IngredientWithCost
          });
        }

        let totalBatchCost = 0;
        const consumedList: IngredientProduction['consumedIngredients'] = [];

        for (const entry of baseSnaps) {
          const requiredQty = roundQty(Number(entry.ri.quantity) * freshBatches);
          const currentStock = Number(entry.data.stock) || 0;
          if (currentStock + 0.00001 < requiredQty) {
            throw new Error(`INSUFFICIENT_STOCK:${entry.data.name}:${formatQty(currentStock)} ${entry.data.unit}:${formatQty(requiredQty)} ${entry.data.unit}`);
          }
          const baseUnitCost = Number(entry.data.cost) || 0;
          totalBatchCost += baseUnitCost * requiredQty;
          consumedList.push({
            ingredientId: entry.ri.ingredientId,
            ingredientName: entry.data.name,
            unit: entry.data.unit,
            quantity: requiredQty,
            unitCost: baseUnitCost
          });
        }

        const roundedTotalCost = Math.round(totalBatchCost * 10000) / 10000;
        const unitCost = roundCost(roundedTotalCost / producedQty);
        const nextPreparedStock = roundQty((Number(prepFresh.stock) || 0) + producedQty);

        const nowIso = new Date().toISOString();
        const prevPrepStock = roundQty(Number(prepFresh.stock) || 0);

        for (const entry of baseSnaps) {
          const requiredQty = roundQty(Number(entry.ri.quantity) * freshBatches);
          const currentStock = roundQty(Number(entry.data.stock) || 0);
          const nextBaseStock = Math.max(0, roundQty(currentStock - requiredQty));
          const baseUnitCost = Number(entry.data.cost) || 0;
          transaction.update(entry.ref, {
            stock: nextBaseStock
          });
          transaction.set(doc(collection(db, 'inventory_kardex')), {
            ingredientId: entry.ri.ingredientId,
            ingredientName: entry.data.name,
            unit: entry.data.unit,
            type: 'production_consume',
            quantityDelta: roundQty(nextBaseStock - currentStock),
            previousStock: currentStock,
            newStock: nextBaseStock,
            unitCost: baseUnitCost,
            totalCost: Math.round(requiredQty * baseUnitCost * 10000) / 10000,
            referenceLabel: `Consumo producción: ${prepFresh.name} (+${formatQty(producedQty)} ${prepFresh.unit})`,
            ...(prodNote.trim() ? { note: prodNote.trim() } : {}),
            timestamp: nowIso
          });
        }

        transaction.update(prepRef, {
          stock: nextPreparedStock,
          cost: unitCost
        });

        transaction.set(doc(collection(db, 'inventory_kardex')), {
          ingredientId: selectedPrep.id,
          ingredientName: prepFresh.name,
          unit: prepFresh.unit,
          type: 'production_output',
          quantityDelta: producedQty,
          previousStock: prevPrepStock,
          newStock: nextPreparedStock,
          unitCost,
          totalCost: roundedTotalCost,
          referenceLabel: `Lote producido (${formatQty(freshBatches)} ${freshBatches === 1 ? 'lote' : 'lotes'})`,
          ...(prodNote.trim() ? { note: prodNote.trim() } : {}),
          timestamp: nowIso
        });

        const prodRef = doc(collection(db, 'inventory_productions'));
        transaction.set(prodRef, {
          preparedIngredientId: selectedPrep.id,
          preparedIngredientName: prepFresh.name,
          unit: prepFresh.unit,
          batches: freshBatches,
          producedQty,
          totalCost: roundedTotalCost,
          unitCost,
          consumedIngredients: consumedList,
          note: prodNote.trim(),
          timestamp: nowIso
        });
      });

      playSuccessSound();
      alert(`Producción registrada: +${formatQty(producedQty)} ${selectedPrep.unit} de ${selectedPrep.name} agregados al stock.`);
      setProdInputValue('1');
      setProdNote('');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.startsWith('INSUFFICIENT_STOCK:')) {
        const [, ingName, available, needed] = msg.split(':');
        playErrorSound();
        alert(`Stock insuficiente de ${ingName}. Disponible: ${available} · Necesario: ${needed}.`);
        return;
      }
      if (msg.startsWith('MISSING_BASE:')) {
        playErrorSound();
        alert('Uno de los ingredientes de esta sub-receta ya no existe en el inventario. Edita la receta del insumo preparado.');
        return;
      }
      console.error(err);
      playErrorSound();
      alert('Error registrando la producción.');
    } finally {
      setIsSubmittingProd(false);
    }
  };

  const executeReverseProduction = async (prod: IngredientProduction) => {
    if (!prod?.id) return;
    try {
      await runTransaction(db, async (transaction) => {
        const prodRef = doc(db, 'inventory_productions', prod.id);
        const prodSnap = await transaction.get(prodRef);
        if (!prodSnap.exists()) {
          throw new Error('ALREADY_REVERSED');
        }

        const prepRef = doc(db, 'inventory', prod.preparedIngredientId);
        const prepSnap = await transaction.get(prepRef);
        if (!prepSnap.exists()) {
          throw new Error('PREP_MISSING');
        }

        const currentPrepStock = Number(prepSnap.data()?.stock || 0);
        if (currentPrepStock + 0.00001 < prod.producedQty) {
          throw new Error(`ALREADY_CONSUMED:${formatQty(currentPrepStock)} ${prod.unit}:${formatQty(prod.producedQty)} ${prod.unit}`);
        }

        const baseReads: Array<{ ref: any; id: string; name: string; unit: string; cost: number; stock: number; addQty: number }> = [];
        for (const c of prod.consumedIngredients || []) {
          const bRef = doc(db, 'inventory', c.ingredientId);
          const bSnap = await transaction.get(bRef);
          if (bSnap.exists()) {
            const bData = bSnap.data() as IngredientWithCost;
            baseReads.push({
              ref: bRef,
              id: c.ingredientId,
              name: bData?.name || c.ingredientName,
              unit: bData?.unit || c.unit,
              cost: Number(c.unitCost ?? bData?.cost ?? 0),
              stock: roundQty(Number(bData?.stock || 0)),
              addQty: roundQty(Number(c.quantity) || 0)
            });
          }
        }

        const nowIso = new Date().toISOString();

        for (const br of baseReads) {
          const nextBaseStock = roundQty(br.stock + br.addQty);
          transaction.update(br.ref, {
            stock: nextBaseStock
          });
          transaction.set(doc(collection(db, 'inventory_kardex')), {
            ingredientId: br.id,
            ingredientName: br.name,
            unit: br.unit,
            type: 'production_reversal',
            quantityDelta: br.addQty,
            previousStock: br.stock,
            newStock: nextBaseStock,
            unitCost: br.cost,
            totalCost: Math.round(br.addQty * br.cost * 10000) / 10000,
            referenceLabel: `Anulación de lote: ${prod.preparedIngredientName}`,
            timestamp: nowIso
          });
        }

        const nextPrepStock = Math.max(0, roundQty(currentPrepStock - prod.producedQty));
        transaction.update(prepRef, {
          stock: nextPrepStock
        });
        transaction.set(doc(collection(db, 'inventory_kardex')), {
          ingredientId: prod.preparedIngredientId,
          ingredientName: prod.preparedIngredientName,
          unit: prod.unit,
          type: 'production_reversal',
          quantityDelta: roundQty(nextPrepStock - currentPrepStock),
          previousStock: roundQty(currentPrepStock),
          newStock: nextPrepStock,
          unitCost: Number(prod.unitCost || 0),
          totalCost: Number(prod.totalCost || 0),
          referenceLabel: `Reverso de producción (-${formatQty(prod.producedQty)} ${prod.unit})`,
          timestamp: nowIso
        });

        transaction.delete(prodRef);
      });

      playSuccessSound();
      showInvToast('success', 'Producción anulada: insumos base restaurados y lote descontado.');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'ALREADY_REVERSED') {
        showInvToast('error', 'Esta producción ya fue anulada previamente.');
        return;
      }
      if (msg.startsWith('ALREADY_CONSUMED:')) {
        const [, currentStr, batchStr] = msg.split(':');
        playErrorSound();
        showInvToast('error', `No se puede anular este lote porque parte ya fue consumido (stock actual: ${currentStr}, lote: ${batchStr}).`);
        return;
      }
      console.error(err);
      playErrorSound();
      showInvToast('error', 'Error al anular la producción.');
    }
  };

  const handleReverseProduction = (prod: IngredientProduction) => {
    if (!prod?.id) return;
    setInvConfirm({
      title: 'Anular Lote de Producción',
      message: `¿Anular esta producción de ${formatQty(prod.producedQty)} ${prod.unit} de ${prod.preparedIngredientName}? Se restará del stock preparado y se devolverán los insumos base.`,
      confirmLabel: 'Sí, Anular Lote',
      tone: 'danger',
      onConfirm: () => executeReverseProduction(prod)
    });
  };

  // Cost calculations helpers (includes base recipe or first variant effective recipe)
  const calculateFoodCost = (item: MenuItem) => {
    const recipe =
      item.recipe && item.recipe.length > 0
        ? item.recipe
        : item.variants && item.variants.length > 0
          ? getEffectiveRecipeForVariant(item, item.variants[0])
          : [];
    if (!recipe || recipe.length === 0) return 0;
    return recipe.reduce((total, ri) => {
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
  const recipeCategories = Array.from(new Set(menu.map(i => i.category))).filter(Boolean);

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

  return (
    <div className="w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
      {!(isMenuSubViewOpen || isCreatingIng || editingIng || selectedRecipeItem) && (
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
                  onClick={() => setCreateComboTrigger(prev => prev + 1)}
                  className="flex items-center gap-2 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl font-bold text-xs border border-slate-200/80 shadow-2xs transition-all cursor-pointer"
                >
                  <Layers size={15} className="text-brand" />
                  <span>Nuevo Combo</span>
                </button>
                <button
                  onClick={() => setCreateDishTrigger(prev => prev + 1)}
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
                  onClick={() => handleOpenCreateIng(false)}
                  className="flex items-center gap-2 px-4 py-2 btn-brand rounded-xl font-bold text-xs cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Nuevo Insumo</span>
                </button>
              </>
            )}

            {activeTab === 'production' && (
              <button
                onClick={() => handleOpenCreateIng(true)}
                className="flex items-center gap-2 px-4 py-2 btn-brand rounded-xl font-bold text-xs cursor-pointer"
              >
                <FlaskConical size={15} />
                <span>Nuevo Insumo Preparado</span>
              </button>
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
          { id: 'production', label: 'Producción (Lotes)', icon: <FlaskConical size={14} />, badge: preparedIngredients.length > 0 ? preparedIngredients.length : undefined },
          { id: 'recipes', label: 'Costos & Recetas', icon: <TrendingUp size={14} />, badge: menu.length > 0 ? menu.length : undefined },
          { id: 'purchases', label: 'Registrar Compra', icon: <ShoppingBag size={14} /> },
          { id: 'waste', label: 'Mermas y Bajas', icon: <Trash2 size={14} />, badge: wastes.length > 0 ? wastes.length : undefined },
          { id: 'kardex', label: 'Kardex (Movimientos)', icon: <History size={14} />, badge: kardexMovements.length > 0 ? kardexMovements.length : undefined }
        ]}
      />

      {/* TAB 1 MOVED TO UNIFIED MENU MANAGER BELOW */}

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
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-900">{ing.name}</span>
                              {ing.isPrepared && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-50 text-violet-700 border border-violet-200/80 text-[10px] font-bold">
                                  <FlaskConical size={10} />
                                  Preparado ({ing.recipe?.length || 0} ing.)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono uppercase">
                              Unidad receta: {ing.unit}
                            </div>
                            {ing.isPrepared && (ing.yieldQty || 0) > 0 && (
                              <div className="text-[10px] text-violet-600 font-bold mt-0.5">
                                1 lote = {formatQty(Number(ing.yieldQty))} {ing.unit}
                              </div>
                            )}
                            {!ing.isPrepared && hasConv && (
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
                            {!ing.isPrepared && hasConv && costPerPurchaseUnit !== null && (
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
                            {!ing.isPrepared && hasConv && stockInPurchaseUnit !== null && (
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
                            <div className="flex gap-1.5 justify-end items-center">
                              {ing.isPrepared && (
                                <button
                                  onClick={() => handleOpenProductionFor(ing)}
                                  className="px-2.5 py-1.5 bg-violet-50 hover:bg-violet-100 text-violet-700 border border-violet-200/80 rounded-lg text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                                  title="Preparar lote en cocina"
                                >
                                  <FlaskConical size={13} />
                                  <span>Preparar</span>
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  setKardexIngredientFilter(ing.id);
                                  setKardexTypeFilter('all');
                                  setKardexSearchTerm('');
                                  setActiveTab('kardex');
                                }}
                                className="p-2 hover:bg-indigo-50 rounded-lg text-slate-400 hover:text-indigo-600 transition-colors cursor-pointer"
                                title="Ver Kardex de movimientos de este insumo"
                              >
                                <History size={16} />
                              </button>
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
                    const priceSummary = getMenuItemPriceSummary(item);
                    const refPrice = priceSummary.displayPrice || item.price;
                    const foodCost = calculateFoodCost(item);
                    const grossMargin = refPrice - foodCost;
                    const marginPercent = refPrice > 0 ? (grossMargin / refPrice) * 100 : 0;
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
                              {item.variants && item.variants.length > 0 ? ` · ${item.variants.length} variantes` : ''}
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
                          <div className="font-mono font-bold text-slate-900">
                            {priceSummary.hasPriceRange ? `Desde ${formatPrice(refPrice)}` : formatPrice(refPrice)}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">{formatBs(toBolivares(refPrice))}</div>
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
                    {sortedIngredientsAlphabetical.filter(i => !i.isPrepared).map(i => (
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
      {/* --- TAB 6: PRODUCCIÓN (INSUMOS PREPARADOS / SUB-RECETAS) --- */}
      {activeTab === 'production' && (() => {
        const selectedPrep = preparedIngredients.find(i => i.id === prodIngId) || preparedIngredients[0] || null;
        const yieldPerBatch = selectedPrep && Number(selectedPrep.yieldQty) > 0 ? Number(selectedPrep.yieldQty) : 1;
        const rawVal = Number(prodInputValue) || 0;
        const calcBatches = prodInputMode === 'batches' ? roundQty(rawVal) : roundQty(rawVal / yieldPerBatch);
        const calcProducedQty = prodInputMode === 'batches' ? roundQty(rawVal * yieldPerBatch) : roundQty(rawVal);

        const recipeBreakdown = (selectedPrep?.recipe || []).map(ri => {
          const baseIng = ingredients.find(i => i.id === ri.ingredientId);
          const needed = roundQty((Number(ri.quantity) || 0) * calcBatches);
          const available = Number(baseIng?.stock) || 0;
          const missing = Math.max(0, roundQty(needed - available));
          const costLine = (Number(baseIng?.cost) || 0) * needed;
          return {
            ingredientId: ri.ingredientId,
            name: baseIng?.name || 'Insumo eliminado',
            unit: baseIng?.unit || '',
            perBatch: Number(ri.quantity) || 0,
            needed,
            available,
            missing,
            isEnough: Boolean(baseIng) && available + 0.00001 >= needed,
            costLine
          };
        });

        const hasMissingStock = recipeBreakdown.some(r => !r.isEnough);
        const estimatedBatchCost = Math.round(recipeBreakdown.reduce((s, r) => s + r.costLine, 0) * 10000) / 10000;
        const estimatedUnitCost = calcProducedQty > 0 ? roundCost(estimatedBatchCost / calcProducedQty) : 0;

        return (
          <div className="space-y-6">
            {preparedIngredients.length === 0 ? (
              <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm p-10 text-center space-y-4">
                <div className="w-14 h-14 bg-violet-50 text-violet-600 rounded-2xl flex items-center justify-center mx-auto">
                  <FlaskConical size={26} />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="font-black text-slate-900 text-lg">Aún no tienes insumos preparados con receta</h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Crea salsas, carnes adobadas o masas que se elaboran en cocina a partir de otros insumos. Luego podrás registrar cada lote preparado aquí y usarlos directo en tus platos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenCreateIng(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 btn-brand rounded-xl font-bold text-xs cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Crear Primer Insumo Preparado</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Registrar Lote */}
                <div className="lg:col-span-5 bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 h-fit space-y-5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-violet-600 text-white rounded-xl flex items-center justify-center shrink-0">
                      <FlaskConical size={18} />
                    </div>
                    <div>
                      <h3 className="font-bold text-slate-900">Preparar Lote en Cocina</h3>
                      <p className="text-[11px] text-slate-400">Descuenta los ingredientes base y suma el preparado</p>
                    </div>
                  </div>

                  <form onSubmit={handleRegisterProduction} className="space-y-4">
                    <div>
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                        Insumo Preparado
                      </label>
                      <select
                        value={selectedPrep?.id || ''}
                        onChange={e => {
                          setProdIngId(e.target.value);
                          setProdInputMode('batches');
                          setProdInputValue('1');
                        }}
                        required
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold outline-none focus:border-black"
                      >
                        <option value="">Selecciona qué se va a preparar...</option>
                        {preparedIngredients.map(pi => (
                          <option key={pi.id} value={pi.id}>
                            {pi.name} (Stock: {formatQty(pi.stock)} {pi.unit} · 1 lote = {formatQty(Number(pi.yieldQty) || 1)} {pi.unit})
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedPrep && (
                      <>
                        {/* Mode Toggle: Lotes vs Cantidad */}
                        <div className="bg-violet-50/70 border border-violet-200/70 rounded-2xl p-3 space-y-2.5">
                          <div className="flex items-center justify-between text-[10px] font-bold text-violet-900 uppercase tracking-wider">
                            <span>¿Cómo deseas registrar lo preparado?</span>
                            <span>1 lote = {formatQty(yieldPerBatch)} {selectedPrep.unit}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 bg-white p-1 rounded-xl border border-violet-100">
                            <button
                              type="button"
                              onClick={() => {
                                if (prodInputMode !== 'batches') {
                                  setProdInputMode('batches');
                                  setProdInputValue(String(calcBatches > 0 ? calcBatches : 1));
                                }
                              }}
                              className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                prodInputMode === 'batches'
                                  ? 'bg-black text-white shadow-2xs'
                                  : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              Por Lotes
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (prodInputMode !== 'qty') {
                                  setProdInputMode('qty');
                                  setProdInputValue(String(calcProducedQty > 0 ? calcProducedQty : yieldPerBatch));
                                }
                              }}
                              className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                                prodInputMode === 'qty'
                                  ? 'bg-black text-white shadow-2xs'
                                  : 'text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              Por {selectedPrep.unit} obtenidos
                            </button>
                          </div>

                          <div className="grid grid-cols-4 gap-1.5">
                            {[0.5, 1, 2, 3].map(preset => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  setProdInputMode('batches');
                                  setProdInputValue(String(preset));
                                }}
                                className={`py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                                  prodInputMode === 'batches' && Number(prodInputValue) === preset
                                    ? 'bg-violet-600 text-white border-violet-600'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {preset === 0.5 ? '½ lote' : `${preset} ${preset === 1 ? 'lote' : 'lotes'}`}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                            {prodInputMode === 'batches'
                              ? 'Cantidad de lotes a preparar'
                              : `Cantidad total producida (${selectedPrep.unit})`}
                          </label>
                          <div className="relative">
                            <NumericInput
                              step="any"
                              value={prodInputValue}
                              onChange={e => setProdInputValue(e.target.value)}
                              required
                              placeholder="1"
                              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-4 pr-20 py-3 text-sm font-bold outline-none focus:border-black font-mono"
                            />
                            <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 uppercase">
                              {prodInputMode === 'batches' ? 'lotes' : selectedPrep.unit}
                            </span>
                          </div>
                        </div>

                        {/* Live Ingredient Deduction Breakdown */}
                        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                            <span>Ingredientes que se descontarán</span>
                            <span>{recipeBreakdown.length} insumos</span>
                          </div>
                          {recipeBreakdown.length === 0 ? (
                            <p className="text-xs text-rose-600 font-semibold">
                              Este insumo no tiene ingredientes configurados. Edítalo primero para agregar su receta.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {recipeBreakdown.map(row => (
                                <div
                                  key={row.ingredientId}
                                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs border ${
                                    row.isEnough
                                      ? 'bg-white border-slate-200/80'
                                      : 'bg-rose-50 border-rose-200 text-rose-900'
                                  }`}
                                >
                                  <div>
                                    <div className="font-bold text-slate-900">{row.name}</div>
                                    <div className="text-[10px] text-slate-500">
                                      Hay: <span className="font-mono font-bold">{formatQty(row.available)} {row.unit}</span>
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="font-mono font-bold text-slate-900">
                                      -{formatQty(row.needed)} {row.unit}
                                    </div>
                                    {row.isEnough ? (
                                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600">
                                        <CheckCircle2 size={10} /> OK
                                      </span>
                                    ) : (
                                      <span className="text-[10px] font-bold text-rose-600">
                                        Falta {formatQty(row.missing)} {row.unit}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {calcProducedQty > 0 && (
                            <div className="pt-2 border-t border-slate-200/80 text-xs space-y-1">
                              <div className="flex items-center justify-between text-slate-600">
                                <span>Se sumará al preparado:</span>
                                <span className="font-mono font-black text-emerald-700">
                                  +{formatQty(calcProducedQty)} {selectedPrep.unit}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-slate-600">
                                <span>Stock resultante:</span>
                                <span className="font-mono font-bold text-slate-900">
                                  {formatQty(roundQty((selectedPrep.stock || 0) + calcProducedQty))} {selectedPrep.unit}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-slate-600">
                                <span>Costo del lote ({formatUnitCost(estimatedUnitCost, selectedPrep.unit)}/{selectedPrep.unit}):</span>
                                <span className="font-mono font-bold text-slate-900">
                                  {formatPrice(estimatedBatchCost)}
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">
                            Nota (Opcional)
                          </label>
                          <input
                            type="text"
                            value={prodNote}
                            onChange={e => setProdNote(e.target.value)}
                            placeholder="Ej. Turno mañana, preparación fin de semana..."
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-medium outline-none focus:border-black"
                          />
                        </div>

                        <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl text-[11px] text-slate-600 leading-relaxed">
                          Esta operación transfiere stock de tus insumos base al insumo preparado sin duplicar egresos en Finanzas.
                        </div>

                        <button
                          type="submit"
                          disabled={isSubmittingProd || hasMissingStock || calcProducedQty <= 0 || recipeBreakdown.length === 0}
                          className="w-full bg-black text-white py-3.5 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-800 transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer"
                        >
                          <FlaskConical size={15} />
                          <span>
                            {isSubmittingProd
                              ? 'Registrando producción...'
                              : hasMissingStock
                                ? 'Stock insuficiente de ingredientes'
                                : `Confirmar Producción (+${formatQty(calcProducedQty)} ${selectedPrep.unit})`}
                          </span>
                        </button>
                      </>
                    )}
                  </form>
                </div>

                {/* Right: Historial de Producciones */}
                <div className="lg:col-span-7 bg-white rounded-[32px] border border-slate-100 shadow-sm p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-bold text-slate-900 text-sm">Historial de Lotes Preparados</h3>
                      <p className="text-[11px] text-slate-400">Trazabilidad de producción y consumo interno de materia prima</p>
                    </div>
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                      {productions.length} registros
                    </span>
                  </div>

                  {productions.length === 0 ? (
                    <div className="py-14 text-center text-slate-400 text-xs italic">
                      Todavía no se han registrado lotes de producción en cocina.
                    </div>
                  ) : (
                    <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
                      {productions.map(prod => (
                        <div
                          key={prod.id}
                          className="p-4 rounded-2xl border border-slate-100 bg-slate-50/50 hover:bg-slate-50 transition-colors space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-slate-900 text-sm">{prod.preparedIngredientName}</span>
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-mono font-bold">
                                  +{formatQty(prod.producedQty)} {prod.unit}
                                </span>
                                <span className="text-[11px] text-slate-500 font-medium">
                                  ({formatQty(prod.batches)} {prod.batches === 1 ? 'lote' : 'lotes'})
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {new Date(prod.timestamp).toLocaleString('es-VE', { timeZone: 'America/Caracas' })}
                                {prod.note ? ` · ${prod.note}` : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <div className="text-right">
                                <div className="font-mono font-bold text-slate-900 text-xs">
                                  {formatPrice(prod.totalCost || 0)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  {formatUnitCost(prod.unitCost || 0, prod.unit)}/{prod.unit}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleReverseProduction(prod)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Anular producción y devolver insumos base"
                              >
                                <RotateCcw size={14} />
                              </button>
                            </div>
                          </div>

                          {Array.isArray(prod.consumedIngredients) && prod.consumedIngredients.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-slate-200/60">
                              {prod.consumedIngredients.map((ci, idx) => (
                                <span
                                  key={`${prod.id}-${ci.ingredientId}-${idx}`}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200/80 text-[10px] font-medium text-slate-600"
                                >
                                  {ci.ingredientName}: <strong className="font-mono ml-1 text-slate-800">-{formatQty(ci.quantity)} {ci.unit}</strong>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* --- TAB 7: KARDEX (TRAZABILIDAD INDIVIDUAL POR INSUMO) --- */}
      {activeTab === 'kardex' && (() => {
        const typeMetaMap: Record<InventoryKardexMovementType, { label: string; badgeClass: string }> = {
          sale: { label: 'Venta / Receta', badgeClass: 'bg-sky-50 text-sky-700 border-sky-200/80' },
          sale_reversal: { label: 'Anul. Venta (+)', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/80' },
          purchase: { label: 'Compra', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' },
          production_output: { label: 'Prod. Lote (+)', badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/80' },
          production_consume: { label: 'Consumo Lote (-)', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200/80' },
          production_reversal: { label: 'Reverso Prod.', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' },
          waste: { label: 'Merma (-)', badgeClass: 'bg-rose-50 text-rose-700 border-rose-200/80' },
          waste_reversal: { label: 'Anul. Merma (+)', badgeClass: 'bg-teal-50 text-teal-700 border-teal-200/80' },
          adjustment: { label: 'Ajuste Manual', badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' }
        };

        const normalizedKardexTerm = normalizeSearchText(kardexSearchTerm.trim());
        const filteredKardex = kardexMovements.filter(m => {
          if (kardexIngredientFilter !== 'all' && m.ingredientId !== kardexIngredientFilter) return false;
          if (kardexTypeFilter === 'sale' && m.type !== 'sale' && m.type !== 'sale_reversal') return false;
          if (kardexTypeFilter === 'purchase' && m.type !== 'purchase') return false;
          if (kardexTypeFilter === 'production' && !['production_output', 'production_consume', 'production_reversal'].includes(m.type)) return false;
          if (kardexTypeFilter === 'waste' && !['waste', 'waste_reversal'].includes(m.type)) return false;
          if (kardexTypeFilter === 'adjustment' && m.type !== 'adjustment') return false;
          if (normalizedKardexTerm) {
            const hay = normalizeSearchText(`${m.ingredientName} ${m.referenceLabel} ${m.menuItemName || ''} ${m.note || ''}`);
            if (!hay.includes(normalizedKardexTerm)) return false;
          }
          return true;
        });

        const totalSalesCount = filteredKardex.filter(m => m.type === 'sale').length;
        const totalInQty = roundQty(filteredKardex.filter(m => m.quantityDelta > 0).reduce((s, m) => s + m.quantityDelta, 0));
        const totalOutQty = roundQty(filteredKardex.filter(m => m.quantityDelta < 0).reduce((s, m) => s + Math.abs(m.quantityDelta), 0));
        const selectedIngObj = kardexIngredientFilter !== 'all' ? ingredients.find(i => i.id === kardexIngredientFilter) : null;

        return (
          <div className="space-y-4">
            {/* Filters */}
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4 relative">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input
                    type="text"
                    value={kardexSearchTerm}
                    onChange={(e) => setKardexSearchTerm(e.target.value)}
                    placeholder="Buscar por plato, insumo o referencia..."
                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
                  />
                  {kardexSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setKardexSearchTerm('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="md:col-span-4">
                  <select
                    value={kardexIngredientFilter}
                    onChange={(e) => setKardexIngredientFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none focus:border-black"
                  >
                    <option value="all">Todos los insumos ({ingredients.length})</option>
                    {sortedIngredientsAlphabetical.map(ing => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({formatQty(ing.stock)} {ing.unit})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <select
                    value={kardexTypeFilter}
                    onChange={(e) => setKardexTypeFilter(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs font-bold outline-none focus:border-black"
                  >
                    <option value="all">Todos los tipos de movimiento</option>
                    <option value="sale">Ventas / Consumo por Receta</option>
                    <option value="purchase">Compras de Inventario</option>
                    <option value="production">Producción de Lotes</option>
                    <option value="waste">Mermas y Reversos</option>
                    <option value="adjustment">Ajustes Manuales</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
                <div className="bg-slate-50 rounded-2xl px-3.5 py-2.5 border border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Movimientos</div>
                  <div className="font-mono font-black text-base text-slate-900 mt-0.5">{filteredKardex.length}</div>
                </div>
                <div className="bg-sky-50/70 rounded-2xl px-3.5 py-2.5 border border-sky-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-700">Descuentos por Venta</div>
                  <div className="font-mono font-black text-base text-sky-900 mt-0.5">{totalSalesCount}</div>
                </div>
                <div className="bg-emerald-50/70 rounded-2xl px-3.5 py-2.5 border border-emerald-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Entradas</div>
                  <div className="font-mono font-black text-base text-emerald-900 mt-0.5">
                    +{formatQty(totalInQty)}{selectedIngObj ? ` ${selectedIngObj.unit}` : ''}
                  </div>
                </div>
                <div className="bg-rose-50/70 rounded-2xl px-3.5 py-2.5 border border-rose-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-700">Salidas</div>
                  <div className="font-mono font-black text-base text-rose-900 mt-0.5">
                    -{formatQty(totalOutQty)}{selectedIngObj ? ` ${selectedIngObj.unit}` : ''}
                  </div>
                </div>
              </div>
            </div>

            {/* Kardex Table */}
            <div className="bg-white rounded-[32px] border border-slate-100 shadow-sm overflow-hidden">
              {filteredKardex.length === 0 ? (
                <div className="py-16 px-4 text-center space-y-2.5">
                  <div className="w-12 h-12 bg-slate-100 text-slate-400 rounded-2xl flex items-center justify-center mx-auto">
                    <History size={22} />
                  </div>
                  <h5 className="font-bold text-slate-800 text-sm">No hay movimientos de Kardex registrados</h5>
                  <p className="text-slate-400 text-xs max-w-md mx-auto">
                    Cada venta descontada por receta, compra, merma, producción o ajuste de stock quedará registrada aquí insumo por insumo con su saldo anterior y resultante.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[780px]">
                    <thead>
                      <tr className="bg-slate-50/60 border-b border-slate-100">
                        <th className="p-4 pl-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Fecha / Hora</th>
                        <th className="p-4 text-[10px] uppercase tracking-widest font-bold text-slate-400">Insumo</th>
                        <th className="p-4 text-[10px] uppercase tracking-widest font-bold text-slate-400">Tipo</th>
                        <th className="p-4 text-[10px] uppercase tracking-widest font-bold text-slate-400">Movimiento</th>
                        <th className="p-4 text-[10px] uppercase tracking-widest font-bold text-slate-400">Saldo (Ant. → Nuevo)</th>
                        <th className="p-4 text-[10px] uppercase tracking-widest font-bold text-slate-400">Costo / Valor</th>
                        <th className="p-4 pr-6 text-[10px] uppercase tracking-widest font-bold text-slate-400">Detalle / Plato</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredKardex.map(mov => {
                        const meta = typeMetaMap[mov.type] || { label: mov.type, badgeClass: 'bg-slate-100 text-slate-700 border-slate-200' };
                        const isPositive = mov.quantityDelta >= 0;
                        return (
                          <tr key={mov.id} className="border-b border-slate-50 hover:bg-slate-50/40 text-xs transition-colors">
                            <td className="p-4 pl-6 text-[11px] text-slate-500 font-mono whitespace-nowrap">
                              {mov.timestamp
                                ? new Date(mov.timestamp).toLocaleString('es-VE', {
                                    timeZone: 'America/Caracas',
                                    day: '2-digit',
                                    month: '2-digit',
                                    year: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit'
                                  })
                                : '—'}
                            </td>
                            <td className="p-4">
                              <button
                                type="button"
                                onClick={() => setKardexIngredientFilter(mov.ingredientId)}
                                className="font-bold text-slate-900 hover:underline text-left cursor-pointer"
                                title="Filtrar solo este insumo"
                              >
                                {mov.ingredientName}
                              </button>
                            </td>
                            <td className="p-4 whitespace-nowrap">
                              <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-[10px] font-bold border ${meta.badgeClass}`}>
                                {meta.label}
                              </span>
                            </td>
                            <td className="p-4 font-mono font-black whitespace-nowrap">
                              <span className={isPositive ? 'text-emerald-600' : 'text-rose-600'}>
                                {isPositive ? '+' : ''}{formatQty(mov.quantityDelta)} {mov.unit}
                              </span>
                            </td>
                            <td className="p-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                              <span>{formatQty(mov.previousStock)}</span>
                              <span className="mx-1.5 text-slate-400">→</span>
                              <span className="font-bold text-slate-900">{formatQty(mov.newStock)} {mov.unit}</span>
                            </td>
                            <td className="p-4 font-mono whitespace-nowrap">
                              <div className="font-bold text-slate-800">{formatPrice(mov.totalCost || 0)}</div>
                              <div className="text-[10px] text-slate-400">{formatUnitCost(mov.unitCost || 0, mov.unit)}/{mov.unit}</div>
                            </td>
                            <td className="p-4 pr-6">
                              <div className="font-semibold text-slate-800">{mov.referenceLabel}</div>
                              {mov.note && <div className="text-[10px] text-slate-400 mt-0.5">{mov.note}</div>}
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
        );
      })()}
        </>
      )}

      {/* --- TAB 1 UNIFICADO: MENÚ & CARTA (PLATOS, VARIANTES & COMBOS) --- */}
      {activeTab === 'menu' && !selectedRecipeItem && !isCreatingIng && !editingIng && (
        <UnifiedMenuManager
          mode="inventory"
          menu={menu}
          ingredients={ingredients}
          onGoToRecipe={handleGoToRecipe}
          onEditingStateChange={setIsMenuSubViewOpen}
          createDishTrigger={createDishTrigger}
          createComboTrigger={createComboTrigger}
        />
      )}

      {/* DISH / BULK / COMBO EDITORS HANDLED BY UnifiedMenuManager */}

      {/* --- FULL-SCREEN INLINE VIEW: CREATE / EDIT INGREDIENT --- */}
      {(isCreatingIng || editingIng) && (() => {
        const preview = computeIngFormPreview(ingForm);
        const purchaseUnitOptions = ['kg', 'g', 'lt', 'ml', 'caja', 'bulto', 'paquete', 'saco', 'bandeja', 'botella', 'lata', 'und'];
        const preparedPreview = computePreparedRecipeCost(
          ingForm.recipe,
          ingForm.yieldQty,
          ingredients,
          editingIng?.id
        );
        const availableSubRecipeChoices = sortedIngredientsAlphabetical.filter(
          candidate =>
            candidate.id !== editingIng?.id &&
            !wouldCreateIngredientCycle(editingIng?.id, candidate.id, ingredients) &&
            !ingForm.recipe.some(r => r.ingredientId === candidate.id)
        );
        const selectedSubIng = ingredients.find(i => i.id === subRecipeIngId);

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
                  <p className="text-xs text-slate-500">
                    {ingForm.isPrepared
                      ? 'Configura un insumo preparado en cocina con su sub-receta, rendimiento por lote y stock.'
                      : 'Configura unidad en receta, conversión de compra/rendimiento, costo y stock.'}
                  </p>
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
              {/* Selector intuitivo de origen: Comprado vs Preparado en Cocina */}
              <div>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                  ¿Cómo se obtiene este insumo?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setIngForm(prev => ({
                        ...prev,
                        isPrepared: false
                      }))
                    }
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      !ingForm.isPrepared
                        ? 'border-black bg-slate-900 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-xs">
                      <ShoppingBag size={14} />
                      <span>Insumo Comprado</span>
                    </div>
                    <p className={`text-[11px] mt-1 ${!ingForm.isPrepared ? 'text-slate-300' : 'text-slate-500'}`}>
                      Se compra directo a proveedor (ej. pan, carne, queso, mayonesa).
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setIngForm(prev => ({
                        ...prev,
                        isPrepared: true,
                        hasConversion: false,
                        registerAsExpense: false,
                        yieldQty: Number(prev.yieldQty) > 0 ? prev.yieldQty : 1000
                      }))
                    }
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      ingForm.isPrepared
                        ? 'border-violet-700 bg-violet-700 text-white shadow-xs'
                        : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-bold text-xs">
                      <FlaskConical size={14} />
                      <span>Insumo Preparado (con Receta)</span>
                    </div>
                    <p className={`text-[11px] mt-1 ${ingForm.isPrepared ? 'text-violet-100' : 'text-slate-500'}`}>
                      Se elabora en cocina con otros insumos (ej. salsa especial, carne adobada, masa).
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Nombre del Insumo</label>
                  <input 
                    type="text" 
                    value={ingForm.name}
                    onChange={e => setIngForm({ ...ingForm, name: e.target.value })}
                    placeholder={ingForm.isPrepared ? 'Ej. Salsa Especial de la Casa, Guasacaca...' : 'Ej. Pollo para carne, Queso Cheddar...'}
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

              {ingForm.isPrepared ? (
                <>
                  {/* Editor de Sub-Receta del Insumo Preparado */}
                  <div className="rounded-2xl border border-violet-200/80 bg-violet-50/40 p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h4 className="text-xs font-extrabold text-violet-950 flex items-center gap-1.5">
                          <FlaskConical size={14} className="text-violet-600" />
                          <span>Receta del Insumo Preparado (1 Lote)</span>
                        </h4>
                        <p className="text-[11px] text-violet-800/80">
                          Indica cuánto rinde 1 lote completo y qué insumos lleva esa preparación.
                        </p>
                      </div>
                      <div className="sm:w-52">
                        <label className="text-[10px] font-bold text-violet-800 uppercase tracking-wider block mb-1">
                          Rendimiento de 1 lote ({ingForm.unit})
                        </label>
                        <div className="relative">
                          <NumericInput
                            step="any"
                            value={ingForm.yieldQty}
                            onChange={e => setIngForm({ ...ingForm, yieldQty: Number(e.target.value) })}
                            placeholder="2000"
                            className="w-full bg-white border border-violet-200 rounded-xl pl-3 pr-12 py-2 text-sm font-bold outline-none focus:border-violet-600 text-right font-mono"
                          />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-violet-500 uppercase">
                            {ingForm.unit}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Add ingredient row */}
                    <div className="bg-white p-3 rounded-xl border border-violet-100 space-y-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          value={subRecipeIngId}
                          onChange={e => setSubRecipeIngId(e.target.value)}
                          className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-black"
                        >
                          <option value="">Selecciona ingrediente de la receta...</option>
                          {availableSubRecipeChoices.map(ing => (
                            <option key={ing.id} value={ing.id}>
                              {ing.name} ({ing.unit}){ing.isPrepared ? ' · Preparado' : ''}
                            </option>
                          ))}
                        </select>
                        <div className="relative w-full sm:w-36">
                          <NumericInput
                            step="any"
                            placeholder="Cant."
                            value={subRecipeQty}
                            onChange={e => setSubRecipeQty(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-3 pr-11 py-2 text-xs font-bold outline-none text-right focus:border-black font-mono"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 uppercase">
                            {selectedSubIng?.unit || ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={handleAddSubRecipeIngredient}
                          className="bg-black text-white hover:bg-slate-800 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Plus size={14} /> Añadir
                        </button>
                      </div>
                    </div>

                    {/* Ingredients in sub-recipe */}
                    {ingForm.recipe.length === 0 ? (
                      <div className="text-center py-4 text-xs text-slate-400 italic bg-white/70 rounded-xl border border-dashed border-violet-200">
                        Agrega al menos un ingrediente base para calcular el costo por {ingForm.unit}.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {ingForm.recipe.map((ri, idx) => {
                          const baseIng = ingredients.find(i => i.id === ri.ingredientId);
                          if (!baseIng) return null;
                          const unitCostBase = resolveIngredientUnitCost(baseIng.id, ingredients);
                          const lineCost = unitCostBase * (Number(ri.quantity) || 0);
                          return (
                            <div
                              key={ri.ingredientId || idx}
                              className="flex items-center justify-between gap-3 p-2.5 bg-white border border-violet-100 rounded-xl text-xs"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="font-bold text-slate-800 truncate">{baseIng.name}</div>
                                <div className="text-[10px] text-slate-400 font-mono">
                                  {formatUnitCost(unitCostBase, baseIng.unit)} / {baseIng.unit}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <NumericInput
                                  step="any"
                                  value={ri.quantity}
                                  onChange={e => handleUpdateSubRecipeIngredientQty(ri.ingredientId, Number(e.target.value))}
                                  className="w-20 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-right font-mono font-bold text-xs outline-none focus:border-black"
                                />
                                <span className="text-[11px] font-bold text-slate-500 w-7 uppercase">{baseIng.unit}</span>
                              </div>
                              <div className="font-mono font-bold text-slate-700 w-20 text-right">
                                {formatPrice(lineCost)}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveSubRecipeIngredient(ri.ingredientId)}
                                className="text-rose-400 hover:text-rose-600 p-1 cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Auto cost summary */}
                    <div className="bg-white border border-violet-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 font-medium">Costo total de 1 lote ({formatQty(preparedPreview.validYield)} {ingForm.unit}): </span>
                        <span className="font-mono font-black text-slate-900">{formatPrice(preparedPreview.batchCost)}</span>
                      </div>
                      <div className="font-mono font-black text-violet-700">
                        Costo automático: {formatUnitCost(preparedPreview.unitCost, ingForm.unit)} / {ingForm.unit}
                      </div>
                    </div>
                  </div>

                  {/* Stock Inicial / Actual & Alerta Mínima (Costo es automático) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                        {isCreatingIng ? `Stock Ya Listo (${ingForm.unit})` : `Stock Actual (${ingForm.unit})`}
                      </label>
                      <NumericInput
                        step="any"
                        value={ingForm.stock}
                        onChange={e => setIngForm({ ...ingForm, stock: Number(e.target.value) })}
                        placeholder="0"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                        Costo Calculado ({ingForm.unit})
                      </label>
                      <div className="w-full bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 text-sm font-mono font-bold text-slate-700 text-right">
                        {formatUnitCost(preparedPreview.unitCost, ingForm.unit)}
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                        Alerta Min. ({ingForm.unit})
                      </label>
                      <NumericInput
                        step="any"
                        value={ingForm.minStock}
                        onChange={e => setIngForm({ ...ingForm, minStock: Number(e.target.value) })}
                        placeholder="200"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                      />
                    </div>
                  </div>

                  <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-2xl p-3.5 text-xs text-emerald-950">
                    <strong>¿Cómo se usa?</strong> Al guardarlo podrás seleccionarlo en la receta de cualquier plato (ej. hamburguesas). Cuando cocina prepare más salsa, usa el botón <strong>Preparar</strong> en Inventario o la pestaña <strong>Producción (Lotes)</strong> para descontar los ingredientes base y sumar el stock preparado.
                  </div>
                </>
              ) : (
                <>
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
                </>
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

      {/* Fixed Floating Toast */}
      {invToast && (
        <div
          role="status"
          className={`fixed top-5 right-5 z-[120] max-w-md px-4 py-3 rounded-2xl text-xs font-bold flex items-center justify-between gap-3 border shadow-xl ${
            invToast.type === 'success'
              ? 'bg-emerald-600 border-emerald-700 text-white'
              : 'bg-rose-600 border-rose-700 text-white'
          }`}
        >
          <div className="flex items-center gap-2">
            {invToast.type === 'success' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <span>{invToast.msg}</span>
          </div>
          <button
            type="button"
            onClick={() => setInvToast(null)}
            className="opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* In-App Confirmation Modal (replaces native window.confirm) */}
      {invConfirm && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => { if (!isInvConfirmRunning) setInvConfirm(null); }}
        >
          <div
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                invConfirm.tone === 'danger' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-600'
              }`}>
                <AlertTriangle size={20} />
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-base text-slate-900">{invConfirm.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{invConfirm.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={isInvConfirmRunning}
                onClick={() => setInvConfirm(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isInvConfirmRunning}
                onClick={async () => {
                  setIsInvConfirmRunning(true);
                  try {
                    await invConfirm.onConfirm();
                  } finally {
                    setIsInvConfirmRunning(false);
                    setInvConfirm(null);
                  }
                }}
                className={`px-4 py-2.5 rounded-xl text-white font-bold text-xs cursor-pointer disabled:opacity-50 ${
                  invConfirm.tone === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {isInvConfirmRunning ? 'Procesando...' : invConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
