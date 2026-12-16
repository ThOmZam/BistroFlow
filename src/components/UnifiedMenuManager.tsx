import React, { useState, useEffect, useMemo } from 'react';
import { collection, doc, updateDoc, addDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { MenuItem, MenuItemVariant, Ingredient, ExtraOption, CustomDishGroup, CustomDishOption } from '../types';
import { useCurrency } from '../context/CurrencyContext';
import { useBookmarks } from '../lib/bookmarks';
import { logAction } from '../lib/logger';
import { playSuccessSound, playErrorSound, playClickSound } from '../lib/audio';
import {
  getMenuItemStockAlert,
  getMenuItemPriceSummary,
  getEffectiveRecipeForVariant,
  getCustomOptionStockAlert
} from '../lib/stockUtils';
import { getMenuCategoryFallbackImage, resolveMenuItemImage } from '../lib/tableUtils';
import NumericInput from './NumericInput';
import {
  UtensilsCrossed,
  Plus,
  Edit,
  Trash2,
  Save,
  Search,
  X,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Link2,
  Package,
  Layers,
  List,
  LayoutGrid,
  Check,
  SlidersHorizontal,
  DollarSign,
  Tag,
  FlaskConical,
  Star,
  Sparkles,
  Copy,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  HelpCircle,
  CheckCircle2
} from 'lucide-react';
import { motion } from 'motion/react';

export interface UnifiedMenuManagerProps {
  menu: MenuItem[];
  ingredients: Ingredient[];
  currentUser?: any;
  mode?: 'inventory' | 'settings';
  onGoToRecipe?: (item: MenuItem) => void;
  onEditingStateChange?: (isEditing: boolean) => void;
  createDishTrigger?: number;
  createComboTrigger?: number;
  externalEditItem?: MenuItem | null;
  onExternalEditHandled?: () => void;
}

const ALERT_TAGS = [
  { id: 'Popular', label: '🔥 Más Vendido', shortLabel: '🔥 Popular' },
  { id: 'Chef-Special', label: '⭐ Recomendado', shortLabel: '⭐ Recomend.' },
  { id: 'New', label: '✨ Nuevo', shortLabel: '✨ Nuevo' },
  { id: 'Spicy', label: '🌶️ Picante', shortLabel: '🌶️ Picante' },
  { id: 'Gluten-Free', label: '🌾 Sin Gluten', shortLabel: '🌾 Sin Gluten' },
  { id: 'Lactose-Free', label: '🥛 Sin Lactosa', shortLabel: '🥛 S. Lactosa' },
  { id: 'Vegan', label: '🌱 Vegano', shortLabel: '🌱 Vegano' },
  { id: 'Vegetarian', label: '🥗 Vegetariano', shortLabel: '🥗 Vegetar.' },
  { id: 'Slow-Prep', label: '⏳ Prep. Lenta', shortLabel: '⏳ Prep. Lenta' }
];

const DEFAULT_DISH_IMAGE =
  'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&q=80&w=600';
const DEFAULT_COMBO_IMAGE =
  'https://images.unsplash.com/photo-1550547660-d9450f859349?auto=format&fit=crop&q=80&w=600';

export default function UnifiedMenuManager({
  menu = [],
  ingredients = [],
  currentUser,
  mode = 'inventory',
  onGoToRecipe,
  onEditingStateChange,
  createDishTrigger = 0,
  createComboTrigger = 0,
  externalEditItem = null,
  onExternalEditHandled
}: UnifiedMenuManagerProps) {
  const { activeCurrency, currencySymbol, toBolivares, formatBs, formatPrice } = useCurrency();
  const { isBookmarked, toggleBookmark } = useBookmarks();

  // Feedback banner (replaces native browser alerts)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback(prev => (prev?.text === text ? null : prev));
    }, 4000);
  };

  // List / filter / selection states
  const [menuSearchTerm, setMenuSearchTerm] = useState('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('all');
  const [menuViewMode, setMenuViewMode] = useState<'list' | 'cards'>(
    mode === 'settings' ? 'cards' : 'list'
  );
  const [selectedMenuIds, setSelectedMenuIds] = useState<string[]>([]);

  // Delete confirmation modal state (replaces native confirm())
  const [deleteTarget, setDeleteTarget] = useState<
    { kind: 'single'; item: MenuItem } | { kind: 'bulk'; items: MenuItem[] } | null
  >(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Dish Editor states
  const [editingDish, setEditingDish] = useState<MenuItem | null>(null);
  const [isCreatingDish, setIsCreatingDish] = useState(false);
  const [isSavingDish, setIsSavingDish] = useState(false);
  const [dishModalTab, setDishModalTab] = useState<'general' | 'variants' | 'armable' | 'extras' | 'recipe'>('general');
  const [showGeneralAdvanced, setShowGeneralAdvanced] = useState(false);
  const [showImageUrlInput, setShowImageUrlInput] = useState(false);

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
    isCustomizable: boolean;
    customGroups: CustomDishGroup[];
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
    extras: [],
    isCustomizable: false,
    customGroups: []
  });

  // Armable / Custom Groups sub-form states
  const [activeGroupIdx, setActiveGroupIdx] = useState<number | null>(null);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [newGroupMin, setNewGroupMin] = useState('1');
  const [newGroupMax, setNewGroupMax] = useState('2');
  const [groupOptName, setGroupOptName] = useState('');
  const [groupOptPrice, setGroupOptPrice] = useState('0');
  const [groupOptIngId, setGroupOptIngId] = useState('');
  const [groupOptQty, setGroupOptQty] = useState('1');

  // Dish sub-form states
  const [expandedVariantStockIdx, setExpandedVariantStockIdx] = useState<number | null>(null);
  const [expandedExtraStockIdx, setExpandedExtraStockIdx] = useState<number | null>(null);
  const [extraLinkStock, setExtraLinkStock] = useState(false);
  const [dishRecipeIngId, setDishRecipeIngId] = useState('');
  const [dishRecipeQty, setDishRecipeQty] = useState('1');

  // Variant creation & per-variant drawer states
  const [variantFormName, setVariantFormName] = useState('');
  const [variantFormPrice, setVariantFormPrice] = useState('');
  const [variantFormIngId, setVariantFormIngId] = useState('');
  const [variantFormQty, setVariantFormQty] = useState('1');
  const [variantFormRecipeMode, setVariantFormRecipeMode] = useState<'add' | 'replace'>('add');
  const [variantDrawerIngId, setVariantDrawerIngId] = useState('');
  const [variantDrawerQty, setVariantDrawerQty] = useState('1');

  // Extra creation states
  const [extraFormIngId, setExtraFormIngId] = useState('');
  const [extraFormName, setExtraFormName] = useState('');
  const [extraFormPrice, setExtraFormPrice] = useState('');
  const [extraFormQty, setExtraFormQty] = useState('1');

  // Combo Builder states
  const [isCreatingCombo, setIsCreatingCombo] = useState(false);
  const [editingComboId, setEditingComboId] = useState<string | null>(null);
  const [isSavingCombo, setIsSavingCombo] = useState(false);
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
      category?: string;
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

  // Bulk Editing states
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
  const [bulkScheduleType, setBulkScheduleType] = useState<
    'always' | 'breakfast' | 'lunch' | 'dinner' | 'custom'
  >('always');
  const [bulkAvailableFrom, setBulkAvailableFrom] = useState('08:00');
  const [bulkAvailableTo, setBulkAvailableTo] = useState('22:00');

  const isAnySubViewOpen = Boolean(
    isCreatingDish || editingDish || isCreatingCombo || isBulkEditing || deleteTarget
  );

  useEffect(() => {
    onEditingStateChange?.(isAnySubViewOpen);
  }, [isAnySubViewOpen, onEditingStateChange]);

  const sortedIngredientsAlphabetical = useMemo(
    () =>
      [...ingredients].sort((a, b) =>
        a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
      ),
    [ingredients]
  );

  const menuCategories = useMemo(
    () => Array.from(new Set(menu.map(i => i.category))).filter(Boolean),
    [menu]
  );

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
    setVariantFormRecipeMode('add');
    setVariantDrawerIngId('');
    setVariantDrawerQty('1');
    setExtraFormIngId('');
    setExtraFormName('');
    setExtraFormPrice('');
    setExtraFormQty('1');
    setActiveGroupIdx(null);
    setNewGroupTitle('');
    setNewGroupMin('1');
    setNewGroupMax('2');
    setGroupOptName('');
    setGroupOptPrice('0');
    setGroupOptIngId('');
    setGroupOptQty('1');
  };

  const handleOpenCreateDish = () => {
    setEditingDish(null);
    setIsCreatingCombo(false);
    setIsBulkEditing(false);
    setIsCreatingDish(true);
    resetDishSubForms();
    setDishForm({
      name: '',
      price: 0,
      category: menuCategories[0] || 'Hamburguesas & Sandwiches',
      description: '',
      image: '',
      preparationTime: 12,
      scheduleType: 'always',
      availableFrom: '08:00',
      availableTo: '22:00',
      alerts: [],
      recipe: [],
      variants: [],
      extras: [],
      isCustomizable: false,
      customGroups: []
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCreateCombo = () => {
    setEditingDish(null);
    setIsCreatingDish(false);
    setIsBulkEditing(false);
    setEditingComboId(null);
    setComboForm({ name: '', price: '', description: '', image: '', items: [] });
    setSelectedMenuIdToAdd('');
    setSelectedQtyToAdd(1);
    setIsCreatingCombo(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditDish = (
    item: MenuItem,
    initialTab: 'general' | 'variants' | 'armable' | 'extras' | 'recipe' = 'general'
  ) => {
    if (item.isCombo || item.category === 'Combos & Promos') {
      setEditingDish(null);
      setIsCreatingDish(false);
      setIsBulkEditing(false);
      setEditingComboId(item.id);
      setIsCreatingCombo(true);
      setSelectedMenuIdToAdd('');
      setSelectedQtyToAdd(1);
      setComboForm({
        name: item.name,
        price: item.price,
        description: item.description || '',
        image: item.image || '',
        items: item.comboItems || []
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setIsCreatingCombo(false);
    setIsBulkEditing(false);
    setEditingDish(item);
    setIsCreatingDish(false);
    resetDishSubForms();
    setDishModalTab(initialTab);
    setShowGeneralAdvanced(
      Boolean(
        (item.scheduleType && item.scheduleType !== 'always') ||
          (item.alerts && item.alerts.length > 0)
      )
    );
    setDishForm({
      name: item.name || '',
      price: Number(item.price) || 0,
      category: item.category || 'Hamburguesas & Sandwiches',
      description: item.description || '',
      image: item.image || '',
      preparationTime: item.preparationTime ?? 12,
      scheduleType: item.scheduleType || 'always',
      availableFrom: item.availableFrom || '08:00',
      availableTo: item.availableTo || '22:00',
      alerts: Array.isArray(item.alerts) ? item.alerts : [],
      recipe: Array.isArray(item.recipe) ? item.recipe : [],
      variants: Array.isArray(item.variants)
        ? item.variants.map((v, idx) => ({
            ...v,
            id: v.id || `var-${idx}-${Date.now()}`
          }))
        : [],
      extras: Array.isArray(item.extras) ? item.extras : [],
      isCustomizable: Boolean(item.isCustomizable),
      customGroups: Array.isArray(item.customGroups) ? item.customGroups : []
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // External triggers from parent ERPPageHeader buttons
  useEffect(() => {
    if (createDishTrigger > 0) {
      handleOpenCreateDish();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createDishTrigger]);

  useEffect(() => {
    if (createComboTrigger > 0) {
      handleOpenCreateCombo();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createComboTrigger]);

  useEffect(() => {
    if (externalEditItem) {
      handleEditDish(externalEditItem, 'general');
      onExternalEditHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalEditItem]);

  const handleAddManualVariant = () => {
    const name = variantFormName.trim();
    if (!name) return;
    const price =
      variantFormPrice !== '' && !isNaN(parseFloat(variantFormPrice))
        ? Math.max(0, parseFloat(variantFormPrice))
        : Math.max(0, Number(dishForm.price) || 0);
    const qty = parseFloat(variantFormQty) || 1;

    const newVariant: MenuItemVariant = {
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      price,
      ...(variantFormIngId
        ? {
            recipe: [{ ingredientId: variantFormIngId, quantity: Math.max(0.001, qty) }],
            recipeMode: variantFormRecipeMode
          }
        : {})
    };

    setDishForm(prev => ({ ...prev, variants: [...prev.variants, newVariant] }));
    setVariantFormName('');
    setVariantFormPrice('');
    setVariantFormIngId('');
    setVariantFormQty('1');
    setVariantFormRecipeMode('add');
    playClickSound();
  };

  const handleAddManualExtra = () => {
    const name = extraFormName.trim();
    if (!name) return;
    const price = Math.max(0, parseFloat(extraFormPrice) || 0);
    const qty = Math.max(0.01, parseFloat(extraFormQty) || 1);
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
    setExtraLinkStock(false);
    playClickSound();
  };

  const handleCreateCustomGroup = () => {
    const title = newGroupTitle.trim();
    if (!title) return;
    const min = Math.max(0, parseInt(newGroupMin, 10) || 0);
    const max = Math.max(1, parseInt(newGroupMax, 10) || 1);
    const newGroup: CustomDishGroup = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: title,
      min: Math.min(min, max),
      max: Math.max(min, max),
      options: []
    };
    setDishForm(prev => ({
      ...prev,
      isCustomizable: true,
      customGroups: [...(prev.customGroups || []), newGroup]
    }));
    setNewGroupTitle('');
    setNewGroupMin('1');
    setNewGroupMax('2');
    setActiveGroupIdx((dishForm.customGroups?.length || 0));
    playClickSound();
  };

  const handleAddOptionToGroup = (groupIdx: number) => {
    const name = groupOptName.trim();
    if (!name) return;
    const price = Math.max(0, parseFloat(groupOptPrice) || 0);
    const qty = Math.max(0.001, parseFloat(groupOptQty) || 1);
    const opt: CustomDishOption = {
      id: `opt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      price,
      ...(groupOptIngId ? { ingredientId: groupOptIngId, quantity: qty } : {})
    };
    setDishForm(prev => {
      const groups = [...(prev.customGroups || [])];
      if (groups[groupIdx]) {
        groups[groupIdx] = {
          ...groups[groupIdx],
          options: [...(groups[groupIdx].options || []), opt]
        };
      }
      return { ...prev, customGroups: groups };
    });
    setGroupOptName('');
    setGroupOptPrice('0');
    setGroupOptIngId('');
    setGroupOptQty('1');
    playClickSound();
  };

  const handleDeleteGroup = (groupIdx: number) => {
    setDishForm(prev => ({
      ...prev,
      customGroups: (prev.customGroups || []).filter((_, idx) => idx !== groupIdx)
    }));
    if (activeGroupIdx === groupIdx) {
      setActiveGroupIdx(null);
    }
    playClickSound();
  };

  const handleDeleteOptionFromGroup = (groupIdx: number, optId: string) => {
    setDishForm(prev => {
      const groups = [...(prev.customGroups || [])];
      if (groups[groupIdx]) {
        groups[groupIdx] = {
          ...groups[groupIdx],
          options: groups[groupIdx].options.filter(o => o.id !== optId)
        };
      }
      return { ...prev, customGroups: groups };
    });
    playClickSound();
  };

  const handleApplyCustomPreset = (presetType: 'burger' | 'bowl' | 'parrilla') => {
    let presetGroups: CustomDishGroup[] = [];
    if (presetType === 'burger') {
      presetGroups = [
        {
          id: `grp-${Date.now()}-1`,
          name: 'Proteínas a Elección',
          min: 2,
          max: 2,
          options: [
            { id: `opt-1-${Date.now()}`, name: 'Carne de Res (150g)', price: 0 },
            { id: `opt-2-${Date.now()}`, name: 'Pechuga de Pollo Crispy', price: 0 },
            { id: `opt-3-${Date.now()}`, name: 'Chuleta Ahumada', price: 0 },
            { id: `opt-4-${Date.now()}`, name: 'Camarones al Ajillo (+Extra)', price: 2.5 }
          ]
        },
        {
          id: `grp-${Date.now()}-2`,
          name: 'Salsa Principal (Opcional)',
          min: 0,
          max: 1,
          options: [
            { id: `opt-s1-${Date.now()}`, name: 'Salsa BBQ Ahumada', price: 0 },
            { id: `opt-s2-${Date.now()}`, name: 'Salsa Tártara Especial', price: 0 },
            { id: `opt-s3-${Date.now()}`, name: 'Salsa Queso Cheddar Fundido', price: 0.75 }
          ]
        }
      ];
    } else if (presetType === 'bowl') {
      presetGroups = [
        {
          id: `grp-${Date.now()}-1`,
          name: 'Paso 1: Elige tu Base',
          min: 1,
          max: 1,
          options: [
            { id: `opt-b1-${Date.now()}`, name: 'Arroz Jazmín', price: 0 },
            { id: `opt-b2-${Date.now()}`, name: 'Mix de Hojas Verdes', price: 0 },
            { id: `opt-b3-${Date.now()}`, name: 'Quinoa Orgánica', price: 1.0 }
          ]
        },
        {
          id: `grp-${Date.now()}-2`,
          name: 'Paso 2: Elige tu Proteína',
          min: 1,
          max: 1,
          options: [
            { id: `opt-p1-${Date.now()}`, name: 'Pechuga a la Plancha', price: 0 },
            { id: `opt-p2-${Date.now()}`, name: 'Carne Mechada Jugosa', price: 0 },
            { id: `opt-p3-${Date.now()}`, name: 'Salmón Fresco Grill', price: 3.5 }
          ]
        },
        {
          id: `grp-${Date.now()}-3`,
          name: 'Paso 3: Acompañantes (Hasta 2)',
          min: 1,
          max: 2,
          options: [
            { id: `opt-a1-${Date.now()}`, name: 'Aguacate en cubos', price: 0 },
            { id: `opt-a2-${Date.now()}`, name: 'Tomates Cherry', price: 0 },
            { id: `opt-a3-${Date.now()}`, name: 'Maíz Dulce Tostado', price: 0 },
            { id: `opt-a4-${Date.now()}`, name: 'Queso Feta', price: 1.0 }
          ]
        }
      ];
    } else if (presetType === 'parrilla') {
      presetGroups = [
        {
          id: `grp-${Date.now()}-1`,
          name: 'Carnes a Elección para la Parrilla',
          min: 3,
          max: 3,
          options: [
            { id: `opt-c1-${Date.now()}`, name: 'Punta Trasera', price: 0 },
            { id: `opt-c2-${Date.now()}`, name: 'Solomo de Cuerito', price: 0 },
            { id: `opt-c3-${Date.now()}`, name: 'Pechuga a la Brasa', price: 0 },
            { id: `opt-c4-${Date.now()}`, name: 'Chorizo Ahumado Artesanal', price: 0 },
            { id: `opt-c5-${Date.now()}`, name: 'Costillitas de Cerdo BBQ', price: 2.0 }
          ]
        }
      ];
    }
    setDishForm(prev => ({
      ...prev,
      isCustomizable: true,
      customGroups: presetGroups
    }));
    playClickSound();
  };

  const handleSaveDish = async () => {
    if (isSavingDish) return;
    if (!dishForm.name.trim()) {
      showFeedback('error', 'Ingresa el nombre del plato antes de guardar.');
      return;
    }

    setIsSavingDish(true);
    try {
      // Auto-flush any pending typed variant so admins don't lose work if they forgot clicking "+ Agregar"
      let finalVariants = [...(dishForm.variants || [])];
      if (variantFormName.trim()) {
        const pendingPrice =
          variantFormPrice !== '' && !isNaN(parseFloat(variantFormPrice))
            ? Math.max(0, parseFloat(variantFormPrice))
            : Math.max(0, Number(dishForm.price) || 0);
        const pendingQty = Math.max(0.001, parseFloat(variantFormQty) || 1);
        finalVariants.push({
          id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: variantFormName.trim(),
          price: pendingPrice,
          ...(variantFormIngId
            ? {
                recipe: [{ ingredientId: variantFormIngId, quantity: pendingQty }],
                recipeMode: variantFormRecipeMode
              }
            : {})
        });
      }

      // Sanitize variants cleanly
      finalVariants = finalVariants
        .filter(v => v && v.name && v.name.trim() !== '')
        .map((v, idx) => ({
          id: v.id || `var-${Date.now()}-${idx}`,
          name: v.name.trim(),
          price: Math.max(0, Number(v.price) || 0),
          ...(Array.isArray(v.recipe) && v.recipe.length > 0
            ? {
                recipe: v.recipe.filter(r => r.ingredientId && Number(r.quantity) > 0),
                recipeMode: v.recipeMode || 'replace'
              }
            : {})
        }));

      // Auto-flush any pending extra
      const finalExtras = [...(dishForm.extras || [])];
      if (extraFormName.trim()) {
        finalExtras.push({
          name: extraFormName.trim(),
          price: Math.max(0, parseFloat(extraFormPrice) || 0),
          ...(extraFormIngId
            ? { ingredientId: extraFormIngId, quantity: Math.max(0.01, parseFloat(extraFormQty) || 1) }
            : {})
        });
      }

      // Auto-flush any pending base recipe ingredient
      const finalRecipe = [...(dishForm.recipe || [])];
      if (dishRecipeIngId) {
        const qty = Math.max(0.001, parseFloat(dishRecipeQty) || 1);
        const existingIdx = finalRecipe.findIndex(r => r.ingredientId === dishRecipeIngId);
        if (existingIdx >= 0) {
          finalRecipe[existingIdx] = {
            ...finalRecipe[existingIdx],
            quantity: finalRecipe[existingIdx].quantity + qty
          };
        } else {
          finalRecipe.push({ ingredientId: dishRecipeIngId, quantity: qty });
        }
      }

      // Auto-flush pending custom option if currently filling one
      let currentCustomGroups = [...(dishForm.customGroups || [])];
      if (activeGroupIdx !== null && currentCustomGroups[activeGroupIdx] && groupOptName.trim()) {
        const targetGroup = currentCustomGroups[activeGroupIdx];
        const newOpt: CustomDishOption = {
          id: `opt-${activeGroupIdx}-${targetGroup.options.length}-${Date.now()}`,
          name: groupOptName.trim(),
          price: Math.max(0, parseFloat(groupOptPrice) || 0),
          ...(groupOptIngId
            ? { ingredientId: groupOptIngId, quantity: Math.max(0.001, parseFloat(groupOptQty) || 1) }
            : {})
        };
        currentCustomGroups[activeGroupIdx] = {
          ...targetGroup,
          options: [...targetGroup.options, newOpt]
        };
      }

      const finalCustomGroups: CustomDishGroup[] = currentCustomGroups
        .filter(g => g && g.name && g.name.trim() !== '')
        .map((grp, gIdx) => ({
          id: grp.id || `grp-${gIdx}-${Date.now()}`,
          name: grp.name.trim(),
          min: Math.max(0, Number(grp.min) || 0),
          max: Math.max(1, Number(grp.max) || 1),
          options: (grp.options || [])
            .filter(opt => opt && opt.name && opt.name.trim() !== '')
            .map((opt, oIdx) => ({
              id: opt.id || `opt-${gIdx}-${oIdx}-${Date.now()}`,
              name: opt.name.trim(),
              price: Math.max(0, Number(opt.price) || 0),
              ...(opt.ingredientId
                ? { ingredientId: opt.ingredientId, quantity: Math.max(0.001, Number(opt.quantity) || 1) }
                : {})
            }))
        }));

      const payload = {
        name: dishForm.name.trim(),
        price: Math.max(0, Number(dishForm.price) || 0),
        category: dishForm.category.trim() || 'General',
        description: dishForm.description.trim(),
        image: dishForm.image.trim() || getMenuCategoryFallbackImage(dishForm.category, dishForm.name),
        preparationTime:
          dishForm.preparationTime !== '' ? Math.max(1, Number(dishForm.preparationTime)) : 12,
        scheduleType: dishForm.scheduleType || 'always',
        availableFrom: dishForm.scheduleType === 'custom' ? dishForm.availableFrom : '',
        availableTo: dishForm.scheduleType === 'custom' ? dishForm.availableTo : '',
        alerts: dishForm.alerts || [],
        recipe: finalRecipe,
        variants: finalVariants,
        extras: finalExtras.filter(ex => ex.name && ex.name.trim() !== ''),
        isCustomizable: Boolean(dishForm.isCustomizable && finalCustomGroups.length > 0),
        customGroups: finalCustomGroups
      };

      if (isCreatingDish) {
        await addDoc(collection(db, 'menu'), payload);
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Agregó plato al menú',
          `Plato: ${payload.name} - Precio: $${payload.price.toFixed(2)} - Variantes: ${finalVariants.length} - Armable: ${payload.isCustomizable ? `${finalCustomGroups.length} grupos` : 'No'}`
        );
        showFeedback('success', `Plato "${payload.name}" creado correctamente.`);
      } else if (editingDish) {
        await updateDoc(doc(db, 'menu', editingDish.id), payload);
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Editó plato del menú',
          `Plato: ${payload.name} - Precio: $${editingDish.price.toFixed(2)} -> $${payload.price.toFixed(2)} - Variantes: ${finalVariants.length} - Armable: ${payload.isCustomizable ? `${finalCustomGroups.length} grupos` : 'No'}`
        );
        showFeedback('success', `Cambios guardados en "${payload.name}".`);
      }

      playSuccessSound();
      setIsCreatingDish(false);
      setEditingDish(null);
      resetDishSubForms();
    } catch (err) {
      console.error('Error guardando plato:', err);
      playErrorSound();
      showFeedback('error', 'No se pudo guardar el plato. Verifica tu conexión e inténtalo de nuevo.');
    } finally {
      setIsSavingDish(false);
    }
  };

  const handleSaveCombo = async () => {
    if (isSavingCombo) return;
    if (!comboForm.name.trim()) {
      showFeedback('error', 'Ingresa un nombre para el combo.');
      playErrorSound();
      return;
    }
    const finalPrice =
      typeof comboForm.price === 'number'
        ? comboForm.price
        : parseFloat(String(comboForm.price)) || 0;
    if (finalPrice <= 0 || comboForm.items.length === 0) {
      showFeedback('error', 'Ingresa un precio válido e incluye al menos un plato en el combo.');
      playErrorSound();
      return;
    }

    setIsSavingCombo(true);
    try {
      const aggregatedRecipe: { ingredientId: string; quantity: number }[] = [];
      const itemNamesWithQty: string[] = [];

      comboForm.items.forEach(ci => {
        const menuItem = menu.find(m => m.id === ci.menuItemId);
        itemNamesWithQty.push(`${ci.quantity > 1 ? `${ci.quantity}x ` : ''}${ci.name}`);

        if (menuItem && Array.isArray(menuItem.recipe)) {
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
        image: comboForm.image.trim() || DEFAULT_COMBO_IMAGE,
        description: comboForm.description.trim() || `Combo con: ${itemNamesWithQty.join(', ')}`,
        recipe: aggregatedRecipe,
        scheduleType: 'always',
        alerts: itemNamesWithQty,
        preparationTime: 15,
        isCombo: true,
        comboItems: comboForm.items
      };

      if (editingComboId) {
        await updateDoc(doc(db, 'menu', editingComboId), payload);
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Actualizó Combo de Menú',
          `Combo: ${payload.name} - Ítems: ${itemNamesWithQty.join(', ')} - Precio: $${finalPrice.toFixed(2)}`
        );
        showFeedback('success', `Combo "${payload.name}" actualizado.`);
      } else {
        await addDoc(collection(db, 'menu'), payload);
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Creó Combo de Menú',
          `Combo: ${payload.name} - Ítems: ${itemNamesWithQty.join(', ')} - Precio: $${finalPrice.toFixed(2)}`
        );
        showFeedback('success', `Combo "${payload.name}" publicado.`);
      }

      playSuccessSound();
      setIsCreatingCombo(false);
      setEditingComboId(null);
      setSelectedMenuIds([]);
      setComboForm({ name: '', price: '', description: '', image: '', items: [] });
    } catch (err) {
      console.error('Error guardando combo:', err);
      playErrorSound();
      showFeedback('error', 'No se pudo guardar el combo.');
    } finally {
      setIsSavingCombo(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      if (deleteTarget.kind === 'single') {
        await deleteDoc(doc(db, 'menu', deleteTarget.item.id));
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Eliminó plato del menú',
          `Plato: ${deleteTarget.item.name}`
        );
        setSelectedMenuIds(prev => prev.filter(id => id !== deleteTarget.item.id));
        showFeedback('success', `"${deleteTarget.item.name}" fue eliminado del menú.`);
      } else {
        const batch = writeBatch(db);
        deleteTarget.items.forEach(it => {
          batch.delete(doc(db, 'menu', it.id));
        });
        await batch.commit();
        await logAction(
          'system',
          currentUser?.name || 'Administrador',
          'Eliminó platos en lote',
          `${deleteTarget.items.length} platos eliminados`
        );
        setSelectedMenuIds([]);
        showFeedback('success', `Se eliminaron ${deleteTarget.items.length} platos seleccionados.`);
      }
      playSuccessSound();
      setDeleteTarget(null);
    } catch (err) {
      console.error('Error eliminando plato:', err);
      playErrorSound();
      showFeedback('error', 'Ocurrió un error al eliminar del menú.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Multi-select & bulk actions
  const filteredMenuItems = useMemo(() => {
    const term = menuSearchTerm.trim().toLowerCase();
    return menu.filter(item => {
      if (menuCategoryFilter !== 'all' && item.category !== menuCategoryFilter) return false;
      if (!term) return true;
      const matchesName = item.name?.toLowerCase().includes(term);
      const matchesCat = item.category?.toLowerCase().includes(term);
      const matchesVariant = item.variants?.some(v => v.name.toLowerCase().includes(term));
      return Boolean(matchesName || matchesCat || matchesVariant);
    });
  }, [menu, menuSearchTerm, menuCategoryFilter]);

  const selectedMenuItems = useMemo(
    () => menu.filter(m => selectedMenuIds.includes(m.id)),
    [menu, selectedMenuIds]
  );

  const selectedNonComboItems = useMemo(
    () => selectedMenuItems.filter(m => !m.isCombo && m.category !== 'Combos & Promos'),
    [selectedMenuItems]
  );

  const allFilteredSelected =
    filteredMenuItems.length > 0 &&
    filteredMenuItems.every(m => selectedMenuIds.includes(m.id));

  const toggleSelectMenuItem = (id: string) => {
    playClickSound();
    setSelectedMenuIds(prev =>
      prev.includes(id) ? prev.filter(itemId => itemId !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    playClickSound();
    const filteredIds = filteredMenuItems.map(m => m.id);
    if (allFilteredSelected) {
      setSelectedMenuIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      setSelectedMenuIds(prev => Array.from(new Set([...prev, ...filteredIds])));
    }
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
      showFeedback('error', 'Selecciona al menos un plato individual para armar un combo.');
      return;
    }
    playClickSound();
    const items = selectedNonComboItems.map(m => ({
      menuItemId: m.id,
      name: m.name,
      price: m.price,
      quantity: 1,
      category: m.category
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
    const firstWithImage = selectedNonComboItems.find(m => Boolean(m.image));

    setEditingComboId(null);
    setComboForm({
      name: suggestedName,
      price: suggestedPrice,
      description: `Combo especial con: ${items.map(i => i.name).join(', ')}`,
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
      bulkCategoryEnabled || bulkPriceEnabled || bulkExtraEnabled || bulkPrepEnabled || bulkScheduleEnabled;

    if (!hasAnyChange) {
      showFeedback('error', 'Activa al menos una propiedad para modificar en lote.');
      return;
    }

    const resolvedCategory =
      bulkCategoryValue === '__custom__' ? bulkCustomCategory.trim() : bulkCategoryValue;
    if (bulkCategoryEnabled && !resolvedCategory) {
      showFeedback('error', 'Indica la categoría destino.');
      return;
    }
    if (bulkPriceEnabled && (bulkPriceValue.trim() === '' || isNaN(parseFloat(bulkPriceValue)))) {
      showFeedback('error', 'Indica un valor numérico válido para el ajuste de precio.');
      return;
    }
    if (bulkExtraEnabled && !bulkExtraName.trim()) {
      showFeedback('error', 'Indica el nombre del extra a agregar.');
      return;
    }

    setIsApplyingBulk(true);
    try {
      const batch = writeBatch(db);
      const extraPriceNum = Math.max(0, parseFloat(bulkExtraPrice) || 0);
      const extraQtyNum = Math.max(0.01, parseFloat(bulkExtraIngQty) || 1);

      selectedMenuItems.forEach(item => {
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
          if (!existingExtras.some(e => e.name.trim().toLowerCase() === normalizedNew)) {
            existingExtras.push({
              name: bulkExtraName.trim(),
              price: extraPriceNum,
              ...(bulkExtraIngId ? { ingredientId: bulkExtraIngId, quantity: extraQtyNum } : {})
            });
          }
          updates.extras = existingExtras;
        }

        if (Object.keys(updates).length > 0) {
          batch.update(doc(db, 'menu', item.id), updates);
        }
      });

      await batch.commit();
      await logAction(
        'system',
        currentUser?.name || 'Administrador',
        'Edición en lote de menú',
        `${selectedMenuItems.length} platos actualizados`
      );
      playSuccessSound();
      setIsBulkEditing(false);
      setSelectedMenuIds([]);
      showFeedback('success', `Cambios aplicados a ${selectedMenuItems.length} platos.`);
    } catch (err) {
      console.error('Error aplicando edición en lote:', err);
      playErrorSound();
      showFeedback('error', 'Error aplicando cambios en lote.');
    } finally {
      setIsApplyingBulk(false);
    }
  };

  const calculateFoodCost = (item: MenuItem) => {
    const recipe =
      item.recipe && item.recipe.length > 0
        ? item.recipe
        : item.variants && item.variants.length > 0
          ? getEffectiveRecipeForVariant(item, item.variants[0])
          : [];
    if (!recipe || recipe.length === 0) return 0;
    return recipe.reduce((total, ri) => {
      const ing = ingredients.find(i => i.id === ri.ingredientId);
      return total + (ing?.cost || 0) * ri.quantity;
    }, 0);
  };

  const handleOpenRecipeForItem = (item: MenuItem) => {
    if (onGoToRecipe) {
      onGoToRecipe(item);
    } else {
      handleEditDish(item, 'recipe');
    }
  };

  const compressImageFile = (file: File, onLoaded: (dataUrl: string) => void) => {
    const reader = new FileReader();
    reader.onload = ev => {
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
          onLoaded(canvas.toDataURL('image/jpeg', 0.85));
        }
      };
      img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-4">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ==================== LIST & CARD CATALOG VIEW ==================== */}
      {!isAnySubViewOpen && (
        <div className="space-y-4">
          {/* Controls: Search, Select All, View Toggle & Category Filter */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  size={16}
                />
                <input
                  type="text"
                  value={menuSearchTerm}
                  onChange={e => setMenuSearchTerm(e.target.value)}
                  placeholder="Buscar plato, combo, variante o categoría..."
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl text-xs font-medium placeholder:text-slate-400 outline-none focus:border-black focus:bg-white transition-all"
                />
                {menuSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setMenuSearchTerm('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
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
                    <span>
                      {allFilteredSelected
                        ? 'Quitar selección'
                        : `Seleccionar (${filteredMenuItems.length})`}
                    </span>
                  </button>
                )}

                <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70">
                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setMenuViewMode('list');
                    }}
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
                    onClick={() => {
                      playClickSound();
                      setMenuViewMode('cards');
                    }}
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
                type="button"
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
                  type="button"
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
                  {selectedMenuIds.length}{' '}
                  {selectedMenuIds.length === 1 ? 'seleccionado' : 'seleccionados'}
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
                  onClick={() => {
                    playClickSound();
                    setSelectedMenuIds([]);
                  }}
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
                  onClick={() => setDeleteTarget({ kind: 'bulk', items: selectedMenuItems })}
                  className="flex items-center gap-1.5 px-3 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 hover:text-white border border-rose-400/30 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Eliminar</span>
                </button>
              </div>
            </div>
          )}

          {/* Empty State or Menu Items */}
          {filteredMenuItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-12 text-center space-y-3">
              <UtensilsCrossed size={40} className="text-slate-300 mx-auto" />
              <h4 className="font-bold text-slate-800 text-base">
                {menu.length === 0
                  ? 'Aún no hay platos en la carta'
                  : 'No hay platos que coincidan con el filtro'}
              </h4>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                Comienza agregando un nuevo plato o combo para armar tu carta digital, POS y recetas.
              </p>
              <button
                type="button"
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
                    {filteredMenuItems.map(item => {
                      const priceSummary = getMenuItemPriceSummary(item);
                      const effectiveRefPrice = priceSummary.displayPrice || item.price;
                      const foodCost = calculateFoodCost(item);
                      const grossMargin = effectiveRefPrice - foodCost;
                      const marginPercent =
                        effectiveRefPrice > 0 ? (grossMargin / effectiveRefPrice) * 100 : 0;
                      const recipeCount = item.recipe?.length || 0;
                      const isSelected = selectedMenuIds.includes(item.id);
                      const variantCount = item.variants?.length || 0;
                      const extraCount = item.extras?.length || 0;
                      const isStarred = isBookmarked(item.id, 'menu');
                      const stockAlert = getMenuItemStockAlert(item, ingredients);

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
                              onClick={e => {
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
                            <div className="flex items-center gap-3 min-w-[230px]">
                              <div className="w-11 h-11 rounded-xl bg-slate-100 overflow-hidden shrink-0 border border-slate-200/70">
                                <img
                                  src={resolveMenuItemImage(item)}
                                  alt={item.name}
                                  className="w-full h-full object-cover"
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-slate-900 truncate max-w-[230px]">
                                    {item.name}
                                  </span>
                                  {item.isCombo && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[10px] font-black uppercase shrink-0">
                                      <Layers size={10} /> Combo
                                    </span>
                                  )}
                                  {stockAlert.status === 'out_of_stock' && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-700 text-[9px] font-black uppercase shrink-0">
                                      86
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 truncate max-w-[270px] mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  {item.isCustomizable && item.customGroups && item.customGroups.length > 0 && (
                                    <span className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/60">
                                      🛠️ {item.customGroups.length} {item.customGroups.length === 1 ? 'paso armable' : 'pasos armables'}
                                    </span>
                                  )}
                                  {variantCount > 0 && (
                                    <span className="font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.2 rounded">
                                      {variantCount} {variantCount === 1 ? 'variante' : 'variantes'}
                                    </span>
                                  )}
                                  {extraCount > 0 && (
                                    <span className="font-medium text-slate-500">
                                      {extraCount} {extraCount === 1 ? 'extra' : 'extras'}
                                    </span>
                                  )}
                                  {variantCount === 0 && extraCount === 0 && item.description && (
                                    <span>{item.description}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3 px-3 align-middle whitespace-nowrap">
                            <span className="inline-block px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-semibold text-[11px]">
                              {item.category}
                            </span>
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            {priceSummary.hasVariants && priceSummary.hasPriceRange ? (
                              <div>
                                <div className="font-mono font-black text-xs text-indigo-700">
                                  {formatPrice(priceSummary.minPrice)} –{' '}
                                  {formatPrice(priceSummary.maxPrice)}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">
                                  Desde {formatBs(toBolivares(priceSummary.minPrice))}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className={`font-mono font-black text-sm ${effectiveRefPrice <= 0 ? 'text-amber-600' : 'text-slate-900'}`}>
                                  {formatPrice(effectiveRefPrice)}
                                </div>
                                {effectiveRefPrice <= 0 ? (
                                  <div className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-block mt-0.5">
                                    Sin precio ($0.00)
                                  </div>
                                ) : (
                                  <div className="font-mono text-[10px] text-slate-400">
                                    {formatBs(toBolivares(effectiveRefPrice))}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap font-mono font-bold text-slate-700">
                            {formatPrice(foodCost)}
                          </td>

                          <td className="py-3 px-3 align-middle text-right whitespace-nowrap">
                            <span
                              className={`font-mono font-bold ${
                                grossMargin > 0 ? 'text-emerald-600' : 'text-rose-500'
                              }`}
                            >
                              {formatPrice(grossMargin)}{' '}
                              <span className="text-[11px] opacity-80">
                                ({marginPercent.toFixed(0)}%)
                              </span>
                            </span>
                          </td>

                          <td
                            className="py-3 px-3 align-middle text-center whitespace-nowrap"
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenRecipeForItem(item)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg font-bold text-[11px] transition-colors cursor-pointer ${
                                recipeCount > 0
                                  ? 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80'
                                  : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80'
                              }`}
                              title="Ver / Asignar Insumos Escandallo"
                            >
                              <FlaskConical size={12} />
                              <span>
                                {recipeCount > 0 ? `${recipeCount} Insumos` : '+ Escandallo'}
                              </span>
                            </button>
                          </td>

                          <td
                            className="py-3 pl-3 pr-4 align-middle text-right whitespace-nowrap"
                            onClick={e => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  toggleBookmark({
                                    id: item.id,
                                    type: 'menu',
                                    name: item.name,
                                    details: `$${effectiveRefPrice.toFixed(2)} | ${item.category}`
                                  })
                                }
                                className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                  isStarred
                                    ? 'bg-amber-100 text-amber-500'
                                    : 'text-slate-400 hover:text-amber-500 hover:bg-amber-50'
                                }`}
                                title={isStarred ? 'Quitar de Marcadores' : 'Añadir a Marcadores'}
                              >
                                <Star
                                  size={14}
                                  className={isStarred ? 'fill-amber-400 text-amber-500' : ''}
                                />
                              </button>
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
                                onClick={() => setDeleteTarget({ kind: 'single', item })}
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
              {filteredMenuItems.map(item => {
                const priceSummary = getMenuItemPriceSummary(item);
                const effectiveRefPrice = priceSummary.displayPrice || item.price;
                const foodCost = calculateFoodCost(item);
                const grossMargin = effectiveRefPrice - foodCost;
                const marginPercent =
                  effectiveRefPrice > 0 ? (grossMargin / effectiveRefPrice) * 100 : 0;
                const recipeCount = item.recipe?.length || 0;
                const isSelected = selectedMenuIds.includes(item.id);
                const isStarred = isBookmarked(item.id, 'menu');
                const stockAlert = getMenuItemStockAlert(item, ingredients);

                return (
                  <div
                    key={item.id}
                    className={`bg-white rounded-3xl border shadow-xs overflow-hidden hover:shadow-md transition-all flex flex-col justify-between group ${
                      isSelected ? 'border-brand ring-2 ring-brand/25' : 'border-slate-100'
                    }`}
                  >
                    <div>
                      <div className="relative h-44 bg-slate-100 overflow-hidden">
                        <img
                          src={resolveMenuItemImage(item)}
                          alt={item.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />

                        {/* Multi-select checkbox */}
                        <button
                          type="button"
                          onClick={() => toggleSelectMenuItem(item.id)}
                          aria-label={`Seleccionar ${item.name}`}
                          className={`absolute top-3 left-3 w-7 h-7 rounded-xl border flex items-center justify-center shadow-sm transition-all cursor-pointer z-20 ${
                            isSelected
                              ? 'bg-brand border-brand text-white scale-105'
                              : 'bg-white/90 backdrop-blur-sm border-slate-200 text-transparent hover:border-slate-400'
                          }`}
                        >
                          <Check size={14} strokeWidth={3} />
                        </button>

                        {/* Bookmark Star */}
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            toggleBookmark({
                              id: item.id,
                              type: 'menu',
                              name: item.name,
                              details: `$${effectiveRefPrice.toFixed(2)} | ${item.category}`
                            });
                          }}
                          className={`absolute top-3 right-3 p-2 rounded-xl transition-all z-20 cursor-pointer ${
                            isStarred
                              ? 'bg-amber-100 text-amber-500 shadow-md scale-100'
                              : 'bg-black/40 text-white/80 hover:text-amber-300 hover:bg-black/60 opacity-0 group-hover:opacity-100'
                          }`}
                          title={isStarred ? 'Quitar de Marcadores' : 'Añadir a Marcadores'}
                        >
                          <Star
                            size={14}
                            className={isStarred ? 'fill-amber-400 text-amber-500' : ''}
                          />
                        </button>

                        <span className="absolute bottom-3 left-3 bg-black/75 backdrop-blur-md text-white font-bold text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider">
                          {item.category}
                        </span>

                        {item.isCombo && (
                          <span className="absolute top-3 right-12 bg-amber-500 text-white font-black text-[10px] px-2.5 py-1 rounded-full uppercase tracking-wider flex items-center gap-1 shadow-xs">
                            <Layers size={11} /> Combo
                          </span>
                        )}
                      </div>

                      <div className="p-5 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-black text-slate-900 text-base leading-snug">
                              {item.name}
                            </h3>
                            <span className="text-[10px] font-bold text-slate-400 inline-flex items-center gap-1 mt-0.5">
                              ⏰{' '}
                              {item.scheduleType === 'breakfast'
                                ? 'Desayuno'
                                : item.scheduleType === 'lunch'
                                  ? 'Almuerzo'
                                  : item.scheduleType === 'dinner'
                                    ? 'Cena'
                                    : item.scheduleType === 'custom'
                                      ? `${item.availableFrom || '08:00'} - ${item.availableTo || '22:00'}`
                                      : 'Siempre disponible'}
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <span className={`font-mono font-black text-lg block ${effectiveRefPrice <= 0 ? 'text-amber-600' : 'text-slate-900'}`}>
                              {priceSummary.hasVariants && priceSummary.hasPriceRange
                                ? `Desde ${formatPrice(priceSummary.minPrice)}`
                                : formatPrice(effectiveRefPrice)}
                            </span>
                            {effectiveRefPrice <= 0 ? (
                              <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded inline-block">
                                Sin precio ($0.00)
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-mono block">
                                {formatBs(toBolivares(effectiveRefPrice))}
                              </span>
                            )}
                          </div>
                        </div>

                        {item.description && (
                          <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        )}

                        {/* Stock Alert */}
                        {stockAlert.status === 'out_of_stock' && (
                          <div className="px-3 py-1.5 bg-rose-50 border border-rose-100 text-rose-700 text-[11px] font-bold rounded-xl flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                            <span>{stockAlert.text}</span>
                          </div>
                        )}
                        {stockAlert.status === 'low_stock' && (
                          <div className="px-3 py-1.5 bg-amber-50 border border-amber-100 text-amber-700 text-[11px] font-bold rounded-xl flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                            <span>{stockAlert.text}</span>
                          </div>
                        )}

                        {/* Variants Preview Pills */}
                        {item.variants && item.variants.length > 0 && (
                          <div className="p-2.5 bg-indigo-50/70 border border-indigo-100 rounded-xl">
                            <div className="text-[10px] font-black uppercase text-indigo-800 tracking-wider flex items-center justify-between mb-1.5">
                              <span>📏 {item.variants.length} Variantes</span>
                              <span className="text-[9px] font-bold text-indigo-600">
                                {formatPrice(priceSummary.minPrice)} -{' '}
                                {formatPrice(priceSummary.maxPrice)}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {item.variants.map(v => (
                                <span
                                  key={v.id}
                                  className="text-[9px] font-bold bg-white text-indigo-900 px-2 py-0.5 rounded-md border border-indigo-200/60 shadow-2xs"
                                >
                                  {v.name}:{' '}
                                  <span className="font-mono text-indigo-700">
                                    {formatPrice(v.price)}
                                  </span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Custom Armable Steps Preview */}
                        {item.isCustomizable && item.customGroups && item.customGroups.length > 0 && (
                          <div className="p-2.5 bg-emerald-50/70 border border-emerald-100 rounded-xl">
                            <div className="text-[10px] font-black uppercase text-emerald-800 tracking-wider flex items-center justify-between mb-1.5">
                              <span>🛠️ Armable ({item.customGroups.length} {item.customGroups.length === 1 ? 'Paso' : 'Pasos'})</span>
                              <span className="text-[9px] font-bold text-emerald-600">
                                {item.customGroups.reduce((acc, g) => acc + (g.options?.length || 0), 0)} opciones
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {item.customGroups.map(g => (
                                <span
                                  key={g.id}
                                  className="text-[9px] font-bold bg-white text-emerald-900 px-2 py-0.5 rounded-md border border-emerald-200/60 shadow-2xs"
                                >
                                  {g.name} <span className="font-mono text-emerald-600 font-normal">({g.min}-{g.max})</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Costing & Margins Bar */}
                        <div className="bg-slate-50 border border-slate-100 rounded-2xl p-3 grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">
                              Food Cost (Receta)
                            </span>
                            <span className="font-mono font-bold text-slate-800">
                              {formatPrice(foodCost)}
                            </span>
                          </div>
                          <div>
                            <span className="text-[9.5px] uppercase font-bold text-slate-400 block tracking-wider">
                              Margen Bruto
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                grossMargin > 0 ? 'text-emerald-600' : 'text-rose-500'
                              }`}
                            >
                              {formatPrice(grossMargin)} ({marginPercent.toFixed(0)}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenRecipeForItem(item)}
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
                        type="button"
                        onClick={() => handleEditDish(item)}
                        className="p-2 hover:bg-slate-200 text-slate-600 rounded-xl transition-colors cursor-pointer"
                        title="Editar Plato"
                      >
                        <Edit size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ kind: 'single', item })}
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

      {/* ==================== INLINE DELETE CONFIRMATION VIEW ==================== */}
      {deleteTarget && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5 max-w-lg mx-auto w-full py-4"
        >
          <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-extrabold transition-colors cursor-pointer"
            >
              <ArrowLeft size={14} /> Volver al Menú
            </button>
            <h3 className="text-base font-black text-slate-900">Confirmar Eliminación</h3>
          </div>

          <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/80 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-4 mx-auto">
              <Trash2 size={28} />
            </div>
            <h3 className="text-lg font-black text-slate-900 mb-2">
              {deleteTarget.kind === 'single'
                ? '¿Eliminar plato del menú?'
                : `¿Eliminar ${deleteTarget.items.length} platos seleccionados?`}
            </h3>
            <p className="text-xs text-slate-500 mb-6 leading-relaxed">
              {deleteTarget.kind === 'single' ? (
                <>
                  ¿Estás seguro de que deseas eliminar permanentemente{' '}
                  <strong className="text-slate-800">"{deleteTarget.item.name}"</strong>? Esta
                  acción no se puede deshacer.
                </>
              ) : (
                <>
                  Se eliminarán permanentemente{' '}
                  <strong className="text-slate-800">{deleteTarget.items.length} platos</strong> de
                  la carta digital y POS. Esta acción no se puede deshacer.
                </>
              )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="py-3 px-4 rounded-xl border border-slate-200 text-slate-600 font-bold text-xs hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDelete}
                className="py-3 px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-black text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* ==================== UNIFIED 4-TAB DISH EDITOR ==================== */}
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
                  onClick={() => {
                    setIsCreatingDish(false);
                    setEditingDish(null);
                  }}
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
                    Configura datos generales, variantes de tamaño o proteínas, extras y receta de inventario.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingDish(false);
                    setEditingDish(null);
                  }}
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

            {/* 5-Tab Segmented Switcher */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 p-1 bg-slate-100/90 rounded-xl max-w-3xl">
              {[
                { id: 'general' as const, label: 'General', count: 0 },
                { id: 'variants' as const, label: 'Variantes', count: dishForm.variants.length },
                { id: 'armable' as const, label: 'Armable / Pasos', count: dishForm.customGroups?.length || 0 },
                { id: 'extras' as const, label: 'Extras', count: dishForm.extras.length },
                { id: 'recipe' as const, label: 'Receta', count: dishForm.recipe.length }
              ].map(tab => {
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
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          isActive ? 'opacity-90' : 'text-slate-400'
                        }`}
                      >
                        ({tab.count})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 sm:p-7 max-w-4xl w-full">
            {/* ==================== TAB 1: GENERAL ==================== */}
            {dishModalTab === 'general' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row gap-5 items-start">
                  {/* Photo Uploader */}
                  <div className="flex sm:flex-col items-center gap-2.5 shrink-0 w-full sm:w-28">
                    <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-slate-50 border border-dashed border-slate-300 overflow-hidden flex items-center justify-center relative group shrink-0">
                      {dishForm.image ? (
                        <>
                          <img
                            src={dishForm.image}
                            alt="Vista previa del platillo"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1.5">
                            <label className="text-[11px] font-bold text-white cursor-pointer hover:underline">
                              Cambiar
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={e => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    compressImageFile(file, url =>
                                      setDishForm(prev => ({ ...prev, image: url }))
                                    );
                                  }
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
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (file) {
                                compressImageFile(file, url =>
                                  setDishForm(prev => ({ ...prev, image: url }))
                                );
                              }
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

                  {/* Core Fields */}
                  <div className="flex-1 w-full space-y-3.5">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                        Nombre del plato
                      </label>
                      <input
                        type="text"
                        value={dishForm.name}
                        onChange={e => setDishForm({ ...dishForm, name: e.target.value })}
                        placeholder="Ej. Sandwich Club / Burger Smash Doble Queso"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                          Categoría
                        </label>
                        <input
                          type="text"
                          list="unified-dish-categories"
                          value={dishForm.category}
                          onChange={e => setDishForm({ ...dishForm, category: e.target.value })}
                          placeholder="Ej. Sandwiches"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                        <datalist id="unified-dish-categories">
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
                          onChange={e =>
                            setDishForm({ ...dishForm, price: Number(e.target.value) || 0 })
                          }
                          placeholder="0.00"
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-bold font-mono tabular-nums text-right text-slate-900 outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {showImageUrlInput && (
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      Enlace de imagen (URL)
                    </label>
                    <input
                      type="text"
                      value={dishForm.image.startsWith('data:image') ? '' : dishForm.image}
                      onChange={e => setDishForm({ ...dishForm, image: e.target.value })}
                      placeholder="https://..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium outline-none focus:bg-white focus:border-brand transition-colors"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                  <div className="sm:col-span-8">
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Descripción (opcional)
                    </label>
                    <input
                      type="text"
                      value={dishForm.description}
                      onChange={e => setDishForm({ ...dishForm, description: e.target.value })}
                      placeholder="Pan brioche, queso fundido y salsa especial..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-medium text-slate-800 outline-none focus:bg-white focus:border-brand transition-colors"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      Preparación (min)
                    </label>
                    <NumericInput
                      allowDecimal={false}
                      min="1"
                      value={dishForm.preparationTime}
                      onChange={e =>
                        setDishForm({
                          ...dishForm,
                          preparationTime: e.target.value ? Number(e.target.value) : ''
                        })
                      }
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
                        {dishForm.scheduleType === 'always'
                          ? 'Siempre disponible'
                          : dishForm.scheduleType === 'breakfast'
                            ? 'Desayuno'
                            : dishForm.scheduleType === 'lunch'
                              ? 'Almuerzo'
                              : dishForm.scheduleType === 'dinner'
                                ? 'Cena'
                                : `${dishForm.availableFrom}–${dishForm.availableTo}`}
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
                          <label className="text-xs font-semibold text-slate-600 block mb-1.5">
                            Disponibilidad
                          </label>
                          <select
                            value={dishForm.scheduleType}
                            onChange={e =>
                              setDishForm({ ...dishForm, scheduleType: e.target.value as any })
                            }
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
                              <label className="text-xs font-semibold text-slate-600 block mb-1.5">
                                Desde
                              </label>
                              <input
                                type="time"
                                value={dishForm.availableFrom}
                                onChange={e =>
                                  setDishForm({ ...dishForm, availableFrom: e.target.value })
                                }
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand"
                              />
                            </div>
                            <div>
                              <label className="text-xs font-semibold text-slate-600 block mb-1.5">
                                Hasta
                              </label>
                              <input
                                type="time"
                                value={dishForm.availableTo}
                                onChange={e =>
                                  setDishForm({ ...dishForm, availableTo: e.target.value })
                                }
                                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold outline-none focus:border-brand"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-xs font-semibold text-slate-600 block mb-2">
                          Etiquetas del plato
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {ALERT_TAGS.map(tag => {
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

            {/* ==================== TAB 2: VARIANTES (UNIFICADO + RECETA COMPLETA) ==================== */}
            {dishModalTab === 'variants' && (
              <div className="space-y-5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Variantes de tamaño, proteína o presentación
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Al elegir una variante en el POS o Portal de Clientes, su precio reemplaza el precio base y descuenta su receta configurada.
                    </p>
                  </div>
                  <span className="text-[11px] font-black bg-indigo-50 text-indigo-700 border border-indigo-100 px-2.5 py-1 rounded-full">
                    {dishForm.variants.length}{' '}
                    {dishForm.variants.length === 1 ? 'Variante' : 'Variantes'}
                  </span>
                </div>

                {/* Manual Quick Add Variant Form (with optional ingredient + qty + mode) */}
                {(() => {
                  const selectedFormIng = ingredients.find(i => i.id === variantFormIngId);
                  return (
                    <div className="bg-slate-50/90 border border-slate-200/80 rounded-2xl p-3.5 space-y-3">
                      <span className="block text-[10px] font-black uppercase tracking-wider text-slate-600">
                        + Agregar Variante Manual
                      </span>
                      <div className="grid grid-cols-12 gap-2.5 items-end">
                        <div className="col-span-12 sm:col-span-4">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Nombre de Variante
                          </label>
                          <input
                            type="text"
                            placeholder="Ej. 30 cm, Grande o Con Camarón..."
                            value={variantFormName}
                            onChange={e => setVariantFormName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddManualVariant();
                              }
                            }}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-brand"
                          />
                        </div>

                        <div className="col-span-5 sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Precio ({currencySymbol})
                          </label>
                          <NumericInput
                            step="0.01"
                            min="0"
                            placeholder={Number(dishForm.price || 0).toFixed(2)}
                            value={variantFormPrice}
                            onChange={e => setVariantFormPrice(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddManualVariant();
                              }
                            }}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold font-mono tabular-nums text-right text-indigo-700 outline-none focus:border-brand"
                          />
                        </div>

                        <div className="col-span-7 sm:col-span-3">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Insumo Específico (Opcional)
                          </label>
                          <select
                            value={variantFormIngId}
                            onChange={e => {
                              const id = e.target.value;
                              setVariantFormIngId(id);
                              const sel = ingredients.find(i => i.id === id);
                              if (sel && !variantFormName.trim()) {
                                setVariantFormName(`Con ${sel.name}`);
                              }
                            }}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-medium text-slate-700 outline-none focus:border-brand"
                          >
                            <option value="">-- Hereda receta base --</option>
                            {sortedIngredientsAlphabetical.map(ing => (
                              <option key={ing.id} value={ing.id}>
                                {ing.name} ({ing.unit})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-span-6 sm:col-span-2">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                            Cant. ({selectedFormIng ? selectedFormIng.unit : 'und'})
                          </label>
                          <NumericInput
                            step="any"
                            min="0.001"
                            placeholder="1"
                            value={variantFormQty}
                            onChange={e => setVariantFormQty(e.target.value)}
                            disabled={!variantFormIngId}
                            className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold font-mono text-center text-slate-800 outline-none focus:border-brand disabled:opacity-50"
                          />
                        </div>

                        <div className="col-span-6 sm:col-span-1">
                          <button
                            type="button"
                            onClick={handleAddManualVariant}
                            disabled={!variantFormName.trim()}
                            className="w-full h-[34px] btn-brand rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                            title="Agregar Variante"
                          >
                            <Plus size={15} />
                          </button>
                        </div>
                      </div>

                      {variantFormIngId && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70 text-[11px]">
                          <span className="font-bold text-slate-600">Modo de inventario:</span>
                          <button
                            type="button"
                            onClick={() => setVariantFormRecipeMode('add')}
                            className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                              variantFormRecipeMode === 'add'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Sumar a la receta base
                          </button>
                          <button
                            type="button"
                            onClick={() => setVariantFormRecipeMode('replace')}
                            className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                              variantFormRecipeMode === 'replace'
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            Reemplazar receta base
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Smart Quick Presets */}
                <div className="p-3 bg-indigo-50/50 border border-indigo-100/80 rounded-2xl flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[10px] font-black uppercase tracking-wider text-indigo-900">
                    ⚡ Presets Inteligentes:
                  </span>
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
                    className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    🥪 15cm / 30cm
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const base = Number(dishForm.price) || 10;
                      setDishForm(prev => ({
                        ...prev,
                        variants: [
                          ...prev.variants,
                          {
                            id: `var-${Date.now()}-p`,
                            name: 'Pequeño',
                            price: Math.round(base * 0.8 * 10) / 10
                          },
                          { id: `var-${Date.now()}-m`, name: 'Mediano', price: base },
                          {
                            id: `var-${Date.now()}-g`,
                            name: 'Grande (Familiar)',
                            price: Math.round(base * 1.4 * 10) / 10
                          }
                        ]
                      }));
                    }}
                    className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    📏 Pequeño / Mediano / Grande
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const base = Number(dishForm.price) || 12;
                      const camIng = ingredients.find(
                        i =>
                          i.name.toLowerCase().includes('camarón') ||
                          i.name.toLowerCase().includes('camaron')
                      );
                      const cangIng = ingredients.find(
                        i =>
                          i.name.toLowerCase().includes('cangrejo') ||
                          i.name.toLowerCase().includes('surimi')
                      );
                      setDishForm(prev => ({
                        ...prev,
                        variants: [
                          ...prev.variants,
                          { id: `var-${Date.now()}-pol`, name: 'Con Pollo', price: base },
                          {
                            id: `var-${Date.now()}-cam`,
                            name: 'Con Camarón',
                            price: base + 3,
                            ...(camIng
                              ? {
                                  recipe: [{ ingredientId: camIng.id, quantity: 0.15 }],
                                  recipeMode: 'add' as const
                                }
                              : {})
                          },
                          {
                            id: `var-${Date.now()}-cang`,
                            name: 'Con Cangrejo',
                            price: base + 4,
                            ...(cangIng
                              ? {
                                  recipe: [{ ingredientId: cangIng.id, quantity: 0.15 }],
                                  recipeMode: 'add' as const
                                }
                              : {})
                          },
                          {
                            id: `var-${Date.now()}-mix`,
                            name: 'Mixto (Pollo y Camarón)',
                            price: base + 5,
                            ...(camIng
                              ? {
                                  recipe: [{ ingredientId: camIng.id, quantity: 0.12 }],
                                  recipeMode: 'add' as const
                                }
                              : {})
                          }
                        ]
                      }));
                    }}
                    className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-900 rounded-xl text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    🍤 Pollo / Camarón / Cangrejo
                  </button>

                  {dishForm.variants.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedVariantStockIdx(null);
                        setDishForm(prev => ({ ...prev, variants: [] }));
                      }}
                      className="ml-auto px-2.5 py-1 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 rounded-xl text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={12} />
                      <span>Limpiar Todas</span>
                    </button>
                  )}
                </div>

                {/* Variants List */}
                {dishForm.variants.length === 0 ? (
                  <div className="py-10 text-center border border-dashed border-slate-200 rounded-2xl">
                    <p className="text-sm font-semibold text-slate-600">Sin variantes agregadas</p>
                    <p className="text-xs text-slate-400 mt-1">
                      Este plato se venderá al precio único de{' '}
                      {formatPrice(Number(dishForm.price) || 0)}.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-2xl overflow-hidden">
                    {dishForm.variants.map((variant, vIdx) => {
                      const linkedCount = variant.recipe?.length || 0;
                      const isStockOpen = expandedVariantStockIdx === vIdx;
                      const variantMode = variant.recipeMode || 'replace';

                      return (
                        <div key={variant.id || vIdx} className="bg-white">
                          <div className="px-3.5 py-2.5 flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
                            <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-900 font-black text-[10px] flex items-center justify-center shrink-0">
                              {vIdx + 1}
                            </span>
                            <input
                              type="text"
                              value={variant.name}
                              onChange={e => {
                                const updated = [...dishForm.variants];
                                updated[vIdx] = { ...updated[vIdx], name: e.target.value };
                                setDishForm(prev => ({ ...prev, variants: updated }));
                              }}
                              className="flex-1 min-w-[140px] bg-transparent hover:bg-slate-50 focus:bg-slate-50 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-800 outline-none transition-colors"
                            />
                            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 shrink-0">
                              <span className="text-xs font-bold text-slate-400">
                                {currencySymbol}
                              </span>
                              <NumericInput
                                step="0.01"
                                min="0"
                                value={variant.price}
                                onChange={e => {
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
                                setVariantDrawerIngId('');
                                setVariantDrawerQty('1');
                              }}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                                linkedCount > 0 || isStockOpen
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                              }`}
                              title="Configurar receta e inventario de esta variante"
                            >
                              <Package size={13} />
                              <span>
                                {linkedCount > 0
                                  ? `Stock (${linkedCount})`
                                  : 'Hereda receta base'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (expandedVariantStockIdx === vIdx)
                                  setExpandedVariantStockIdx(null);
                                setDishForm(prev => ({
                                  ...prev,
                                  variants: prev.variants.filter((_, i) => i !== vIdx)
                                }));
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                              title="Eliminar variante"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          {/* Compact Linked Recipe Pills even when drawer closed */}
                          {!isStockOpen && linkedCount > 0 && (
                            <div className="px-4 pb-2.5 pl-10 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="font-bold text-slate-400 uppercase tracking-wider">
                                {variantMode === 'add' ? '+ Suma a base:' : 'Receta propia:'}
                              </span>
                              {variant.recipe?.map((ri, riIdx) => {
                                const ing = ingredients.find(i => i.id === ri.ingredientId);
                                return (
                                  <span
                                    key={riIdx}
                                    className="inline-flex items-center gap-1 bg-slate-50 border border-emerald-200 text-emerald-900 font-bold px-2 py-0.5 rounded-md"
                                  >
                                    {ing ? ing.name : 'Insumo'}: {ri.quantity}{' '}
                                    {ing ? ing.unit : 'und'}
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {/* Per-Variant Inventory Drawer */}
                          {isStockOpen && (
                            <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-700">
                                  Insumos de "{variant.name}"
                                </span>
                                <div className="flex items-center gap-2 flex-wrap">
                                  {dishForm.recipe.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const updated = [...dishForm.variants];
                                        updated[vIdx] = {
                                          ...updated[vIdx],
                                          recipe: dishForm.recipe.map(r => ({ ...r })),
                                          recipeMode: 'replace'
                                        };
                                        setDishForm(prev => ({ ...prev, variants: updated }));
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-indigo-50 border border-slate-200 text-indigo-700 rounded-lg text-[11px] font-bold cursor-pointer"
                                    >
                                      <Copy size={11} />
                                      <span>Copiar receta base</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedVariantStockIdx(null)}
                                    className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                                  >
                                    Listo
                                  </button>
                                </div>
                              </div>

                              {/* Mode selector when variant has custom recipe */}
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-semibold text-slate-500">Comportamiento:</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...dishForm.variants];
                                    updated[vIdx] = { ...updated[vIdx], recipeMode: 'add' };
                                    setDishForm(prev => ({ ...prev, variants: updated }));
                                  }}
                                  className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                                    variantMode === 'add'
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  Sumar a receta base
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...dishForm.variants];
                                    updated[vIdx] = { ...updated[vIdx], recipeMode: 'replace' };
                                    setDishForm(prev => ({ ...prev, variants: updated }));
                                  }}
                                  className={`px-2.5 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                                    variantMode === 'replace'
                                      ? 'bg-indigo-600 text-white border-indigo-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  Reemplazar receta base
                                </button>
                              </div>

                              {variant.recipe && variant.recipe.length > 0 ? (
                                <div className="space-y-1.5">
                                  {variant.recipe.map((ri, riIdx) => {
                                    const ing = ingredients.find(i => i.id === ri.ingredientId);
                                    return (
                                      <div
                                        key={riIdx}
                                        className="flex items-center justify-between gap-2 text-xs bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5"
                                      >
                                        <span className="font-semibold text-slate-700 truncate">
                                          {ing ? ing.name : 'Insumo'}
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0">
                                          <NumericInput
                                            step="any"
                                            min="0.001"
                                            value={ri.quantity}
                                            onChange={e => {
                                              const val = parseFloat(e.target.value) || 0;
                                              const updated = [...dishForm.variants];
                                              const rec = [...(updated[vIdx].recipe || [])];
                                              rec[riIdx] = { ...rec[riIdx], quantity: val };
                                              updated[vIdx] = { ...updated[vIdx], recipe: rec };
                                              setDishForm(prev => ({ ...prev, variants: updated }));
                                            }}
                                            className="w-16 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-center font-mono tabular-nums font-bold text-slate-800 outline-none"
                                          />
                                          <span className="text-slate-500 w-8">
                                            {ing ? ing.unit : 'und'}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const updated = [...dishForm.variants];
                                              updated[vIdx] = {
                                                ...updated[vIdx],
                                                recipe: (updated[vIdx].recipe || []).filter(
                                                  (_, i) => i !== riIdx
                                                )
                                              };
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
                                  Sin insumos propios: hereda automáticamente la receta base del plato.
                                </p>
                              )}

                              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                                <select
                                  value={variantDrawerIngId}
                                  onChange={e => setVariantDrawerIngId(e.target.value)}
                                  className="flex-1 min-w-0 w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-brand"
                                >
                                  <option value="">Elegir insumo del inventario...</option>
                                  {sortedIngredientsAlphabetical.map(ing => (
                                    <option key={ing.id} value={ing.id}>
                                      {ing.name} ({ing.unit})
                                    </option>
                                  ))}
                                </select>
                                <NumericInput
                                  step="any"
                                  min="0.001"
                                  value={variantDrawerQty}
                                  onChange={e => setVariantDrawerQty(e.target.value)}
                                  placeholder="Cant."
                                  className="w-20 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold font-mono tabular-nums text-center outline-none focus:border-brand"
                                />
                                <button
                                  type="button"
                                  disabled={!variantDrawerIngId}
                                  onClick={() => {
                                    if (!variantDrawerIngId) return;
                                    const qty = parseFloat(variantDrawerQty) || 1;
                                    const updated = [...dishForm.variants];
                                    const currentRecipe = [...(updated[vIdx].recipe || [])];
                                    const existingIdx = currentRecipe.findIndex(
                                      r => r.ingredientId === variantDrawerIngId
                                    );
                                    if (existingIdx >= 0) {
                                      currentRecipe[existingIdx] = {
                                        ...currentRecipe[existingIdx],
                                        quantity: currentRecipe[existingIdx].quantity + qty
                                      };
                                    } else {
                                      currentRecipe.push({
                                        ingredientId: variantDrawerIngId,
                                        quantity: qty
                                      });
                                    }
                                    updated[vIdx] = {
                                      ...updated[vIdx],
                                      recipe: currentRecipe,
                                      recipeMode: updated[vIdx].recipeMode || 'add'
                                    };
                                    setDishForm(prev => ({ ...prev, variants: updated }));
                                    setVariantDrawerIngId('');
                                    setVariantDrawerQty('1');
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

            {/* ==================== TAB: PLATO ARMABLE / PERSONALIZABLE ==================== */}
            {dishModalTab === 'armable' && (
              <div className="space-y-6">
                {/* Header & Master Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-slate-900">
                        🛠️ Modo Plato Armable (Elección de Opciones)
                      </span>
                      {dishForm.isCustomizable && (
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 tracking-wider">
                          Activo
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-1 max-w-xl">
                      Permite que el cliente (online) o mesero (comanda) configure su plato paso a paso (ej:
                      hamburguesa mixta con 2 proteínas a elección entre carne, pollo, chuleta; o bowls y
                      parrilladas) con límites de selección, costos extras opcionales y control de inventario.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playClickSound();
                      setDishForm(prev => ({ ...prev, isCustomizable: !prev.isCustomizable }));
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      dishForm.isCustomizable
                        ? 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-700'
                        : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    {dishForm.isCustomizable ? <ToggleRight size={20} /> : <ToggleLeft size={20} />}
                    <span>{dishForm.isCustomizable ? 'Desactivar Armable' : 'Habilitar Armable'}</span>
                  </button>
                </div>

                {/* Quick Presets */}
                <div className="p-4 bg-indigo-50/60 border border-indigo-100 rounded-2xl">
                  <div className="flex items-center justify-between mb-2.5">
                    <div className="flex items-center gap-2">
                      <Sparkles size={16} className="text-indigo-600" />
                      <span className="text-xs font-bold text-indigo-900">
                        Plantillas Rápidas para Empezar
                      </span>
                    </div>
                    <span className="text-[10px] text-indigo-600">
                      Carga grupos de opciones con un clic
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleApplyCustomPreset('burger')}
                      className="p-3 bg-white border border-indigo-200/80 rounded-xl hover:border-indigo-400 hover:shadow-xs transition-all text-left cursor-pointer group"
                    >
                      <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 flex items-center justify-between">
                        <span>🍔 Hamburguesa Mixta</span>
                        <span className="text-[10px] font-mono text-indigo-500">2 proteínas</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Elegir 2 carnes (res, pollo, chuleta, camarón) + salsas opcionales.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyCustomPreset('bowl')}
                      className="p-3 bg-white border border-indigo-200/80 rounded-xl hover:border-indigo-400 hover:shadow-xs transition-all text-left cursor-pointer group"
                    >
                      <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 flex items-center justify-between">
                        <span>🥗 Bowl / Ensalada</span>
                        <span className="text-[10px] font-mono text-indigo-500">3 pasos</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        1 Base + 1 Proteína + hasta 2 Acompañantes / Toppings.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyCustomPreset('parrilla')}
                      className="p-3 bg-white border border-indigo-200/80 rounded-xl hover:border-indigo-400 hover:shadow-xs transition-all text-left cursor-pointer group"
                    >
                      <div className="text-xs font-bold text-slate-900 group-hover:text-indigo-600 flex items-center justify-between">
                        <span>🥩 Parrilla Familiar</span>
                        <span className="text-[10px] font-mono text-indigo-500">3 carnes</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        3 carnes a elección (punta trasera, solomo, pechuga, chorizo, etc.).
                      </p>
                    </button>
                  </div>
                </div>

                {/* Existing Groups List */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        Grupos de Opciones Configurados ({dishForm.customGroups?.length || 0})
                      </h4>
                      <p className="text-xs text-slate-500">
                        Cada grupo define un paso de elección con sus reglas de mínimo y máximo.
                      </p>
                    </div>
                  </div>

                  {(!dishForm.customGroups || dishForm.customGroups.length === 0) ? (
                    <div className="text-center py-8 px-4 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/50">
                      <Layers size={28} className="mx-auto text-slate-400 mb-2" />
                      <p className="text-sm font-bold text-slate-700">No hay grupos configurados</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Usa las plantillas rápidas de arriba o crea un nuevo grupo en el formulario inferior.
                      </p>
                    </div>
                  ) : (
                    dishForm.customGroups.map((group, gIdx) => {
                      const isOptionFormOpen = activeGroupIdx === gIdx;
                      return (
                        <div
                          key={group.id || gIdx}
                          className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-3.5"
                        >
                          {/* Group Header */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
                            <div className="flex items-center gap-2.5">
                              <span className="w-6 h-6 rounded-full bg-brand-soft text-brand font-mono font-bold text-xs flex items-center justify-center shrink-0">
                                {gIdx + 1}
                              </span>
                              <div>
                                <h5 className="text-sm font-bold text-slate-900">{group.name}</h5>
                                <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                                  <span className="font-semibold text-slate-700">
                                    Mínimo: <span className="font-mono text-brand font-bold">{group.min}</span>
                                  </span>
                                  <span>•</span>
                                  <span className="font-semibold text-slate-700">
                                    Máximo: <span className="font-mono text-brand font-bold">{group.max}</span>
                                  </span>
                                  <span>•</span>
                                  <span>{group.options.length} opciones disponibles</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-auto">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveGroupIdx(isOptionFormOpen ? null : gIdx);
                                  playClickSound();
                                }}
                                className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors flex items-center gap-1 cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>{isOptionFormOpen ? 'Ocultar Formulario' : 'Agregar Opción'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteGroup(gIdx)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="Eliminar este grupo"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          {/* Options Table */}
                          {group.options.length === 0 ? (
                            <p className="text-xs text-slate-400 italic py-2">
                              Aún no has agregado opciones a este grupo. Haz clic en "Agregar Opción".
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="border-b border-slate-100 text-[10px] font-black uppercase text-slate-400 tracking-wider">
                                    <th className="py-1.5 pl-1">Opción</th>
                                    <th className="py-1.5 text-right">Precio Extra</th>
                                    <th className="py-1.5 pl-4">Insumo de Inventario</th>
                                    <th className="py-1.5 text-right">Costo Insumo</th>
                                    <th className="py-1.5 text-center">Estado Stock</th>
                                    <th className="py-1.5 text-right pr-1">Acción</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                  {group.options.map((opt, oIdx) => {
                                    const linkedIng = opt.ingredientId
                                      ? ingredients.find(ing => ing.id === opt.ingredientId)
                                      : null;
                                    const optStock = getCustomOptionStockAlert(opt, ingredients);
                                    const optFoodCost = linkedIng
                                      ? (linkedIng.cost || 0) * (Number(opt.quantity) || 1)
                                      : 0;

                                    return (
                                      <tr key={opt.id || oIdx} className="hover:bg-slate-50/70">
                                        <td className="py-2 pl-1 font-bold text-slate-800">
                                          {opt.name}
                                        </td>
                                        <td className="py-2 text-right font-mono font-bold text-slate-700">
                                          {opt.price > 0 ? `+${formatPrice(opt.price)}` : 'Incluido ($0)'}
                                        </td>
                                        <td className="py-2 pl-4 text-slate-600">
                                          {linkedIng ? (
                                            <span className="inline-flex items-center gap-1.5">
                                              <span className="font-medium text-slate-900">{linkedIng.name}</span>
                                              <span className="font-mono text-[11px] text-slate-400">
                                                ({opt.quantity} {linkedIng.unit})
                                              </span>
                                            </span>
                                          ) : (
                                            <span className="text-slate-400 italic">No vinculado</span>
                                          )}
                                        </td>
                                        <td className="py-2 text-right font-mono font-bold text-slate-600">
                                          {linkedIng ? formatPrice(optFoodCost) : '—'}
                                        </td>
                                        <td className="py-2 text-center">
                                          {opt.ingredientId ? (
                                            <span
                                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                                optStock.status === 'out_of_stock'
                                                  ? 'bg-rose-100 text-rose-800'
                                                  : optStock.status === 'low_stock'
                                                  ? 'bg-amber-100 text-amber-800'
                                                  : 'bg-emerald-100 text-emerald-800'
                                              }`}
                                            >
                                              {optStock.text}
                                            </span>
                                          ) : (
                                            <span className="text-slate-400 text-[11px]">Disponible</span>
                                          )}
                                        </td>
                                        <td className="py-2 text-right pr-1">
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteOptionFromGroup(gIdx, opt.id)}
                                            className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                                            title="Eliminar opción"
                                          >
                                            <Trash2 size={13} />
                                          </button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* Add Option Sub-Form for this Group */}
                          {isOptionFormOpen && (
                            <div className="pt-3 border-t border-slate-100 bg-slate-50/80 -mx-4 -mb-4 p-4 rounded-b-2xl space-y-3">
                              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                                <Plus size={13} className="text-brand" />
                                Nueva Opción para: <span className="text-brand">{group.name}</span>
                              </span>

                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                                <div className="sm:col-span-5">
                                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                    Nombre de la Opción
                                  </label>
                                  <input
                                    type="text"
                                    placeholder="ej. Carne de Res, Pollo Crispy, Salsa BBQ..."
                                    value={groupOptName}
                                    onChange={e => setGroupOptName(e.target.value)}
                                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium outline-none focus:border-brand"
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleAddOptionToGroup(gIdx);
                                      }
                                    }}
                                  />
                                </div>

                                <div className="sm:col-span-2">
                                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                    Precio Extra ($)
                                  </label>
                                  <NumericInput
                                    value={groupOptPrice}
                                    onChange={e => setGroupOptPrice(e.target.value)}
                                    placeholder="0.00"
                                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-medium outline-none focus:border-brand"
                                  />
                                </div>

                                <div className="sm:col-span-3">
                                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                    Insumo Stock (Opcional)
                                  </label>
                                  <select
                                    value={groupOptIngId}
                                    onChange={e => setGroupOptIngId(e.target.value)}
                                    className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-medium outline-none focus:border-brand"
                                  >
                                    <option value="">Sin vincular</option>
                                    {sortedIngredientsAlphabetical.map(ing => (
                                      <option key={ing.id} value={ing.id}>
                                        {ing.name} ({ing.unit}) - Stock: {ing.stock}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="sm:col-span-2">
                                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                                    Cant. a Descontar
                                  </label>
                                  <div className="flex gap-1.5">
                                    <NumericInput
                                      value={groupOptQty}
                                      onChange={e => setGroupOptQty(e.target.value)}
                                      placeholder="1"
                                      className="w-full bg-white border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-medium outline-none focus:border-brand"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleAddOptionToGroup(gIdx)}
                                      disabled={!groupOptName.trim()}
                                      className="px-3 py-2 btn-brand rounded-xl font-bold text-xs shrink-0 cursor-pointer disabled:opacity-40"
                                      title="Guardar opción en grupo"
                                    >
                                      <Plus size={14} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Form to Add New Group */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <h5 className="text-xs font-bold uppercase text-slate-600 tracking-wider flex items-center gap-1.5">
                    <Plus size={14} className="text-brand" />
                    <span>Crear Nuevo Grupo de Opciones / Paso</span>
                  </h5>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-6">
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Título del Paso / Grupo
                      </label>
                      <input
                        type="text"
                        placeholder="ej. Proteínas a Elección, Salsas, Acompañantes..."
                        value={newGroupTitle}
                        onChange={e => setNewGroupTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleCreateCustomGroup();
                          }
                        }}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-medium outline-none focus:border-brand"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Mínimo a Elegir
                      </label>
                      <NumericInput
                        value={newGroupMin}
                        onChange={e => setNewGroupMin(e.target.value)}
                        allowDecimal={false}
                        placeholder="1"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono font-medium outline-none focus:border-brand text-center"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                        Máximo Permitido
                      </label>
                      <NumericInput
                        value={newGroupMax}
                        onChange={e => setNewGroupMax(e.target.value)}
                        allowDecimal={false}
                        placeholder="2"
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-mono font-medium outline-none focus:border-brand text-center"
                      />
                    </div>

                    <div className="sm:col-span-2 flex items-end">
                      <button
                        type="button"
                        onClick={handleCreateCustomGroup}
                        disabled={!newGroupTitle.trim()}
                        className="w-full py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Plus size={15} />
                        <span>Crear Paso</span>
                      </button>
                    </div>
                  </div>
                </div>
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

                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      placeholder="Nombre del extra (ej. Tocineta, Queso Cheddar, Huevo...)"
                      value={extraFormName}
                      onChange={e => setExtraFormName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddManualExtra();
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
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddManualExtra();
                            }
                          }}
                          className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 text-sm font-bold font-mono tabular-nums text-right outline-none focus:bg-white focus:border-brand transition-colors"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleAddManualExtra}
                        disabled={!extraFormName.trim()}
                        className="px-4 py-2.5 btn-brand rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                      >
                        <Plus size={15} />
                        <span>Agregar</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={extraLinkStock}
                        onChange={e => {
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
                          onChange={e => {
                            const ingId = e.target.value;
                            setExtraFormIngId(ingId);
                            const sel = ingredients.find(i => i.id === ingId);
                            if (sel && !extraFormName.trim()) setExtraFormName(sel.name);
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
                              onChange={e => {
                                const updated = [...dishForm.extras];
                                updated[idx] = { ...updated[idx], name: e.target.value };
                                setDishForm(prev => ({ ...prev, extras: updated }));
                              }}
                              className="flex-1 min-w-0 bg-transparent hover:bg-slate-50 focus:bg-slate-50 rounded-lg px-2 py-1.5 text-sm font-semibold text-slate-800 outline-none transition-colors"
                            />
                            <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 shrink-0">
                              <span className="text-xs font-bold text-slate-400">
                                +{currencySymbol}
                              </span>
                              <NumericInput
                                step="0.01"
                                min="0"
                                value={extra.price}
                                onChange={e => {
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
                                setDishForm(prev => ({
                                  ...prev,
                                  extras: prev.extras.filter((_, i) => i !== idx)
                                }));
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                              title="Eliminar extra"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          {isStockOpen && (
                            <div className="px-4 py-3 bg-slate-50/80 border-t border-slate-100 flex flex-wrap items-center gap-2">
                              <select
                                value={extra.ingredientId || ''}
                                onChange={e => {
                                  const ingId = e.target.value;
                                  const updated = [...dishForm.extras];
                                  if (!ingId) {
                                    const { ingredientId: _rmId, quantity: _rmQ, ...rest } =
                                      updated[idx];
                                    updated[idx] = rest;
                                  } else {
                                    updated[idx] = {
                                      ...updated[idx],
                                      ingredientId: ingId,
                                      quantity: updated[idx].quantity ?? 1
                                    };
                                  }
                                  setDishForm(prev => ({ ...prev, extras: updated }));
                                }}
                                className="flex-1 min-w-[180px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-brand"
                              >
                                <option value="">Sin descontar inventario</option>
                                {sortedIngredientsAlphabetical.map(ing => (
                                  <option key={ing.id} value={ing.id}>
                                    {ing.name} ({ing.unit})
                                  </option>
                                ))}
                              </select>
                              {extra.ingredientId && (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs text-slate-500">Descontar:</span>
                                  <NumericInput
                                    step="any"
                                    min="0.01"
                                    value={extra.quantity ?? 1}
                                    onChange={e => {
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
            {dishModalTab === 'recipe' &&
              (() => {
                const baseFoodCost = dishForm.recipe.reduce((acc, ri) => {
                  const ing = ingredients.find(i => i.id === ri.ingredientId);
                  return acc + (ing?.cost || 0) * ri.quantity;
                }, 0);
                const salePrice = Number(dishForm.price) || 0;
                const marginAmount = salePrice - baseFoodCost;
                const marginPct = salePrice > 0 ? (marginAmount / salePrice) * 100 : 0;
                const foodCostPct = salePrice > 0 ? (baseFoodCost / salePrice) * 100 : 0;
                const selectedRecipeIng = ingredients.find(i => i.id === dishRecipeIngId);

                return (
                  <div className="space-y-5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-slate-200/80 bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 text-center gap-y-2">
                      <div>
                        <span className="text-[11px] font-medium text-slate-500 block">
                          Precio venta
                        </span>
                        <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                          {formatPrice(salePrice)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-slate-500 block">
                          Costo insumos
                        </span>
                        <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                          {formatPrice(baseFoodCost)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-slate-500 block">
                          % Food Cost
                        </span>
                        <span
                          className={`text-sm font-extrabold font-mono tabular-nums ${
                            foodCostPct > 35 ? 'text-amber-600' : 'text-indigo-700'
                          }`}
                        >
                          {foodCostPct.toFixed(1)}%
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] font-medium text-slate-500 block">
                          Margen bruto
                        </span>
                        <span
                          className={`text-sm font-extrabold font-mono tabular-nums ${
                            marginAmount >= 0 ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {formatPrice(marginAmount)} ({marginPct.toFixed(0)}%)
                        </span>
                      </div>
                    </div>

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
                            min="0.001"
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
                            const existingIdx = dishForm.recipe.findIndex(
                              r => r.ingredientId === dishRecipeIngId
                            );
                            const updated = [...dishForm.recipe];
                            if (existingIdx >= 0) {
                              updated[existingIdx] = {
                                ...updated[existingIdx],
                                quantity: updated[existingIdx].quantity + qty
                              };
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
                            <div
                              key={idx}
                              className="px-4 py-2.5 bg-white flex items-center justify-between gap-3"
                            >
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
                                    min="0.001"
                                    value={recipeItem.quantity}
                                    onChange={e => {
                                      const val = parseFloat(e.target.value) || 0;
                                      const updated = [...dishForm.recipe];
                                      updated[idx] = { ...updated[idx], quantity: val };
                                      setDishForm(prev => ({ ...prev, recipe: updated }));
                                    }}
                                    className="w-16 bg-transparent font-mono tabular-nums text-xs font-bold text-slate-900 outline-none text-center"
                                  />
                                  <span className="text-xs font-medium text-slate-500">
                                    {ing ? ing.unit : 'und'}
                                  </span>
                                </div>
                                <span className="text-xs font-bold font-mono tabular-nums text-slate-600 w-16 text-right">
                                  {formatPrice(ingCost)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDishForm(prev => ({
                                      ...prev,
                                      recipe: prev.recipe.filter((_, i) => i !== idx)
                                    }))
                                  }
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

          {/* Bottom Action Footer */}
          <div className="px-4 sm:px-7 py-4 border-t border-slate-100 bg-slate-50/70 rounded-b-2xl sm:rounded-b-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500 font-medium flex flex-wrap items-center gap-1.5">
              <span className="font-mono tabular-nums font-bold text-slate-800">
                {formatPrice(Number(dishForm.price) || 0)}
              </span>
              {dishForm.variants.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    {dishForm.variants.length}{' '}
                    {dishForm.variants.length === 1 ? 'variante' : 'variantes'}
                  </span>
                </>
              )}
              {dishForm.extras.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    {dishForm.extras.length} {dishForm.extras.length === 1 ? 'extra' : 'extras'}
                  </span>
                </>
              )}
              {dishForm.recipe.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span>
                    {dishForm.recipe.length} {dishForm.recipe.length === 1 ? 'insumo' : 'insumos'}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsCreatingDish(false);
                  setEditingDish(null);
                }}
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

      {/* ==================== BULK EDITING VIEW ==================== */}
      {isBulkEditing && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-5"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setIsBulkEditing(false);
                }}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                <ArrowLeft size={15} />
                <span>Volver al Menú</span>
              </button>
              <div>
                <h2 className="text-lg font-black text-slate-900">Edición en Lote</h2>
                <p className="text-xs text-slate-500">
                  Aplicar cambios simultáneos a{' '}
                  <span className="font-bold text-slate-800">{selectedMenuItems.length}</span>{' '}
                  {selectedMenuItems.length === 1 ? 'plato seleccionado' : 'platos seleccionados'}.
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
                  !(
                    bulkCategoryEnabled ||
                    bulkPriceEnabled ||
                    bulkExtraEnabled ||
                    bulkPrepEnabled ||
                    bulkScheduleEnabled
                  )
                }
                className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save size={15} />
                <span>
                  {isApplyingBulk ? 'Aplicando...' : `Aplicar a ${selectedMenuItems.length} platos`}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              {/* 1. Categoría */}
              <div
                className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${
                  bulkCategoryEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'
                }`}
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkCategoryEnabled}
                      onChange={e => setBulkCategoryEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">Cambiar Categoría</div>
                      <div className="text-xs text-slate-500">
                        Mueve todos los platos seleccionados a una categoría existente o nueva.
                      </div>
                    </div>
                  </div>
                  <Tag size={16} className="text-slate-400 shrink-0" />
                </label>

                {bulkCategoryEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <select
                      value={bulkCategoryValue}
                      onChange={e => setBulkCategoryValue(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 outline-none focus:border-black"
                    >
                      {menuCategories.map(cat => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="__custom__">+ Nueva categoría...</option>
                    </select>
                    {bulkCategoryValue === '__custom__' && (
                      <input
                        type="text"
                        value={bulkCustomCategory}
                        onChange={e => setBulkCustomCategory(e.target.value)}
                        placeholder="Ej. Especiales de Temporada"
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-black"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* 2. Precios */}
              <div
                className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${
                  bulkPriceEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'
                }`}
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkPriceEnabled}
                      onChange={e => setBulkPriceEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">Ajustar Precios en Lote</div>
                      <div className="text-xs text-slate-500">
                        Aumenta o reduce por porcentaje, suma/resta un monto o fija un precio único.
                      </div>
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
                      ].map(m => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setBulkPriceMode(m.id as any)}
                          className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            bulkPriceMode === m.id
                              ? 'tab-brand-active border-transparent'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <NumericInput
                        allowNegative
                        step="any"
                        value={bulkPriceValue}
                        onChange={e => setBulkPriceValue(e.target.value)}
                        placeholder={
                          bulkPriceMode === 'percent'
                            ? 'Ej. 10 para +10%'
                            : bulkPriceMode === 'fixed_delta'
                              ? 'Ej. 1.5 o -1'
                              : 'Ej. 9.99'
                        }
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold outline-none focus:border-black"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Extra Compartido */}
              <div
                className={`bg-white rounded-2xl border transition-all p-5 space-y-4 ${
                  bulkExtraEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'
                }`}
              >
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={bulkExtraEnabled}
                      onChange={e => setBulkExtraEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-black text-slate-900">
                        Agregar Extra Compartido
                      </div>
                      <div className="text-xs text-slate-500">
                        Añade un extra sin borrar los extras actuales de cada plato.
                      </div>
                    </div>
                  </div>
                  <Plus size={16} className="text-slate-400 shrink-0" />
                </label>

                {bulkExtraEnabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                    <input
                      type="text"
                      value={bulkExtraName}
                      onChange={e => setBulkExtraName(e.target.value)}
                      placeholder="Nombre del extra (ej. Extra Tocineta)"
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-black"
                    />
                    <NumericInput
                      step="any"
                      min="0"
                      value={bulkExtraPrice}
                      onChange={e => setBulkExtraPrice(e.target.value)}
                      placeholder={`Precio extra (${currencySymbol})`}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                    />
                    <select
                      value={bulkExtraIngId}
                      onChange={e => setBulkExtraIngId(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 outline-none focus:border-black"
                    >
                      <option value="">Sin vincular a insumo (opcional)</option>
                      {sortedIngredientsAlphabetical.map(ing => (
                        <option key={ing.id} value={ing.id}>
                          {ing.name} ({ing.unit})
                        </option>
                      ))}
                    </select>
                    {bulkExtraIngId && (
                      <NumericInput
                        step="any"
                        min="0.01"
                        value={bulkExtraIngQty}
                        onChange={e => setBulkExtraIngQty(e.target.value)}
                        placeholder="Cantidad a descontar"
                        className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* 4. Tiempo & Horario */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div
                  className={`bg-white rounded-2xl border transition-all p-5 space-y-3 ${
                    bulkPrepEnabled ? 'border-brand ring-1 ring-brand/20' : 'border-slate-200/80'
                  }`}
                >
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkPrepEnabled}
                      onChange={e => setBulkPrepEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div className="text-sm font-black text-slate-900">Tiempo Prep. (min)</div>
                  </label>
                  {bulkPrepEnabled && (
                    <NumericInput
                      allowDecimal={false}
                      min="1"
                      value={bulkPrepTime}
                      onChange={e => setBulkPrepTime(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold outline-none focus:border-black"
                    />
                  )}
                </div>

                <div
                  className={`bg-white rounded-2xl border transition-all p-5 space-y-3 ${
                    bulkScheduleEnabled
                      ? 'border-brand ring-1 ring-brand/20'
                      : 'border-slate-200/80'
                  }`}
                >
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bulkScheduleEnabled}
                      onChange={e => setBulkScheduleEnabled(e.target.checked)}
                      className="w-4 h-4 accent-black rounded cursor-pointer"
                    />
                    <div className="text-sm font-black text-slate-900">
                      Disponibilidad / Horario
                    </div>
                  </label>
                  {bulkScheduleEnabled && (
                    <div className="space-y-2">
                      <select
                        value={bulkScheduleType}
                        onChange={e => setBulkScheduleType(e.target.value as any)}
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
                            onChange={e => setBulkAvailableFrom(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
                          />
                          <input
                            type="time"
                            value={bulkAvailableTo}
                            onChange={e => setBulkAvailableTo(e.target.value)}
                            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 bg-slate-50/70">
                <h3 className="text-sm font-black text-slate-900">
                  Vista Previa ({selectedMenuItems.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {selectedMenuItems.map(item => {
                  const previewPrice =
                    bulkPriceEnabled && bulkPriceValue.trim() !== ''
                      ? computeBulkNewPrice(item.price)
                      : item.price;
                  const priceDiff = previewPrice - item.price;
                  return (
                    <div
                      key={item.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 truncate">{item.name}</div>
                        <div className="text-[11px] text-slate-500">{item.category}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-black text-slate-900">
                          {formatPrice(previewPrice)}
                        </span>
                        {bulkPriceEnabled && priceDiff !== 0 && (
                          <div
                            className={`text-[10px] font-mono font-bold ${
                              priceDiff > 0 ? 'text-emerald-600' : 'text-rose-600'
                            }`}
                          >
                            {priceDiff > 0 ? `+${formatPrice(priceDiff)}` : formatPrice(priceDiff)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = selectedMenuIds.filter(id => id !== item.id);
                          setSelectedMenuIds(next);
                          if (next.length === 0) setIsBulkEditing(false);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg cursor-pointer"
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

      {/* ==================== CREATE / EDIT COMBO VIEW ==================== */}
      {isCreatingCombo &&
        (() => {
          const regularSum = comboForm.items.reduce(
            (acc, ci) => acc + (ci.price || 0) * (ci.quantity || 1),
            0
          );
          const comboNumericPrice =
            typeof comboForm.price === 'number'
              ? comboForm.price
              : parseFloat(String(comboForm.price)) || 0;
          const savings = regularSum - comboNumericPrice;
          const savingsPct = regularSum > 0 ? (savings / regularSum) * 100 : 0;

          let foodCost = 0;
          comboForm.items.forEach(ci => {
            const mItem = menu.find(m => m.id === ci.menuItemId);
            if (mItem?.recipe) {
              mItem.recipe.forEach(r => {
                const ing = ingredients.find(i => i.id === r.ingredientId);
                if (ing?.cost) foodCost += ing.cost * r.quantity * (ci.quantity || 1);
              });
            }
          });
          const grossProfit = comboNumericPrice - foodCost;
          const profitMargin =
            comboNumericPrice > 0 ? Math.round((grossProfit / comboNumericPrice) * 100) : 0;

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
                    onClick={() => {
                      setIsCreatingCombo(false);
                      setEditingComboId(null);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={15} />
                    <span>Volver al Menú</span>
                  </button>
                  <div>
                    <h2 className="text-lg font-black text-slate-900">
                      {editingComboId ? 'Editar Combo' : 'Nuevo Combo / Promoción'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Agrupa platos y calcula rentabilidad e inventario automático.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingCombo(false);
                      setEditingComboId(null);
                    }}
                    className="px-4 py-2.5 border border-slate-200 bg-white text-slate-600 rounded-xl font-bold text-xs hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCombo}
                    disabled={isSavingCombo}
                    className="px-5 py-2.5 btn-brand rounded-xl font-bold text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles size={15} />
                    <span>{isSavingCombo ? 'Guardando...' : 'Guardar Combo'}</span>
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs p-6 max-w-3xl space-y-5">
                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                    Nombre del Combo
                  </label>
                  <input
                    type="text"
                    value={comboForm.name}
                    onChange={e => setComboForm({ ...comboForm, name: e.target.value })}
                    placeholder="Ej. Super Combo Burger + Papas + Refresco"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-medium outline-none focus:border-black"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                      Precio Combo ({currencySymbol} {activeCurrency})
                    </label>
                    <NumericInput
                      step="any"
                      value={comboForm.price}
                      onChange={e =>
                        setComboForm({
                          ...comboForm,
                          price: e.target.value !== '' ? Number(e.target.value) : ''
                        })
                      }
                      placeholder="12.00"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold text-right font-mono outline-none focus:border-black"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                      URL Foto Combo (Opcional)
                    </label>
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
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                    Descripción / Qué incluye
                  </label>
                  <textarea
                    rows={2}
                    value={comboForm.description}
                    onChange={e => setComboForm({ ...comboForm, description: e.target.value })}
                    placeholder="Incluye hamburguesa especial, papas y bebida..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs font-medium outline-none focus:border-black resize-none"
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block mb-2">
                    Platos que componen el combo
                  </label>
                  <div className="flex gap-2 mb-3">
                    <select
                      value={selectedMenuIdToAdd}
                      onChange={e => setSelectedMenuIdToAdd(e.target.value)}
                      className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold outline-none focus:border-black"
                    >
                      <option value="">Selecciona plato de la carta...</option>
                      {menuCategories
                        .filter(cat => cat !== 'Combos & Promos')
                        .map(cat => (
                          <optgroup key={cat} label={cat}>
                            {menu
                              .filter(m => m.category === cat && !m.isCombo)
                              .map(m => (
                                <option key={m.id} value={m.id}>
                                  {m.name} ({formatPrice(m.price)})
                                </option>
                              ))}
                          </optgroup>
                        ))}
                    </select>
                    <NumericInput
                      allowDecimal={false}
                      min="1"
                      value={selectedQtyToAdd}
                      onChange={e => setSelectedQtyToAdd(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 bg-slate-50 border border-slate-200 rounded-xl px-2 py-2 text-xs text-center font-bold outline-none focus:border-black"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!selectedMenuIdToAdd) return;
                        const itemToAdd = menu.find(m => m.id === selectedMenuIdToAdd);
                        if (!itemToAdd) return;
                        const existingIdx = comboForm.items.findIndex(
                          ci => ci.menuItemId === itemToAdd.id
                        );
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
                              {
                                menuItemId: itemToAdd.id,
                                name: itemToAdd.name,
                                price: itemToAdd.price,
                                quantity: selectedQtyToAdd,
                                category: itemToAdd.category
                              }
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
                        <div
                          key={ci.menuItemId || idx}
                          className="flex items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-slate-900">{ci.name}</div>
                            <div className="text-[10px] font-mono text-slate-400">
                              {formatPrice(ci.price)} c/u · Subtotal{' '}
                              {formatPrice(ci.price * ci.quantity)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const updated = [...comboForm.items];
                                if (updated[idx].quantity > 1) {
                                  updated[idx] = {
                                    ...updated[idx],
                                    quantity: updated[idx].quantity - 1
                                  };
                                  setComboForm({ ...comboForm, items: updated });
                                } else {
                                  setComboForm({
                                    ...comboForm,
                                    items: updated.filter((_, i) => i !== idx)
                                  });
                                }
                              }}
                              className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                            >
                              -
                            </button>
                            <span className="w-6 text-center font-mono">{ci.quantity}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = [...comboForm.items];
                                updated[idx] = {
                                  ...updated[idx],
                                  quantity: updated[idx].quantity + 1
                                };
                                setComboForm({ ...comboForm, items: updated });
                              }}
                              className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-600 flex items-center justify-center cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setComboForm({
                                ...comboForm,
                                items: comboForm.items.filter((_, i) => i !== idx)
                              })
                            }
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {comboForm.items.length > 0 && (
                  <div className="bg-slate-900 text-white rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="bg-white/10 rounded-xl p-2.5">
                      <span className="text-[9px] text-slate-300 block uppercase font-bold">
                        Valor Regular
                      </span>
                      <span className="text-sm font-black line-through text-slate-200">
                        {formatPrice(regularSum)}
                      </span>
                    </div>
                    <div className="bg-emerald-500/20 border border-emerald-400/30 rounded-xl p-2.5">
                      <span className="text-[9px] text-emerald-300 block uppercase font-bold">
                        Ahorro Cliente
                      </span>
                      <span className="text-sm font-black text-emerald-400">
                        {savings >= 0
                          ? `-${formatPrice(savings)} (${Math.round(savingsPct)}%)`
                          : `+${formatPrice(Math.abs(savings))}`}
                      </span>
                    </div>
                    <div className="bg-white/10 rounded-xl p-2.5">
                      <span className="text-[9px] text-slate-300 block uppercase font-bold">
                        Costo Insumos
                      </span>
                      <span className="text-sm font-black text-amber-300">
                        {formatPrice(foodCost)}
                      </span>
                    </div>
                    <div className="bg-white/10 rounded-xl p-2.5">
                      <span className="text-[9px] text-slate-300 block uppercase font-bold">
                        Margen Bruto
                      </span>
                      <span className="text-sm font-black text-emerald-300">{profitMargin}%</span>
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          );
        })()}
    </div>
  );
}
