import { MenuItem, MenuItemVariant, Ingredient } from '../types';

export interface StockAlert {
  status: 'available' | 'low_stock' | 'out_of_stock';
  text: string;
  portions: number | null;
}

/**
 * Resolves the effective recipe for a menu item + optional variant.
 * - If no variant or variant has no custom recipe: uses base item.recipe.
 * - If variant.recipeMode === 'add': merges base item.recipe + variant.recipe (summing duplicate ingredients).
 * - Otherwise ('replace' or undefined): uses variant.recipe.
 */
export function getEffectiveRecipeForVariant(
  item: MenuItem | undefined | null,
  variant?: MenuItemVariant | null
): { ingredientId: string; quantity: number }[] {
  if (!item) return [];
  const baseRecipe = Array.isArray(item.recipe) ? item.recipe : [];
  if (!variant || !Array.isArray(variant.recipe) || variant.recipe.length === 0) {
    return baseRecipe;
  }

  if (variant.recipeMode === 'add') {
    const mergedMap = new Map<string, number>();
    for (const ri of baseRecipe) {
      if (!ri.ingredientId) continue;
      mergedMap.set(ri.ingredientId, (mergedMap.get(ri.ingredientId) || 0) + (Number(ri.quantity) || 0));
    }
    for (const vi of variant.recipe) {
      if (!vi.ingredientId) continue;
      mergedMap.set(vi.ingredientId, (mergedMap.get(vi.ingredientId) || 0) + (Number(vi.quantity) || 0));
    }
    return Array.from(mergedMap.entries()).map(([ingredientId, quantity]) => ({
      ingredientId,
      quantity
    }));
  }

  return variant.recipe;
}

function evaluateRecipeStock(
  recipe: { ingredientId: string; quantity: number }[] | undefined,
  ingredients: Ingredient[] = [],
  auto86Enabled: boolean = true
): StockAlert {
  if (!recipe || recipe.length === 0 || !Array.isArray(ingredients)) {
    return { status: 'available', text: '', portions: null };
  }

  let minPortions = Infinity;
  let isOutOfStock = false;
  let isLowStock = false;
  const outOfStockIngs: string[] = [];

  for (const ri of recipe) {
    if (!ri.ingredientId || !ri.quantity || ri.quantity <= 0) continue;
    const ing = ingredients.find(i => i.id === ri.ingredientId);
    if (!ing) continue;

    const availablePortions = Math.floor((ing.stock || 0) / ri.quantity);
    if (availablePortions < minPortions) {
      minPortions = availablePortions;
    }

    if ((ing.stock || 0) < ri.quantity) {
      isOutOfStock = true;
      outOfStockIngs.push(ing.name);
    } else if ((ing.stock || 0) <= (ing.minStock || 0)) {
      isLowStock = true;
    }
  }

  if (minPortions === Infinity) {
    return { status: 'available', text: '', portions: null };
  }

  if ((isOutOfStock || minPortions <= 0) && auto86Enabled) {
    const detail = outOfStockIngs.length > 0 ? ` (Falta ${outOfStockIngs[0]})` : '';
    return {
      status: 'out_of_stock',
      text: `Agotado / 86${detail}`,
      portions: 0
    };
  }

  if (isLowStock || minPortions <= 4) {
    return {
      status: 'low_stock',
      text: `Stock Bajo (${minPortions} porc.)`,
      portions: minPortions
    };
  }

  return {
    status: 'available',
    text: `Disponible (${minPortions} porc.)`,
    portions: minPortions
  };
}

export function getVariantStockAlert(
  item: MenuItem,
  variant: MenuItemVariant | null | undefined,
  ingredients: Ingredient[] = [],
  auto86Enabled: boolean = true
): StockAlert {
  if (!item) {
    return { status: 'available', text: '', portions: null };
  }
  if (item.is86ed) {
    return { status: 'out_of_stock', text: 'Agotado (86)', portions: 0 };
  }
  const effectiveRecipe = getEffectiveRecipeForVariant(item, variant);
  return evaluateRecipeStock(effectiveRecipe, ingredients, auto86Enabled);
}

export function getCustomOptionStockAlert(
  option: { ingredientId?: string; quantity?: number },
  ingredients: Ingredient[] = []
): { status: 'available' | 'low_stock' | 'out_of_stock'; isOutOfStock: boolean; stock: number; unit: string; text: string } {
  if (!option || !option.ingredientId) {
    return { status: 'available', isOutOfStock: false, stock: 999, unit: 'und', text: 'Disponible' };
  }
  const ing = ingredients.find(i => i.id === option.ingredientId);
  if (!ing) {
    return { status: 'available', isOutOfStock: false, stock: 999, unit: 'und', text: 'Disponible' };
  }
  const reqQty = Number(option.quantity) || 1;
  const stockNum = ing.stock || 0;
  const isOut = stockNum < reqQty;
  const isLow = !isOut && typeof ing.minStock === 'number' && stockNum <= ing.minStock;
  const status: 'available' | 'low_stock' | 'out_of_stock' = isOut
    ? 'out_of_stock'
    : isLow
      ? 'low_stock'
      : 'available';
  return {
    status,
    isOutOfStock: isOut,
    stock: stockNum,
    unit: ing.unit,
    text: isOut
      ? `Agotado (${ing.name})`
      : isLow
        ? `Stock bajo (${stockNum} ${ing.unit})`
        : `Disponible (${stockNum} ${ing.unit})`
  };
}

export function getMenuItemStockAlert(item: MenuItem, ingredients: Ingredient[] = [], auto86Enabled: boolean = true): StockAlert {
  if (!item) {
    return { status: 'available', text: '', portions: null };
  }

  if (item.is86ed) {
    return {
      status: 'out_of_stock',
      text: 'Agotado (86)',
      portions: 0
    };
  }

  if (Array.isArray(item.variants) && item.variants.length > 0) {
    const variantAlerts = item.variants.map(v => getVariantStockAlert(item, v, ingredients, auto86Enabled));
    const hasAnyVariantRecipe = item.variants.some(v => getEffectiveRecipeForVariant(item, v).length > 0);
    if (!hasAnyVariantRecipe) {
      return { status: 'available', text: '', portions: null };
    }

    const availableAlerts = variantAlerts.filter(a => a.status !== 'out_of_stock');
    if (availableAlerts.length === 0) {
      return variantAlerts[0] || { status: 'out_of_stock', text: 'Agotado / 86', portions: 0 };
    }

    const portionsList = availableAlerts
      .map(a => a.portions)
      .filter((p): p is number => typeof p === 'number');
    const maxPortions = portionsList.length > 0 ? Math.max(...portionsList) : null;
    const anyAvailableClean = availableAlerts.some(a => a.status === 'available');

    if (!anyAvailableClean) {
      return {
        status: 'low_stock',
        text: maxPortions !== null ? `Stock Bajo (${maxPortions} porc.)` : 'Stock Bajo',
        portions: maxPortions
      };
    }

    return {
      status: 'available',
      text: maxPortions !== null ? `Disponible (${maxPortions} porc.)` : '',
      portions: maxPortions
    };
  }

  return evaluateRecipeStock(item.recipe, ingredients, auto86Enabled);
}

export function isMenuItem86ed(item: MenuItem, ingredients: Ingredient[] = [], auto86Enabled: boolean = true): boolean {
  if (!item) return false;
  if (item.is86ed) return true;
  if (!auto86Enabled) return false;
  const alert = getMenuItemStockAlert(item, ingredients, auto86Enabled);
  return alert.status === 'out_of_stock';
}

export function getMenuItemPriceSummary(item: MenuItem | undefined | null): {
  minPrice: number;
  maxPrice: number;
  hasVariants: boolean;
  hasPriceRange: boolean;
  displayPrice: number;
} {
  if (!item) {
    return { minPrice: 0, maxPrice: 0, hasVariants: false, hasPriceRange: false, displayPrice: 0 };
  }
  const basePrice = Number(item.price) || 0;
  const variants = Array.isArray(item.variants) ? item.variants.filter(v => v && typeof v.price === 'number') : [];
  if (variants.length === 0) {
    return {
      minPrice: basePrice,
      maxPrice: basePrice,
      hasVariants: false,
      hasPriceRange: false,
      displayPrice: basePrice
    };
  }
  const prices = variants.map(v => Number(v.price) || 0);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  return {
    minPrice,
    maxPrice,
    hasVariants: true,
    hasPriceRange: maxPrice > minPrice,
    displayPrice: minPrice
  };
}

/**
 * Checks whether adding `candidateChildId` to `targetIngId`'s sub-recipe would create a circular dependency.
 */
export function wouldCreateIngredientCycle(
  targetIngId: string | null | undefined,
  candidateChildId: string,
  ingredients: Ingredient[] = []
): boolean {
  if (!candidateChildId) return false;
  if (!targetIngId) return false;
  if (candidateChildId === targetIngId) return true;

  const byId = new Map<string, Ingredient>();
  ingredients.forEach((ing) => byId.set(ing.id, ing));

  const visited = new Set<string>();
  const stack: string[] = [candidateChildId];

  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === targetIngId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const ing = byId.get(currentId);
    if (ing?.isPrepared && Array.isArray(ing.recipe)) {
      for (const ri of ing.recipe) {
        if (ri.ingredientId) {
          stack.push(ri.ingredientId);
        }
      }
    }
  }

  return false;
}

/**
 * Resolves the effective unit cost of an ingredient, recursively computing prepared sub-recipes safely.
 */
export function resolveIngredientUnitCost(
  ingredientId: string,
  ingredients: Ingredient[] = [],
  visited: Set<string> = new Set()
): number {
  const ing = ingredients.find((i) => i.id === ingredientId);
  if (!ing) return 0;
  if (!ing.isPrepared || !Array.isArray(ing.recipe) || ing.recipe.length === 0) {
    return Number(ing.cost) || 0;
  }
  if (visited.has(ingredientId)) {
    return Number(ing.cost) || 0;
  }

  const nextVisited = new Set(visited);
  nextVisited.add(ingredientId);

  const validYield = Number(ing.yieldQty) > 0 ? Number(ing.yieldQty) : 1;
  const batchCost = ing.recipe.reduce((sum, ri) => {
    const qty = Number(ri.quantity) || 0;
    if (!ri.ingredientId || qty <= 0) return sum;
    return sum + resolveIngredientUnitCost(ri.ingredientId, ingredients, nextVisited) * qty;
  }, 0);

  return Math.round((batchCost / validYield) * 10000) / 10000;
}

/**
 * Computes total batch cost and unit cost for a draft sub-recipe and yield.
 */
export function computePreparedRecipeCost(
  recipe: { ingredientId: string; quantity: number }[] = [],
  yieldQty: number,
  ingredients: Ingredient[] = [],
  excludeIngId?: string | null
): { batchCost: number; unitCost: number; validYield: number } {
  const validYield = Number(yieldQty) > 0 ? Number(yieldQty) : 0;
  const visited = new Set<string>();
  if (excludeIngId) visited.add(excludeIngId);

  const batchCost = recipe.reduce((sum, ri) => {
    const qty = Number(ri.quantity) || 0;
    if (!ri.ingredientId || qty <= 0) return sum;
    return sum + resolveIngredientUnitCost(ri.ingredientId, ingredients, visited) * qty;
  }, 0);

  const roundedBatch = Math.round(batchCost * 10000) / 10000;
  const unitCost = validYield > 0 ? Math.round((roundedBatch / validYield) * 10000) / 10000 : 0;
  return { batchCost: roundedBatch, unitCost, validYield };
}

