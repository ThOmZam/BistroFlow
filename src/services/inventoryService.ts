import { 
  collection, 
  doc, 
  runTransaction, 
  getDocs 
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { MenuItem, Ingredient, ExtraOption } from '../types';
import { getEffectiveRecipeForVariant } from '../lib/stockUtils';

const warnedMissingMenuIds = new Set<string>();

const normalizeLookupName = (val: string) =>
  val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();

export const inventoryService = {
  /**
   * Deduct ingredients from inventory based on order items, including extras.
   * Reads all required documents prior to writing to adhere strictly to Firestore transaction rules.
   */
  async deductIngredients(
    menuItemId: string, 
    quantity: number, 
    excludedIngredientIds: string[] = [],
    extras: ExtraOption[] = [],
    variantId?: string,
    customOptions?: Array<{ ingredientId?: string; quantity?: number; name?: string }>,
    meta?: { referenceLabel?: string; sessionId?: string; source?: string; itemName?: string }
  ) {
    if (!menuItemId && !meta?.itemName && (!extras || extras.length === 0) && (!customOptions || customOptions.length === 0)) {
      return;
    }

    try {
      // Fetch all inventory items first to allow matching extras by ingredient name if ingredientId is unassigned
      const inventorySnap = await getDocs(collection(db, 'inventory'));
      const allIngredients = inventorySnap.docs.map(d => ({ id: d.id, ...d.data() } as Ingredient));

      let fallbackMenuItem: MenuItem | null = null;
      let resolvedMenuId = menuItemId;

      await runTransaction(db, async (transaction) => {
        let menuItem: MenuItem | null = null;

        if (menuItemId) {
          const menuItemDoc = await transaction.get(doc(db, 'menu', menuItemId));
          if (menuItemDoc.exists()) {
            menuItem = { id: menuItemDoc.id, ...menuItemDoc.data() } as MenuItem;
          }
        }

        // Fallback if menuItemId came from a legacy/deleted menu doc: try matching by itemName
        if (!menuItem && meta?.itemName) {
          if (!fallbackMenuItem) {
            const menuSnap = await getDocs(collection(db, 'menu'));
            const targetNorm = normalizeLookupName(meta.itemName);
            const matchedDoc = menuSnap.docs.find(d => {
              const dName = (d.data() as MenuItem)?.name || '';
              return normalizeLookupName(dName) === targetNorm;
            });
            if (matchedDoc) {
              fallbackMenuItem = { id: matchedDoc.id, ...matchedDoc.data() } as MenuItem;
              resolvedMenuId = matchedDoc.id;
            }
          }
          menuItem = fallbackMenuItem;
        }

        const deductionsMap = new Map<string, number>(); // ingredientId -> total quantity to deduct
        const matchedVariant = menuItem?.variants?.find(v => v.id === variantId);

        if (menuItem) {
          // A) Process Recipe (Supports base recipe, variant replace recipe, or variant add-on recipe)
          const activeRecipe = getEffectiveRecipeForVariant(menuItem, matchedVariant);

          if (activeRecipe && Array.isArray(activeRecipe)) {
            for (const recipeItem of activeRecipe) {
              if (excludedIngredientIds.includes(recipeItem.ingredientId)) {
                // Skip stock deduction for this ingredient because it was deselected/excluded
                continue;
              }
              const currentQty = deductionsMap.get(recipeItem.ingredientId) || 0;
              deductionsMap.set(recipeItem.ingredientId, currentQty + (recipeItem.quantity * quantity));
            }
          }

          // A.1) Fallback ONLY if the variant did not explicitly configure its own recipe and mentions an ingredient by name
          if (matchedVariant && matchedVariant.name && (!matchedVariant.recipe || matchedVariant.recipe.length === 0)) {
            const vNameLower = matchedVariant.name.toLowerCase();
            const matchedIng = allIngredients.find(ing => 
              vNameLower.includes(ing.name.toLowerCase()) || 
              ing.name.toLowerCase().includes(vNameLower.replace(/^(con|de|en|y)\s+/i, '').trim())
            );
            if (matchedIng && !deductionsMap.has(matchedIng.id)) {
              const currentQty = deductionsMap.get(matchedIng.id) || 0;
              const defaultQty = matchedIng.unit === 'kg' ? 0.15 : 1;
              deductionsMap.set(matchedIng.id, currentQty + (defaultQty * quantity));
            }
          }

          // A.2) Process Combo items: deduct both child menu item recipes AND direct inventory matches (e.g. drinks, bottles)
          if (menuItem.isCombo && menuItem.comboItems && Array.isArray(menuItem.comboItems)) {
            for (const ci of menuItem.comboItems) {
              const comboItemQty = (ci.quantity || 1) * quantity;
              let deductedFromRecipe = false;

              if (ci.menuItemId && ci.menuItemId !== resolvedMenuId) {
                const childDoc = await transaction.get(doc(db, 'menu', ci.menuItemId));
                if (childDoc.exists()) {
                  const childItem = childDoc.data() as MenuItem;
                  if (childItem.recipe && Array.isArray(childItem.recipe) && childItem.recipe.length > 0) {
                    for (const rItem of childItem.recipe) {
                      if (excludedIngredientIds.includes(rItem.ingredientId)) continue;
                      const currentQty = deductionsMap.get(rItem.ingredientId) || 0;
                      deductionsMap.set(rItem.ingredientId, currentQty + (rItem.quantity * comboItemQty));
                      deductedFromRecipe = true;
                    }
                  }
                }
              }

              if (!deductedFromRecipe) {
                const matchedDirect = allIngredients.find(ing => 
                  ing.name.toLowerCase().trim() === ci.name.toLowerCase().trim() ||
                  ci.name.toLowerCase().includes(ing.name.toLowerCase().trim())
                );
                if (matchedDirect) {
                  const currentQty = deductionsMap.get(matchedDirect.id) || 0;
                  deductionsMap.set(matchedDirect.id, currentQty + comboItemQty);
                }
              }
            }
          }
        } else {
          // Legacy/deleted menuItemId: log at debug level once per missing ID so console/warnings don't flood
          if (menuItemId && !warnedMissingMenuIds.has(menuItemId)) {
            warnedMissingMenuIds.add(menuItemId);
            console.debug(`Menu item ${menuItemId} not found in catalog during inventory deduction.`);
          }
        }

        // B) Process Extras / Adicionales
        if (extras && Array.isArray(extras) && extras.length > 0) {
          for (const extra of extras) {
            let matchedIngId: string | undefined = extra.ingredientId;

            // If no explicit ingredientId on extra, search inventory by name
            if (!matchedIngId && extra.name) {
              const extraNameClean = extra.name.toLowerCase().replace(/^(extra|adicional|sin)\s+/i, '').trim();
              const matchedIng = allIngredients.find(ing => {
                const ingNameClean = ing.name.toLowerCase().trim();
                return ingNameClean === extraNameClean || 
                       extra.name.toLowerCase().includes(ingNameClean) ||
                       ingNameClean.includes(extraNameClean);
              });

              if (matchedIng) {
                matchedIngId = matchedIng.id;
              }
            }

            if (matchedIngId) {
              const extraQty = (extra.quantity || 1) * quantity;
              const currentQty = deductionsMap.get(matchedIngId) || 0;
              deductionsMap.set(matchedIngId, currentQty + extraQty);
            }
          }
        }

        // C) Process Custom Options (Platos Armables - e.g. 2 proteínas a elección)
        if (customOptions && Array.isArray(customOptions) && customOptions.length > 0) {
          for (const opt of customOptions) {
            let matchedIngId: string | undefined = opt.ingredientId;

            // Fallback: match by ingredient name if unlinked
            if (!matchedIngId && opt.name) {
              const optNameClean = opt.name.toLowerCase().replace(/^(con|extra|de|en|y)\s+/i, '').trim();
              const matchedIng = allIngredients.find(ing => {
                const ingNameClean = ing.name.toLowerCase().trim();
                return ingNameClean === optNameClean ||
                       opt.name.toLowerCase().includes(ingNameClean) ||
                       ingNameClean.includes(optNameClean);
              });
              if (matchedIng) {
                matchedIngId = matchedIng.id;
              }
            }

            if (matchedIngId) {
              const optQty = (opt.quantity || 1) * quantity;
              const currentQty = deductionsMap.get(matchedIngId) || 0;
              deductionsMap.set(matchedIngId, currentQty + optQty);
            }
          }
        }

        if (deductionsMap.size === 0) return;

        // READ ALL Ingredient Docs in Transaction BEFORE ANY WRITES
        const ingredientDocsMap = new Map<string, { ref: any; currentStock: number; name: string; unit: string; cost: number }>();
        for (const [ingredientId] of deductionsMap.entries()) {
          const ingRef = doc(db, 'inventory', ingredientId);
          const ingDoc = await transaction.get(ingRef);
          if (ingDoc.exists()) {
            const data = ingDoc.data() as Ingredient;
            ingredientDocsMap.set(ingredientId, {
              ref: ingRef,
              currentStock: Number(data.stock || 0),
              name: data.name || 'Insumo',
              unit: data.unit || 'und',
              cost: Number(data.cost || 0)
            });
          }
        }

        // WRITE ALL Updates + Kardex Traceability Records atomically
        const nowIso = new Date().toISOString();
        const baseDisplayName = menuItem?.name || meta?.itemName || 'Platillo';
        const dishLabel = matchedVariant?.name
          ? `${quantity}x ${baseDisplayName} (${matchedVariant.name})`
          : `${quantity}x ${baseDisplayName}`;
        const defaultRefLabel = meta?.referenceLabel || `Venta / Consumo: ${dishLabel}`;

        for (const [ingredientId, deductQty] of deductionsMap.entries()) {
          const ingData = ingredientDocsMap.get(ingredientId);
          if (ingData) {
            const roundedDeduct = Math.round(deductQty * 10000) / 10000;
            const prevStock = Math.round(ingData.currentStock * 10000) / 10000;
            const newStock = Math.max(0, Math.round((prevStock - roundedDeduct) * 10000) / 10000);
            const actualDelta = Math.round((newStock - prevStock) * 10000) / 10000;
            const totalCost = Math.round(Math.abs(actualDelta) * ingData.cost * 10000) / 10000;

            transaction.update(ingData.ref, { stock: newStock });

            const kardexRef = doc(collection(db, 'inventory_kardex'));
            transaction.set(kardexRef, {
              ingredientId,
              ingredientName: ingData.name,
              unit: ingData.unit,
              type: 'sale',
              quantityDelta: actualDelta !== 0 ? actualDelta : -roundedDeduct,
              previousStock: prevStock,
              newStock,
              unitCost: ingData.cost,
              totalCost,
              referenceLabel: defaultRefLabel,
              menuItemId: resolvedMenuId || menuItemId,
              menuItemName: baseDisplayName,
              ...(meta?.sessionId ? { sessionId: meta.sessionId } : {}),
              ...(meta?.source ? { source: meta.source } : {}),
              timestamp: nowIso
            });
          }
        }
      });
    } catch (error) {
      console.error('Error deducting ingredients and extras:', error);
      handleFirestoreError(error, OperationType.WRITE, 'inventory');
    }
  }
};
