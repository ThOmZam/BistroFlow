import React, { useState, useEffect } from 'react';
import { collection, onSnapshot, doc, updateDoc, addDoc, writeBatch, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useRestaurantData } from '../hooks/useRestaurantData';
import { useCurrency } from '../context/CurrencyContext';
import CurrencySelector from '../components/CurrencySelector';
import ERPPageHeader from '../components/ERPPageHeader';
import ERPSubMenuTabs from '../components/ERPSubMenuTabs';
import { Ingredient, MenuItem, ExtraOption, MenuItemVariant } from '../types';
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
  UtensilsCrossed,
  Tag,
  Sparkles,
  Layers,
  FlaskConical,
  Check,
  Clock,
  Image as ImageIcon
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

  // Sub-form states for dish modal (recipe, variants, extras)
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
  const [ingForm, setIngForm] = useState({
    name: '',
    unit: 'und',
    stock: 0,
    minStock: 5,
    cost: 0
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
      }
    } else {
      setPurchaseMinStock('');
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
      setComboForm({ name: '', price: '', description: '', image: '', items: [] });
    } catch (err) {
      console.error(err);
      playErrorSound();
    }
  };

  const handleGoToRecipe = (item: MenuItem) => {
    setSelectedRecipeItem(item);
    setRecipeIngredients(item.recipe || []);
    setNewRecipeIngId('');
    setNewRecipeQty('');
    setActiveTab('recipes');
  };

  // --- INGREDIENT ACTIONS ---
  const handleEditIng = (ing: IngredientWithCost) => {
    setEditingIng(ing);
    setIsCreatingIng(false);
    setIngForm({
      name: ing.name,
      unit: ing.unit,
      stock: ing.stock,
      minStock: ing.minStock,
      cost: ing.cost || 0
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
      cost: 0
    });
  };

  const handleSaveIng = async () => {
    if (isSavingIng) return;
    if (!ingForm.name.trim()) return;
    setIsSavingIng(true);
    try {
      const dataToSave = {
        name: ingForm.name.trim(),
        unit: ingForm.unit,
        stock: Number(ingForm.stock),
        minStock: Number(ingForm.minStock),
        cost: Number(ingForm.cost)
      };

      if (isCreatingIng) {
        await addDoc(collection(db, 'inventory'), dataToSave);
      } else if (editingIng) {
        await updateDoc(doc(db, 'inventory', editingIng.id), dataToSave);
      }
      playSuccessSound();
      setIsCreatingIng(false);
      setEditingIng(null);
    } catch (err) {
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
    
    setIsSubmittingPurchase(true);
    try {
      const selectedIng = ingredients.find(i => i.id === purchaseIngId);
      if (!selectedIng) return;

      const qty = Number(purchaseQty);
      const totalPaid = Number(purchasePrice);
      const newUnitCost = totalPaid / qty;
      const newStock = selectedIng.stock + qty;
      const newMinStock = purchaseMinStock !== '' ? Number(purchaseMinStock) : selectedIng.minStock;
      
      await updateDoc(doc(db, 'inventory', selectedIng.id), {
        stock: newStock,
        cost: newUnitCost,
        minStock: newMinStock
      });

      await addDoc(collection(db, 'finance_entries'), {
        type: 'expense',
        category: 'Insumos',
        amount: totalPaid,
        description: `Compra de Insumo: ${qty} ${selectedIng.unit} de ${selectedIng.name} (Registrado desde Inventario)`,
        timestamp: new Date().toISOString(),
        isFiscal: false,
        paymentMethod: 'cash'
      });

      playSuccessSound();
      alert(`Compra registrada con éxito. Stock de ${selectedIng.name} actualizado a ${newStock} ${selectedIng.unit}. Gasto de ${formatPrice(totalPaid)} ${activeCurrency} registrado en Finanzas.`);
      setPurchaseIngId('');
      setPurchaseQty('');
      setPurchasePrice('');
      setPurchaseMinStock('');
    } catch (err) {
      console.error(err);
      playErrorSound();
      alert('Error registrando la compra.');
    }
    setIsSubmittingPurchase(false);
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
      const matchesSearch = !term || ing.name.toLowerCase().includes(term) || ing.unit.toLowerCase().includes(term);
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

  // Filtered Recipes list
  const filteredRecipes = menu.filter((item) => {
    const term = recipeSearchTerm.trim().toLowerCase();
    const matchesSearch = !term || item.name.toLowerCase().includes(term) || item.category.toLowerCase().includes(term);
    if (recipeCategoryFilter !== 'all' && item.category !== recipeCategoryFilter) return false;
    return matchesSearch;
  });

  return (
    <div className="w-full flex-1 flex flex-col space-y-5 pb-16 min-h-full">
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
        <div className="space-y-5">
          {/* Controls: Search & Category Filter */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input 
                type="text"
                value={menuSearchTerm}
                onChange={(e) => setMenuSearchTerm(e.target.value)}
                placeholder="Buscar plato, combo o categoría..."
                className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
              />
              {menuSearchTerm && (
                <button 
                  onClick={() => setMenuSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none shrink-0">
              <button
                onClick={() => setMenuCategoryFilter('all')}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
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
                  className={`px-3 py-2 rounded-xl text-xs font-bold transition-all shrink-0 cursor-pointer ${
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

          {/* Menu Items Grid */}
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
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMenuItems.map((item) => {
                const foodCost = calculateFoodCost(item);
                const grossMargin = item.price - foodCost;
                const marginPercent = item.price > 0 ? (grossMargin / item.price) * 100 : 0;
                const recipeCount = item.recipe?.length || 0;

                return (
                  <div key={item.id} className="bg-white rounded-3xl border border-slate-100 shadow-xs overflow-hidden hover:shadow-md transition-all flex flex-col justify-between group">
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

                        <span className="absolute top-3 left-3 bg-black/75 backdrop-blur-md text-white font-bold text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider">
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

                        {/* Variants & Extras summary chips */}
                        {((item.variants && item.variants.length > 0) || (item.extras && item.extras.length > 0)) && (
                          <div className="flex flex-wrap gap-1.5">
                            {item.variants && item.variants.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100 text-[10px] font-bold">
                                <Layers size={10} />
                                {item.variants.length} {item.variants.length === 1 ? 'Variante' : 'Variantes'}
                              </span>
                            )}
                            {item.extras && item.extras.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-100 text-[10px] font-bold">
                                <Plus size={10} />
                                {item.extras.length} {item.extras.length === 1 ? 'Extra' : 'Extras'}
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
                      return (
                        <tr key={ing.id} className="border-b border-slate-50 hover:bg-slate-50/30 transition-colors">
                          <td className="p-6">
                            <div className="font-bold text-slate-900">{ing.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono uppercase">Unidad: {ing.unit}</div>
                          </td>
                          <td className="p-6">
                            <div className="font-mono font-bold text-slate-800">
                              {activeCurrency === 'EUR' ? `${(ing.cost || 0).toFixed(ing.unit === 'ml' ? 4 : 2)} €` : `${currencySymbol}${(ing.cost || 0).toFixed(ing.unit === 'ml' ? 4 : 2)}`}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              {formatBs(toBolivares(ing.cost || 0))}
                            </div>
                          </td>
                          <td className="p-6">
                            <div className={`font-mono font-bold text-lg ${isLow ? 'text-rose-500' : 'text-slate-900'}`}>
                              {ing.stock} <span className="text-xs text-slate-400 font-bold uppercase">{ing.unit}</span>
                            </div>
                          </td>
                          <td className="p-6">
                            <div className="font-mono text-slate-400 text-sm">
                              {ing.minStock} <span className="text-[10px] uppercase">{ing.unit}</span>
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
                placeholder="Buscar plato o receta..."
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
                  {filteredRecipes.map((item) => {
                    const foodCost = calculateFoodCost(item);
                    const grossMargin = item.price - foodCost;
                    const marginPercent = item.price > 0 ? (grossMargin / item.price) * 100 : 0;
                    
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
      {activeTab === 'purchases' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="md:col-span-1 bg-white rounded-[32px] border border-slate-100 shadow-sm p-6 h-fit">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-8 h-8 bg-black text-white rounded-lg flex items-center justify-center">
                <ShoppingBag size={16} />
              </div>
              <h3 className="font-bold text-slate-900">Registrar Compra</h3>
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
                    <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Cantidad</label>
                  <input
                    type="number"
                    step="any"
                    value={purchaseQty}
                    onChange={e => setPurchaseQty(e.target.value)}
                    required
                    placeholder="Ej. 10"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Total ({currencySymbol} {activeCurrency})</label>
                  <input
                    type="number"
                    step="any"
                    value={purchasePrice}
                    onChange={e => setPurchasePrice(e.target.value)}
                    required
                    placeholder="Ej. 4.00"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Alerta Min.</label>
                <input
                  type="number"
                  step="any"
                  value={purchaseMinStock}
                  onChange={e => setPurchaseMinStock(e.target.value)}
                  required
                  placeholder="Mínimo para alerta"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmittingPurchase}
                className="w-full bg-black text-white py-4 rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all shadow-md mt-4 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingPurchase ? 'Registrando...' : 'Ingresar al Inventario'}
              </button>
            </form>
          </div>

          <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-[32px] p-8 flex flex-col justify-between">
            <div>
              <h3 className="font-bold text-slate-900 text-lg mb-4">¿Cómo se calcula la Rentabilidad de tu Restaurante?</h3>
              <div className="space-y-4 text-slate-600 text-sm leading-relaxed">
                <p><strong>1. Costo del Plato (Food Cost):</strong> Se calcula sumando el costo de todos los insumos de la receta.</p>
                <p><strong>2. Margen de Contribución:</strong> Diferencia entre precio de venta y costo del plato para cubrir gastos fijos.</p>
                <p><strong>3. Registro de Compras:</strong> Actualiza el stock de insumos y recalcula el costo unitario activo.</p>
              </div>
            </div>
            <div className="p-4 bg-white/70 rounded-2xl border border-slate-200 text-xs font-mono text-slate-500 mt-6">
              💡 <strong>Tip BistroFlow:</strong> Opera con un Margen de Contribución Bruto entre el <strong>60% y el 70%</strong>.
            </div>
          </div>
        </div>
      )}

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
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-widest block mb-2">Cantidad</label>
                    <input
                      type="number"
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

      {/* --- MODAL: CREATE / EDIT DISH (FULL EDITOR: BASICS, VARIANTS, EXTRAS, RECIPE, SCHEDULE & TAGS) --- */}
      <AnimatePresence>
        {(isCreatingDish || editingDish) && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-5">
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="bg-white rounded-3xl shadow-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200/80"
            >
              {/* Sticky Modal Header */}
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50/70 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand border border-brand-soft flex items-center justify-center shrink-0">
                    <UtensilsCrossed size={18} />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-base sm:text-lg text-slate-900 leading-tight">
                      {isCreatingDish ? 'Nuevo Plato en Menú' : `Editar: ${editingDish?.name}`}
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Configura precio, variantes, extras/adicionales, receta base, horario y etiquetas.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => { setIsCreatingDish(false); setEditingDish(null); }}
                  className="p-2 hover:bg-slate-200/70 rounded-xl text-slate-400 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Scrollable Form Body */}
              <div className="p-5 sm:p-6 space-y-6 overflow-y-auto flex-1">
                {/* 1. DATOS BÁSICOS */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-6">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Nombre del Plato</label>
                      <input
                        type="text"
                        value={dishForm.name}
                        onChange={e => setDishForm({ ...dishForm, name: e.target.value })}
                        placeholder="Ej. Burger Smash Doble Queso..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Categoría</label>
                      <input
                        type="text"
                        list="inventory-dish-categories"
                        value={dishForm.category}
                        onChange={e => setDishForm({ ...dishForm, category: e.target.value })}
                        placeholder="Ej. Hamburguesas"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                      <datalist id="inventory-dish-categories">
                        {menuCategories.map(cat => (
                          <option key={cat} value={cat} />
                        ))}
                      </datalist>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Precio Base ({currencySymbol})</label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={dishForm.price}
                        onChange={e => setDishForm({ ...dishForm, price: Number(e.target.value) })}
                        placeholder="6.50"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold text-right font-mono outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-8">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Descripción (Opcional)</label>
                      <input
                        type="text"
                        value={dishForm.description}
                        onChange={e => setDishForm({ ...dishForm, description: e.target.value })}
                        placeholder="Ej. Pan brioche artesanal, doble carne 150g, queso cheddar y salsa especial..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1.5">Tiempo Prep. (Minutos)</label>
                      <input
                        type="number"
                        min="1"
                        value={dishForm.preparationTime}
                        onChange={e => setDishForm({ ...dishForm, preparationTime: e.target.value ? Number(e.target.value) : '' })}
                        placeholder="12"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                    </div>
                  </div>

                  {/* Imagen del Plato (Subir archivo o URL) */}
                  <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3.5 flex flex-col sm:flex-row items-center gap-4">
                    <div className="w-20 h-20 rounded-xl bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0 relative group">
                      {dishForm.image ? (
                        <>
                          <img src={dishForm.image} alt="Vista previa" className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setDishForm({ ...dishForm, image: '' })}
                            className="absolute inset-0 bg-black/60 text-white text-[10px] font-bold opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center cursor-pointer"
                          >
                            Quitar
                          </button>
                        </>
                      ) : (
                        <ImageIcon size={24} className="text-slate-300" />
                      )}
                    </div>
                    <div className="flex-1 w-full space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Foto del Platillo</label>
                        <label className="text-[11px] font-bold text-brand bg-brand-soft border border-brand-soft px-3 py-1 rounded-lg cursor-pointer hover:opacity-90 transition-opacity">
                          <span>Subir Imagen</span>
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
                      </div>
                      <input
                        type="text"
                        value={dishForm.image.startsWith('data:image') ? '' : dishForm.image}
                        onChange={e => setDishForm({ ...dishForm, image: e.target.value })}
                        placeholder="https://images.unsplash.com/... o sube una imagen"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium outline-none focus:border-brand transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. VARIANTES DEL PLATILLO (TAMAÑOS, PROTEÍNAS Y OPCIONES) */}
                <div className="pt-5 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 block">
                        Variantes del Platillo (Tamaños, Proteínas y Opciones)
                      </label>
                      <p className="text-[11px] text-slate-400">
                        Configura tamaños o sabores con precio individual y descuento de inventario por variante.
                      </p>
                    </div>
                    <span className="text-[10px] font-extrabold bg-brand-soft text-brand border border-brand-soft px-2.5 py-0.5 rounded-full shrink-0">
                      {dishForm.variants.length} {dishForm.variants.length === 1 ? 'Variante' : 'Variantes'}
                    </span>
                  </div>

                  {/* Quick Preset Buttons */}
                  <div className="p-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">Presets rápidos:</span>
                    <button
                      type="button"
                      onClick={() => {
                        const base = Number(dishForm.price) || 8;
                        const p30 = Math.round(base * 1.35 * 10) / 10;
                        const newVariants: MenuItemVariant[] = [
                          { id: `var-${Date.now()}-1`, name: '15 cm (Regular)', price: base },
                          { id: `var-${Date.now()}-2`, name: '30 cm (Grande)', price: p30 }
                        ];
                        setDishForm(prev => ({ ...prev, variants: [...prev.variants, ...newVariants] }));
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                    >
                      15cm y 30cm
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const base = Number(dishForm.price) || 10;
                        const newVariants: MenuItemVariant[] = [
                          { id: `var-${Date.now()}-p`, name: 'Pequeño', price: Math.round(base * 0.8 * 10) / 10 },
                          { id: `var-${Date.now()}-m`, name: 'Mediano', price: base },
                          { id: `var-${Date.now()}-g`, name: 'Grande (Familiar)', price: Math.round(base * 1.4 * 10) / 10 }
                        ];
                        setDishForm(prev => ({ ...prev, variants: [...prev.variants, ...newVariants] }));
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                    >
                      Pequeño / Mediano / Grande
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const base = Number(dishForm.price) || 12;
                        const newVariants: MenuItemVariant[] = [
                          { id: `var-${Date.now()}-pol`, name: 'Con Pollo', price: base },
                          { id: `var-${Date.now()}-cam`, name: 'Con Camarón', price: base + 3 },
                          { id: `var-${Date.now()}-cang`, name: 'Con Cangrejo', price: base + 4 },
                          { id: `var-${Date.now()}-mix`, name: 'Mixto', price: base + 5 }
                        ];
                        setDishForm(prev => ({ ...prev, variants: [...prev.variants, ...newVariants] }));
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-lg text-[10px] font-bold cursor-pointer transition-colors"
                    >
                      Pollo / Camarón / Mixto
                    </button>
                    {dishForm.variants.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDishForm(prev => ({ ...prev, variants: [] }))}
                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-lg text-[10px] font-bold flex items-center gap-1 cursor-pointer ml-auto"
                      >
                        <Trash2 size={11} />
                        <span>Limpiar</span>
                      </button>
                    )}
                  </div>

                  {/* Current Variants List */}
                  <div className="space-y-2">
                    {dishForm.variants.map((variant, vIdx) => (
                      <div key={variant.id || vIdx} className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                            <span className="w-5 h-5 rounded-full bg-brand-soft text-brand font-extrabold text-[10px] flex items-center justify-center shrink-0">
                              {vIdx + 1}
                            </span>
                            <input
                              type="text"
                              value={variant.name}
                              onChange={(e) => {
                                const updated = [...dishForm.variants];
                                updated[vIdx] = { ...updated[vIdx], name: e.target.value };
                                setDishForm(prev => ({ ...prev, variants: updated }));
                              }}
                              placeholder="Nombre de la variante..."
                              className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-brand flex-1"
                            />
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl px-2.5 py-1">
                              <span className="text-[10px] font-bold text-slate-400">{currencySymbol}</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={variant.price}
                                onChange={(e) => {
                                  const val = parseFloat(e.target.value) || 0;
                                  const updated = [...dishForm.variants];
                                  updated[vIdx] = { ...updated[vIdx], price: val };
                                  setDishForm(prev => ({ ...prev, variants: updated }));
                                }}
                                className="w-16 font-mono text-xs font-extrabold text-slate-900 outline-none text-right"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setDishForm(prev => ({ ...prev, variants: prev.variants.filter((_, i) => i !== vIdx) }))}
                              className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-1.5 rounded-lg transition-colors cursor-pointer"
                              title="Eliminar Variante"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>

                        {/* Linked Recipe items for this variant */}
                        <div className="pl-7 pt-1.5 border-t border-slate-200/60 flex items-center justify-between flex-wrap gap-1.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400">Insumos:</span>
                            {variant.recipe && variant.recipe.length > 0 ? (
                              variant.recipe.map((ri, riIdx) => {
                                const ing = ingredients.find(i => i.id === ri.ingredientId);
                                return (
                                  <span key={riIdx} className="inline-flex items-center gap-1 bg-white border border-emerald-200 text-emerald-900 text-[10px] font-bold px-2 py-0.5 rounded-lg">
                                    <span>{ing ? ing.name : 'Insumo'}: {ri.quantity} {ing ? ing.unit : 'und'}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...dishForm.variants];
                                        updated[vIdx] = { ...updated[vIdx], recipe: (updated[vIdx].recipe || []).filter((_, i) => i !== riIdx) };
                                        setDishForm(prev => ({ ...prev, variants: updated }));
                                      }}
                                      className="text-rose-500 hover:text-rose-700 cursor-pointer ml-0.5 font-black"
                                    >
                                      ×
                                    </button>
                                  </span>
                                );
                              })
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">Hereda receta base del plato</span>
                            )}
                          </div>
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              const ingId = e.target.value;
                              if (!ingId) return;
                              const ing = ingredients.find(i => i.id === ingId);
                              const defaultQty = ing && ing.unit === 'kg' ? 0.15 : 1;
                              const updated = [...dishForm.variants];
                              const currentRecipe = [...(updated[vIdx].recipe || [])];
                              const existingIdx = currentRecipe.findIndex(r => r.ingredientId === ingId);
                              if (existingIdx >= 0) {
                                currentRecipe[existingIdx] = { ...currentRecipe[existingIdx], quantity: currentRecipe[existingIdx].quantity + defaultQty };
                              } else {
                                currentRecipe.push({ ingredientId: ingId, quantity: defaultQty });
                              }
                              updated[vIdx] = { ...updated[vIdx], recipe: currentRecipe };
                              setDishForm(prev => ({ ...prev, variants: updated }));
                              e.target.value = '';
                            }}
                            className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-[10px] font-medium text-slate-700 outline-none cursor-pointer"
                          >
                            <option value="" disabled>+ Vincular insumo...</option>
                            {sortedIngredientsAlphabetical.map(ing => (
                              <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))}
                    {dishForm.variants.length === 0 && (
                      <p className="text-[11px] italic text-slate-400">
                        Sin variantes. Se venderá al precio único de {formatPrice(Number(dishForm.price) || 0)}.
                      </p>
                    )}
                  </div>

                  {/* Add Manual Variant Row */}
                  {(() => {
                    const selectedIngForVar = ingredients.find(i => i.id === variantFormIngId);
                    return (
                      <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3 grid grid-cols-12 gap-2 items-end">
                        <div className="col-span-6 sm:col-span-4">
                          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Nueva Variante</label>
                          <input
                            type="text"
                            placeholder="Ej: Grande o Doble Carne"
                            value={variantFormName}
                            onChange={e => setVariantFormName(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-medium outline-none focus:border-brand"
                          />
                        </div>
                        <div className="col-span-6 sm:col-span-2">
                          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Precio ({currencySymbol})</label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={Number(dishForm.price || 0).toFixed(2)}
                            value={variantFormPrice}
                            onChange={e => setVariantFormPrice(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold font-mono outline-none focus:border-brand"
                          />
                        </div>
                        <div className="col-span-7 sm:col-span-3">
                          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Insumo (Opcional)</label>
                          <select
                            value={variantFormIngId}
                            onChange={e => {
                              const id = e.target.value;
                              setVariantFormIngId(id);
                              const sel = ingredients.find(i => i.id === id);
                              if (sel && !variantFormName) setVariantFormName(`Con ${sel.name}`);
                            }}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2 py-2 text-[11px] font-medium text-slate-700 outline-none focus:border-brand"
                          >
                            <option value="">-- Sin insumo extra --</option>
                            {sortedIngredientsAlphabetical.map(ing => (
                              <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-3 sm:col-span-2">
                          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Cant. ({selectedIngForVar ? selectedIngForVar.unit : 'und'})
                          </label>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            value={variantFormQty}
                            onChange={e => setVariantFormQty(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-brand"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <button
                            type="button"
                            onClick={() => {
                              const name = variantFormName.trim();
                              if (!name) return;
                              const price = variantFormPrice !== '' ? parseFloat(variantFormPrice) || 0 : Number(dishForm.price) || 0;
                              const qty = parseFloat(variantFormQty) || 1;
                              const newVariant: MenuItemVariant = {
                                id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                                name,
                                price,
                                ...(variantFormIngId ? { recipe: [{ ingredientId: variantFormIngId, quantity: qty }] } : {})
                              };
                              setDishForm(prev => ({ ...prev, variants: [...prev.variants, newVariant] }));
                              setVariantFormName('');
                              setVariantFormPrice('');
                              setVariantFormIngId('');
                              setVariantFormQty('1');
                            }}
                            className="w-full h-[34px] btn-brand rounded-xl flex items-center justify-center cursor-pointer"
                            title="Agregar Variante"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 3. INGREDIENTES EXTRAS / ADICIONALES */}
                <div className="pt-5 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 block">
                        Ingredientes Extras / Adicionales
                      </label>
                      <p className="text-[11px] text-slate-400">
                        Adicionales opcionales que los clientes o meseros pueden sumar al platillo (con costo extra y descuento de stock).
                      </p>
                    </div>
                    <span className="text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200/80 px-2.5 py-0.5 rounded-full shrink-0">
                      {dishForm.extras.length} {dishForm.extras.length === 1 ? 'Extra' : 'Extras'}
                    </span>
                  </div>

                  {/* Current Extras List */}
                  <div className="space-y-2">
                    {dishForm.extras.map((extra, idx) => {
                      const linkedIng = ingredients.find(i => i.id === extra.ingredientId || i.name.toLowerCase() === extra.name.toLowerCase());
                      return (
                        <div key={idx} className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 gap-2">
                          <div className="flex items-center gap-2 flex-wrap flex-1">
                            <span className="text-xs font-bold text-slate-800">{extra.name}</span>
                            <span className="text-xs font-bold font-mono text-brand bg-brand-soft border border-brand-soft px-2 py-0.5 rounded-lg">
                              +{formatPrice(extra.price)}
                            </span>
                            {linkedIng ? (
                              <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-lg">
                                <span className="text-[10px] font-bold text-emerald-800">Descontar:</span>
                                <input
                                  type="number"
                                  step="any"
                                  min="0.01"
                                  value={extra.quantity ?? 1}
                                  onChange={(e) => {
                                    const val = parseFloat(e.target.value) || 0;
                                    const updated = [...dishForm.extras];
                                    updated[idx] = { ...updated[idx], ingredientId: linkedIng.id, quantity: val };
                                    setDishForm(prev => ({ ...prev, extras: updated }));
                                  }}
                                  className="w-14 bg-white border border-emerald-300 rounded px-1.5 py-0.5 text-xs font-bold text-emerald-900 outline-none text-center"
                                />
                                <span className="text-[10px] font-bold text-emerald-700">{linkedIng.unit} de {linkedIng.name}</span>
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-400 italic">(Sin insumo vinculado)</span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setDishForm(prev => ({ ...prev, extras: prev.extras.filter((_, i) => i !== idx) }))}
                            className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
                            title="Eliminar Extra"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      );
                    })}
                    {dishForm.extras.length === 0 && (
                      <p className="text-[11px] italic text-slate-400">No hay extras o adicionales configurados para este platillo.</p>
                    )}
                  </div>

                  {/* Add Extra Form */}
                  {(() => {
                    const selectedIngForExtra = ingredients.find(i => i.id === extraFormIngId);
                    return (
                      <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3 space-y-2.5">
                        <div>
                          <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                            Vincular Insumo de Inventario (Opcional)
                          </label>
                          <select
                            value={extraFormIngId}
                            onChange={(e) => {
                              const ingId = e.target.value;
                              setExtraFormIngId(ingId);
                              const sel = ingredients.find(i => i.id === ingId);
                              if (sel && !extraFormName) setExtraFormName(sel.name);
                            }}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 outline-none focus:border-brand text-xs font-medium text-slate-800"
                          >
                            <option value="">-- Sin Vincular a Inventario --</option>
                            {sortedIngredientsAlphabetical.map(ing => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} (Stock: {ing.stock} {ing.unit})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="grid grid-cols-12 gap-2 items-end">
                          <div className="col-span-6 sm:col-span-5">
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Nombre Extra</label>
                            <input
                              type="text"
                              placeholder="Ej: Tocineta Extra, Queso..."
                              value={extraFormName}
                              onChange={e => setExtraFormName(e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 outline-none focus:border-brand text-xs font-medium"
                            />
                          </div>
                          <div className="col-span-3 sm:col-span-3">
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                              Cant. ({selectedIngForExtra ? selectedIngForExtra.unit : 'und'})
                            </label>
                            <input
                              type="number"
                              step="any"
                              min="0.01"
                              value={extraFormQty}
                              onChange={e => setExtraFormQty(e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 outline-none focus:border-brand text-xs font-bold text-emerald-800"
                            />
                          </div>
                          <div className="col-span-3 sm:col-span-3">
                            <label className="block text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1">Precio ({currencySymbol})</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder="1.50"
                              value={extraFormPrice}
                              onChange={e => setExtraFormPrice(e.target.value)}
                              className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 outline-none focus:border-brand text-xs font-bold font-mono"
                            />
                          </div>
                          <div className="col-span-12 sm:col-span-1">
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
                                  ...(extraFormIngId ? { ingredientId: extraFormIngId, quantity: qty } : {})
                                };
                                setDishForm(prev => ({ ...prev, extras: [...prev.extras, newExtra] }));
                                setExtraFormIngId('');
                                setExtraFormName('');
                                setExtraFormPrice('');
                                setExtraFormQty('1');
                              }}
                              className="w-full h-[34px] btn-brand rounded-xl flex items-center justify-center cursor-pointer"
                              title="Agregar Extra"
                            >
                              <Plus size={16} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* 4. RECETA BASE / ESCANDALLO DEL PLATO */}
                <div className="pt-5 border-t border-slate-100 space-y-3">
                  {(() => {
                    const baseFoodCost = dishForm.recipe.reduce((acc, ri) => {
                      const ing = ingredients.find(i => i.id === ri.ingredientId);
                      return acc + ((ing?.cost || 0) * ri.quantity);
                    }, 0);
                    const fcPercent = dishForm.price > 0 ? (baseFoodCost / dishForm.price) * 100 : 0;

                    return (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 block">
                              Receta Base / Insumos Principales (Escandallo)
                            </label>
                            <p className="text-[11px] text-slate-400">
                              Insumos que se descuentan del stock automáticamente al preparar este plato.
                            </p>
                          </div>
                          {baseFoodCost > 0 && (
                            <span className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border shrink-0 ${
                              fcPercent > 35 ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}>
                              Costo: {formatPrice(baseFoodCost)} ({fcPercent.toFixed(0)}%)
                            </span>
                          )}
                        </div>

                        <div className="space-y-2">
                          {dishForm.recipe.map((recipeItem, idx) => {
                            const ing = ingredients.find(i => i.id === recipeItem.ingredientId);
                            const ingCost = (ing?.cost || 0) * recipeItem.quantity;
                            return (
                              <div key={idx} className="flex items-center justify-between bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 gap-2">
                                <div className="flex items-center gap-2 flex-wrap flex-1">
                                  <span className="text-xs font-bold text-slate-800">{ing ? ing.name : 'Insumo'}</span>
                                  {ing && <span className="text-[10px] text-slate-400">(Stock: {ing.stock} {ing.unit})</span>}
                                  <div className="flex items-center gap-1.5 bg-white border border-slate-200 px-2 py-0.5 rounded-lg ml-auto">
                                    <span className="text-[10px] font-bold text-slate-500">Cant:</span>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0.01"
                                      value={recipeItem.quantity}
                                      onChange={(e) => {
                                        const val = parseFloat(e.target.value) || 0;
                                        const updated = [...dishForm.recipe];
                                        updated[idx] = { ...updated[idx], quantity: val };
                                        setDishForm(prev => ({ ...prev, recipe: updated }));
                                      }}
                                      className="w-16 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-xs font-bold text-slate-900 outline-none text-center"
                                    />
                                    <span className="text-[10px] font-bold text-slate-600">{ing ? ing.unit : 'und'}</span>
                                  </div>
                                  {ingCost > 0 && (
                                    <span className="text-[10px] font-bold font-mono text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                      {formatPrice(ingCost)}
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setDishForm(prev => ({ ...prev, recipe: prev.recipe.filter((_, i) => i !== idx) }))}
                                  className="text-rose-500 hover:text-rose-700 hover:bg-rose-50 p-1.5 rounded-lg cursor-pointer shrink-0"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex gap-2 items-center bg-slate-50/70 border border-slate-200/80 rounded-2xl p-2.5">
                          <select
                            value={dishRecipeIngId}
                            onChange={e => setDishRecipeIngId(e.target.value)}
                            className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-brand"
                          >
                            <option value="">-- Agregar Insumo a la Receta --</option>
                            {sortedIngredientsAlphabetical.map(ing => (
                              <option key={ing.id} value={ing.id}>{ing.name} (Stock: {ing.stock} {ing.unit})</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            placeholder="Cant."
                            value={dishRecipeQty}
                            onChange={e => setDishRecipeQty(e.target.value)}
                            className="w-20 bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold outline-none focus:border-brand text-center"
                          />
                          <button
                            type="button"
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
                            className="px-3 h-[34px] btn-brand rounded-xl flex items-center justify-center shrink-0 cursor-pointer"
                            title="Agregar Insumo"
                          >
                            <Plus size={16} />
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* 5. HORARIO & ETIQUETAS DEL PLATILLO */}
                <div className="pt-5 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="space-y-2.5">
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 block">
                      Horario de Disponibilidad
                    </label>
                    <select
                      value={dishForm.scheduleType}
                      onChange={e => setDishForm({ ...dishForm, scheduleType: e.target.value as any })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:bg-white focus:border-brand"
                    >
                      <option value="always">Siempre disponible</option>
                      <option value="breakfast">Desayuno (06:00 - 11:30)</option>
                      <option value="lunch">Almuerzo (11:30 - 17:00)</option>
                      <option value="dinner">Cena (17:00 - 23:59)</option>
                      <option value="custom">Horario Personalizado</option>
                    </select>
                    {dishForm.scheduleType === 'custom' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[9px] font-bold uppercase text-slate-400 mb-1">Desde</label>
                          <input
                            type="time"
                            value={dishForm.availableFrom}
                            onChange={e => setDishForm({ ...dishForm, availableFrom: e.target.value })}
                            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand"
                          />
                        </div>
                        <div>
                          <label className="block text-[9px] font-bold uppercase text-slate-400 mb-1">Hasta</label>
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

                  <div className="space-y-2.5">
                    <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-800 block">
                      Etiquetas / Alertas del Plato
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'Popular', label: '🔥 Más Vendido' },
                        { id: 'Chef-Special', label: '⭐ Recomendado' },
                        { id: 'New', label: '✨ Nuevo' },
                        { id: 'Spicy', label: '🌶️ Picante' },
                        { id: 'Gluten-Free', label: '🌾 Sin Gluten' },
                        { id: 'Lactose-Free', label: '🥛 Sin Lactosa' },
                        { id: 'Vegan', label: '🌱 Vegano' },
                        { id: 'Vegetarian', label: '🥗 Vegetariano' },
                        { id: 'Slow-Prep', label: '⏳ Prep. Lenta' }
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
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all border cursor-pointer ${
                              isSelected
                                ? 'tab-brand-active border-brand'
                                : 'bg-slate-50 border-slate-200/80 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {tag.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Sticky Modal Footer */}
              <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => { setIsCreatingDish(false); setEditingDish(null); }}
                  className="px-5 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveDish}
                  disabled={!dishForm.name.trim() || isSavingDish}
                  className="px-6 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Save size={15} /> {isSavingDish ? 'Guardando...' : 'Guardar Plato'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- MODAL: CREATE / EDIT COMBO --- */}
      <AnimatePresence>
        {isCreatingCombo && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-[32px] shadow-2xl max-w-lg w-full overflow-hidden border border-slate-100"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h3 className="font-black text-lg text-slate-950">
                  {editingComboId ? 'Editar Combo' : 'Nuevo Combo / Promoción'}
                </h3>
                <button onClick={() => setIsCreatingCombo(false)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-black">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4 max-h-[500px] overflow-y-auto">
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

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Precio Combo ({currencySymbol} {activeCurrency})</label>
                    <input 
                      type="number" 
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
                    <input
                      type="number"
                      min="1"
                      value={selectedQtyToAdd}
                      onChange={e => setSelectedQtyToAdd(Number(e.target.value) || 1)}
                      className="w-16 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs text-center font-bold outline-none focus:border-black"
                    />
                    <button
                      onClick={() => {
                        if (!selectedMenuIdToAdd) return;
                        const itemToAdd = menu.find(m => m.id === selectedMenuIdToAdd);
                        if (!itemToAdd) return;
                        setComboForm({
                          ...comboForm,
                          items: [
                            ...comboForm.items,
                            { menuItemId: itemToAdd.id, name: itemToAdd.name, price: itemToAdd.price, quantity: selectedQtyToAdd }
                          ]
                        });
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
                        <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold">
                          <span>{ci.quantity}x {ci.name}</span>
                          <button
                            onClick={() => {
                              setComboForm({
                                ...comboForm,
                                items: comboForm.items.filter((_, i) => i !== idx)
                              });
                            }}
                            className="text-rose-500 hover:text-rose-700 p-1"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-100 flex gap-3">
                  <button 
                    onClick={() => setIsCreatingCombo(false)}
                    className="flex-1 py-3.5 border border-slate-200 text-slate-500 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={handleSaveCombo}
                    className="flex-1 py-3.5 bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all flex justify-center items-center gap-2 cursor-pointer"
                  >
                    <Save size={14} /> Guardar Combo
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- MODAL: CREATE / EDIT INGREDIENT --- */}
      <AnimatePresence>
        {(isCreatingIng || editingIng) && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-[32px] shadow-2xl max-w-md w-full overflow-hidden border border-slate-100"
            >
              <div className="p-6 border-b border-slate-50 flex justify-between items-center bg-slate-50/50">
                <h3 className="font-bold text-lg text-slate-950">
                  {isCreatingIng ? 'Nuevo Insumo' : 'Editar Insumo'}
                </h3>
                <button onClick={() => { setIsCreatingIng(false); setEditingIng(null); }} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-black">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Nombre del Insumo</label>
                  <input 
                    type="text" 
                    value={ingForm.name}
                    onChange={e => setIngForm({ ...ingForm, name: e.target.value })}
                    placeholder="Ej. Tomates, Queso Cheddar..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Unidad</label>
                    <select 
                      value={ingForm.unit}
                      onChange={e => setIngForm({ ...ingForm, unit: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                    >
                      <option value="und">Unidad (und)</option>
                      <option value="kg">Kilogramo (kg)</option>
                      <option value="g">Gramo (g)</option>
                      <option value="lt">Litro (lt)</option>
                      <option value="ml">Mililitro (ml)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Costo ({currencySymbol} {activeCurrency})</label>
                    <input 
                      type="number" 
                      step="any"
                      value={ingForm.cost}
                      onChange={e => setIngForm({ ...ingForm, cost: Number(e.target.value) })}
                      placeholder="1.50"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Stock Inicial</label>
                    <input 
                      type="number" 
                      step="any"
                      value={ingForm.stock}
                      onChange={e => setIngForm({ ...ingForm, stock: Number(e.target.value) })}
                      placeholder="0"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">Alerta Min.</label>
                    <input 
                      type="number" 
                      step="any"
                      value={ingForm.minStock}
                      onChange={e => setIngForm({ ...ingForm, minStock: Number(e.target.value) })}
                      placeholder="5"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black text-right font-mono"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex gap-3">
                  <button 
                    onClick={() => { setIsCreatingIng(false); setEditingIng(null); }}
                    className="flex-1 py-4 border border-slate-200 text-slate-500 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={handleSaveIng}
                    disabled={!ingForm.name.trim() || isSavingIng}
                    className="flex-1 py-4 bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all flex justify-center items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Save size={14} /> {isSavingIng ? 'Guardando...' : 'Guardar Insumo'}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- MODAL: CONFIGURE RECIPE --- */}
      <AnimatePresence>
        {selectedRecipeItem && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-[32px] shadow-2xl max-w-lg w-full overflow-hidden border border-slate-100"
            >
              <div className="p-6 border-b border-slate-50 flex justify-between items-center bg-slate-50/50">
                <div>
                  <h3 className="font-bold text-lg text-slate-950">Receta Estándar (Escandallo)</h3>
                  <p className="text-xs text-slate-400">Configura los insumos de <strong>{selectedRecipeItem.name}</strong></p>
                </div>
                <button onClick={() => setSelectedRecipeItem(null)} className="p-2 hover:bg-slate-100 rounded-full text-slate-400 hover:text-black">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-6 max-h-[500px] overflow-y-auto">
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
                      <input 
                        type="number" 
                        step="any"
                        placeholder="Cant."
                        value={newRecipeQty}
                        onChange={e => setNewRecipeQty(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none text-right focus:border-black"
                      />
                    </div>

                    <button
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
                          <div key={ri.ingredientId || index} className="flex items-center justify-between p-3 bg-white border border-slate-100 rounded-xl text-xs">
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

              <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex gap-3">
                <button 
                  onClick={() => setSelectedRecipeItem(null)}
                  className="flex-1 py-4 border border-slate-200 text-slate-500 rounded-xl font-bold text-xs uppercase tracking-wider hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleSaveRecipe}
                  className="flex-1 py-4 bg-black text-white rounded-xl font-bold text-xs uppercase tracking-wider hover:scale-[1.02] transition-all flex justify-center items-center gap-2 cursor-pointer"
                >
                  <Save size={14} /> Guardar Receta
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
